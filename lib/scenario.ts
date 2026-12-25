import type { FinanceData, Transaction } from "./types";
import type { Settings } from "./settings";
import { brl0, isSpend, monthKey, monthLabel } from "./analytics";
import { addMonths, descKey, instFlow, keyOf, monthsBetween } from "./forecast";
import { activeIn, condoOf, eventIn, homeCosts, simulate, suggestLumps, type Monthly, type Payoff, type Plan, type PlanBase, type PlanEvent, type PlanRow } from "./plan";

/** Gasto ou entrada que só existe no cenário. */
export interface Extra { id: string; name: string; kind: "gasto" | "entrada"; amount: number; month: string; /** 0 = todo mês, sem fim */ parts: number }
export interface Scenario {
  id: string;
  name: string;
  rent: number;
  from: string; // primeiro aluguel
  other: number; // condomínio da casa nova
  keepCondo: boolean;
  cut: number; // economia por mês além das metas
  income: number; // renda a mais (ou a menos) por mês
  inst: number; // compras parceladas novas por mês (valor cheio)
  /** gastos do plano com outro valor ou outro mês */
  events: Record<string, { amount: number; month: string }>;
  extras: Extra[];
  /** outra divisão do empréstimo, só neste cenário */
  lumps?: { month: string; amount: number }[];
}
export type Verdict = "cabe" | "aperta" | "nao";
export interface Outcome {
  rows: PlanRow[];
  low: { month: string; pot: number };
  verdict: Verdict;
  done?: string; // quando quita, mantendo as parcelas do plano
  year: number; // quanto terá em 12 meses
  spare: number; // sobra média por mês depois da mudança, sem contar o empréstimo
}

export const isMove = (e: { name: string }) => /mudan[cç]a/i.test(e.name);
/** Gastos do plano que dá para mexer: grandes, futuros e que não se repetem todo ano. */
export const movable = (plan: Plan) => {
  const cur = keyOf(new Date());
  return plan.events.filter((e) => e.kind === "gasto" && !e.yearly && !e.done && e.month > cur && e.amount >= 300 && !/^(car|home|vac)-/.test(e.id));
};

export function fromPlan(plan: Plan, base: PlanBase): Scenario {
  const move = plan.events.find((e) => isMove(e) && !e.done);
  const h = plan.home || {};
  return {
    id: "", name: "", rent: h.rent || 0, from: h.from || (move ? addMonths(move.month, 1) : addMonths(keyOf(new Date()), 6)), other: h.other || 0, keepCondo: Boolean(h.keepCondo),
    cut: plan.extraCut || 0, income: 0, inst: base.inst.value, events: Object.fromEntries(movable(plan).map((e) => [e.id, { amount: e.amount, month: e.month }])), extras: [],
  };
}

/** Muda a data da mudança e leva junto o aluguel e os extras marcados para o primeiro mês da casa nova. */
export function moveTo(sc: Scenario, id: string, month: string): Scenario {
  const from = addMonths(sc.from, monthsBetween(sc.events[id].month, month));
  return { ...sc, from, events: { ...sc.events, [id]: { ...sc.events[id], month } }, extras: sc.extras.map((x) => (x.month === sc.from ? { ...x, month: from } : x)) };
}

const partIn = (x: Extra, month: string) => { const d = monthsBetween(x.month, month); if (!x.parts) return d >= 0 ? x.amount : 0; return d >= 0 && d < x.parts ? x.amount / x.parts : 0; };

/** Aplica o cenário por cima do plano. Só soma e subtrai, então responde na hora. */
export function applyScenario(base: PlanBase, plan: Plan, s: Settings, sc: Scenario): PlanBase {
  const next: Plan = { ...plan, home: { ...plan.home, from: sc.from, rent: sc.rent || undefined, other: sc.other, keepCondo: sc.keepCondo } };
  const cost = (p: Plan, m: string) => { const h = homeCosts(p, m, s.bills); return h.rent + h.other - h.drop; };
  const moved = plan.events.filter((e) => sc.events[e.id]);
  const dCut = sc.cut - (plan.extraCut || 0);
  return {
    ...base,
    months: base.months.map((m, i) => {
      let events = m.events;
      for (const e of moved) {
        const o = sc.events[e.id];
        const used = base.used[e.id] || 0;
        if (eventIn(e, m.month)) events += e.amount - used;
        if (o.month === m.month) events -= Math.max(0, o.amount - used);
      }
      for (const x of sc.extras) events += (x.kind === "entrada" ? 1 : -1) * partIn(x, m.month);
      return {
        ...m,
        events,
        income: m.income + (i > 0 ? sc.income : 0),
        out: m.out + cost(next, m.month) - cost(plan, m.month) + instFlow({ ...base.inst, value: sc.inst - base.inst.value }, i),
        saved: m.saved + (i >= 2 ? dCut : 0), // o que se economiza este mês aparece na fatura seguinte
      };
    }),
  };
}

