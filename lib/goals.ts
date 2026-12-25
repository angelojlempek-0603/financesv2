import type { FinanceData, Transaction } from "./types";
import type { Settings } from "./settings";
import { catPt, isFuture, isInternal, monthKey, isSpend, incomeMonth } from "./analytics";
import { addMonths, cashForecast, descKey, detectRecurring, keyOf } from "./forecast";

export type GoalType = "gasto_total" | "categoria" | "cartao" | "sobrar";

export interface Goal {
  id: string;
  type: GoalType;
  target: number; // limite (gastos) ou quanto quer que sobre (sobrar)
  category?: string; // type "categoria"
  accountId?: string; // type "cartao"
}

export type GoalStatus = "ok" | "atencao" | "risco" | "estourou" | "atingida" | "abaixo";
export type GoalMethod = "ritmo" | "grandes";

/** Modelo "rotina + compras grandes" (o que sustenta a previsão em faixa). */
export interface BigModel {
  threshold: number; // a partir de quanto uma compra é "grande"
  routinePerDay: number; // compras do dia a dia
  bigPerMonth: number; // quantas compras grandes costuma fazer por mês
  bigAvg: number; // valor típico de uma compra grande
  bigDone: number; // quantas já fez neste mês
  bigLeft: number; // quantas ainda devem vir (arredondado para cima)
  fixedLeft: number; // contas fixas que ainda não caíram neste mês
  low: number; // fim do mês sem novas compras grandes
  high: number; // fim do mês com as compras grandes que costumam vir
}

export interface GoalResult {
  goal: Goal;
  title: string;
  /** gastos: quanto já gastou; sobrar: quanto sobrou até agora (entradas − gastos) */
  value: number;
  /** onde deveria estar hoje, pelo seu ritmo histórico (só metas de gasto) */
  expectedNow: number;
  projected: number;
  status: GoalStatus;
  /** quanto ainda pode gastar no mês (gastos: target − value; sobrar: value − target) */
  room: number;
  perDay: number;
  daysLeft: number;
  isCurrent: boolean;
  /** gasto acumulado dia a dia × ritmo ideal */
  series: { day: number; real: number | null; ideal: number }[];
  /** últimos meses fechados: bateu ou não */
  history: { month: string; value: number; hit: boolean }[];
  method: GoalMethod;
  big?: BigModel;
  /** faixa prevista no gráfico (só no método de compras grandes) */
  band?: { day: number; range: [number, number] | null }[];
  /** os gastos que entraram na conta da meta neste mês (mais recentes primeiro) */
  txs: Transaction[];
  /** meta "sobrar" pelo caixa: o que entrou e saiu das contas, e o que ainda vai entrar/sair */
  cash?: CashSummary;
}

export interface CashSummary {
  received: number; // entrou nas contas
  bankSpent: number; // saiu das contas (boletos, pix, débitos, saques)
  cardPaid: number; // faturas de cartão pagas no mês
  pendingIn: number; // ainda vai entrar
  pendingOut: number; // ainda vai sair (faturas, contas fixas…)
  pending: { label: string; value: number; kind: string; sub?: string }[];
  now: number; // received − bankSpent − cardPaid
  end: number; // now + pendingIn − pendingOut
}

const daysIn = (k: string) => {
  const [y, m] = k.split("-").map(Number);
  return new Date(y, m, 0).getDate();
};
const dayOf = (iso: string) => Number(iso.slice(8, 10));

export function goalTitle(g: Goal, data: FinanceData) {
  if (g.type === "gasto_total") return "Gasto total do mês";
  if (g.type === "categoria") return g.category || "Categoria";
  if (g.type === "cartao") return `Compras no ${data.accounts.find((a) => a.id === g.accountId)?.name || "cartão"}`;
  return "Sobrar no fim do mês";
}

/** Gastos reais (sem transferências entre contas e sem lançamentos futuros) que contam para a meta. */
function spendTxs(g: Goal, data: FinanceData): Transaction[] {
  // "sobrar" compara com a renda que entra nas contas: gastos do vale (Alelo etc.) ficam de fora
  const benefit = new Set(data.accounts.filter((a) => a.type === "BENEFIT").map((a) => a.id));
  return data.transactions.filter((t) => {
    if (!isSpend(t)) return false;
    if (t.apart && g.type !== "sobrar") return false; // viagem tem orçamento próprio
    if (g.type === "sobrar" && benefit.has(t.accountId)) return false;
    if (g.type === "categoria") return catPt(t.category) === g.category;
    if (g.type === "cartao") return t.accountId === g.accountId;
    return true;
  });
}

