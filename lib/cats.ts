import type { FinanceData, Transaction } from "./types";
import type { Settings } from "./settings";
import type { PlanEvent } from "./debt";
import { catPt, isInternal } from "./analytics";
import { addMonths, installmentKey, keyOf } from "./forecast";

/** Categoria criada por você. */
export interface MyCat {
  id: string;
  name: string;
  /** orçamento próprio (viagem, reforma): fora das metas e da média que o app usa para prever */
  apart?: boolean;
  event?: string; // nome do gasto do plano que serve de orçamento (ex.: Viagem)
  budget?: number;
  /** último dia da viagem (AAAA-MM-DD): até lá o que falta do orçamento continua reservado, mesmo que o mês vire */
  end?: string;
}

export const buyDay = (t: Transaction) => t.purchaseDate || t.date.slice(0, 10);
export const baseId = (id: string) => id.split("#")[0];
/** Contas da casa, assinaturas e afins nunca são gasto de viagem. */
export const HOUSE = /^(Cartão não conectado|Financiamento|Moradia|Aluguel|Água|Energia|Gás|Internet e telefone|Contas da casa|Assinaturas|Academia|Seguros|Impostos|IOF e tarifas|Pagamento de empréstimo)$/;
/** O que costuma ser gasto de viagem. */
export const TRAVEL = /combust|ped[aá]gio|estacion|t[aá]xi|hosped|hotel|viagem|passagen|restaurante|delivery|lazer|lanch|turismo/i;
const many = (t: Transaction) => (t.totalInstallments || 1) > 1;
/** A categoria que o gasto teria sem as suas. */
export const plainCat = (t: Transaction) => catPt(t.originalCategory || t.category);

/** Só entra na categoria o que você marcou; numa compra parcelada, a escolha vale para todas as parcelas. */
export function applyMyCats(txs: Transaction[], s: Settings): Transaction[] {
  const mine = s.myCats || [];
  const own = s.catOverride;
  const plans = new Map<string, string>(); // compra parcelada: a escolha numa parcela vale para todas
  for (const t of txs) if (many(t) && own[t.id]) plans.set(installmentKey(t), own[t.id]);
  const apart = new Set(mine.filter((c) => c.apart).map((c) => c.name));
  if (!plans.size && !apart.size) return txs;
  return txs.map((t) => {
    let out = t;
    if (!own[t.id] && many(t)) {
      const c = plans.get(installmentKey(t));
      if (c && c !== t.category) out = { ...t, category: c, originalCategory: t.originalCategory || t.category, autoCat: true };
    }
    return apart.has(out.category) ? { ...out, apart: true } : out;
  });
}

/** Troca (ou limpa) a categoria escolhida; numa compra parcelada, a escolha antiga em outra parcela sai junto. */
export function setCat(over: Record<string, string>, data: FinanceData, id: string, name?: string) {
  const out = { ...over };
  const t = data.transactions.find((x) => x.id === id);
  if (t && many(t)) { const k = installmentKey(t); for (const x of data.transactions) if (many(x) && out[x.id] && installmentKey(x) === k) delete out[x.id]; }
  if (name) out[id] = name; else delete out[id];
  return out;
}

/** Gastos de uma categoria sua, com cada compra parcelada contada uma vez pelo valor cheio. */
export function catItems(data: FinanceData, name: string) {
  const seen = new Set<string>();
  const out: { t: Transaction; value: number }[] = [];
  for (const t of [...data.transactions].sort((a, b) => a.date.localeCompare(b.date))) {
    if (catPt(t.category) !== name || t.reimb || t.settles || isInternal(t)) continue;
    if (many(t)) { const k = installmentKey(t); if (seen.has(k)) continue; seen.add(k); }
    out.push({ t, value: -t.amount * (many(t) ? t.totalInstallments! : 1) });
  }
  return out.sort((a, b) => buyDay(b.t).localeCompare(buyDay(a.t)));
}
export const catSpent = (data: FinanceData, name: string) => catItems(data, name).reduce((x, y) => x + y.value, 0);

export const catOfEvent = (e: Pick<PlanEvent, "name" | "kind">, s: Settings) => (e.kind === "gasto" ? (s.myCats || []).find((c) => c.apart && c.event === e.name) : undefined);
/** Passaram 3 dias do fim: tempo para as últimas compras aparecerem no banco. */
const over = (end: string, now: Date) => now.getTime() > new Date(`${end}T23:59:59`).getTime() + 3 * 864e5;
/** Os gastos e entradas do plano. Viagem que atravessa o mês passa para o mês atual enquanto não termina. */
export function planEvents(s: Settings, now = new Date()): PlanEvent[] {
  const cur = keyOf(now);
  return (s.plan?.events || []).map((e) => {
    if (e.kind !== "gasto" || e.yearly || e.done || e.month !== addMonths(cur, -1)) return e;
    const end = catOfEvent(e, s)?.end;
    return end && end.slice(0, 7) > e.month && !over(end, now) ? { ...e, month: cur } : e;
  });
}
/** Quanto do gasto planejado ainda falta sair: o que já foi gasto na categoria está no saldo ou na fatura. */
export function eventLeft(e: PlanEvent, data: FinanceData, s: Settings, now = new Date()) {
  const c = catOfEvent(e, s);
  if (!c) return e.amount;
  if (c.end && over(c.end, now)) return 0; // a viagem acabou: o que não foi gasto ficou com você
  return Math.max(0, e.amount - catSpent(data, c.name));
}
export const catBudget = (c: MyCat, s: Settings) => (!c.apart ? undefined : c.event ? s.plan?.events.find((e) => e.name === c.event && e.kind === "gasto")?.amount ?? c.budget : c.budget);

/** As suas: as cadastradas e as que você já tinha criado ao editar um gasto. */
export function allMyCats(data: FinanceData, s: Settings): MyCat[] {
  const mine = s.myCats || [];
  const std = new Set(data.transactions.map(plainCat));
  const loose = [...new Set([...Object.values(s.catOverride), ...(s.rules || []).map((r) => r.category)])]
    .filter((c) => !std.has(c) && catPt(c) === c && !mine.some((m) => m.name === c) && !/^(Transf\. entre contas próprias|Investimentos|Empréstimo recebido|Pagamento de empréstimo|Devolução de empréstimo|Renda extra)$/.test(c));
  return [...mine, ...loose.map((name) => ({ id: `c:${name}`, name }))];
}

export function renameCat(s: Settings, from: string, to: string): Settings {
  if (from === to) return s;
  const { [from]: goal, ...budgets } = s.budgets;
  return {
    ...s,
    catOverride: Object.fromEntries(Object.entries(s.catOverride).map(([k, v]) => [k, v === from ? to : v])),
    rules: (s.rules || []).map((r) => (r.category === from ? { ...r, category: to } : r)),
    budgets: goal === undefined ? s.budgets : { ...budgets, [to]: goal },
  };
}
export function dropCat(s: Settings, c: MyCat): Settings {
  const { [c.name]: _, ...budgets } = s.budgets;
  return {
    ...s, budgets,
    myCats: (s.myCats || []).filter((x) => x.id !== c.id && x.name !== c.name),
    catOverride: Object.fromEntries(Object.entries(s.catOverride).filter(([, v]) => v !== c.name)),
    rules: (s.rules || []).filter((r) => r.category !== c.name),
  };
}
