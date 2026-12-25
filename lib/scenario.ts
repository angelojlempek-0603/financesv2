import type { FinanceData } from "./types";
import type { Settings } from "./settings";
import { brl0, monthLabel } from "./analytics";
import { addMonths, cardForecast, instFlow, keyOf, monthsBetween } from "./forecast";
import { activeIn, applyGoalFit, catAverages, condoOf, eventIn, homeCosts, planForecast, simulate, suggestLumps, type Monthly, type Payoff, type Plan, type PlanBase, type PlanEvent, type PlanRow } from "./plan";

/** Gasto ou entrada que só existe no cenário. */
export interface Extra {
  id: string; name: string; kind: "gasto" | "entrada"; amount: number; month: string;
  parts: number; // 0 = todo mês; 1 = uma vez; mais que isso = parcelas
  until?: string; // último mês, quando é todo mês e tem fim
  yearly?: boolean; // volta todo ano no mesmo mês
}
export interface Scenario {
  id: string;
  name: string;
  rent: number;
  from: string; // primeiro aluguel
  other: number; // condomínio da casa nova
  keepCondo: boolean;
  cut: number; // economia por mês além das metas
  /** quanto gastar por mês em cada categoria do dia a dia */
  cats?: Record<string, number>;
  /** outro valor para as contas fixas cadastradas, pelo id */
  bills?: Record<string, number>;
  income: number; // diferença no salário, por mês
  incomeFrom?: string; // mês em que o salário muda; vazio = mês que vem
  /** outro valor para o que entra ou sai todo mês no plano (0 = sem isso) */
  monthly?: Record<string, number>;
  /** outro valor para 13º, FGTS, bônus e outras entradas do plano (0 = sem ela) */
  got?: Record<string, number>;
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
  common: { month: string; income: number; out: number; left: number }; // um mês comum: sem 13º, FGTS, IPVA, viagem nem empréstimo
  spare: number; // a mesma sobra na média do ano, com 13º, FGTS e IPVA
  broke?: string; // primeiro mês em que o dinheiro acaba
  /** o empréstimo do plano não cabia nas datas dele: esta divisão cabe */
  refit?: { month: string; amount: number }[];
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

/** Entradas do plano que dá para mudar no cenário: as que ainda vão cair. */
export const incomes = (plan: Plan) => {
  const cur = keyOf(new Date());
  return plan.events.filter((e) => e.kind === "entrada" && !e.done && (e.yearly || e.month > cur) && !/^(car|home|vac)-/.test(e.id) && !(e.toDebt && plan.debts.some((d) => d.mode !== "grandes")));
};
export const steadyIn = (plan: Plan) => (plan.monthly || []).filter((x) => x.kind === "entrada");
export const steadyOut = (plan: Plan) => (plan.monthly || []).filter((x) => x.kind === "gasto");

/** Pesa todo mês enquanto dura (renda ou conta mensal, compra parcelada). */
const steady = (x: Extra) => !x.yearly && x.parts !== 1;
const partIn = (x: Extra, month: string) => {
  if (x.yearly) return month >= x.month && month.slice(5) === x.month.slice(5) ? x.amount : 0;
  if (!x.parts && x.until && month > x.until) return 0;
 const d = monthsBetween(x.month, month); if (!x.parts) return d >= 0 ? x.amount : 0; return d >= 0 && d < x.parts ? x.amount / x.parts : 0; };

/** As contas fixas com os valores do cenário. */
const withBills = (s: Settings, sc: Scenario): Settings => (sc.bills ? { ...s, bills: s.bills.map((b) => (sc.bills![b.id] !== undefined ? { ...b, amount: sc.bills![b.id] } : b)) } : s);
/** Quanto as mudanças por categoria economizam a mais (ou gastam a mais) por mês. */
export const catCut = (base: PlanBase, sc: Scenario) => base.cats.reduce((x, c) => x + (sc.cats?.[c.category] !== undefined ? c.value - sc.cats[c.category] : 0), 0);

/** Aplica o cenário por cima do plano. Só soma e subtrai, então responde na hora. */
export function applyScenario(base: PlanBase, plan: Plan, s: Settings, sc: Scenario): PlanBase {
  const next: Plan = { ...plan, home: { ...plan.home, from: sc.from, rent: sc.rent || undefined, other: sc.other, keepCondo: sc.keepCondo } };
  const own = withBills(s, sc).bills;
  const cost = (p: Plan, m: string, l = s.bills) => { const h = homeCosts(p, m, l); return h.rent + h.other - h.drop; };
  const dBills = (m: string) => s.bills.reduce((x, b, i) => x + (b.repeat === "monthly" && (!b.until || m <= b.until) ? own[i].amount - b.amount : 0), 0);
  const moved = plan.events.filter((e) => sc.events[e.id]);
  const dCut = sc.cut - (plan.extraCut || 0) + catCut(base, sc);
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
      for (const e of incomes(plan)) if (sc.got?.[e.id] !== undefined && eventIn(e, m.month) && !base.got.has(`${e.id}|${m.month}`)) events += sc.got[e.id] - e.amount;
      for (const x of sc.extras) if (!steady(x)) events += (x.kind === "entrada" ? 1 : -1) * partIn(x, m.month);
      return {
        ...m,
        events,
        income: m.income + (i > 0 && m.month >= (sc.incomeFrom || "") ? sc.income : 0)
          + (i > 0 ? steadyIn(plan).reduce((x, y) => x + (activeIn(y, m.month) ? (sc.monthly?.[y.id] ?? y.amount) - y.amount : 0), 0) : 0)
          + sc.extras.filter((x) => x.kind === "entrada" && steady(x)).reduce((x, y) => x + partIn(y, m.month), 0),
        out: m.out + (i > 0 ? dBills(m.month) : 0) + cost(next, m.month, own) - cost(plan, m.month) + instFlow({ ...base.inst, value: sc.inst - base.inst.value }, i)
          + (i > 0 ? steadyOut(plan).reduce((x, y) => x + (activeIn(y, m.month) ? (sc.monthly?.[y.id] ?? y.amount) - y.amount : 0), 0) : 0)
          + sc.extras.filter((x) => x.kind === "gasto" && steady(x)).reduce((x, y) => x + partIn(y, m.month), 0),
        saved: m.saved + (i >= 2 ? dCut : 0), // o que se economiza este mês aparece na fatura seguinte
      };
    }),
  };
}