/** Gasto acumulado por dia do mês (índice 1..dias). */
function cumulative(txs: Transaction[], month: string) {
  const n = daysIn(month);
  const byDay = new Array(n + 1).fill(0);
  for (const t of txs) if (monthKey(t.date) === month) byDay[Math.min(n, dayOf(t.date))] += -t.amount;
  for (let d = 1; d <= n; d++) byDay[d] += byDay[d - 1];
  return byDay;
}

/**
 * Seu ritmo típico: que fração do gasto do mês costuma já ter saído até cada dia
 * (média dos 3 meses anteriores). Contas fixas no começo do mês fazem a curva subir cedo.
 */
function typicalShare(txs: Transaction[], month: string) {
  const n = daysIn(month);
  const shares: number[][] = [];
  for (let i = 1; i <= 3; i++) {
    const m = addMonths(month, -i);
    const c = cumulative(txs, m);
    const total = c[c.length - 1];
    if (total <= 0) continue;
    const dm = daysIn(m);
    // reescala para o número de dias do mês atual
    shares.push(Array.from({ length: n + 1 }, (_, d) => c[Math.min(dm, Math.round((d / n) * dm))] / total));
  }
  if (!shares.length) return Array.from({ length: n + 1 }, (_, d) => d / n);
  return Array.from({ length: n + 1 }, (_, d) => shares.reduce((x, s) => x + s[d], 0) / shares.length);
}

/**
 * Separa compras grandes da rotina pelos 3 meses anteriores.
 * Grande = acima de 2,5× a compra típica (mediana) e de 12% do gasto médio do mês, com piso de R$ 80.
 */
function bigModel(
  txs: Transaction[], month: string, dayNow: number, n: number, spent: number, isCurrent: boolean,
  fixed: { key: string; amount: number }[] = [],
): BigModel | null {
  const prev = [1, 2, 3].map((i) => addMonths(month, -i));
  // contas fixas (condomínio, luz, financiamento...) saem da rotina: entram uma vez por mês
  const fixedKeys = new Set(fixed.map((f) => f.key));
  const isFixed = (t: Transaction) => fixedKeys.has(descKey(t.merchant || t.description));
  const paidKeys = new Set(txs.filter((t) => monthKey(t.date) === month && isFixed(t)).map((t) => descKey(t.merchant || t.description)));
  const fixedLeft = isCurrent ? fixed.filter((f) => !paidKeys.has(f.key)).reduce((x, f) => x + f.amount, 0) : 0;
  txs = txs.filter((t) => !isFixed(t));
  const hist = txs.filter((t) => prev.includes(monthKey(t.date))).map((t) => -t.amount);
  if (hist.length < 6) return null; // pouco histórico: usa o ritmo do mês
  const sorted = [...hist].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const monthly = hist.reduce((a, b) => a + b, 0) / 3;
  const threshold = Math.max(80, median * 2.5, monthly * 0.12);
  const bigs = hist.filter((v) => v >= threshold);
  const small = hist.filter((v) => v < threshold).reduce((a, b) => a + b, 0);
  const days = prev.reduce((x, m) => x + daysIn(m), 0);
  const routinePerDay = small / days;
  const bigPerMonth = bigs.length / 3;
  const bigAvg = bigs.length ? bigs.reduce((a, b) => a + b, 0) / bigs.length : 0;
  const bigDone = txs.filter((t) => monthKey(t.date) === month && dayOf(t.date) <= dayNow && -t.amount >= threshold).length;
  const daysLeft = isCurrent ? n - dayNow : 0;
  const bigLeft = isCurrent ? Math.max(0, Math.ceil(bigPerMonth - bigDone - 0.25)) : 0; // ~1 por mês -> reserva 1
  const low = spent + routinePerDay * daysLeft + fixedLeft;
  const high = low + bigLeft * bigAvg;
  return { threshold, routinePerDay, bigPerMonth, bigAvg, bigDone, bigLeft, fixedLeft, low, high };
}

function incomeOf(data: FinanceData, month: string) {
  const banks = new Set(data.accounts.filter((a) => a.type === "BANK").map((a) => a.id));
  return data.transactions
    .filter((t) => banks.has(t.accountId) && t.amount > 0 && !isInternal(t) && !isFuture(t) && incomeMonth(t) === month)
    .reduce((x, t) => x + t.amount, 0);
}

