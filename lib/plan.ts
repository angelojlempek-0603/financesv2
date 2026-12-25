import type { FinanceData, Transaction } from "./types";
import type { Settings } from "./settings";
import { REFUND_CAT, brl, catPt, isIncome, isInternal, isSalary, isSpend, monthKey, monthLabel, spendByCategory } from "./analytics";
import { addMonths, cardForecast, cashForecast, cleanName, descKey, keyOf, newInstallments, installmentKey, type ForecastRow } from "./forecast";
import { staleBanks, staleText } from "./health";
import { HOUSE, catOfEvent, eventLeft, planEvents, type MyCat } from "./cats";
import { EMPTY_PLAN, carEvents, eventIn, activeIn, debtPayments, homeCosts, maybeLoanPayments, monthlyIn, payersOf, up, personOf, planSign, settled, payoffOf, vacationExtra, type Payoff, type Plan, type Routine, type Vacation, type PlanEvent } from "./debt";

export * from "./debt";

const last3 = () => [1, 2, 3].map((i) => addMonths(keyOf(new Date()), -i));

/** Entradas grandes vindas de uma pessoa, que podem ser empréstimo. */
export function loanCandidates(data: FinanceData, plan: Plan): Transaction[] {
  const since = addMonths(keyOf(new Date()), -11);
  const bank = new Set(data.accounts.filter((a) => a.type === "BANK").map((a) => a.id));
  return data.transactions
    .filter((t) => bank.has(t.accountId) && isIncome(t) && t.amount >= 5000 && !isSalary(t) && monthKey(t.date) >= since && !(plan.dismissed || []).includes(t.id))
    .filter((t) => !/S\.?A\.?$|LTDA|CAIXA|BANCO|RECEITA/.test(personOf(t)))
    .slice(0, 2);
}

/** Média das outras entradas (sem salário e sem valores fora do comum) nos últimos 3 meses. */
export function otherIncomeAvg(data: FinanceData) {
  const bank = new Set(data.accounts.filter((a) => a.type === "BANK").map((a) => a.id));
  const m = last3();
  const sum = data.transactions
    .filter((t) => bank.has(t.accountId) && isIncome(t) && !isSalary(t) && t.amount < 3000 && m.includes(monthKey(t.date)))
    .reduce((x, t) => x + t.amount, 0);
  return Math.round(sum / 3 / 10) * 10;
}

/** Quem já te mandou Pix, do mais recente para o mais antigo. */
export function pixPeople(data: FinanceData) {
  const bank = new Set(data.accounts.filter((a) => a.type === "BANK").map((a) => a.id));
  const out = new Map<string, string>();
  for (const t of [...data.transactions].sort((a, b) => b.date.localeCompare(a.date)))
    if (bank.has(t.accountId) && t.amount >= 5 && !isInternal(t) && !isSalary(t) && /transfer|reembolso/i.test(t.category) && !out.has(personOf(t))) out.set(personOf(t), t.description.split("|").pop() || t.description);
  return [...out.entries()].slice(0, 30).map(([who, name]) => ({ who, name }));
}

/** Quem costuma mandar dinheiro e ainda não está cadastrado: pelo menos 3 dos últimos 4 meses. */
export function steadyPayers(data: FinanceData, plan: Plan) {
  const bank = new Set(data.accounts.filter((a) => a.type === "BANK").map((a) => a.id));
  const cur = keyOf(new Date());
  const months = [0, 1, 2, 3].map((i) => addMonths(cur, -i));
  const known = payersOf(plan);
  const by = new Map<string, { name: string; m: Record<string, number>; days: number[] }>();
  for (const t of data.transactions) {
    if (!bank.has(t.accountId) || !isIncome(t) || isSalary(t) || t.amount < 20 || t.amount >= 3000 || !months.includes(monthKey(t.date))) continue;
    const who = personOf(t);
    if (known.has(who)) continue;
    const o = by.get(who) || { name: t.description.split("|").pop() || t.description, m: {}, days: [] };
    o.m[monthKey(t.date)] = (o.m[monthKey(t.date)] || 0) + t.amount;
    if (t.amount >= 100) o.days.push(Number(t.date.slice(8, 10)));
    by.set(who, o);
  }
  const mid = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor((l.length - 1) / 2)];
  return [...by.entries()]
    .filter(([, o]) => Object.keys(o.m).length >= 3)
    .map(([who, o]) => ({ who, name: o.name, amount: Math.round(mid(Object.values(o.m)) / 10) * 10, day: mid(o.days) || 5, months: Object.keys(o.m).length }))
    .sort((a, b) => b.amount - a.amount);
}

/** Média mensal de cada categoria nos últimos 3 meses; `inst` é a parte que são parcelas de compras já feitas. */
export function catAverages(data: FinanceData) {
  const benefit = new Set(data.accounts.filter((a) => a.type === "BENEFIT").map((a) => a.id));
  const months = new Set(last3());
  const out: Record<string, { avg: number; inst: number }> = {};
  for (const t of data.transactions) {
    if (!isSpend(t) || t.apart || benefit.has(t.accountId) || !months.has(monthKey(t.date))) continue;
    const o = (out[catPt(t.category)] ??= { avg: 0, inst: 0 });
    o.avg -= t.amount / 3;
    if ((t.totalInstallments || 0) > 1) o.inst -= t.amount / 3;
  }
  return out;
}
/** Quanto sobra a mais por mês se você cumprir os limites por categoria. Com o plano salvo, compara com a média daquele dia: gastar menos não faz a economia sumir. */
export function goalSavings(data: FinanceData, s: Settings) {
  const now = catAverages(data);
  const then = s.plan?.baseline?.routine?.catAvg;
  return Object.entries(s.budgets)
    .map(([category, limit]) => {
      const avg = (then ? then[category] : now[category]?.avg) ?? 0;
      return { category, limit, avg, save: Math.max(0, avg - limit) };
    })
    .sort((a, b) => b.save - a.save);
}