/** Pagamento do empréstimo no cenário: o do plano ou a divisão escolhida aqui. */
export const payoffsOf = (sc: Scenario, debts: Payoff[]): Payoff[] =>
  sc.lumps && debts.length === 1 ? [{ left: debts[0].left, takesExtra: false, pay: (m) => sc.lumps!.filter((l) => l.month === m).reduce((x, l) => x + l.amount, 0) }] : debts;

const verdictOf = (pot: number, reserve: number): Verdict => (pot < 0 ? "nao" : pot < reserve - 1 ? "aperta" : "cabe");

/** Avalia o cenário. Se só as datas do empréstimo atrapalham, procura outra divisão que caiba (`refit`). */
export function evaluate(base: PlanBase, debts: Payoff[], reserve: number, from: string, flex = false): Outcome {
  const o = judge(base, debts, reserve, from);
  if (!flex || o.verdict === "cabe" || debts.length !== 1 || debts[0].left <= 0 || debts[0].takesExtra) return o;
  const l = suggestLumps(base, debts[0].left, reserve, 3);
  if (!l) return o;
  const n = judge(base, [{ ...debts[0], pay: (m) => l.lumps.filter((x) => x.month === m).reduce((x, y) => x + y.amount, 0) }], reserve, from);
  return n.low.pot > o.low.pot && n.verdict !== "nao" ? { ...n, refit: l.lumps } : o;
}

