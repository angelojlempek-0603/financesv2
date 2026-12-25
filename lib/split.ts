import type { FinanceData } from "./types";
import type { Settings } from "./settings";
import { monthLabel } from "./analytics";
import type { CardForecast, ForecastRow } from "./forecast";
import { dailyByCat, goalSavings } from "./plan";

export interface Part { label: string; value: number; sub?: string }
/** As saídas de um mês em quatro partes que não se repetem. A soma é o "sai" da Previsão. */
export interface Split {
  month: string; label: string; tipLabel: string;
  fixo: number; metas: number; cartoes: number; extras: number; entra: number;
  parts: { fixo: Part[]; metas: Part[]; cartoes: Part[]; extras: Part[]; entra: Part[] };
}
const sum = (l: { value: number }[]) => l.reduce((x, y) => x + y.value, 0);

/**
 * Separa custo fixo, gasto nas categorias com meta, o resto dos cartões e o que só acontece naquele mês.
 * O gasto das metas também cai no cartão: ele sai da coluna Cartões para não aparecer duas vezes.
 */
export function splitMonths(data: FinanceData, s: Settings, rows: ForecastRow[], cards: CardForecast[], withPlan: boolean): Split[] {
  const plan = s.plan;
  const events = new Set((plan?.events || []).map((e) => e.name));
  const once = new Set(s.bills.filter((b) => b.repeat === "once").map((b) => b.name));
  const bought = new Set((plan?.monthly || []).filter((x) => x.kind === "gasto" && x.inst).map((x) => x.name));
  const avg = (withPlan ? plan?.baseline?.routine?.catDaily : undefined) ?? dailyByCat(data, s);
  const saves = new Map(withPlan && plan?.meetGoals ? goalSavings(data, s).map((g) => [g.category, g.save]) : []);
  const goals = Object.keys(s.budgets).filter((c) => (avg[c] || 0) >= 1).sort((a, b) => avg[b] - avg[a]);
  const usual = cards.reduce((x, c) => x + c.avgVariable, 0);
  const savedOf = (r: ForecastRow) => -sum(r.detail.filter((d) => d.label === "Economia do plano"));
  const cut = Math.max(0, ...rows.map(savedOf));
  return rows.map((r, i) => {
    const out = r.detail.filter((d) => d.kind !== "entrada" && d.kind !== "paga");
    const planned = (d: ForecastRow["detail"][number]) => (d.sub || "").startsWith("do seu plano") || events.has(d.label) || once.has(d.label) || d.label === "Outros ajustes do plano";
    const extras = out.filter(planned);
    const rest = out.filter((d) => !planned(d));
    const own = rest.filter((d) => d.kind === "cartao" && /^Fatura /.test(d.label) && !/não conectado|informado por você/.test(d.sub || ""));
    const outside = rest.filter((d) => d.kind === "cartao" && !own.includes(d)); // Porto e parcelas novas
    const bank = rest.filter((d) => d.kind === "variavel" && d.value >= 0);
    const back = rest.filter((d) => d.kind === "variavel" && d.value < 0 && d.label !== "Economia do plano");
    const fixed = rest.filter((d) => (d.kind === "manual" || d.kind === "fixa") && !bought.has(d.label));
    const parcels = rest.filter((d) => d.kind === "manual" && bought.has(d.label));
    // que parte do dia a dia deste mês ainda é estimativa: o que já foi comprado não é mais meta
    const est = cards.reduce((x, c) => x + (c.bills.find((b) => b.dueKey === r.month)?.estimated || 0), 0);
    const share = usual > 0 ? Math.min(1, est / usual) : i > 0 ? 1 : 0;
    const saved = savedOf(r);
    const f = cut > 0 ? saved / cut : 0;
    const metas = goals.map((c) => ({ label: c, value: avg[c] * share - Math.min(avg[c], saves.get(c) || 0) * f })).filter((x) => x.value > 0.5);
    const goalCut = goals.reduce((x, c) => x + Math.min(avg[c], saves.get(c) || 0) * f, 0);
    const old = Math.min(sum(own), cards.reduce((x, c) => x + c.plans.reduce((y, p) => y + (p.byDue[r.month] || 0), 0), 0));
    const other = sum(own) + sum(bank) - old - (sum(metas) + goalCut);
    const cartoes: Part[] = [
      { label: "Parcelas já feitas", value: old },
      { label: share < 0.5 ? "Compras já lançadas" : "Outras compras", value: other, sub: share < 0.5 ? undefined : "categorias sem meta, pela sua média" },
      ...outside.map((d) => ({ label: d.label, value: d.value, sub: d.sub })),
      ...parcels.map((d) => ({ label: d.label, value: d.value, sub: d.sub })),
      ...back.map((d) => ({ label: d.label, value: d.value, sub: d.sub })),
      { label: "Corte ainda sem meta", value: -(saved - goalCut) },
    ].filter((x) => Math.abs(x.value) > 0.5);
    const parts = { fixo: fixed, metas, cartoes, extras, entra: r.detail.filter((d) => d.kind === "entrada") };
    return { month: r.month, label: monthLabel(r.month), tipLabel: monthLabel(r.month, true), fixo: sum(fixed), metas: sum(metas), cartoes: sum(cartoes), extras: sum(extras), entra: r.entradas, parts };
  });
}