/** Pagamentos de fatura no mês: os créditos de pagamento que entram nos cartões. */
function cardPayments(data: FinanceData, month: string) {
  const cards = new Map(data.accounts.filter((a) => a.type === "CREDIT").map((a) => [a.id, a.name]));
  return data.transactions.filter(
    (t) => cards.has(t.accountId) && t.amount > 0 && !isFuture(t) && monthKey(t.date) === month &&
      (isInternal(t) || /pagamento|pagto|payment/i.test(`${t.description} ${t.category}`)) && !/estorno|reembolso|cashback/i.test(t.description),
  );
}

/** Saídas de verdade das contas (sem transferências entre as suas contas). */
function bankSpends(data: FinanceData, month: string) {
  const banks = new Set(data.accounts.filter((a) => a.type === "BANK").map((a) => a.id));
  return data.transactions.filter((t) => banks.has(t.accountId) && t.amount < 0 && !isInternal(t) && !isFuture(t) && monthKey(t.date) === month);
}

export function cashOf(data: FinanceData, month: string) {
  const received = incomeOf(data, month);
  const spends = bankSpends(data, month);
  const pays = cardPayments(data, month);
  const bankSpent = spends.reduce((x, t) => x - t.amount, 0);
  const cardPaid = pays.reduce((x, t) => x + t.amount, 0);
  return { received, bankSpent, cardPaid, spends, pays, now: received - bankSpent - cardPaid };
}

/**
 * Meta "sobrar" pelo caixa: tudo que entra nas contas no mês menos tudo que sai delas
 * (boletos, pix, débitos e as faturas de cartão pagas no mês, que são as compras do mês anterior).
 * No mês atual soma o que ainda vai entrar e sair, com as mesmas contas da Previsão.
 */
function computeSave(g: Goal, data: FinanceData, month: string, s: Settings): GoalResult {
  const today = new Date();
  const isCurrent = month === keyOf(today);
  const n = daysIn(month);
  const dayNow = isCurrent ? today.getDate() : n;
  const daysLeft = isCurrent ? n - today.getDate() + 1 : 0;
  const c = cashOf(data, month);
  const cardName = Object.fromEntries(data.accounts.map((a) => [a.id, a.name]));

  let pending: CashSummary["pending"] = [];
  if (isCurrent) {
    const row = cashForecast(data, s).rows[0];
    pending = row.detail.filter((d) => d.kind !== "paga").map((d) => ({ label: d.label, value: d.value, kind: d.kind, sub: d.sub }));
  }
  const pendingIn = pending.filter((d) => d.kind === "entrada").reduce((x, d) => x + d.value, 0);
  const pendingOut = pending.filter((d) => d.kind !== "entrada").reduce((x, d) => x + d.value, 0);
  const end = c.now + pendingIn - pendingOut;
  const value = isCurrent ? end : c.now;
  const room = value - g.target;

  // saldo do mês dia a dia
  const byDay = new Array(n + 1).fill(0);
  const banks = new Set(data.accounts.filter((a) => a.type === "BANK").map((a) => a.id));
  for (const t of data.transactions)
    if (banks.has(t.accountId) && t.amount > 0 && !isInternal(t) && !isFuture(t) && incomeMonth(t) === month) byDay[t.incomeMonth ? 1 : Math.min(n, dayOf(t.date))] += t.amount;
  for (const t of c.spends) byDay[Math.min(n, dayOf(t.date))] += t.amount;
  for (const t of c.pays) byDay[Math.min(n, dayOf(t.date))] -= t.amount;
  for (let d = 1; d <= n; d++) byDay[d] += byDay[d - 1];

  const history = [1, 2, 3, 4, 5, 6]
    .map((i) => addMonths(month, -i))
    .map((m) => ({ month: m, value: cashOf(data, m).now }))
    .filter((h) => data.transactions.some((t) => monthKey(t.date) === h.month))
    .map((h) => ({ ...h, hit: h.value >= g.target }))
    .reverse();

  const status: GoalStatus = !isCurrent
    ? value >= g.target ? "atingida" : "abaixo"
    : end < g.target ? (end < 0 ? "abaixo" : "atencao") : "ok";

  // o que entrou na conta da meta: saídas da conta + faturas pagas (como saída)
  const txs: Transaction[] = [
    ...c.spends,
    ...c.pays.map((t) => ({ ...t, amount: -t.amount, description: `Fatura ${cardName[t.accountId] || "cartão"} paga`, category: "Credit card payment" })),
  ].sort((a, b) => b.date.localeCompare(a.date) || a.amount - b.amount);

  return {
    goal: g, title: goalTitle(g, data), value, expectedNow: g.target, projected: end, status, room, isCurrent, daysLeft,
    perDay: daysLeft > 0 ? Math.max(0, room) / daysLeft : 0,
    series: Array.from({ length: n }, (_, i) => ({ day: i + 1, real: i + 1 <= dayNow ? byDay[i + 1] : null, ideal: g.target })),
    history, method: "ritmo", txs,
    cash: { received: c.received, bankSpent: c.bankSpent, cardPaid: c.cardPaid, pendingIn, pendingOut, pending, now: c.now, end },
  };
}