function judge(base: PlanBase, debts: Payoff[], reserve: number, from: string): Outcome {
  const { rows, done } = simulate(base, debts);
  const end = Math.max(25, (done ? rows.findIndex((r) => r.month === done) : 0) + 2, rows.findIndex((r) => r.month === from) + 13);
  const seen = rows.slice(0, end);
  const low = seen.reduce((a, b) => (b.pot < a.pot ? b : a));
  const i0 = Math.max(1, rows.findIndex((r) => r.month === from));
  const y = rows.slice(i0, i0 + 12);
  return {
    rows, done, year: rows[12].pot, low: { month: low.month, pot: low.pot },
    verdict: verdictOf(low.pot, reserve), broke: seen.find((r) => r.pot < 0)?.month,
    common: { month: rows[i0].month, income: rows[i0].income, out: rows[i0].out - rows[i0].repair - rows[i0].saved, left: rows[i0].income - rows[i0].out + rows[i0].repair + rows[i0].saved },
    spare: y.reduce((x, r) => x + r.income - r.out + r.saved + r.events, 0) / y.length,
  };
}

type Ctx = { base: PlanBase; plan: Plan; s: Settings; debts: Payoff[]; reserve: number };
/** O resultado de um cenário, com o empréstimo podendo mudar de data. */
export const outcome = (c: Ctx, sc: Scenario) => evaluate(applyScenario(c.base, c.plan, c.s, sc), payoffsOf(sc, c.debts), c.reserve, sc.from, true);
const fits = (c: Ctx, sc: Scenario) => outcome(c, sc).verdict === "cabe";
/** Menor valor, de 50 em 50, que faz caber. */
function search(max: number, ok: (v: number) => boolean) {
  let lo = 0, hi = Math.ceil(max / 50);
  if (!ok(hi * 50)) return null;
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (ok(mid * 50)) hi = mid; else lo = mid + 1; }
  return hi * 50;
}
/** Quanto a mais economizar por mês para caber. */
export const cutNeeded = (c: Ctx, sc: Scenario) => search(3000, (v) => fits(c, { ...sc, cut: sc.cut + v }));
/** Quanto a mais precisaria entrar por mês para caber. */
export const incomeNeeded = (c: Ctx, sc: Scenario) => search(6000, (v) => fits(c, { ...sc, income: sc.income + v, incomeFrom: undefined }));

export interface Fix { title: string; text: string; patch: Partial<Scenario> }
/** Caminhos para o cenário caber, um de cada vez. */
export function fixes(c: Ctx, sc: Scenario): Fix[] {
  if (fits(c, sc)) return [];
  const out: Fix[] = [];
  const cut = cutNeeded(c, sc);
  if (cut && cut <= 2500) out.push({ title: `Economizar mais ${brl0(cut)} por mês`, text: `Economia extra de ${brl0(sc.cut + cut)} em vez de ${brl0(sc.cut)}, já a partir de agora.`, patch: { cut: sc.cut + cut } });
  // adiar a mudança: o aluguel vai junto
  const move = c.plan.events.find((e) => isMove(e) && sc.events[e.id]);
  if (move) {
    const at = sc.events[move.id];
    for (let k = 1; k <= 15; k++) {
      const next = moveTo(sc, move.id, addMonths(at.month, k));
      if (fits(c, next)) {
        out.push({ title: `Mudar só em ${monthLabel(addMonths(at.month, k), true)}`, text: `Adia a mudança em ${k} ${k === 1 ? "mês" : "meses"}, com o resto igual.`, patch: { from: next.from, events: next.events, extras: next.extras } });
        break;
      }
    }
  }
  if (sc.rent > 0) {
    const off = search(sc.rent, (v) => fits(c, { ...sc, rent: Math.max(0.01, sc.rent - v) }));
    const cap = off ? Math.floor((sc.rent - off) / 50) * 50 : 0;
    if (cap >= 300) out.push({ title: sc.other > 0 ? `Procurar aluguel de até ${brl0(cap)}` : `Procurar até ${brl0(cap)} de aluguel + condomínio`, text: sc.other > 0 ? `Mais os ${brl0(sc.other)} de condomínio, com o resto igual.` : "Com o resto igual.", patch: { rent: cap } });
  }
  const more = incomeNeeded(c, sc);
  if (more && more <= 4000) out.push({ title: `Ter mais ${brl0(more)} de renda por mês`, text: "A partir do mês que vem, todo mês.", patch: { income: sc.income + more, incomeFrom: undefined } });
  return out;
}