export interface GoalFit {
  need: number; // economia por mês que o plano pede
  have: number; // quanto as metas de hoje garantem
  gap: number; // o que ainda não está em nenhuma meta
  rows: { category: string; avg: number; now?: number; limit: number }[]; // proposta
  short: number; // o que nem a proposta alcança
}
/** Gastos que dá para mexer menos: comida em casa, saúde, transporte, bichos. */
const NEEDED = /^(Mercado|Farmácia|Saúde|Plano de saúde|Combustível|Transporte|Transporte público|Táxi e apps|Pedágio|Estacionamento|Pet|Educação)$/;
/** As metas cabem no plano? Se não, espalha o que falta: primeiro nas metas que você já tem, depois nas outras categorias que pesam. */
export function goalFit(data: FinanceData, s: Settings): GoalFit | null {
  const plan = s.plan;
  if (!plan) return null;
  const savings = goalSavings(data, s);
  const have = savings.reduce((x, g) => x + g.save, 0);
  const need = (plan.extraCut || 0) + (plan.meetGoals ? plan.baseline?.routine?.goalCut ?? have : 0);
  if (need < 1) return null;
  const then = plan.baseline?.routine?.catAvg;
  const all = catAverages(data);
  const items = Object.entries(all)
    .map(([category, x]) => ({ category, avg: then?.[category] ?? x.avg, inst: x.inst, now: s.budgets[category] as number | undefined }))
    .filter((x) => x.now !== undefined || (x.avg - x.inst >= 100 && !HOUSE.test(x.category) && !/^(Reembolsos|Pix e transferências|Sem categoria|Passagens aéreas|Hospedagem|Viagem)$/.test(x.category)))
    .map((x) => ({ ...x, limit: Math.min(x.avg, x.now ?? x.avg), weight: Math.max(0, x.avg - x.inst) * (NEEDED.test(x.category) ? 0.5 : 1) }));
  let left = need - have;
  /** corta na proporção do peso, sem passar de `max` da parte que você controla em cada categoria */
  const spread = (list: typeof items, max: number) => {
    for (let k = 0; k < 20 && left > 1; k++) {
      const room = list.map((x) => ({ x, room: x.limit - (x.avg - Math.max(0, x.avg - x.inst) * max) })).filter((r) => r.room > 1 && r.x.weight > 0);
      const w = room.reduce((a, r) => a + r.x.weight, 0);
      if (!w) return;
      const share = left / w;
      for (const r of room) { const c = Math.min(r.room, share * r.x.weight); r.x.limit -= c; left -= c; }
    }
  };
  spread(items.filter((x) => x.now !== undefined), 0.35);
  spread(items, 0.35);
  spread(items, 0.5);
  const rows = items
    .filter((x) => x.now !== undefined || x.avg - x.limit >= 5)
    .map((x) => ({ category: x.category, avg: x.avg, now: x.now, limit: x.now !== undefined && x.limit >= x.now - 1 ? x.now : Math.floor(x.limit / 10) * 10 }))
    .sort((a, b) => b.avg - a.avg);
  return { need, have, gap: Math.max(0, need - have), rows, short: Math.max(0, left) };
}
/** Troca as metas sem mudar o plano: o que elas passam a garantir sai do corte extra. */
export function applyGoalFit(data: FinanceData, s: Settings, limits: Record<string, number>, need: number, exact = false): Settings {
  const next = { ...s, budgets: { ...s.budgets, ...limits } };
  const have = goalSavings(data, next).reduce((x, g) => x + g.save, 0);
  const old = s.plan || EMPTY_PLAN;
  // `exact`: a economia total é a pedida, mesmo que as metas garantam mais (aí o corte extra fica negativo)
  const extra = Math.max(exact ? -Infinity : 0, Math.round((need - have) * 100) / 100);
  const plan: Plan = { ...old, meetGoals: true, extraCut: extra || undefined };
  const b = old.baseline;
  if (b?.routine) plan.baseline = { ...b, routine: { ...b.routine, goalCut: Math.round((need - extra) * 100) / 100 }, sign: b.sign === planSign(old) ? planSign(plan) : b.sign };
  return { ...next, plan };
}

/** 13º: depósitos de salário de novembro e dezembro menores que o salário normal. */
export function thirteenth(data: FinanceData) {
  const sal = data.transactions.filter((t) => isIncome(t) && isSalary(t) && t.amount > 500);
  if (sal.length < 4) return [];
  const sorted = sal.map((t) => t.amount).sort((a, b) => a - b);
  const typical = sorted[Math.floor(sorted.length / 2)];
  const year = new Date().getFullYear();
  return sal
    .filter((t) => t.date >= `${year - 1}-11` && /-(11|12)-/.test(t.date.slice(0, 8)) && t.amount < typical * 0.75)
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((t, i, l) => l.findIndex((x) => x.date.slice(5, 7) === t.date.slice(5, 7)) === i)
    .map((t) => ({ date: t.date.slice(0, 10), amount: t.amount, month: t.date.slice(5, 7) }));
}

/** Saque-aniversário do FGTS: crédito da Caixa que caiu no último ano. */
export function fgtsWithdraw(data: FinanceData) {
  const since = addMonths(keyOf(new Date()), -12);
  const t = data.transactions.filter((t) => isIncome(t) && t.amount >= 500 && /CAIXA ECON/i.test(t.description) && monthKey(t.date) >= since).sort((a, b) => b.date.localeCompare(a.date))[0];
  return t ? { date: t.date.slice(0, 10), amount: t.amount, month: t.date.slice(5, 7) } : null;
}

export interface PlanRow {
  month: string;
  income: number;
  out: number; // saídas da rotina, faturas e contas fixas
  repair: number; // parte das saídas que são parcelas pagas com o guardado
  saved: number; // economia por cumprir as metas
  events: number; // entradas − gastos planejados
  debt: number; // pago da dívida no mês
  pot: number; // contas + guardado no fim do mês
  debtLeft: number;
}

export interface PlanBase {
  start: number; // contas + guardado hoje
  early: number; // salário do mês que vem que já caiu (não conta como sobra deste mês)
  other: number;
  cut: number;
  inst: { value: number; n: number }; // compras parceladas novas contadas por mês
  used: Record<string, number>; // quanto de cada gasto planejado já saiu, pela categoria dele
  cats: { category: string; avg: number; value: number }[]; // dia a dia por categoria: a média e o que o plano conta, já com a meta
  got: Set<string>; // entradas do plano que já caíram: "id|mês"
  routine: Routine;
  months: { month: string; income: number; out: number; repair: number; saved: number; events: number; toDebt: number }[];
}

export const planKey = (p: { accountId: string; description: string; value: number; total: number }) => `${p.accountId}|${p.description}|${p.total}|${Math.round(p.value)}`;

const HORIZON = 42;

/** Previsão completa com as médias que o plano usa: as congeladas ao salvar e o limite de parcelas novas. */
function planSettings(data: FinanceData, s: Settings, months: number): Settings {
  const plan = s.plan || EMPTY_PLAN;
  const locked = plan.baseline?.routine;
  const usual = locked?.inst ?? newInstallments(data);
  return {
    ...s, forecastMode: "completa", includeCardEstimate: true, forecastMonths: months,
    instOverride: { value: plan.newInst ?? usual.value, n: usual.n > 1 ? usual.n : 4 },
    ...(locked ? { cardAvgOverride: { ...s.cardAvgOverride, ...locked.cards }, bankVarOverride: locked.bank, refundOverride: locked.back } : {}),
  };
}