/** Pagamento do empréstimo no cenário: o do plano ou a divisão escolhida aqui. */
export const payoffsOf = (sc: Scenario, debts: Payoff[]): Payoff[] =>
  sc.lumps && debts.length === 1 ? [{ left: debts[0].left, takesExtra: false, pay: (m) => sc.lumps!.filter((l) => l.month === m).reduce((x, l) => x + l.amount, 0) }] : debts;

export function evaluate(base: PlanBase, debts: Payoff[], reserve: number, from: string): Outcome {
  const { rows, done } = simulate(base, debts);
  const end = Math.max(25, (done ? rows.findIndex((r) => r.month === done) : 0) + 2, rows.findIndex((r) => r.month === from) + 13);
  const seen = rows.slice(0, end);
  const low = seen.reduce((a, b) => (b.pot < a.pot ? b : a));
  const i0 = Math.max(1, rows.findIndex((r) => r.month === from));
  const y = rows.slice(i0, i0 + 12);
  return {
    rows, done, year: rows[12].pot, low: { month: low.month, pot: low.pot },
    verdict: low.pot < 0 ? "nao" : low.pot < reserve - 1 ? "aperta" : "cabe",
    spare: y.reduce((x, r) => x + r.income - r.out + r.saved + r.events, 0) / y.length,
  };
}

/** Quanto a mais economizar por mês (a partir do mês que vem) para nunca passar da reserva. */
export function cutNeeded(o: Outcome, reserve: number) {
  const end = o.rows.findIndex((r) => r.month === o.low.month) + 1;
  let need = 0;
  for (let i = 0; i < Math.max(end, 25); i++) {
    const short = reserve - o.rows[i].pot;
    if (short <= 1) continue;
    if (i < 2) return null; // cedo demais para economizar até lá
    need = Math.max(need, short / (i - 1));
  }
  return Math.ceil(need / 50) * 50;
}

export interface Fix { title: string; text: string; patch: Partial<Scenario> }
/** Caminhos para o cenário caber, um de cada vez. */
export function fixes(base: PlanBase, plan: Plan, s: Settings, sc: Scenario, debts: Payoff[], reserve: number): Fix[] {
  const sim = applyScenario(base, plan, s, sc);
  const o = evaluate(sim, debts, reserve, sc.from);
  if (o.verdict === "cabe") return [];
  const out: Fix[] = [];
  const cut = cutNeeded(o, reserve);
  if (cut && cut <= 2500) out.push({ title: `Economizar mais ${brl0(cut)} por mês`, text: `Economia extra de ${brl0(sc.cut + cut)} em vez de ${brl0(sc.cut)}, já a partir de agora.`, patch: { cut: sc.cut + cut } });
  const left = debts.reduce((x, d) => x + d.left, 0);
  if (left > 0) {
    const l = suggestLumps(sim, left, reserve, 3);
    if (l && debts.length === 1) out.push({ title: `Pagar o empréstimo até ${monthLabel(l.done, true)}`, text: l.lumps.map((x) => `${brl0(x.amount)} em ${monthLabel(x.month, true)}`).join(", ") + ".", patch: { lumps: l.lumps } });
  }
  // adiar a mudança: o aluguel vai junto
  const move = plan.events.find((e) => isMove(e) && sc.events[e.id]);
  if (move) {
    const at = sc.events[move.id];
    for (let k = 1; k <= 15; k++) {
      const next = moveTo(sc, move.id, addMonths(at.month, k));
      if (evaluate(applyScenario(base, plan, s, next), debts, reserve, next.from).verdict === "cabe") {
        out.push({ title: `Mudar só em ${monthLabel(addMonths(at.month, k), true)}`, text: `Adia a mudança em ${k} ${k === 1 ? "mês" : "meses"}, com o resto igual.`, patch: { from: next.from, events: next.events, extras: next.extras } });
        break;
      }
    }
  }
  if (sc.rent > 0) {
    const free = evaluate(applyScenario(base, plan, s, { ...sc, rent: 0.01 }), debts, reserve, sc.from).rows;
    const i0 = free.findIndex((r) => r.month === sc.from);
    const cap = i0 < 0 ? 0 : Math.floor(Math.max(0, Math.min(...free.slice(i0, i0 + 15).map((r, k) => (r.pot - reserve) / (k + 1)))) / 50) * 50;
    const early = free.slice(0, i0).some((r) => r.pot < reserve - 1);
    if (!early && cap >= 300 && cap < sc.rent) out.push({ title: sc.other > 0 ? `Procurar aluguel de até ${brl0(cap)}` : `Procurar até ${brl0(cap)} de aluguel + condomínio`, text: sc.other > 0 ? `Mais os ${brl0(sc.other)} de condomínio, com o empréstimo e a economia como estão.` : "Mantém o empréstimo e a economia como estão.", patch: { rent: cap } });
  }
  return out;
}

