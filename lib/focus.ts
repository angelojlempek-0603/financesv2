import type { FinanceData, Transaction } from "./types";
import type { Settings } from "./settings";
import { catPt, isFuture, monthKey } from "./analytics";
import { addMonths, cardForecast, cleanName, descKey, keyOf } from "./forecast";
import { goalSavings, isDaily, monthBudget, planForecast, planKey, type MonthBudget } from "./plan";
import { monthlyIn } from "./debt";
import { splitMonths } from "./split";

export interface Place { name: string; perMonth: number; times: number }
/** Uma meta vista pelo que ainda cabe: o limite menos o que já gastou e menos as parcelas que já tomam parte dela. */
export interface GoalRoom {
  category: string; limit: number; avg: number;
  parcels: number; // parcelas de compras já feitas que caem neste mês
  spent: number; // compras novas do mês
  left: number; perDay: number;
  ticket: number; trips: number; // valor médio de cada compra e quantas ainda cabem
  places: Place[];
  status: "ok" | "warn" | "bad";
}
/** Um mês à frente: o que as compras já feitas tomam e quanto dá por dia. */
export interface Ahead { month: string; parcels: number; self: number; top: number }
/**
 * O valor do dia: o que entra menos custo fixo, faturas de fora e parcelas de compras já feitas, dividido pelos dias.
 * Nunca passa do limite do plano, que conta com sobra nos meses mais folgados.
 */
export interface Pace {
  total: number; left: number; perDay: number; parcels: number; top: number;
  base: number; // o valor por dia no começo do mês
  ahead: number; // folga até hoje; negativo = gastou mais que o previsto
  mood: "folga" | "ritmo" | "segure";
  rest: number; // dias sem gastar para voltar ao ritmo
  today: number; week: number; // gasto de hoje e média por dia da última semana
}
export interface Focus { month: string; days: number; pace: Pace | null; budget: MonthBudget | null; rooms: GoalRoom[]; free: { category: string; avg: number; places: Place[] }[]; ahead: Ahead[] }

const last3 = () => [1, 2, 3].map((i) => addMonths(keyOf(new Date()), -i));
const daysIn = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate();
/** Conta de casa, imposto e transferência não é gasto que você decide no dia a dia. */
const NOT_FREE = /^(Moradia|Água|Energia|Gás|Internet e telefone|Impostos|Seguros|Financiamento|Academia|Pix e transferências|Reembolsos|Sem categoria|Serviços|Cartão não conectado|IOF e tarifas|Passagens aéreas|Hospedagem|Viagem)$/;

function placesOf(txs: Transaction[]): Place[] {
  const by = new Map<string, Place>();
  for (const t of txs) {
    const name = cleanName(t.merchant || t.description).replace(/^(ifd|dl|mp|pg|pag)\s*\*\s*/i, "").replace(/\s+\d+\/\d+$/, "");
    const k = descKey(t.merchant || t.description) || name;
    const o = by.get(k) || { name, perMonth: 0, times: 0 };
    o.perMonth -= t.amount / 3;
    o.times += 1 / 3;
    by.set(k, o);
  }
  return [...by.values()].sort((a, b) => b.perMonth - a.perMonth);
}

