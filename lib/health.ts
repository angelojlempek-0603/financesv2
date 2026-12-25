import type { FinanceData } from "./types";

export interface StaleBank { name: string; since?: string } // since = AAAA-MM-DD do último dado
const HOURS = 48; // o Meu Pluggy busca mais ou menos 1 vez por dia: dois dias sem nada é falha

/** Bancos que pararam de mandar dados. Sem eles os gastos não aparecem e a folga que o app mostra é falsa. */
export function staleBanks(data: FinanceData, now = new Date()): StaleBank[] {
  if (data.demo) return [];
  const out = new Map<string, StaleBank>();
  for (const i of data.items) {
    const broken = /ERROR|WAITING|INVALID/i.test(i.status || "");
    const at = i.lastUpdatedAt ? new Date(i.lastUpdatedAt) : undefined;
    if (!broken && (!at || now.getTime() - at.getTime() <= HOURS * 3600e3)) continue;
    const name = i.institution && i.institution !== "?" ? i.institution : "Uma das suas contas";
    const since = at ? `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}` : undefined;
    const had = out.get(name);
    if (!had || (since && had.since && since < had.since)) out.set(name, { name, since });
  }
  return [...out.values()];
}
export const staleText = (l: StaleBank[]) => {
  const names = l.map((x) => x.name).join(", ").replace(/, ([^,]*)$/, " e $1");
  const since = l.map((x) => x.since).filter(Boolean).sort()[0];
  return `${names} sem dados novos${since ? ` desde ${since.slice(8)}/${since.slice(5, 7)}` : ""}`;
};