/** Fluxo de cada mês sem contar a dívida: o que o app já sabe + a sua rotina média. */
export function planBase(data: FinanceData, s: Settings, meetGoals: boolean): PlanBase {
  const plan = s.plan || EMPTY_PLAN;
  const events = planEvents(s);
  const locked = plan.baseline?.routine;
  const full: Settings = { ...planSettings(data, s, HORIZON), plan: undefined };
  const payers = payersOf(plan);
  const fc = cashForecast(data, full, payers);
  // só conta o que você disse que é certo: Pix que entrou no passado não é promessa de que entra de novo
  const other = plan.otherIncome ?? 0;
  const monthly = plan.monthly || [];
  const steady = (kind: "entrada" | "gasto", m: string) => monthly.filter((x) => x.kind === kind).reduce((y, x) => y + monthlyIn(x, m, data), 0);
  const goals = goalSavings(data, s);
  const saveBy = new Map(goals.map((g) => [g.category, g.save]));
  const perCat = locked?.catDaily ?? dailyByCat(data, s);
  const goalCut = locked?.goalCut ?? goals.reduce((x, g) => x + g.save, 0);
  const cut = (meetGoals ? goalCut : 0) + (plan.extraCut || 0);
  const saved = new Set(plan.fromSavings);
  const repairBy: Record<string, number> = {};
  const cards = cardForecast(data, full, HORIZON + 1);
  // que parte da fatura de cada mês ainda é estimativa (só nela dá para economizar)
  const avg = cards.reduce((x, c) => x + c.avgVariable, 0);
  const openShare = (month: string) =>
    avg > 0 ? cards.reduce((x, c) => x + c.bills.filter((b) => keyOf(b.dueDate) === month).reduce((y, b) => y + b.estimated, 0), 0) / avg : 1;
  const started = Boolean(plan.baseline && (plan.baseline.startedAt || plan.baseline.savedAt).slice(0, 7) < keyOf(new Date()));
  for (const c of cards)
    for (const p of c.plans) if (saved.has(planKey(p))) for (const [k, v] of Object.entries(p.byDue)) repairBy[k] = (repairBy[k] || 0) + v;
  const bankIds = new Set(data.accounts.filter((a) => a.type === "BANK").map((a) => a.id));
  const invested = data.investments.reduce((x, i) => x + i.balance, 0);
  // as contas que você cadastrou entram sempre pelo valor de hoje; aqui só o que muda com a mudança
  const homeDelta = (m: string) => { const h = homeCosts(plan, m, s.bills); return h.rent + h.other - h.drop; };
  const cur0 = keyOf(new Date());
  // das outras entradas do mês, o que ainda deve chegar (depois do dia 20 vai deixando de contar)
  const now = new Date();
  const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const gotOther = data.transactions.filter((t) => isIncome(t) && !isSalary(t) && t.amount < 3000 && bankIds.has(t.accountId) && monthKey(t.date) === cur0 && !payers.has(personOf(t))).reduce((x, t) => x + t.amount, 0);
  const otherLeft = Math.max(0, other - gotOther) * Math.min(1, (dim - now.getDate()) / (dim - 20));
  const earlyIn = (m?: string) => data.transactions.filter((t) => isIncome(t) && t.incomeMonth && t.incomeMonth > cur0 && (!m || t.incomeMonth === m)).reduce((x, t) => x + t.amount, 0);
  return {
    start: fc.startBalance + invested,
    early: earlyIn(),
    other,
    cut,
    inst: full.instOverride!,
    used: Object.fromEntries(events.filter((e) => e.kind === "gasto").map((e) => [e.id, e.amount - eventLeft(e, data, s)])),
    cats: Object.entries(perCat).map(([category, avg]) => ({ category, avg, value: avg - (meetGoals ? Math.min(avg, saveBy.get(category) || 0) : 0) })).filter((x) => x.avg >= 1).sort((x, y) => y.avg - x.avg),
    got: new Set(fc.rows.slice(0, 2).flatMap((r) => events.filter((e) => e.kind === "entrada" && eventIn(e, r.month) && settled(e, r.month, data, s.incomeOverride, events)).map((e) => `${e.id}|${r.month}`))),
    routine: {
      inst: locked?.inst ?? newInstallments(data),
      cards: Object.fromEntries(cards.map((c) => [c.account.id, Math.round(c.avgVariable)])),
      bank: Math.round(fc.varAvg),
      fixed: locked?.fixed ?? Math.round(fc.rows[1].fixas),
      other,
      back: Math.round(fc.backAvg),
      goalCut: Math.round(goalCut),
      catDaily: Object.fromEntries(Object.entries(perCat).filter(([, x]) => x > 1).map(([c, x]) => [c, Math.round(x * 100) / 100])),
      catAvg: locked?.catAvg ?? Object.fromEntries(Object.entries(catAverages(data)).filter(([, x]) => x.avg > 1).map(([c, x]) => [c, Math.round(x.avg * 100) / 100])),
    },
    months: fc.rows.map((r, i) => {
      const ev = events.filter((e) => eventIn(e, r.month) && !(i <= 1 && settled(e, r.month, data, s.incomeOverride, events)));
      const direct = plan.debts.some((d) => d.mode !== "grandes");
      return {
        month: r.month,
        income: r.entradas + (i > 0 ? other : otherLeft) + steady("entrada", r.month) + earlyIn(r.month),
        out: (locked && i > 0 ? r.saidas - r.fixas + locked.fixed : r.saidas) + homeDelta(r.month) + steady("gasto", r.month),
        repair: repairBy[r.month] || 0,
        // compras deste mês só pesam na fatura seguinte: a economia aparece um mês depois de começar
        saved: i >= 2 ? cut : i === 1 && started ? cut * Math.min(1, openShare(r.month)) : 0,
        events: ev.reduce((x, e) => x + (e.kind === "entrada" ? (e.toDebt && direct ? 0 : e.amount) : -eventLeft(e, data, s)), 0),
        toDebt: ev.filter((e) => direct && e.kind === "entrada" && e.toDebt).reduce((x, e) => x + e.amount, 0),
      };
    }),
  };
}

/**
 * A Previsão "com o plano": os mesmos números do Plano, mês a mês, abertos item por item.
 * O saldo de cada mês é o do Plano; os itens explicam como se chega nele.
 */
export function planForecast(data: FinanceData, s: Settings, months: number) {
  const plan = s.plan || EMPTY_PLAN;
  const base = planBase(data, s, plan.meetGoals ?? false);
  const sim = simulate(base, plan.debts.map((d) => payoffOf(d, data, keyOf(new Date())))).rows;
  const fc = cashForecast(data, { ...planSettings(data, s, months), plan }, payersOf(plan));
  let saldo = base.start - base.early;
  const rows = fc.rows.map((r, i): ForecastRow => {
    const detail = [...r.detail];
    const early = data.transactions.filter((t) => i > 0 && isIncome(t) && t.incomeMonth === r.month);
    const [held, paid] = [early.filter((t) => t.vac === "held"), early.filter((t) => t.vac !== "held")].map((l) => l.reduce((x, t) => x + t.amount, 0));
    if (paid > 0) detail.push({ label: "Salário que já caiu", value: paid, kind: "entrada", sub: "recebido antes da virada do mês" });
    if (held > 0) detail.push({ label: "Guardado do adiantamento das férias", value: held, kind: "entrada", sub: "completa o salário, que vem menor" });
    if (base.months[i].saved > 0.5) detail.push({ label: "Economia do plano", value: -base.months[i].saved, kind: "variavel", sub: "metas cumpridas e corte extra" });
    const flow = (l: ForecastRow["detail"]) => l.reduce((x, d) => x + (d.kind === "entrada" ? d.value : d.kind === "paga" ? 0 : -d.value), 0);
    const rest = sim[i].pot - saldo - flow(detail);
    if (Math.abs(rest) > 1) detail.push(rest > 0 ? { label: "Outras entradas do plano", value: rest, kind: "entrada" } : { label: "Outros ajustes do plano", value: -rest, kind: "variavel" });
    const sum = (k: string) => detail.filter((d) => d.kind === k).reduce((x, d) => x + d.value, 0);
    const [entradas, fixas, cartoes, manuais, variaveis] = ["entrada", "fixa", "cartao", "manual", "variavel"].map(sum);
    saldo = sim[i].pot;
    return { month: r.month, entradas, fixas, cartoes, manuais, variaveis, saidas: fixas + cartoes + manuais + variaveis, resultado: entradas - fixas - cartoes - manuais - variaveis, saldoFinal: saldo, detail };
  });
  return { ...fc, rows };
}

