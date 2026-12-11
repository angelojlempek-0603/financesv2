import type { Account, Transaction } from "./types";
import { isInternal } from "./analytics";

/**
 * Acha transferências entre suas próprias contas que a Pluggy não marcou:
 * saída numa conta e entrada do mesmo valor em outra conta sua em até 2 dias.
 */
export function markTransfers(txs: Transaction[], accounts: Account[]): Transaction[] {
  const bank = new Set(accounts.filter((a) => a.type === "BANK").map((a) => a.id));
  const cand = txs.filter((t) => bank.has(t.accountId) && !t.originalCategory && !isInternal(t));
  const credits = new Map<number, Transaction[]>();
  for (const t of cand)
    if (t.amount > 0) {
      const k = Math.round(t.amount * 100);
      if (!credits.has(k)) credits.set(k, []);
      credits.get(k)!.push(t);
    }
  const marked = new Set<string>();
  const looksTransfer = (t: Transaction) => /PIX|TED|DOC|TRANSF|TRANSFER/i.test(`${t.description} ${t.category}`);
  for (const d of cand) {
    if (d.amount >= 0 || marked.has(d.id)) continue;
    const list = credits.get(Math.round(-d.amount * 100));
    if (!list) continue;
    const dd = new Date(d.date).getTime();
    const match = list.find(
      (c) => !marked.has(c.id) && c.accountId !== d.accountId && Math.abs(new Date(c.date).getTime() - dd) <= 2 * 864e5 && (looksTransfer(c) || looksTransfer(d)),
    );
    if (match) {
      marked.add(d.id);
      marked.add(match.id);
    }
  }
  if (!marked.size) return txs;
  return txs.map((t) => (marked.has(t.id) ? { ...t, internal: true, internalReason: "saída e entrada do mesmo valor entre contas suas (até 2 dias)" } : t));
}
