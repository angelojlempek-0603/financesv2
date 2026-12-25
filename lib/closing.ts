import type { FinanceData, Transaction } from "./types";
import type { Settings } from "./settings";
import { REFUND_CAT, brl, catPt, isSpend, monthKey, monthLabel } from "./analytics";
import { addMonths, cleanName, descKey, keyOf } from "./forecast";
import { cashOf } from "./goals";
import { EMPTY_PLAN, SLACK, closedPot, debtAt, debtPayments } from "./plan";

const OUTLIER = 3000;
const FIXED_CATS = /^(Financiamento|Moradia|Aluguel)$/;

export interface ClosingCat { category: string; total: number; avg: number; diff: number; top?: string }
export interface Closing {
  month: string;
  /** mês ainda aberto: compara só até o mesmo dia dos meses anteriores */
  partial: boolean;
  day: number;
  received: number; bankSpent: number; cardPaid: number; result: number;
  pot: number; potChange: number; planned?: number;
  spent: number; prev: number; avg: number; benefit: number; back: number;
  /** compras fora do comum, tiradas da comparação com a média */
  outliers: Transaction[];
  /** gastos com orçamento próprio, como uma viagem */
  trips: { name: string; total: number }[];
  cats: ClosingCat[];
  goals: { category: string; limit: number; spent: number }[];
  installments: { id: string; name: string; value: number; n: number }[];
  bills: { name: string; before: number; now: number }[];
  biggest: Transaction[];
  debtPaid: number;
  notes: { level: "good" | "warn" | "bad" | "info"; title: string; text: string }[];
}