export interface RentRow { rent: number; o: Outcome; cut: number | null; done?: string }
export function rentLadder(base: PlanBase, plan: Plan, s: Settings, sc: Scenario, debts: Payoff[], reserve: number): RentRow[] {
  const left = debts.reduce((x, d) => x + d.left, 0);
  return [...new Set([1000, 1500, 2000, 2500, 3000, sc.rent])].filter((r) => r > 0).sort((a, b) => a - b).map((rent) => {
    const sim = applyScenario(base, plan, s, { ...sc, rent });
    const o = evaluate(sim, debts, reserve, sc.from);
    return { rent, o, cut: o.verdict === "cabe" ? 0 : cutNeeded(o, reserve), done: o.verdict === "cabe" ? o.done : left > 0 ? suggestLumps(sim, left, reserve, 3)?.done : undefined };
  });
}

export interface Stress { name: string; o: Outcome }
/** E se der errado? Aplica um problema por vez no cenário. */
export function stress(sim: PlanBase, plan: Plan, sc: Scenario, debts: Payoff[], reserve: number): { tests: Stress[]; shock: number } {
  const run = (fn: (m: PlanBase["months"][number], i: number) => Partial<PlanBase["months"][number]>) =>
    evaluate({ ...sim, months: sim.months.map((m, i) => ({ ...m, ...fn(m, i) })) }, debts, reserve, sc.from);
  const now = evaluate(sim, debts, reserve, sc.from);
  const daily = Object.values(sim.routine.cards).reduce((x, v) => x + v, 0) + sim.routine.bank;
  const moveId = plan.events.find((e) => isMove(e) && sc.events[e.id])?.id;
  const tests: Stress[] = [
    { name: "Um imprevisto de R$ 2.000", o: run((m, i) => (i === 1 ? { events: m.events - 2000 } : {})) },
    { name: "Gastos do dia a dia 10% maiores", o: run((m, i) => (i >= 1 ? { out: m.out + daily * 0.1 } : {})) },
  ];
  if (moveId) { const mv = sc.events[moveId]; tests.push({ name: "Mudança 30% mais cara", o: run((m) => (m.month === mv.month ? { events: m.events - mv.amount * 0.3 } : {})) }); }
  for (const x of (plan.monthly || []).filter((y) => y.kind === "entrada" && !y.until && y.amount >= 100).slice(0, 2)) tests.push({ name: `Ficar 3 meses sem: ${x.name}`, o: run((m, i) => (i >= 1 && i <= 3 && activeIn(x, m.month) ? { income: m.income - x.amount } : {})) });
  if (sim.other > 100) tests.push({ name: `3 meses sem as outras entradas (${brl0(sim.other)} por mês)`, o: run((m, i) => (i >= 1 && i <= 3 ? { income: m.income - sim.other } : {})) });
  if (sim.months.some((m) => m.saved > 0)) tests.push({ name: "Não economizar nada além do costume", o: run(() => ({ saved: 0 })) });
  return { tests, shock: Math.max(0, now.low.pot) };
}

/**
 * Quanto os seus gastos livres costumam variar de um mês para outro (desvio padrão dos últimos meses fechados).
 * Serve para desenhar a faixa provável: a incerteza cresce com a raiz do número de meses.
 */
