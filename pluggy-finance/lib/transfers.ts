import type { Account, Transaction } from "./types";
import { isInternal } from "./analytics";

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();

/**
 * Acha movimentações entre suas próprias contas que a Pluggy não marcou:
 * 1) PIX/TED com o seu nome na descrição (o Bradesco, por exemplo, não informa o CPF de quem recebe);
 * 2) saída numa conta e entrada do mesmo valor em outra conta ou cartão seu em até 3 dias
 *    (inclusive quando um dos lados já foi reconhecido, e pagamento de fatura via PIX/débito).
 */
export function markTransfers(txs: Transaction[], accounts: Account[], ownNames: string[] = []): Transaction[] {
  const type = new Map(accounts.map((a) => [a.id, a.type]));
  const names = ownNames.map(norm).filter((n) => n.length >= 5);
  const reason = new Map<string, string>();
  const editable = (t: Transaction) => !t.originalCategory; // escolha sua sempre vence

  // 1) seu nome na descrição
  if (names.length)
    for (const t of txs) {
      if (type.get(t.accountId) !== "BANK" || !editable(t) || isInternal(t)) continue;
      const d = norm(t.description);
      if (names.some((n) => d.includes(n))) reason.set(t.id, "seu nome na descrição do PIX/TED");
    }

  const internalNow = (t: Transaction) => reason.has(t.id) || isInternal(t);

  // 2) pares de mesmo valor entre contas suas
  const credits = new Map<number, Transaction[]>();
  for (const t of txs)
    // vale e dinheiro lançados à mão não fazem par com as contas do banco
    if (t.amount > 0 && editable(t) && type.get(t.accountId) !== "BENEFIT") {
      const k = Math.round(t.amount * 100);
      if (!credits.has(k)) credits.set(k, []);
      credits.get(k)!.push(t);
    }
  const used = new Set<string>();
  const looksTransfer = (t: Transaction) => /PIX|TED|DOC|TRANSF|PAGTO|PAGAMENTO RECEBIDO/i.test(`${t.description} ${t.category}`);
  for (const d of txs) {
    if (d.amount >= 0 || !editable(d) || type.get(d.accountId) !== "BANK" || used.has(d.id)) continue;
    const list = credits.get(Math.round(-d.amount * 100));
    if (!list) continue;
    const dd = new Date(d.date).getTime();
    const match = list.find((c) => {
      if (used.has(c.id) || c.accountId === d.accountId) return false;
      if (Math.abs(new Date(c.date).getTime() - dd) > 3 * 864e5) return false;
      if (internalNow(c) && internalNow(d)) return false; // já resolvido
      return internalNow(c) || internalNow(d) || type.get(c.accountId) === "CREDIT" || looksTransfer(c) || looksTransfer(d);
    });
    if (match) {
      used.add(d.id);
      used.add(match.id);
      const why = type.get(match.accountId) === "CREDIT" ? "pagamento do cartão (mesmo valor saiu da conta e entrou no cartão)" : "saída e entrada do mesmo valor entre contas suas";
      if (!internalNow(d)) reason.set(d.id, why);
      if (!internalNow(match)) reason.set(match.id, why);
    }
  }
  if (!reason.size) return txs;
  return txs.map((t) => (reason.has(t.id) ? { ...t, internal: true, internalReason: reason.get(t.id) } : t));
}