export interface RentRow { rent: number; o: Outcome; cut: number | null }
export const rentLadder = (c: Ctx, sc: Scenario): RentRow[] =>
  [...new Set([1000, 1500, 2000, 2500, 3000, sc.rent])].filter((r) => r > 0).sort((a, b) => a - b).map((rent) => {
    const x = { ...sc, rent };
    const o = outcome(c, x);
    return { rent, o, cut: o.verdict === "cabe" ? 0 : cutNeeded(c, x) };
  });

export interface Stress { name: string; o: Outcome }
/** E se der errado? Aplica um problema por vez no cenário. */
export function stress(sim: PlanBase, plan: Plan, sc: Scenario, debts: Payoff[], reserve: number): { tests: Stress[]; shock: number } {
  const run = (fn: (m: PlanBase["months"][number], i: number) => Partial<PlanBase["months"][number]>) =>
    evaluate({ ...sim, months: sim.months.map((m, i) => ({ ...m, ...fn(m, i) })) }, debts, reserve, sc.from, true);
  const now = evaluate(sim, debts, reserve, sc.from, true);
  const daily = Object.values(sim.routine.cards).reduce((x, v) => x + v, 0) + sim.routine.bank;
  const moveId = plan.events.find((e) => isMove(e) && sc.events[e.id])?.id;
  const tests: Stress[] = [
    { name: "Um imprevisto de R$ 2.000", o: run((m, i) => (i === 1 ? { events: m.events - 2000 } : {})) },
    { name: "Gastos do dia a dia 10% maiores", o: run((m, i) => (i >= 1 ? { out: m.out + daily * 0.1 } : {})) },
  ];
  if (moveId) { const mv = sc.events[moveId]; tests.push({ name: "Mudança 30% mais cara", o: run((m) => (m.month === mv.month ? { events: m.events - mv.amount * 0.3 } : {})) }); }
  for (const x of (plan.monthly || []).filter((y) => y.kind === "entrada" && !y.until && (sc.monthly?.[y.id] ?? y.amount) >= 100).slice(0, 2)) tests.push({ name: `Ficar 3 meses sem: ${x.name}`, o: run((m, i) => (i >= 1 && i <= 3 && activeIn(x, m.month) ? { income: m.income - (sc.monthly?.[x.id] ?? x.amount) } : {})) });
  if (sim.other > 100) tests.push({ name: `3 meses sem as outras entradas (${brl0(sim.other)} por mês)`, o: run((m, i) => (i >= 1 && i <= 3 ? { income: m.income - sim.other } : {})) });
  if (sim.months.some((m) => m.saved > 0)) tests.push({ name: "Não economizar nada além do costume", o: run(() => ({ saved: 0 })) });
  return { tests, shock: Math.max(0, now.low.pot) };
}