export function closing(data: FinanceData, s: Settings, month: string): Closing | null {
  const cur = keyOf(new Date());
  const partial = month === cur;
  const day = partial ? new Date().getDate() : 31;
  const type = new Map(data.accounts.map((a) => [a.id, a.type]));
  const before = [1, 2, 3].map((i) => addMonths(month, -i)).filter((m) => data.transactions.some((t) => monthKey(t.date) === m));
  if (!data.transactions.some((t) => monthKey(t.date) === month)) return null;
  // conta fixa ou parcela não é "fora do comum"; a compra de um carro é, e estragaria a média
  const fixed = new Set(s.bills.map((b) => b.matchKey).filter(Boolean));
  const isFixed = (t: Transaction) => fixed.has(descKey(t.merchant || t.description)) || FIXED_CATS.test(catPt(t.category));
  // o que você já tinha previsto no plano (IPVA, mudança) também não é gasto da rotina
  const events = (s.plan || EMPTY_PLAN).events.filter((e) => e.kind === "gasto" && e.amount >= 300 && !e.id.startsWith("vac-"));
  const foreseen = (t: Transaction) => events.some((e) => (e.month === monthKey(t.date) || (e.yearly && e.month.slice(5) === monthKey(t.date).slice(5))) && Math.abs(-t.amount - e.amount) <= e.amount * 0.05);
  const odd = (t: Transaction) => !t.apart && !isFixed(t) && (t.totalInstallments || 1) <= 1 && (t.amount <= -OUTLIER || foreseen(t));
  const raw = (m: string) => data.transactions.filter((t) => isSpend(t) && type.get(t.accountId) !== "BENEFIT" && monthKey(t.date) === m && Number(t.date.slice(8, 10)) <= day);
  const byCat = (txs: Transaction[]) => txs.reduce<Record<string, number>>((o, t) => { const c = catPt(t.category); o[c] = (o[c] || 0) - t.amount; return o; }, {});
  const sum = (txs: Transaction[]) => txs.reduce((x, t) => x - t.amount, 0);

  const upTo = (m: string) => raw(m).filter((t) => !odd(t) && !t.apart);
  const trips = Object.entries(raw(month).filter((t) => t.apart && !t.loan).reduce<Record<string, number>>((o, t) => { const c = catPt(t.category); o[c] = (o[c] || 0) - t.amount; return o; }, {})).map(([name, total]) => ({ name, total }));
  const outliers = [month, ...before].flatMap((m) => raw(m).filter(odd));
  const mine = upTo(month);
  const past = before.map(upTo);
  const now = byCat(mine);
  const pastCats = past.map(byCat);
  const n = Math.max(1, past.length);
  const back = -(now[REFUND_CAT] || 0);
  const cats = [...new Set([...Object.keys(now), ...pastCats.flatMap((o) => Object.keys(o))])]
    .map((category): ClosingCat => {
      const total = now[category] || 0;
      const avg = pastCats.reduce((x, o) => x + (o[category] || 0), 0) / n;
      const top = mine.filter((t) => catPt(t.category) === category && t.amount < 0).sort((a, b) => a.amount - b.amount)[0];
      return { category, total, avg, diff: total - avg, top: top && `${cleanName(top.description)} ${brl(-top.amount)}` };
    })
    .filter((c) => c.category !== REFUND_CAT && (Math.abs(c.total) > 1 || Math.abs(c.avg) > 1))
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

  const cash = cashOf(data, month);
  const pot = closedPot(data, s, month);
  const potChange = pot - closedPot(data, s, addMonths(month, -1));
  const row = s.plan?.baseline?.rows.find((r) => r.month === month);
  const planned = row && row.pot + debtAt(data, s.plan!, month) - row.debtLeft;
  const spent = sum(mine);
  const avg = past.reduce((x, l) => x + sum(l), 0) / n;
  const prev = past.length ? sum(past[0]) : 0;
  const benefit = data.transactions.filter((t) => isSpend(t) && type.get(t.accountId) === "BENEFIT" && monthKey(t.date) === month).reduce((x, t) => x - t.amount, 0);

  // metas: igual à tela de metas, com o vale junto
  const all = byCat(data.transactions.filter((t) => isSpend(t) && !t.apart && monthKey(t.date) === month));
  const goals = Object.entries(s.budgets).map(([category, limit]) => ({ category, limit, spent: all[category] || 0 })).sort((a, b) => b.spent / b.limit - a.spent / a.limit);

  const seen = new Set<string>();
  const installments = data.transactions
    .filter((t) => type.get(t.accountId) === "CREDIT" && t.amount < 0 && (t.totalInstallments || 0) > 1 && t.installmentNumber === 1 && (t.purchaseDate || t.date).slice(0, 7) === month && monthKey(t.date) <= cur)
    .filter((t) => { const k = `${t.accountId}|${t.purchaseDate}|${descKey(t.description)}|${t.totalInstallments}|${Math.round(t.amount)}`; return seen.has(k) ? false : (seen.add(k), true); })
    .map((t) => ({ id: t.id, name: cleanName(t.description).replace(/\s*\d+\/\d+$/, ""), value: -t.amount, n: t.totalInstallments! }))
    .sort((a, b) => b.value * b.n - a.value * a.n);

  const paidOf = (key: string, m: string) => data.transactions.filter((t) => t.amount < 0 && monthKey(t.date) === m && descKey(t.merchant || t.description) === key).reduce((x, t) => x - t.amount, 0);
  const bills = s.bills
    .filter((b) => b.repeat === "monthly" && b.matchKey)
    .map((b) => ({ name: cleanName(b.name), before: paidOf(b.matchKey!, addMonths(month, -1)), now: paidOf(b.matchKey!, month) }))
    .filter((b) => b.before > 0 && b.now > 0 && Math.abs(b.now - b.before) >= 5)
    .sort((a, b) => Math.abs(b.now - b.before) - Math.abs(a.now - a.before));

  const biggest = raw(month)
    .filter((t) => t.amount < 0 && !t.loan && !isFixed(t) && (t.installmentNumber || 1) === 1)
    .sort((a, b) => a.amount - b.amount)
    .slice(0, 5);
  const debtPaid = (s.plan || EMPTY_PLAN).debts.reduce((x, d) => x + debtPayments(d, data).filter((p) => p.date.slice(0, 7) === month).reduce((y, p) => y + p.amount, 0), 0);

  // ---- em poucas palavras
  const notes: Closing["notes"] = [];
  const d = spent - avg;
  if (past.length)
    notes.push(
      Math.abs(d) < Math.max(100, avg * 0.03)
        ? { level: "info", title: "Gastou como de costume", text: `${brl(spent)}, perto da média de ${brl(avg)}.` }
        : { level: d < 0 ? "good" : "warn", title: `Gastou ${brl(Math.abs(d))} a ${d < 0 ? "menos" : "mais"} que a média`, text: `${brl(spent)} contra ${brl(avg)} nos ${past.length} meses anteriores${partial ? `, até o dia ${day}` : ""}.` },
    );
  // financiamento e moradia são compromisso, não escolha do mês
  const free = cats.filter((c) => !FIXED_CATS.test(c.category));
  const up = free.filter((c) => c.diff > 80)[0];
  const down = free.filter((c) => c.diff < -80 && c.total >= 0)[0];
  const undo = free.filter((c) => c.total < -80)[0];
  if (up) notes.push({ level: "warn", title: `${up.category} foi o que mais subiu: +${brl(up.diff)}`, text: up.top ? `O maior foi ${up.top}.` : "" });
  if (down) notes.push({ level: "good", title: `${down.category} foi o que mais caiu: −${brl(-down.diff)}`, text: `${brl(down.total)} contra ${brl(down.avg)} de média.` });
  if (undo) notes.push({ level: "good", title: `${undo.category} teve estorno de ${brl(-undo.total)}`, text: "Ele já abate do gasto do mês." });
  if (goals.length) {
    const ok = goals.filter((g) => g.spent <= g.limit).length;
    const over = goals.filter((g) => g.spent > g.limit).reduce((x, g) => x + g.spent - g.limit, 0);
    notes.push({ level: ok === goals.length ? "good" : ok >= goals.length / 2 ? "info" : "warn", title: `${ok} de ${goals.length} metas ${partial ? "dentro do limite" : "cumpridas"}`, text: over > 0 ? `As outras passaram ${brl(over)} no total.` : "Nenhum limite estourou." });
  }
  if (installments.length) {
    const per = installments.reduce((x, i) => x + i.value, 0);
    notes.push({ level: per > 300 ? "warn" : "info", title: `${installments.length === 1 ? "Uma compra parcelada nova" : `${installments.length} compras parceladas novas`}`, text: `Somam ${brl(per)} por mês nas próximas faturas.` });
  }
  if (planned !== undefined && !partial) {
    const diff = pot - planned;
    notes.push({ level: diff >= -SLACK ? "good" : "bad", title: diff >= -SLACK ? "Fechou dentro do plano" : `Fechou ${brl(-diff)} abaixo do plano`, text: `Ficaram ${brl(pot)} em contas + guardado; o plano pedia ${brl(planned)}.` });
  }
  if (debtPaid > 0) notes.push({ level: "good", title: `Pagou ${brl(debtPaid)} do empréstimo`, text: "" });
  const next = goals.filter((g) => g.spent > g.limit)[0];
  if (!partial && next) notes.push({ level: "info", title: `Atenção em ${monthLabel(addMonths(month, 1), true)}: ${next.category}`, text: `Passou ${brl(next.spent - next.limit)} do limite de ${brl(next.limit)}.` });

  return {
    month, partial, day, received: cash.received, bankSpent: cash.bankSpent, cardPaid: cash.cardPaid, result: cash.now,
    pot, potChange, planned, spent, prev, avg, benefit, back, cats, outliers, trips, goals, installments, bills, biggest, debtPaid, notes,
  };
}

/** Mês que faz sentido mostrar: até o dia 10, o que acabou de fechar. */
export const closingMonth = (now = new Date()) => (now.getDate() <= 10 ? addMonths(keyOf(now), -1) : keyOf(now));