export function simulate(base: PlanBase, debts: Payoff[]) {
  let pot = base.start - base.early;
  const lefts = debts.map((d) => d.left);
  const rows: PlanRow[] = [];
  for (const m of base.months) {
    let pay = 0;
    let extra = m.toDebt;
    debts.forEach((d, i) => {
      const p = Math.min(lefts[i], (d.takesExtra ? extra : 0) + d.pay(m.month));
      if (d.takesExtra) extra = Math.max(0, extra - p);
      lefts[i] -= p;
      pay += p;
    });
    const debt = lefts.reduce((x, v) => x + v, 0);
    pot += m.income - m.out + m.saved + m.events + m.toDebt - pay;
    rows.push({ month: m.month, income: m.income + m.toDebt, out: m.out, repair: m.repair, saved: m.saved, events: m.events, debt: pay, pot, debtLeft: debt < 0.01 ? 0 : debt });
  }
  const done = rows.find((r) => r.debtLeft < 0.01)?.month;
  const until = done ? rows.filter((r) => r.month <= done) : rows;
  const low = until.reduce((a, b) => (b.pot < a.pot ? b : a));
  return { rows, done, low };
}

/**
 * Menor prazo que cabe: valor fixo por mês (múltiplo de R$ 50) sem o dinheiro guardado cair abaixo da reserva.
 * Se ele já fica abaixo da reserva sem pagar nada, a condição é não piorar esse ponto mais baixo;
 * se chega a zero sem pagar nada, não existe parcela que caiba.
 */
export function suggest(base: PlanBase, left: number, reserveMin: number) {
  if (left <= 0) return null;
  const floor = Math.min(reserveMin, simulate({ ...base, months: base.months.slice(0, 13) }, []).rows.reduce((x, r) => Math.min(x, r.pot), Infinity));
  if (floor < 0) return null;
  let best: { monthly: number; start: string; done: string; low: number } | null = null;
  for (let i = 1; i <= 12; i++) {
    const start = base.months[i].month;
    for (let v = 50; v <= Math.max(50, Math.min(left, 3000)); v += 50) {
      const r = simulate(base, [{ left, takesExtra: true, pay: (m) => (m >= start ? v : 0) }]);
      if (!r.done) continue;
      if (r.low.pot < floor - 0.01) continue;
      // termina antes; no empate, prefere a parcela menor
      if (!best || r.done < best.done || (r.done === best.done && v < best.monthly)) best = { monthly: v, start, done: r.done, low: r.low.pot };
    }
  }
  return best;
}

/**
 * Sugere poucas parcelas grandes: em cada mês, o máximo que pode sair sem que o dinheiro fique abaixo
 * da reserva nos 12 meses seguintes. Nada antes do mês mais apertado (uma mudança, uma viagem): primeiro
 * passa o aperto, depois paga. Entre as opções, quita o mais cedo possível e adianta o que der.
 */
export function suggestLumps(base: PlanBase, left: number, reserveMin: number, n: number) {
  if (left <= 0) return null;
  const pots = simulate(base, []).rows;
  const cap = pots.map((r, i) => Math.floor(Math.max(0, Math.min(...pots.slice(i, i + 13).map((x) => x.pot)) - reserveMin) / 100) * 100);
  const last = base.months.length - 13; // só até onde dá para olhar um ano à frente
  const T = cap.findIndex((c, i) => i >= 1 && i <= last && c >= left);
  const end = T > 0 ? T : -1;
  if (end < 0) return null;
  const tight = pots.slice(0, end).reduce((a, r, i) => (r.pot < pots[a].pot ? i : a), 0);
  if (pots.slice(0, end + 1).some((r) => r.pot < 0)) return null; // o dinheiro acaba antes de dar para pagar
  const MIN = 1000;
  let best: { month: string; amount: number }[] = [{ month: pots[end].month, amount: left }];
  let score = 0;
  const pick = (chosen: number[], from: number) => {
    if (chosen.length) {
      let used = 0;
      const lumps: { month: string; amount: number }[] = [];
      let sc = 0;
      for (const i of chosen) {
        const amount = Math.min(cap[i], left - MIN) - used;
        if (amount < MIN) return;
        used += amount;
        sc += amount * (end - i);
        lumps.push({ month: pots[i].month, amount });
      }
      if (left - used >= MIN && sc > score) { score = sc; best = [...lumps, { month: pots[end].month, amount: Math.round((left - used) * 100) / 100 }]; }
    }
    if (chosen.length < n - 1) for (let i = from; i < end; i++) if (cap[i] >= MIN) pick([...chosen, i], i + 1);
  };
  pick([], Math.max(1, tight + 1));
  return { lumps: best, done: pots[end].month };
}

// ---------- acompanhamento ----------
const INVEST_MOVE = /\bRDB\b|APLICA|RESGATE|CAIXINHA|COFRINHO|INVEST FACIL|TESOURO/i;
/** Quanto havia em contas + guardado no fim de cada mês, refazendo as contas para trás a partir de hoje. */
export function potAt(data: FinanceData, month: string) {
  const bank = new Set(data.accounts.filter((a) => a.type === "BANK").map((a) => a.id));
  const now = data.accounts.filter((a) => a.type === "BANK").reduce((x, a) => x + a.balance, 0) + data.investments.reduce((x, i) => x + i.balance, 0);
  const n = new Date();
  const today = `${keyOf(n)}-${String(n.getDate()).padStart(2, "0")}`;
  // aplicar e resgatar só muda o dinheiro de lugar
  const after = data.transactions.filter(
    (t) => bank.has(t.accountId) && monthKey(t.date) > month && t.date.slice(0, 10) <= today && !INVEST_MOVE.test(t.description) && !/^(investments|fixed income|automatic investment)$/i.test(t.category),
  );
  // salário do mês seguinte que caiu antes da virada não é sobra deste mês
  const early = data.transactions
    .filter((t) => bank.has(t.accountId) && monthKey(t.date) <= month && t.incomeMonth && t.incomeMonth > month && isIncome(t))
    .reduce((x, t) => x + t.amount, 0);
  return now - after.reduce((x, t) => x + t.amount, 0) - early;
}

/** O extrato ainda alcança o mês inteiro? Fora disso não dá para refazer a conta para trás. */
export function inReach(data: FinanceData, month: string) {
  const bank = new Set(data.accounts.filter((a) => a.type === "BANK").map((a) => a.id));
  const first = data.transactions.reduce((x, t) => (bank.has(t.accountId) && t.date < x ? t.date : x), "9999").slice(0, 7);
  return month >= first;
}
/** Contas + guardado no fim do mês: pelo extrato ou, se já saiu dele, pelo que o app guardou quando o mês fechou. */
export const closedPot = (data: FinanceData, s: Settings, month: string) =>
  inReach(data, month) ? potAt(data, month) : s.plan?.baseline?.rows.find((r) => r.month === month)?.real ?? potAt(data, month);