/** Leva o cenário para o plano de verdade. */
export function toPlan(plan: Plan, sc: Scenario): Plan {
  const next = addMonths(keyOf(new Date()), 1);
  const lasting: Monthly[] = [
    ...sc.extras.filter((x) => steady(x) && x.amount > 0).map((x) => ({
      id: x.id, name: x.name || (x.kind === "entrada" ? "Renda extra" : "Gasto novo"), amount: x.parts > 1 ? Math.round((x.amount / x.parts) * 100) / 100 : x.amount, kind: x.kind, inst: x.parts > 1 || undefined, from: x.month, until: x.parts > 1 ? addMonths(x.month, x.parts - 1) : x.until,
    })),
    ...(sc.income ? [{ id: `sal-${Date.now()}`, name: sc.income > 0 ? "Aumento do salário" : "Salário menor", amount: Math.abs(sc.income), kind: sc.income > 0 ? ("entrada" as const) : ("gasto" as const), from: sc.incomeFrom || next }] : []),
  ];
  const extras: PlanEvent[] = sc.extras.filter((x) => !steady(x) && x.amount > 0).map((x) => ({ id: x.id, name: x.name || (x.kind === "entrada" ? "Entrada extra" : "Gasto novo"), amount: x.amount, month: x.month, kind: x.kind, yearly: x.yearly }));
  const cur = keyOf(new Date());
  return {
    ...plan,
    debts: sc.lumps && plan.debts.length === 1 ? [{ ...plan.debts[0], mode: "grandes", lumps: [...(plan.debts[0].lumps || []).filter((l) => l.month < cur), ...sc.lumps] }] : plan.debts,
    extraCut: sc.cut || undefined,
    newInst: sc.inst,
    monthly: [...(plan.monthly || []).map((x) => (sc.monthly?.[x.id] !== undefined ? { ...x, amount: sc.monthly[x.id] } : x)).filter((x) => x.amount > 0), ...lasting],
    home: sc.rent || plan.home ? { ...plan.home, from: sc.from, rent: sc.rent || undefined, other: sc.other || undefined, keepCondo: sc.keepCondo || undefined } : undefined,
    events: [...plan.events.map((e) => (sc.events[e.id] ? { ...e, ...sc.events[e.id] } : sc.got?.[e.id] !== undefined ? { ...e, amount: sc.got[e.id] } : e)).filter((e) => e.amount > 0 || sc.got?.[e.id] === undefined), ...extras],
  };
}

export interface Line { label: string; value: number; sub?: string }
type Detail = { label: string; value: number; kind: string; sub?: string };
/** Entradas e saídas de todo mês, item por item, sem viagem, 13º, mudança, casa nova nem empréstimo (o cenário soma essas). */
export function regular(data: FinanceData, s: Settings, plan: Plan, months: number): Map<string, Detail[]> {
  const f = planForecast(data, { ...s, plan: { ...plan, events: [], debts: [], home: undefined } }, months);
  const cards = cardForecast(data, s, months);
  const inst = (m: string) => cards.reduce((x, c) => x + c.plans.reduce((y, p) => y + (p.byDue[m] || 0), 0), 0);
  return new Map(f.rows.map((r) => [r.month, [...r.detail.filter((d) => d.kind !== "paga"), { label: "Parcelas já feitas", value: inst(r.month), kind: "parcela" }]]));
}
const SALARY = /^Renda esperada/;
export const salaryOf = (items: Map<string, Detail[]>, month: string) => (items.get(month) || []).filter((d) => SALARY.test(d.label)).reduce((x, d) => x + d.value, 0);

