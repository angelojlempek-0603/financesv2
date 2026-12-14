import { ADJUST_CAT, allBenefitTx } from "./benefit";
import type { FinanceData, Transaction } from "./types";
import type { Settings } from "./settings";
import { descKey } from "./forecast";
import { markTransfers } from "./transfers";

/** Aplica suas escolhas (contas ocultas, categorias, regras, notas) e detecta transferências internas. */
export function buildView(data: FinanceData, settings: Settings): FinanceData {
  const hidden = new Set(settings.hiddenAccounts);
  const { notes, catOverride } = settings;
  const rules = new Map((settings.rules || []).map((r) => [r.key, r.category]));
  // pagamentos de financiamento cadastrado ganham a categoria "Financiamento"
  for (const b of settings.bills) if (b.kind === "financiamento" && b.matchKey && !rules.has(b.matchKey)) rules.set(b.matchKey, "Financiamento");
  const allBenefit = allBenefitTx(settings);
  const benefitAccounts = (settings.benefitCards || []).map((c) => {
    const txs = allBenefit.filter((t) => t.cardId === c.id);
    return {
      id: c.id, itemId: "manual", institution: "Lançado por você", name: c.name, type: "BENEFIT" as const, subtype: c.kind,
      balance: Math.round(txs.reduce((x, t) => x + t.amount, 0) * 100) / 100,
    };
  });
  const accounts = [...data.accounts.filter((a) => !hidden.has(a.id)), ...benefitAccounts.filter((a) => !hidden.has(a.id))];
  const benefitTxs = allBenefit
    .filter((t) => !hidden.has(t.cardId) && benefitAccounts.some((a) => a.id === t.cardId))
    .map((t) => {
      const kind = settings.benefitCards.find((c) => c.id === t.cardId)?.kind;
      const fallback = t.amount > 0 ? (kind === "dinheiro" ? "Renda extra" : "Benefício") : kind === "alimentacao" ? "Groceries" : kind === "refeicao" ? "Eating out" : "Sem categoria";
      const tx: Transaction = { id: t.id, accountId: t.cardId, date: `${t.date}T12:00:00.000Z`, description: t.description, amount: t.amount, category: t.category || fallback };
      // acerto de saldo não é gasto nem renda
      if (t.category === ADJUST_CAT) { tx.internal = true; tx.internalReason = "acerto do saldo do vale/dinheiro"; }
      return tx;
    });
  const txs = [...data.transactions, ...benefitTxs]
    .filter((t) => !hidden.has(t.accountId))
    .map((t) => {
      // prioridade: escolha feita na transação > regra para descrições parecidas > Pluggy
      const cat = catOverride[t.id] || (rules.size ? rules.get(descKey(t.merchant || t.description)) : undefined);
      if (!notes[t.id] && !cat) return t;
      return { ...t, note: notes[t.id], category: cat || t.category, originalCategory: cat ? t.category : undefined };
    });
  return { ...data, accounts, transactions: (markTransfers(txs, accounts, [...(data.ownNames || []), ...(settings.myNames || "").split(",").map((n) => n.trim()).filter(Boolean)])), bills: data.bills.filter((b) => !hidden.has(b.accountId)) };
}
