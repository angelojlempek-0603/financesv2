import type { Account, Transaction } from "./types";
import { isInternal } from "./analytics";
import { EXT_CARD_CAT } from "./categorize";

const CARD_PAY = /credit card payment|pagamento de fatura/i;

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
      if (type.get(t.accountId) !== "BANK" || !editable(t) || t.notSelf || isInternal(t)) continue;
      const d = norm(t.description);
      if (names.some((n) => d.includes(n))) reason.set(t.id, "seu nome na descrição do PIX/TED");
    }

  const internalNow = (t: Transaction) => reason.has(t.id) || isInternal(t);

  // 2) pares de mesmo valor entre contas suas
  const credits = new Map<number, Transaction[]>();
  for (const t of txs)
    // vale e dinheiro lançados à mão não fazem par com as contas do banco
    if (t.amount > 0 && editable(t) && !t.notSelf && type.get(t.accountId) !== "BENEFIT") {
      const k = Math.round(t.amount * 100);
      if (!credits.has(k)) credits.set(k, []);
      credits.get(k)!.push(t);
    }
  const used = new Set<string>();
  const looksTransfer = (t: Transaction) => /PIX|TED|DOC|TRANSF|PAGTO|PAGAMENTO RECEBIDO/i.test(`${t.description} ${t.category}`);
  // quem já é pagamento de cartão procura o par primeiro, para um PIX de mesmo valor não tomar o lugar
  const ordered = [...txs].sort((a, b) => Number(isInternal(b)) - Number(isInternal(a)));
  for (const d of ordered) {
    if (d.amount >= 0 || !editable(d) || type.get(d.accountId) !== "BANK" || used.has(d.id)) continue;
    const list = credits.get(Math.round(-d.amount * 100));
    if (!list) continue;
    const dd = new Date(d.date).getTime();
    const match = list.find((c) => {
      if (used.has(c.id) || c.accountId === d.accountId) return false;
      // quem recebeu é outra pessoa/empresa: só pode ser seu se for o banco do cartão recebendo a fatura
      if (d.notSelf && type.get(c.accountId) !== "CREDIT") return false;
      if (Math.abs(new Date(c.date).getTime() - dd) > 3 * 864e5) return false;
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
  // 3) dinheiro que entrou e saiu da mesma conta sem ser gasto nem renda
  const byDayAmount = (t: Transaction, days: number, same: (o: Transaction) => boolean) =>
    txs.find((o) => o.id !== t.id && o.accountId === t.accountId && Math.abs(o.amount + t.amount) < 0.005 && !reason.has(o.id) &&
      Math.abs(new Date(o.date).getTime() - new Date(t.date).getTime()) <= days * 864e5 && same(o));
  for (const t of txs) {
    if (t.amount <= 0 || !editable(t) || type.get(t.accountId) !== "BANK") continue;
    const d = norm(t.description);
    // banco lançou, estornou e relançou
    if (/REGULARIZACAO/.test(d)) {
      const o = byDayAmount(t, 3, (x) => /REGULARIZACAO/.test(norm(x.description)));
      if (o) { reason.set(t.id, "acerto do próprio banco (lançou e desfez)"); reason.set(o.id, "acerto do próprio banco (lançou e desfez)"); }
    }
    // Pix no crédito: o gasto de verdade é a compra que aparece na fatura do cartão
    if (/VALOR ADICIONADO NA CONTA POR CARTAO/.test(d)) {
      const o = byDayAmount(t, 1, () => true);
      reason.set(t.id, "Pix pago com o cartão de crédito (o gasto está na fatura)");
      if (o) reason.set(o.id, "Pix pago com o cartão de crédito (o gasto está na fatura)");
    }
  }

  // 4) pagamento de fatura de um cartão que não está conectado: as compras dele não chegam aqui,
  //    então o pagamento é o gasto. Sem isso o dinheiro sumiria das contas.
  const external = new Set<string>();
  const cardItems = new Set(accounts.filter((a) => a.type === "CREDIT").map((a) => a.itemId));
  const itemOf = new Map(accounts.map((a) => [a.id, a.itemId]));
  for (const d of txs) {
    if (d.amount >= 0 || type.get(d.accountId) !== "BANK" || used.has(d.id)) continue;
    const isBillPay = d.category === EXT_CARD_CAT || CARD_PAY.test(d.category);
    if (!isBillPay) continue;
    const ownBank = cardItems.has(itemOf.get(d.accountId) || "") && /^PAGAMENTO DE FATURA$|GASTOS CARTAO DE CREDITO|PAGTO ANTEC/.test(norm(d.description));
    if (ownBank) continue; // cartão do mesmo banco; o crédito pode só não ter chegado ainda
    // compra comum que a Pluggy chamou de pagamento de fatura continua sendo compra
    external.add(d.id);
  }
  if (!reason.size && !external.size) return txs;
  const isPurchase = (t: Transaction) => /COMPRA NO DEBITO/.test(norm(t.description));
  return txs.map((t) =>
    external.has(t.id)
      ? { ...t, internal: false, originalCategory: undefined, category: isPurchase(t) ? (CARD_PAY.test(t.category) ? "Shopping" : t.category) : EXT_CARD_CAT }
      : reason.has(t.id) ? { ...t, internal: true, internalReason: reason.get(t.id) } : t);
}