export function computeGoal(g: Goal, data: FinanceData, month: string, method: GoalMethod = "ritmo", s?: Settings): GoalResult {
  if (g.type === "sobrar" && s) return computeSave(g, data, month, s);
  const r = computeGoalBase(g, data, month, method);
  const txs = spendTxs(g, data)
    .filter((t) => monthKey(t.date) === month)
    .sort((a, b) => b.date.localeCompare(a.date) || a.amount - b.amount);
  return { ...r, txs };
}

function computeGoalBase(g: Goal, data: FinanceData, month: string, method: GoalMethod): Omit<GoalResult, "txs"> {
  const today = new Date();
  const curKey = keyOf(today);
  const isCurrent = month === curKey;
  const n = daysIn(month);
  const dayNow = isCurrent ? today.getDate() : n;
  const daysLeft = isCurrent ? n - today.getDate() + 1 : 0;
  const title = goalTitle(g, data);

  const txs = spendTxs(g, data);
  const cum = cumulative(txs, month);
  // contas fixas detectadas que pertencem a esta meta
  const fixed =
    method === "grandes" && g.type !== "cartao"
      ? detectRecurring(data)
          .filter((r) => !r.income && (g.type !== "categoria" || catPt(r.category) === g.category) && (g.type !== "sobrar" || r.source === "bank"))
          .map((r) => ({ key: r.key.slice(1), amount: r.amount }))
      : [];
  const spent = cum[dayNow];
  const share = typicalShare(txs, month);

  const history = [1, 2, 3, 4, 5, 6].map((i) => {
    const m = addMonths(month, -i);
    const s = cumulative(txs, m);
    const total = s[s.length - 1];
    if (g.type === "sobrar") {
      const v = incomeOf(data, m) - total;
      return { month: m, value: v, hit: v >= g.target };
    }
    return { month: m, value: total, hit: total <= g.target };
  }).reverse().filter((h) => h.value !== 0 || g.type === "sobrar");

  if (g.type === "sobrar") {
    const income = incomeOf(data, month);
    const value = income - spent;
    // quanto ainda pode gastar até o fim do mês para sobrar a meta (com a renda que já entrou)
    const room = value - g.target;
    const bm = method === "grandes" ? bigModel(txs, month, dayNow, n, spent, isCurrent, fixed) : null;
    const projectedSpend = bm ? bm.high : share[dayNow] > 0.05 && isCurrent ? spent / share[dayNow] : spent;
    const projected = income - projectedSpend;
    const status: GoalStatus = !isCurrent ? (value >= g.target ? "atingida" : "abaixo") : room < 0 ? "abaixo" : projected < g.target ? "atencao" : "ok";
    return {
      goal: g, title, value, expectedNow: g.target, projected, status, room, isCurrent, daysLeft,
      perDay: daysLeft > 0 ? Math.max(0, room) / daysLeft : 0,
      series: Array.from({ length: n }, (_, i) => ({ day: i + 1, real: i + 1 <= dayNow ? income - cum[i + 1] : null, ideal: g.target })),
      history,
      method: bm ? "grandes" : "ritmo",
      big: bm || undefined,
    };
  }

  const room = g.target - spent;
  const bm = method === "grandes" && isCurrent ? bigModel(txs, month, dayNow, n, spent, isCurrent, fixed) : null;
  const series = Array.from({ length: n }, (_, i) => ({ day: i + 1, real: i + 1 <= dayNow ? cum[i + 1] : null, ideal: g.target * share[i + 1] }));

  if (bm) {
    // ritmo "esperado hoje" = rotina até hoje + as compras grandes que já eram de se esperar
    const expectedNow = bm.routinePerDay * dayNow + Math.min(bm.bigDone, Math.ceil(bm.bigPerMonth)) * bm.bigAvg;
    let status: GoalStatus;
    if (spent > g.target) status = "estourou";
    else if (bm.low > g.target) status = "risco";
    else if (bm.high > g.target) status = "atencao";
    else status = "ok";
    const reserve = bm.bigLeft * bm.bigAvg;
    return {
      goal: g, title, value: spent, expectedNow, projected: (bm.low + bm.high) / 2, status, room, isCurrent, daysLeft,
      perDay: daysLeft > 0 ? Math.max(0, room - (room - reserve > 0 ? reserve : 0)) / daysLeft : 0,
      series, history, method: "grandes", big: bm,
      band: series.map((p) => ({
        day: p.day,
        range: p.day < dayNow ? null : [
          spent + bm.routinePerDay * (p.day - dayNow) + (p.day > dayNow ? bm.fixedLeft : 0),
          spent + bm.routinePerDay * (p.day - dayNow) + (p.day > dayNow ? bm.fixedLeft : 0) + bm.bigLeft * bm.bigAvg * ((p.day - dayNow) / Math.max(1, n - dayNow)),
        ],
      })),
    };
  }

  const expectedNow = g.target * share[dayNow];
  const projected = isCurrent ? (share[dayNow] > 0.05 ? spent / share[dayNow] : spent + (g.target / n) * daysLeft) : spent;
  let status: GoalStatus;
  if (!isCurrent) status = spent <= g.target ? "atingida" : "estourou";
  else if (spent > g.target) status = "estourou";
  else if (spent > expectedNow * 1.1 && projected > g.target) status = "atencao";
  else status = "ok";
  return {
    goal: g, title, value: spent, expectedNow, projected, status, room, isCurrent, daysLeft,
    perDay: daysLeft > 0 ? Math.max(0, room) / daysLeft : 0,
    series, history, method: "ritmo",
  };
}