export function monthlySwing(data: FinanceData, s: Settings) {
  const cur = keyOf(new Date());
  const type = new Map(data.accounts.map((a) => [a.id, a.type]));
  const fixed = new Set(s.bills.map((b) => b.matchKey).filter(Boolean));
  const free = (t: Transaction) => isSpend(t) && !t.apart && type.get(t.accountId) !== "BENEFIT" && (t.totalInstallments || 1) <= 1 && t.amount > -3000 && !fixed.has(descKey(t.merchant || t.description));
  const first = data.transactions.reduce((x, t) => (t.date < x ? t.date : x), "9999");
  const totals = [1, 2, 3, 4, 5, 6].map((i) => addMonths(cur, -i)).filter((m) => m > first.slice(0, 7))
    .map((m) => data.transactions.filter((t) => monthKey(t.date) === m && free(t)).reduce((x, t) => x - t.amount, 0));
  if (totals.length < 3) return null;
  const avg = totals.reduce((x, v) => x + v, 0) / totals.length;
  return { sd: Math.sqrt(totals.reduce((x, v) => x + (v - avg) ** 2, 0) / (totals.length - 1)), avg, n: totals.length, totals };
}

/** Leva o cenário para o plano de verdade. */
export function toPlan(plan: Plan, sc: Scenario): Plan {
  const next = addMonths(keyOf(new Date()), 1);
  const steady: Monthly[] = [
    ...sc.extras.filter((x) => !x.parts).map((x) => ({ id: x.id, name: x.name, amount: x.amount, kind: x.kind, from: x.month })),
    ...(sc.income ? [{ id: `inc-${Date.now()}`, name: sc.income > 0 ? "Renda a mais" : "Renda a menos", amount: Math.abs(sc.income), kind: sc.income > 0 ? ("entrada" as const) : ("gasto" as const), from: next }] : []),
  ];
  const extras: PlanEvent[] = sc.extras.filter((x) => x.parts > 0).flatMap((x) =>
    Array.from({ length: Math.max(1, x.parts) }, (_, k) => ({
      id: `${x.id}-${k}`, name: x.parts > 1 ? `${x.name} ${k + 1}/${x.parts}` : x.name, amount: Math.round((x.amount / Math.max(1, x.parts)) * 100) / 100, month: addMonths(x.month, k), kind: x.kind,
    })));
  const cur = keyOf(new Date());
  return {
    ...plan,
    debts: sc.lumps && plan.debts.length === 1 ? [{ ...plan.debts[0], mode: "grandes", lumps: [...(plan.debts[0].lumps || []).filter((l) => l.month < cur), ...sc.lumps] }] : plan.debts,
    extraCut: sc.cut || undefined,
    newInst: sc.inst,
    monthly: steady.length ? [...(plan.monthly || []), ...steady] : plan.monthly,
    home: sc.rent || plan.home ? { ...plan.home, from: sc.from, rent: sc.rent || undefined, other: sc.other || undefined, keepCondo: sc.keepCondo || undefined } : undefined,
    events: [...plan.events.map((e) => (sc.events[e.id] ? { ...e, ...sc.events[e.id] } : e)), ...extras],
  };
}

export interface Quick { label: string; extra: Omit<Extra, "id"> }
/** Atalhos com o que costuma aparecer numa mudança e fora dela. */
export function quicks(plan: Plan, s: Settings, sc: Scenario): Quick[] {
  const soon = addMonths(keyOf(new Date()), 2);
  const condo = condoOf(s.bills);
  const moving = plan.events.some(isMove) || sc.rent > 0;
  const g = (label: string, name: string, amount: number, month: string, parts = 1, kind: Extra["kind"] = "gasto"): Quick => ({ label, extra: { name, amount, month, parts, kind } });
  return [
    ...(moving ? [
      g("Caução de 3 aluguéis", "Caução", Math.round((sc.rent || 1500) * 3), sc.from),
      g("Móveis e eletros", "Móveis e eletros", 4000, sc.from, 10),
      g("Alguém divide o aluguel", "Divisão do aluguel", Math.round((sc.rent + sc.other || 1500) / 2), sc.from, 0, "entrada"),
      ...(condo > 0 && !sc.keepCondo ? [g("1 mês pagando as duas casas", "Condomínio do mês da mudança", Math.round(condo), sc.from)] : []),
    ] : []),
    g("Conserto do carro", "Conserto do carro", 1500, soon, 3),
    g("Imprevisto", "Imprevisto", 2000, soon),
    g("Conta nova todo mês", "Conta nova", 100, soon, 0),
    g("Compra parcelada", "Compra parcelada", 1200, soon, 10),
    g("Entrada extra", "Entrada extra", 1000, soon, 1, "entrada"),
  ];
}