/** Abre um mês do cenário: o que entra, o que sai e o que só acontece nele. A soma dá o guardado do fim do mês. */
export function openMonth(c: Ctx, sc: Scenario, o: Outcome, items: Map<string, Detail[]>, month: string) {
  const i = c.base.months.findIndex((m) => m.month === month);
  const d = items.get(month) || [];
  const sum = (l: { value: number }[]) => l.reduce((x, y) => x + y.value, 0);
  const known = steadyIn(c.plan);
  const always = (kind: Extra["kind"]) => sc.extras.filter((x) => x.kind === kind && steady(x)).map((x) => ({ label: x.name || "Sem nome", value: partIn(x, month) }));
  const inn: Line[] = [
    { label: "Salário", value: salaryOf(items, month) + (month >= (sc.incomeFrom || "") ? sc.income : 0) },
    ...d.filter((x) => x.kind === "entrada" && !SALARY.test(x.label)).map((x) => { const m = known.find((y) => y.name === x.label); return { label: x.label, value: m && sc.monthly?.[m.id] !== undefined ? sc.monthly[m.id] : x.value }; }),
    ...always("entrada"),
  ].filter((x) => Math.abs(x.value) > 0.5);
  const home = homeCosts({ ...c.plan, home: { ...c.plan.home, from: sc.from, rent: sc.rent || undefined, other: sc.other, keepCondo: sc.keepCondo } }, month, withBills(c.s, sc).bills);
  const mine = steadyOut(c.plan);
  const bills = d.filter((x) => (x.kind === "manual" || x.kind === "fixa") && !mine.some((y) => y.name === x.label)).sort((a, b) => b.value - a.value);
  const billOf = (label: string) => c.s.bills.find((b) => b.name === label);
  const shown = bills.map((x) => { const b = i > 0 ? billOf(x.label) : undefined; return b && sc.bills?.[b.id] !== undefined ? { ...x, value: sc.bills[b.id] } : x; });
  const outside = d.filter((x) => x.kind === "cartao" && /não conectado/.test(x.sub || ""));
  const parts = d.filter((x) => /^Compras parceladas novas/.test(x.label));
  const daily = d.filter((x) => (x.kind === "cartao" || x.kind === "variavel") && !outside.includes(x) && !parts.includes(x));
  const old = Math.min(Math.max(0, sum(daily)), sum(d.filter((x) => x.kind === "parcela"))); // já vêm dentro das faturas
  const dCut = i >= 2 ? sc.cut - (c.plan.extraCut || 0) + catCut(c.base, sc) : 0;
  const save = -sum(daily.filter((x) => /^Economia do plano/.test(x.label))) + dCut;
  const out: Line[] = [
    { label: "Contas fixas", value: sum(shown) - home.drop, sub: [...shown.slice(0, 4).map((x) => `${nice(x.label)} ${brl0(x.value)}`), ...(bills.length > 4 ? [`mais ${bills.length - 4}`] : [])].join(", ") + (home.drop ? `. Sem o condomínio atual (${brl0(home.drop)})` : "") },
    { label: "Aluguel", value: home.rent }, { label: "Condomínio novo", value: home.other },
    { label: "Gastos do dia a dia", value: sum(daily) - old - dCut, sub: `cartões e Pix pela sua média${save > 1 ? `, já com ${brl0(save)} de economia` : ""}` },
    { label: "Parcelas já feitas", value: old },
    ...outside.map((x) => ({ label: x.label.replace(/^Fatura /, "Cartão "), value: x.value })),
    { label: "Compras parceladas novas", value: sum(parts) + instFlow({ ...c.base.inst, value: sc.inst - c.base.inst.value }, i) },
    ...mine.filter((x) => activeIn(x, month)).map((x) => ({ label: x.name, value: sc.monthly?.[x.id] ?? x.amount })),
    ...always("gasto"),
  ].filter((x) => Math.abs(x.value) > 0.5);
  const once: Line[] = [
    ...c.plan.events.filter((e) => !sc.events[e.id] && eventIn(e, month) && !c.base.got.has(`${e.id}|${month}`)).map((e) => ({ label: e.name, value: (e.kind === "entrada" ? 1 : -1) * (sc.got?.[e.id] ?? e.amount) })),
    ...c.plan.events.filter((e) => sc.events[e.id]?.month === month).map((e) => ({ label: e.name, value: -Math.max(0, sc.events[e.id].amount - (c.base.used[e.id] || 0)) })),
    ...sc.extras.filter((x) => !steady(x)).map((x) => ({ label: x.name || "Sem nome", value: (x.kind === "entrada" ? 1 : -1) * partIn(x, month) })),
    { label: "Empréstimo", value: -(o.rows[i]?.debt || 0) },
  ].filter((x) => Math.abs(x.value) > 0.5);
  const left = sum(inn) - sum(out);
  // o que os itens não explicam (salário que caiu antes da virada, pagamentos já feitos) aparece, em vez de sumir
  const pot = o.rows[i]?.pot ?? 0;
  const before = i > 0 ? o.rows[i - 1].pot : c.base.start - c.base.early;
  const rest = pot - before - left - sum(once);
  if (Math.abs(rest) > 1) once.push({ label: "Outros ajustes", value: rest });
  return { in: inn, out, once, totalIn: sum(inn), totalOut: sum(out), left, before, pot, rest };
}
const nice = (x: string) => { const w = x.replace(/\b(S\.?A\.?|HOLDING|EDIFICIO|CIA|COMPANHIA|DE GAS DE SAO PAULO|UNIBANCO)\b\.?/gi, " ").replace(/\s+/g, " ").trim() || x; const t = w.split(" ").slice(0, 2).join(" "); return t === t.toUpperCase() && t.length > 4 ? t.charAt(0) + t.slice(1).toLowerCase() : t; };