/** Guarda os pagamentos do empréstimo e o fechamento dos meses, porque o extrato só vai até 12 meses atrás. Devolve o mesmo objeto se nada mudou. */
export function keepRecords(data: FinanceData, s: Settings): Settings {
  const plan = s.plan;
  if (!plan || data.demo) return s;
  let changed = false;
  const debts = plan.debts.map((d) => {
    const now = data.transactions.filter((t) => t.loan === d.id && t.amount < 0).map((t) => ({ id: t.id, date: t.date.slice(0, 10), amount: Math.round(-t.amount * 100) / 100 }));
    const old = debtPayments(d, data).filter((p) => p.kept).map((p) => ({ id: p.kept!, date: p.date, amount: p.amount }));
    const kept = [...now, ...old].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    if (JSON.stringify(kept) === JSON.stringify(d.kept || [])) return d;
    changed = true;
    return { ...d, kept };
  });
  let baseline = plan.baseline;
  if (baseline && !staleBanks(data).length) {
    const cur = keyOf(new Date());
    const rows = baseline.rows.map((r) => {
      if (r.month >= cur || !inReach(data, r.month)) return r;
      const real = Math.round(potAt(data, r.month));
      if (r.real !== undefined && Math.abs(r.real - real) < 1) return r;
      changed = true;
      return { ...r, real };
    });
    baseline = { ...baseline, rows };
  }
  return changed ? { ...s, plan: { ...plan, debts, baseline } } : s;
}

/** Quanto falta pagar das dívidas no fim do mês. */
export const debtAt = (data: FinanceData, plan: Plan, month: string) =>
  plan.debts.reduce((x, d) => x + Math.max(0, d.total - debtPayments(d, data).filter((p) => p.date.slice(0, 7) <= month).reduce((y, p) => y + p.amount, 0)), 0);

