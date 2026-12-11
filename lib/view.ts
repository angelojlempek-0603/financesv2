import type { FinanceData } from "./types";
import type { Settings } from "./settings";
import { descKey } from "./forecast";
import { markTransfers } from "./transfers";

/** Aplica suas escolhas (contas ocultas, categorias, regras, notas) e detecta transferências internas. */
export function buildView(data: FinanceData, settings: Settings): FinanceData {
  const hidden = new Set(settings.hiddenAccounts);
  const { notes, catOverride } = settings;
  const rules = new Map((settings.rules || []).map((r) => [r.key, r.category]));
  const accounts = data.accounts.filter((a) => !hidden.has(a.id));
  const txs = data.transactions
    .filter((t) => !hidden.has(t.accountId))
    .map((t) => {
      // prioridade: escolha feita na transação > regra para descrições parecidas > Pluggy
      const cat = catOverride[t.id] || (rules.size ? rules.get(descKey(t.merchant || t.description)) : undefined);
      if (!notes[t.id] && !cat) return t;
      return { ...t, note: notes[t.id], category: cat || t.category, originalCategory: cat ? t.category : undefined };
    });
  return { ...data, accounts, transactions: markTransfers(txs, accounts), bills: data.bills.filter((b) => !hidden.has(b.accountId)) };
}