/** Sugestões de metas a partir dos seus últimos 3 meses. */
export function suggestGoals(data: FinanceData, s: Settings): Goal[] {
  const have = allGoals(s);
  const cur = keyOf(new Date());
  const last3 = [1, 2, 3].map((i) => addMonths(cur, -i));
  const all = spendTxs({ id: "", type: "gasto_total", target: 0 }, data);
  const avg = last3.reduce((x, m) => x + (cumulative(all, m).at(-1) || 0), 0) / 3;
  const out: Goal[] = [];
  const round = (v: number) => Math.max(50, Math.round(v / 50) * 50);
  if (avg > 0 && !have.some((g) => g.type === "gasto_total")) out.push({ id: "s-total", type: "gasto_total", target: round(avg * 0.9) });
  // categorias que mais pesam e que você controla (fora contas fixas)
  const byCat = new Map<string, number>();
  for (const t of all) if (last3.includes(monthKey(t.date))) byCat.set(catPt(t.category), (byCat.get(catPt(t.category)) || 0) - t.amount);
  const skip = /financiamento|aluguel|condom|moradia|energia|água|internet|celular|telecom|plano de saúde|impostos|transfer|entre contas|investimentos/i;
  [...byCat.entries()]
    .filter(([c]) => !skip.test(c) && !s.budgets[c])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .forEach(([c, v]) => out.push({ id: `s-${c}`, type: "categoria", category: c, target: round((v / 3) * 0.85) }));
  const inc = last3.reduce((x, m) => x + incomeOf(data, m), 0) / 3;
  if (inc > 0 && !have.some((g) => g.type === "sobrar")) out.push({ id: "s-sobrar", type: "sobrar", target: round(inc * 0.1) });
  return out;
}

/** Todas as metas: as de categoria vêm de `budgets` (as mesmas do orçamento em Gastos). */
export function allGoals(s: Settings): Goal[] {
  return [
    ...(s.goals || []).map((g) => ({ ...g })),
    ...Object.entries(s.budgets || {}).map(([category, target]) => ({ id: `cat:${category}`, type: "categoria" as const, category, target })),
  ];
}

/** Grava uma meta no lugar certo (categoria -> budgets; outras -> goals). */
export function saveGoal(s: Settings, g: Goal, previous?: Goal): Settings {
  let next = removeGoal(s, previous || g);
  if (g.type === "categoria" && g.category) next = { ...next, budgets: { ...next.budgets, [g.category]: g.target } };
  else if (g.type !== "categoria") next = { ...next, goals: [...(next.goals || []), { id: g.id, type: g.type, target: g.target, accountId: g.accountId }] };
  return next;
}

export function removeGoal(s: Settings, g: Goal): Settings {
  if (g.type === "categoria" && g.category) {
    const budgets = { ...s.budgets };
    delete budgets[g.category];
    return { ...s, budgets };
  }
  return { ...s, goals: (s.goals || []).filter((x) => x.id !== g.id) };
}