/** Diferença normal do vai e vem do mês: até aqui, está dentro do plano. */
export const SLACK = 250;
export interface TrackRow { month: string; planned: number; real?: number; projected?: number }
export interface Track {
  rows: TrackRow[];
  /** mês usado para dizer se está dentro: o próximo, que já inclui as compras da fatura aberta */
  ref: string;
  diff: number; // projetado − planejado no mês de referência
  /** "parado": um banco deixou de mandar dados, então não dá para comparar */
  status: "ok" | "atencao" | "fora" | "parado";
  newInstallments: number; // parcelado depois de salvar o plano
  changed: boolean; // você mudou o plano depois de salvar
}
export function track(data: FinanceData, plan: Plan, live: PlanRow[]): Track | null {
  const b = plan.baseline;
  if (!b?.rows.length) return null;
  const cur = keyOf(new Date());
  const liveBy = new Map(live.map((r) => [r.month, r.pot]));
  const debtBy = new Map(live.map((r) => [r.month, r.debtLeft]));
  // pagou parcela antes ou depois do combinado: o guardado esperado muda junto com a dívida, e isso não é sair do plano
  const owed = (m: string) => (m >= cur ? debtBy.get(m) : debtAt(data, plan, m));
  const rows = b.rows.map((r) => ({
    month: r.month, planned: r.pot + ((owed(r.month) ?? r.debtLeft) - r.debtLeft),
    real: r.month < cur ? (inReach(data, r.month) ? potAt(data, r.month) : r.real) : undefined,
    projected: r.month >= cur ? liveBy.get(r.month) : undefined,
  }));
  const next = addMonths(cur, 1);
  const refRow = rows.find((r) => r.month === next) || rows.find((r) => r.month === cur) || rows[rows.length - 1];
  const diff = (refRow.projected ?? refRow.real ?? refRow.planned) - refRow.planned;
  const credit = new Set(data.accounts.filter((a) => a.type === "CREDIT").map((a) => a.id));
  const seen = new Set<string>();
  let newInstallments = 0;
  for (const t of data.transactions) {
    if (!credit.has(t.accountId) || t.amount >= 0 || !t.totalInstallments || t.totalInstallments < 2 || !t.purchaseDate || t.purchaseDate <= b.savedAt) continue;
    const k = `${t.accountId}|${t.purchaseDate}|${t.totalInstallments}|${t.description.slice(0, 8)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    newInstallments += -t.amount * t.totalInstallments;
  }
  return { rows, ref: refRow.month, diff, status: staleBanks(data).length ? "parado" : diff >= -SLACK ? "ok" : diff >= -600 ? "atencao" : "fora", newInstallments, changed: Boolean(b.sign && b.sign !== planSign(plan)) };
}

/** Valor cheio das compras parceladas feitas no mês (o que é reembolsável não conta). */
export function installmentsIn(data: FinanceData, month: string) {
  const credit = new Set(data.accounts.filter((a) => a.type === "CREDIT").map((a) => a.id));
  const seen = new Set<string>();
  let sum = 0;
  for (const t of data.transactions) {
    if (!credit.has(t.accountId) || t.amount >= 0 || t.reimb || t.apart || (t.totalInstallments || 0) < 2) continue;
    const m = t.purchaseDate ? t.purchaseDate.slice(0, 7) : addMonths(t.date.slice(0, 7), 1 - (t.installmentNumber || 1));
    const k = installmentKey(t);
    if (m !== month || seen.has(k)) continue;
    seen.add(k);
    sum += -t.amount * t.totalInstallments!;
  }
  return Math.round(sum * 100) / 100;
}

/** As últimas férias pelo extrato: um mês com bem mais salário e o seguinte com bem menos. */
export function lastVacation(data: FinanceData) {
  const by: Record<string, number> = {};
  for (const t of data.transactions) if (isIncome(t) && isSalary(t)) { const m = t.incomeMonth || monthKey(t.date); by[m] = (by[m] || 0) + t.amount; }
  const months = Object.keys(by).sort();
  const mid = Object.values(by).sort((a, b) => a - b)[Math.floor(months.length / 2)] || 0;
  for (const m of months.slice(1).reverse()) {
    const next = by[addMonths(m, 1)];
    if (/-(11|12)$/.test(m) || !next || m >= keyOf(new Date())) continue; // 13º não é férias
    if (by[m] >= mid * 1.25 && next <= mid * 0.8) {
      const pay = Math.round(by[m] - mid);
      return { month: m, pay, less: Math.round(mid - next), days: Math.min(30, Math.max(5, Math.round((pay / ((mid * 4) / 3)) * 30))) };
    }
  }
  return null;
}
/** O adiantamento, na proporção das suas últimas férias ou pela regra geral (salário dos dias + 1/3), e quanto dele é dinheiro a mais. */
export function vacationValues(v: Vacation, salary: number, last: ReturnType<typeof lastVacation>) {
  const day = salary / 30;
  const pay = Math.round(v.pay ?? (last ? (last.pay / last.days) * v.days : day * v.days * (4 / 3)) + day * (v.sell || 0) * (4 / 3));
  return { pay, extra: vacationExtra(v, pay) };
}
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
/** As férias podem ser divididas em até três períodos. Só o terço (e os dias vendidos) entra no plano como dinheiro a mais. */
export function vacationEvents(list: Vacation[], salary: number, last: ReturnType<typeof lastVacation>): PlanEvent[] {
  return list.filter((v) => v.month && v.days > 0).map((v, i): PlanEvent => ({
    id: `vac-pay${i ? `-${i + 1}` : ""}`,
    name: `${v.sell ? "1/3 e dias vendidos" : "1/3"} das férias de ${MONTHS[Number(v.month.slice(5)) - 1]}, ${v.days} dias`,
    amount: vacationValues(v, salary, last).extra, month: v.month, kind: "entrada",
  }));
}

/** Maior aluguel que cabe sem o dinheiro ficar abaixo da reserva no ano seguinte à mudança. */
export function maxRent(data: FinanceData, s: Settings, withDebt: boolean) {
  const plan = s.plan || EMPTY_PLAN;
  const from = plan.home?.from;
  if (!from) return null;
  const free = planBase(data, { ...s, plan: { ...plan, home: { ...plan.home, rent: 0.01 } } }, plan.meetGoals ?? false);
  const rows = simulate(free, withDebt ? plan.debts.map((d) => payoffOf(d, data, keyOf(new Date()))) : []).rows;
  const i0 = rows.findIndex((r) => r.month === from);
  if (i0 < 0) return null;
  const reserve = plan.reserveMin ?? 1000;
  const cap = Math.min(...rows.slice(i0, i0 + 12).map((r, k) => (r.pot - reserve) / (k + 1)));
  return Math.max(0, Math.floor(cap / 50) * 50);
}

export interface Tip { level: "bad" | "warn" | "good" | "info"; title: string; text: string }
/** O que fazer agora, a partir do plano, do que já aconteceu no mês e do que vem pela frente. */
export function planTips(data: FinanceData, s: Settings, live: PlanRow[], tr: Track | null, payoffs: Payoff[]): Tip[] {
  const plan = s.plan || EMPTY_PLAN;
  const cur = keyOf(new Date());
  const out: Tip[] = [];
  const debtOpen = payoffs.reduce((x, p) => x + p.left, 0) > 0;
  // o aperto de verdade, sem contar as parcelas do empréstimo que você mesmo escolheu
  let repaid = 0;
  const year = live.slice(0, 13).map((r) => ({ ...r, pot: r.pot + (repaid += r.debt) }));
  const worst = live.slice(0, 13).find((r) => r.pot < 0);
  const low = year.reduce((a, b) => (b.pot < a.pot ? b : a));
  const lowIdx = year.indexOf(low);
  const nextPay = live.find((r) => r.debt > 0);
  const reserve = plan.reserveMin ?? 1000;
  const need = Math.ceil(Math.max(0, reserve - low.pot) / Math.max(1, lowIdx - 1) / 10) * 10;

  const stopped = staleBanks(data);
  if (stopped.length) out.push({ level: "bad", title: staleText(stopped), text: "Sem os gastos de lá, o plano parece melhor do que está. A comparação volta quando o banco atualizar." });
  if (tr && !stopped.length && tr.diff < -SLACK) {
    const n = Math.max(1, lowIdx - 1);
    out.push({
      level: tr.status === "fora" ? "bad" : "warn",
      title: `Para voltar ao plano, gaste ${brl(Math.ceil(-tr.diff / n / 10) * 10)} a menos por mês`,
      text: `Até ${monthLabel(year[Math.min(year.length - 1, n)].month, true)}.${nextPay ? ` Se não der, diminua ${brl(-tr.diff)} da parcela de ${monthLabel(nextPay.month, true)}.` : ""}`,
    });
  }
  const parcel = installmentsIn(data, cur);
  const lim = plan.newInst ?? plan.baseline?.routine?.inst?.value ?? 0;
  const begun = plan.baseline && (plan.baseline.startedAt || plan.baseline.savedAt).slice(0, 7) < cur; // o limite vale a partir do mês seguinte ao plano
  if (tr && begun && parcel > 0)
    out.push(parcel > lim * 1.05
      ? { level: "warn", title: `${brl(parcel)} em compras parceladas este mês`, text: `O plano conta com até ${brl(lim)} por mês. O que passou disso ocupa as próximas faturas.` }
      : { level: "good", title: `Parcelas novas dentro do limite: ${brl(parcel)} de ${brl(lim)}`, text: "" });

  if (worst) out.push({ level: "bad", title: `O dinheiro acaba em ${monthLabel(worst.month, true)}`, text: low.pot < 0 ? `Antes mesmo de pagar o empréstimo. Cortar mais ${brl(need)} por mês resolve; adiar um gasto grande também.` : "Diminua ou adie uma parcela do empréstimo." });
  else if (low.pot < reserve && lowIdx > 2)
    out.push({ level: "warn", title: `${monthLabel(low.month, true)} é o mês mais apertado: sobram ${brl(low.pot)}`, text: `Cortar mais ${brl(need)} por mês a partir de agora leva essa sobra para ${brl(reserve)}.` });
  else if (lowIdx > 1) out.push({ level: "info", title: `${monthLabel(low.month, true)} é o mês mais apertado`, text: `O plano chega lá com ${brl(low.pot)} guardados. Evite antecipar gastos grandes antes disso.` });

  if (debtOpen) {
    if (nextPay?.month === cur) out.push({ level: "warn", title: `Pague ${brl(nextPay.debt)} do empréstimo este mês`, text: `Depois do Pix, abra o gasto no Extrato e escolha a categoria "Pagamento de empréstimo". Só assim ele abate do que falta.` });
    else if (nextPay) out.push({ level: "info", title: `Próxima parcela do empréstimo: ${brl(nextPay.debt)} em ${monthLabel(nextPay.month, true)}`, text: "Até lá, deixe esse dinheiro guardado." });
    else out.push({ level: "warn", title: "O empréstimo está sem data para pagar", text: "Escolha as parcelas no cartão do empréstimo, logo abaixo." });
  }

  const ask = maybeLoanPayments(plan.debts, data).filter((t) => !(plan.dismissed || []).includes(t.id));
  if (debtOpen && ask.length) out.push({ level: "warn", title: `O Pix de ${brl(-ask[0].amount)} foi pagamento do empréstimo?`, text: "Responda no cartão do empréstimo, logo abaixo. Até lá, ele conta como gasto comum." });
  // entrada esperada que pode ter vindo num Pix de quem costuma mandar reembolso
  for (const e of plan.events) if (e.kind === "entrada" && !e.done && eventIn(e, cur) && !settled(e, cur, data, s.incomeOverride, plan.events)) {
    const pix = data.transactions.find((t) => t.refund && t.category === REFUND_CAT && !t.settles && monthKey(t.date) === cur && Math.abs((t.whole ?? t.amount) - e.amount) <= e.amount * 0.1);
    if (pix) out.push({ level: "warn", title: `O Pix de ${brl(pix.whole ?? pix.amount)} era "${e.name}"?`, text: "Ele entrou como reembolso, e o plano continua esperando essa entrada. Se era ela, abra o Pix no Extrato e marque \"É renda minha\"." });
  }

  // metas do mês
  const fit = goalFit(data, s);
  if (fit && fit.gap >= 50) out.push({ level: "warn", title: `Suas metas não cobrem o plano: faltam ${brl(fit.gap)} por mês`, text: `O plano pede uma economia de ${brl(fit.need)}, e as metas garantem ${brl(fit.have)}. Em Metas, toque em "Ajustar metas ao plano".` });
  const spent = Object.fromEntries(spendByCategory(data, new Set([cur]), true).map((c) => [c.category, c.total]));
  const over = Object.entries(s.budgets).filter(([c, l]) => (spent[c] || 0) > l).sort((a, b) => (spent[b[0]] - b[1]) - (spent[a[0]] - a[1]));
  const under = Object.entries(s.budgets).filter(([c, l]) => (spent[c] || 0) <= l);
  if (over.length) out.push({ level: "warn", title: `${over.map(([c]) => c).join(", ").replace(/, ([^,]*)$/, " e $1")} já ${over.length > 1 ? "passaram" : "passou"} da meta`, text: `${over.map(([c, l]) => `${c}: ${brl(spent[c] - l)} a mais`).join(" · ")}. O plano conta com esses limites.` });
  if (under.length) out.push({ level: "good", title: "Quanto ainda cabe este mês", text: under.map(([c, l]) => `${c} ${brl(l - (spent[c] || 0))}`).join(" · ") });

  // o que vem pela frente
  for (const e of plan.events) if (e.month === cur && !e.done && !e.id.startsWith("vac-") && !catOfEvent(e, s) && !settled(e, cur, data, s.incomeOverride, plan.events)) out.push({ level: "info", title: `${e.name} já aconteceu?`, text: `Em "Fora da rotina", marque como feito para não contar ${brl(e.amount)} duas vezes.` });
  const big = plan.events.filter((e) => e.kind === "gasto" && !e.done && e.month > cur && e.amount >= 1000).sort((a, b) => a.month.localeCompare(b.month))[0];
  if (big) {
    const before = live.find((r) => r.month === addMonths(big.month, -1));
    if (before) out.push({ level: before.pot >= big.amount ? "good" : "bad", title: `${big.name}: ${brl(big.amount)} em ${monthLabel(big.month, true)}`, text: `O plano chega ao fim de ${monthLabel(before.month, true)} com ${brl(before.pot)}${before.pot >= big.amount ? ", o bastante para isso." : ". Ainda não cobre."}` });
  }
  const m = Number(cur.slice(5));
  if (data.transactions.some((t) => t.category === "Financiamento")) {
    const noIpva = (m >= 11 || m <= 5) && !plan.events.some((e) => /ipva/i.test(e.name));
    const noLic = !plan.events.some((e) => /licenc/i.test(e.name));
    if (noIpva || noLic) out.push({ level: noIpva ? "warn" : "info", title: `Falta o valor do ${[noIpva && "IPVA", noLic && "licenciamento"].filter(Boolean).join(" e do ")}`, text: "Preencha em Previsão, no cartão \"Carro\". Até lá, o plano não conta com esse gasto." });
  }
  for (const x of plan.monthly || []) if (x.kind === "entrada" && x.who && new Date().getDate() > (x.day ?? 5) + 5 && activeIn(x, cur)) {
    const got = data.transactions.filter((t) => isIncome(t) && monthKey(t.date) === cur && personOf(t) === up(x.who!)).reduce((y, t) => y + t.amount, 0);
    if (got < x.amount * 0.5) out.push({ level: "warn", title: `${x.name}: ainda não caiu este mês`, text: `O plano conta com ${brl(x.amount)} por mês.` });
  }
  const uncounted = steadyPayers(data, plan).reduce((x, p) => x + p.amount, 0);
  if (uncounted >= 300 && plan.otherIncome === undefined) out.push({ level: "info", title: `Uns ${brl(uncounted)} por mês não entram na conta`, text: "São Pix que caem com frequência, mas que você não marcou como certos. Se forem, cadastre em Previsão, em \"Todo mês\"." });
  if (!plan.home?.rent && plan.events.some((e) => /mudan[cç]a|apartamento|casa nova/i.test(e.name) && !e.done))
    out.push({ level: "warn", title: "Falta o valor do aluguel", text: "Depois da mudança ele pesa todo mês. Em Cenários, teste valores e veja quanto cabe." });
  if (tr && !stopped.length && tr.diff > 500) out.push({ level: "good", title: `Você está ${brl(tr.diff)} acima do plano`, text: debtOpen ? "Guarde: isso pode aumentar a próxima parcela do empréstimo." : "Bom trabalho." });
  const order = { bad: 0, warn: 1, info: 2, good: 3 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

/** Gasto do dia a dia: sem contas fixas, parcelas, vale, imposto nem viagem. É o que o limite do mês mede. */
export function isDaily(data: FinanceData, s: Settings) {
  const type = new Map(data.accounts.map((a) => [a.id, a.type]));
  const fixed = new Set(s.bills.map((b) => b.matchKey).filter(Boolean));
  const names = new Set(s.bills.map((b) => descKey(b.name)));
  return (t: FinanceData["transactions"][number]) => {
    if (!isSpend(t) || t.apart || type.get(t.accountId) === "BENEFIT" || (t.totalInstallments || 0) > 1 || t.amount <= -3000) return false;
    if (/^(Financiamento|Cartão não conectado|Taxes)$/.test(t.category)) return false;
    const k = descKey(t.merchant || t.description);
    return !fixed.has(k) && !names.has(k) && ![...names].some((n) => n && n.split(" ")[0].length >= 4 && k.startsWith(n.split(" ")[0]));
  };
}
/** Média mensal do dia a dia por categoria, dos últimos 3 meses. */
export function dailyByCat(data: FinanceData, s: Settings) {
  const ok = isDaily(data, s);
  const months = new Set(last3());
  const out: Record<string, number> = {};
  for (const t of data.transactions) if (!t.refund && months.has(monthKey(t.date)) && ok(t)) { const c = catPt(t.category); out[c] = (out[c] || 0) - t.amount / 3; }
  return out;
}

export interface MonthBudget { limit: number; spent: number; left: number; perDay: number; days: number; extra: number; avg: number; starts: boolean }
/**
 * Quanto dá para gastar no mês sem sair do plano: a sua média de gastos do dia a dia menos o corte combinado.
 * Fora da conta: contas fixas, parcelas, faturas de fora, impostos do carro e o vale, que não saem desse dinheiro.
 */
export function monthBudget(data: FinanceData, s: Settings): MonthBudget | null {
  const plan = s.plan;
  if (!plan?.baseline) return null;
  const cur = keyOf(new Date());
  const daily = isDaily(data, s);
  const sum = (m: string) => data.transactions.filter((t) => monthKey(t.date) === m && daily(t)).reduce((x, t) => x - t.amount, 0);
  const avg = plan.baseline.daily ?? last3().reduce((x, m) => x + sum(m), 0) / 3;
  const cut = (plan.meetGoals ? plan.baseline.routine?.goalCut ?? 0 : 0) + (plan.extraCut || 0);
  const starts = (plan.baseline.startedAt || plan.baseline.savedAt).slice(0, 7) === cur;
  const month = starts ? addMonths(cur, 1) : cur;
  // viagem e outros gastos planejados do mês têm dinheiro separado
  const extra = plan.events.filter((e) => e.kind === "gasto" && e.month === month && !/^(car-|vac-less)/.test(e.id) && !catOfEvent(e, s) && e.amount < 3000).reduce((x, e) => x + e.amount, 0);
  // o que passou a sair todo mês depois de salvar o plano também tem dinheiro separado
  const added = (plan.monthly || []).filter((x) => x.kind === "gasto" && !x.inst && !/^(inc|sal)-/.test(x.id) && x.from && x.from > (plan.baseline!.startedAt || plan.baseline!.savedAt).slice(0, 7) && activeIn(x, month)).reduce((x, m) => x + m.amount, 0);
  const limit = Math.max(0, avg - cut) + extra + added;
  const spent = starts ? 0 : sum(cur);
  const n = new Date();
  const total = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();
  const days = starts ? total : total - n.getDate() + 1;
  const left = limit - spent;
  return { limit, spent, left, perDay: Math.max(0, left) / days, days, extra, avg, starts };
}

/**
 * O plano com as médias de hoje, para salvar. Ao salvar de novo, a sua média já caiu com a economia feita:
 * cortar outra vez o mesmo valor apertaria em dobro. A economia é refeita para o limite do mês continuar o mesmo.
 */
export function freshPlan(data: FinanceData, s: Settings, plan: Plan): { plan: Plan; base: PlanBase } {
  const old = plan.baseline;
  const meet = plan.meetGoals ?? false;
  const clean = old ? { savedAt: old.savedAt, startedAt: old.startedAt, rows: [] } : undefined;
  const next = { ...plan, baseline: clean };
  const base = planBase(data, { ...s, plan: next }, meet);
  if (!old?.daily || old.savedAt.slice(0, 7) === keyOf(new Date())) return { plan: next, base };
  const target = old.daily - (meet ? old.routine?.goalCut ?? 0 : 0) - (plan.extraCut || 0);
  const daily = monthBudget(data, { ...s, plan: { ...next, baseline: clean } })?.avg ?? old.daily;
  const cut = Math.max(0, daily - target);
  const goalCut = meet ? Math.round(Math.min(base.routine.goalCut, cut)) : base.routine.goalCut;
  const extra = Math.round((cut - (meet ? goalCut : 0)) / 10) * 10;
  const same = { ...next, extraCut: extra || undefined };
  return { plan: same, base: planBase(data, { ...s, plan: { ...same, baseline: { ...clean!, routine: { ...base.routine, goalCut } } } }, meet) };
}

/** "CONDOMINIO EDIFICIO" → "Condominio Edificio" (nomes que já vêm bem escritos ficam como estão) */
const niceName = (n: string) => (n === n.toUpperCase() && n.length > 5 ? n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : n);
export interface Due { date: string; label: string; value: number; sub?: string }
/** O que vence nos próximos dias, em ordem de data. */
export function nextDues(data: FinanceData, s: Settings, days = 45): Due[] {
  const n = new Date();
  const iso = (d: Date) => `${keyOf(d)}-${String(d.getDate()).padStart(2, "0")}`;
  const until = new Date(n.getFullYear(), n.getMonth(), n.getDate() + days);
  return cashForecast(data, { ...s, forecastMonths: 3 }).rows
    .flatMap((r) => r.detail)
    .filter((d) => d.date && ["manual", "fixa", "cartao"].includes(d.kind) && d.date >= iso(n) && d.date <= iso(until))
    .map((d) => ({ date: d.date!, label: niceName(cleanName(d.label)), value: d.value, sub: d.sub }))
    .sort((a, b) => a.date.localeCompare(b.date) || b.value - a.value);
}

export interface BillPatch { name: string; amount?: number; until?: string; kind?: "financiamento" }
/** Lê um plano colado em texto (JSON), aproveitando só os campos conhecidos. */
export function parsePlan(text: string): { plan: Partial<Plan>; /** economia total por mês: o que as suas metas não cobrem vira corte extra */ saveTotal?: number; loanTx?: string; cats: Omit<MyCat, "id">[]; /** ajustes nas contas a pagar que você já cadastrou */ bills: BillPatch[] } | null {
  try {
    const j = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    const month = (v: unknown) => (typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : null);
    const num = (v: unknown) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : undefined);
    const events = (Array.isArray(j.events) ? j.events : [])
      .filter((e: any) => month(e?.month) && num(e?.amount) !== undefined && e?.name)
      .map((e: any, i: number) => ({ id: `p${Date.now()}${i}`, name: String(e.name).slice(0, 60), amount: e.amount, month: e.month, kind: e.kind === "entrada" ? "entrada" as const : "gasto" as const, yearly: Boolean(e.yearly) || undefined, toDebt: Boolean(e.toDebt) || undefined }));
    const d = j.debt;
    const debts: Plan["debts"] = d && num(d.total)
      ? [{ id: `d${Date.now()}`, name: String(d.name || "Empréstimo").slice(0, 60), total: d.total, who: d.who ? String(d.who) : undefined, since: typeof d.since === "string" ? d.since : undefined, paid: [], mode: "grandes",
          lumps: (Array.isArray(d.lumps) ? d.lumps : []).filter((l: any) => month(l?.month) && num(l?.amount)).map((l: any) => ({ month: l.month, amount: l.amount })) }]
      : [];
    if (!events.length && !debts.length) return null;
    const car: Plan["car"] = j.car && typeof j.car === "object"
      ? { plate: /^\d$/.test(String(j.car.plate ?? "")) ? String(j.car.plate) : undefined, ipva: num(j.car.ipva), ipvaEst: Boolean(j.car.ipvaEst) || undefined, ipvaMode: ["vista", "fevereiro", "parcelado"].includes(j.car.ipvaMode) ? j.car.ipvaMode : undefined, lic: num(j.car.lic) }
      : undefined;
    if (car) events.push(...carEvents(car, []));
    const monthly: Plan["monthly"] = (Array.isArray(j.monthly) ? j.monthly : [])
      .filter((x: any) => x?.name && num(x?.amount))
      .map((x: any, i: number) => ({ id: `m${Date.now()}${i}`, name: String(x.name).slice(0, 60), amount: x.amount, kind: x.kind === "gasto" ? "gasto" as const : "entrada" as const, from: month(x.from) || undefined, until: month(x.until) || undefined, day: num(x.day), who: x.who ? String(x.who) : undefined }));
    const vacations: Vacation[] = (Array.isArray(j.vacations) ? j.vacations : j.vacation ? [j.vacation] : [])
      .filter((x: any) => month(x?.month) && num(x?.days))
      .map((x: any) => ({ month: x.month, days: x.days, pay: num(x.pay), sell: num(x.sell) }))
      .sort((x: Vacation, y: Vacation) => x.month.localeCompare(y.month));
    if (vacations.every((x) => x.pay !== undefined)) events.push(...vacationEvents(vacations, 0, null));
    const home: Plan["home"] = j.home && month(j.home.from) ? { from: j.home.from, rent: num(j.home.rent), other: num(j.home.other), deposit: num(j.home.deposit), keepCondo: Boolean(j.home.keepCondo) || undefined } : undefined;
    return {
      plan: { car, home, monthly, newInst: num(j.newInst), vacations: vacations.length ? vacations : undefined, refunders: (Array.isArray(j.refunders) ? j.refunders : []).filter((x: any) => x?.who).map((x: any) => ({ who: String(x.who), name: String(x.name || x.who).slice(0, 60) })), otherIncome: num(j.otherIncome), events, debts, meetGoals: Boolean(j.meetGoals), extraCut: num(j.extraCut), reserveMin: num(j.reserveMin), fromSavings: Array.isArray(j.fromSavings) ? j.fromSavings.filter((x: unknown) => typeof x === "string") : [] },
      cats: (Array.isArray(j.cats) ? j.cats : []).filter((x: any) => x?.name).map((x: any) => ({ name: String(x.name).slice(0, 40), apart: Boolean(x.apart) || undefined, event: x.event ? String(x.event) : undefined, budget: num(x.budget) })),
      loanTx: typeof d?.tx === "string" ? d.tx : undefined,
      saveTotal: num(j.saveTotal),
      bills: (Array.isArray(j.bills) ? j.bills : []).filter((x: any) => typeof x?.name === "string").map((x: any) => ({ name: x.name, amount: num(x.amount) || undefined, until: month(x.until) || undefined, kind: x.kind === "financiamento" ? "financiamento" as const : undefined })),
    };
  } catch {
    return null;
  }
}