/** Leva o cenário para o plano: contas fixas, metas por categoria e o resto. A economia total fica igual à do cenário. */
export function toSettings(data: FinanceData, s: Settings, sc: Scenario, base: PlanBase): Settings {
  const old = s.plan!;
  const next: Settings = { ...withBills(s, sc), plan: toPlan(old, sc) };
  const changed = base.cats.filter((c) => sc.cats?.[c.category] !== undefined && Math.abs(sc.cats[c.category] - c.value) >= 0.5);
  if (!changed.length) return next;
  // a meta mede tudo da categoria, inclusive parcelas já feitas: soma de volta essa parte
  const full = { ...catAverages(data) };
  const then = old.baseline?.routine?.catAvg;
  const budgets = { ...s.budgets };
  for (const c of changed) budgets[c.category] = Math.max(1, Math.round(sc.cats![c.category] + Math.max(0, (then?.[c.category] ?? full[c.category]?.avg ?? c.avg) - c.avg)));
  return applyGoalFit(data, { ...next, budgets }, {}, base.cut + sc.cut - (old.extraCut || 0) + catCut(base, sc), true);
}

/** O que muda no plano se este cenário virar o plano, em frases curtas. */
export function changes(plan: Plan, a: Scenario, b: Scenario, base: PlanBase, s: Settings): string[] {
  const out: string[] = [];
  for (const x of s.bills) { const v = b.bills?.[x.id]; if (v !== undefined && v !== x.amount) out.push(`${x.name}: de ${brl0(x.amount)} para ${brl0(v)} por mês`); }
  for (const x of base.cats) { const v = b.cats?.[x.category]; if (v !== undefined && Math.abs(v - x.value) >= 1) out.push(`${x.category}: de ${brl0(x.value)} para ${brl0(v)} por mês (vira meta)`); }
  const mes = (m: string) => monthLabel(m, true);
  if (b.income) out.push(`Salário ${b.income > 0 ? "aumenta" : "diminui"} ${brl0(Math.abs(b.income))} por mês a partir de ${mes(b.incomeFrom || addMonths(keyOf(new Date()), 1))}`);
  for (const x of plan.monthly || []) { const v = b.monthly?.[x.id]; if (v !== undefined && v !== x.amount) out.push(v ? `${x.name}: de ${brl0(x.amount)} para ${brl0(v)} por mês` : `${x.name} sai do plano`); }
  for (const e of plan.events) {
    const g = b.got?.[e.id]; if (g !== undefined && g !== e.amount) out.push(g ? `${e.name}: de ${brl0(e.amount)} para ${brl0(g)}` : `${e.name} sai do plano`);
    const x = b.events[e.id], y = a.events[e.id];
    if (x && y && (x.amount !== y.amount || x.month !== y.month)) out.push(`${e.name}: ${brl0(x.amount)} em ${mes(x.month)} (era ${brl0(y.amount)} em ${mes(y.month)})`);
  }
  if (b.rent !== a.rent || b.other !== a.other || (b.rent > 0 && b.from !== a.from)) out.push(b.rent + b.other > 0 ? `Casa nova: ${brl0(b.rent + b.other)} por mês a partir de ${mes(b.from)}` : "Sem aluguel no plano");
  if (b.cut !== a.cut) out.push(`Economia além das metas: de ${brl0(a.cut)} para ${brl0(b.cut)} por mês`);
  if (b.inst !== a.inst) out.push(`Compras parceladas novas: de ${brl0(a.inst)} para ${brl0(b.inst)} por mês`);
  for (const x of b.extras) if (x.amount) out.push(`${x.kind === "entrada" ? "Entra" : "Sai"} ${x.name || "sem nome"}: ${brl0(x.amount)} ${x.yearly ? `todo ano, em ${monthLabel(x.month)}` : x.parts === 0 ? `por mês, de ${mes(x.month)}${x.until ? ` a ${mes(x.until)}` : " em diante"}` : x.parts > 1 ? `em ${x.parts}x, a partir de ${mes(x.month)}` : `em ${mes(x.month)}`}`);
  return out;
}