/** O que o Resumo mostra de cara: quanto dá por dia, meta por meta, e o que já está comprometido nos próximos meses. */
export function focusOf(data: FinanceData, s: Settings): Focus | null {
  const budget = monthBudget(data, s);
  const cur = keyOf(new Date());
  const month = budget?.starts ? addMonths(cur, 1) : cur;
  const total = daysIn(month);
  const days = month === cur ? total - new Date().getDate() + 1 : total;
  const saved = new Set(s.plan?.fromSavings || []);
  const plans = cardForecast(data, { ...s, forecastMode: "completa" }, 9).flatMap((c) => c.plans).filter((p) => !saved.has(planKey(p)));
  // a parcela lançada num mês é paga na fatura do mês seguinte
  const due = addMonths(month, 1);
  const parcelsIn = (m: string, cat?: string) => plans.filter((p) => !cat || p.category === cat).reduce((x, p) => x + (p.byDue[m] || 0), 0);
  const daily = isDaily(data, s);
  const mine = data.transactions.filter((t) => !isFuture(t) && !t.reimb && daily(t));
  const past = new Set(last3());
  const old = mine.filter((t) => past.has(monthKey(t.date)) && t.amount < 0);
  const rooms = goalSavings(data, s).filter((g) => g.limit > 0).map((g): GoalRoom => {
    const hist = old.filter((t) => catPt(t.category) === g.category);
    const parcels = parcelsIn(due, g.category);
    const spent = mine.filter((t) => monthKey(t.date) === month && catPt(t.category) === g.category).reduce((x, t) => x - t.amount, 0);
    const left = g.limit - parcels - spent;
    const ticket = hist.length ? hist.reduce((x, t) => x - t.amount, 0) / hist.length : 0;
    return {
      category: g.category, limit: g.limit, avg: g.avg, parcels, spent, left, perDay: Math.max(0, left) / days,
      ticket, trips: ticket > 0 ? Math.floor(Math.max(0, left) / ticket) : 0, places: placesOf(hist).slice(0, 4),
      status: left < 0 ? "bad" : left / g.limit < days / total - 0.12 ? "warn" : "ok",
    };
  });
  const need = (r: GoalRoom) => r.left / r.limit - days / total;
  rooms.sort((a, b) => Math.min(0, need(a)) - Math.min(0, need(b)) || b.avg - b.limit - (a.avg - a.limit));
  if (!budget && !rooms.length) return null;

  const names = new Set(rooms.map((r) => r.category));
  const cats = [...new Set(old.map((t) => catPt(t.category)))].filter((c) => !names.has(c) && !NOT_FREE.test(c));
  const free = cats
    .map((category) => { const l = old.filter((t) => catPt(t.category) === category); return { category, avg: l.reduce((x, t) => x - t.amount / 3, 0), places: placesOf(l).slice(0, 3) }; })
    .filter((x) => x.avg >= 50).sort((a, b) => b.avg - a.avg).slice(0, 5);

  let ahead: Ahead[] = [];
  if (s.incomeOverride && budget) {
    const fc = planForecast(data, s, 9);
    const rows = splitMonths(data, s, fc.rows, fc.cards, true);
    ahead = Array.from({ length: 7 }, (_, i) => addMonths(month, i)).flatMap((m): Ahead[] => {
      const next = addMonths(m, 1);
      const r = rows.find((x) => x.month === next);
      if (!r) return [];
      const steady = (s.plan?.monthly || []).reduce((x, y) => x + (y.kind === "entrada" ? monthlyIn(y, next, data) : 0), 0);
      const outside = r.parts.cartoes.filter((p) => /não conectado/.test(p.sub || "")).reduce((x, p) => x + p.value, 0);
      const parcels = parcelsIn(next);
      return [{ month: m, parcels, self: Math.max(0, s.incomeOverride! + steady - r.fixo - outside - parcels) / daysIn(m), top: (budget.limit - budget.extra) / daysIn(m) }];
    });
  }
  let pace: Pace | null = null;
  if (budget) {
    const now = ahead[0];
    const sum = now ? Math.min(budget.limit, now.self * total + budget.extra) : budget.limit;
    const base = sum / total;
    // os seus gastos se espalham quase por igual no mês: o previsto até hoje é o valor do dia vezes os dias
    const diff = budget.starts ? 0 : base * (total - days + 1) - budget.spent;
    // água, assinaturas e a compra do mês caem no começo: nos primeiros dias, passar um pouco é normal
    const slack = total - days + 1 <= 5 ? 4 : 1.5;
    const n = new Date();
    const iso = (d: number) => { const x = new Date(n.getFullYear(), n.getMonth(), n.getDate() - d); return `${keyOf(x)}-${String(x.getDate()).padStart(2, "0")}`; };
    const spentFrom = (from: string) => mine.filter((t) => t.date.slice(0, 10) >= from).reduce((x, t) => x - t.amount, 0);
    pace = {
      total: sum, left: sum - budget.spent, perDay: Math.max(0, sum - budget.spent) / days, parcels: parcelsIn(due), top: Math.max(0, budget.left) / days,
      base, ahead: diff, mood: diff > base * 1.5 ? "folga" : diff < -base * slack ? "segure" : "ritmo", rest: base > 0 && diff < 0 ? Math.ceil(-diff / base) : 0,
      today: spentFrom(iso(0)), week: spentFrom(iso(6)) / 7,
    };
  }
  return { month, days, pace, budget, rooms, free, ahead };
}
