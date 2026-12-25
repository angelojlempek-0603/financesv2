import { ADJUST_CAT, allBenefitTx } from "./benefit";
import type { FinanceData, Receivable, Transaction } from "./types";
import type { Settings } from "./settings";
import { addMonths, cleanName, descKey, installmentKey, monthsBetween } from "./forecast";
import { markTransfers } from "./transfers";
import { applyMyCats } from "./cats";
import { smartCategory } from "./categorize";
import { LOAN_BACK_CAT, markLoanPayments, personKey, personOf, vacationExtra, type Vacation } from "./debt";
import { REFUND_CAT, isInternal, isSalary } from "./analytics";

const BANKS: [RegExp, string][] = [
  [/nu pagamentos|nubank|nu financeira/i, "Nubank"], [/bradesco/i, "Bradesco"], [/ita[uú]/i, "Itaú"], [/porto ?bank|portoseg|porto seguro/i, "Porto Bank"],
  [/santander/i, "Santander"], [/banco do brasil/i, "Banco do Brasil"], [/caixa econ/i, "Caixa"], [/\binter\b/i, "Inter"], [/c6/i, "C6 Bank"], [/btg/i, "BTG"], [/mercado pago/i, "Mercado Pago"], [/picpay/i, "PicPay"],
];
const prettyBank = (name: string) => BANKS.find(([re]) => re.test(name))?.[1];
/** Pelo Meu Pluggy todas as conexões chegam com o nome "MeuPluggy": descobre o banco pelo nome das contas. */
function bankNames(data: FinanceData) {
  const out = new Map<string, string>();
  for (const a of data.accounts) {
    const n = prettyBank(a.name);
    if (n && !out.has(a.itemId)) out.set(a.itemId, n);
  }
  return out;
}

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
  const bank = bankNames(data);
  const items = data.items.map((i) => ({ ...i, institution: bank.get(i.id) || i.institution }));
  const accounts = [...data.accounts.filter((a) => !hidden.has(a.id)).map((a) => ({ ...a, institution: bank.get(a.itemId) || a.institution, name: a.type === "BANK" ? prettyBank(a.name) || a.name : a.name })), ...benefitAccounts.filter((a) => !hidden.has(a.id))];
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
  const txs: Transaction[] = [...data.transactions, ...benefitTxs]
    .filter((t) => !hidden.has(t.accountId))
    .map((t) => {
      // prioridade: escolha feita na transação > regra para descrições parecidas > Pluggy
      const rule = rules.size ? rules.get(descKey(t.merchant || t.description)) : undefined;
      // "Devolução de empréstimo" era o nome antigo da categoria; pagamento de empréstimo vale só no gasto marcado, nunca por regra
      const cat = catOverride[t.id] === "Devolução de empréstimo" ? LOAN_BACK_CAT : catOverride[t.id] || (rule === LOAN_BACK_CAT ? undefined : rule);
      if (!cat && t.internal === undefined && t.accountId && t.amount < 0) {
        // corrige a categoria pelo nome da loja quando você não escolheu outra
        const smart = smartCategory(t);
        if (smart !== t.category && (!isInternal(t) || /credit card payment/i.test(t.category))) return { ...t, note: notes[t.id], category: smart };
      }
      if (!notes[t.id] && !cat) return t;
      return { ...t, note: notes[t.id], category: cat || t.category, originalCategory: cat ? t.category : undefined };
    });
  const names = [...(data.ownNames || []), ...(settings.myNames || "").split(",").map((n) => n.trim()).filter(Boolean)];
  const paid = settle(markLoanPayments(applyMyCats(markPaidBack(markRefunds(markTransfers(txs, accounts, names), data).map(tidyName), settings), settings), settings.plan?.debts || []), settings);
  return { ...data, items, accounts, receivables: paid.receivables, transactions: holdVacation(shiftSalary(paid.txs), settings.plan?.vacations || []), bills: data.bills.filter((b) => !hidden.has(b.accountId)) };
}

/** Pix de quem você marcou como reembolso. O gasto adiantado já está no cartão; o que volta abate dele. */
function markPaidBack(txs: Transaction[], settings: Settings): Transaction[] {
  const who = new Set((settings.plan?.refunders || []).map((r) => personKey(r.who)));
  if (!who.size) return txs;
  return txs.map((t) => (t.amount > 0 && !t.refund && !t.originalCategory && !isInternal(t) && !isSalary(t) && who.has(personOf(t)) ? { ...t, refund: true, category: REFUND_CAT } : t));
}

/**
 * Gastos marcados como "vão me devolver". Saem dos seus gastos na hora e viram um valor a receber.
 * Cada Pix de reembolso quita o que você marcou para receber naquele mês (ou antes, se atrasou), do mais antigo para o mais novo.
 * O que sobra do Pix abate dos gastos, como os reembolsos sem marcação.
 */
function settle(txs: Transaction[], settings: Settings): { txs: Transaction[]; receivables: Receivable[] } {
  const marks = settings.reimb || {};
  const rules = new Map((settings.reimbRules || []).map((r) => [r.key, r]));
  if (!Object.keys(marks).length && !rules.size) return { txs, receivables: [] };
  const markOf = (t: Transaction) => {
    const m = marks[t.id];
    const r = rules.size ? rules.get(descKey(t.merchant || t.description)) : undefined;
    const by = r && t.date.slice(0, 10) >= r.since && (t.totalInstallments || 1) < 2 ? { who: r.who, amount: Math.round(-t.amount * r.part * 100) / 100 } : undefined;
    return m?.off ? undefined : m || by ? { ...by, ...m } : undefined;
  };
  const cents = (v: number) => Math.round(v * 100) / 100;
  const list: (Receivable & { out: boolean })[] = [];
  const share = new Map<string, { id: string; part: number }>(); // transação (ou compra parcelada) -> quanto dela volta
  const once = new Set<string>(); // mesma compra parcelada marcada em duas parcelas: conta uma vez
  for (const t of txs) {
    const m = t.amount < 0 ? markOf(t) : undefined;
    if (!m || t.amount >= 0 || isInternal(t)) continue;
    const n = (t.totalInstallments || 1) > 1 ? t.totalInstallments! : 1;
    if (n > 1) { const k = installmentKey(t); if (once.has(k)) continue; once.add(k); }
    const total = -t.amount * n; // compra parcelada: quem devolve paga a compra inteira
    const want = cents(Math.min(m.amount ?? total, total));
    if (want <= 0) continue;
    const part = want / total;
    const out = n === 1 || part > 0.995; // parte de uma compra parcelada só abate quando o dinheiro volta
    list.push({ id: t.id, name: cleanName(t.description), date: t.purchaseDate || t.date.slice(0, 10), who: m.who ? personKey(m.who) : undefined, month: m.month, group: m.group, want, left: m.got ? 0 : want, manual: m.got || undefined, out });
    if (out) share.set(n > 1 ? installmentKey(t) : t.id, { id: t.id, part });
  }
  const due = (x: Receivable) => x.month || addMonths(x.date.slice(0, 7), 1);
  list.sort((a, b) => due(a).localeCompare(due(b)) || a.date.localeCompare(b.date));
  const skip = new Set(settings.reimbSkip || []);
  const used = new Map<string, number>();
  const byHand = new Map(list.filter((x) => x.manual).map((x) => [x.id, x.want])); // marcados como recebidos: o Pix deles também não abate de novo
  const pix = txs.filter((t) => t.refund && t.category === REFUND_CAT && !skip.has(t.id)).sort((a, b) => a.date.localeCompare(b.date));
  const rests = new Map(pix.map((r) => [r.id, r.amount]));
  const pay = (r: Transaction, x: (typeof list)[number], open: number) => {
    const take = cents(Math.min(rests.get(r.id)!, open));
    rests.set(r.id, cents(rests.get(r.id)! - take));
    if (x.out && take > 0) used.set(r.id, cents((used.get(r.id) || 0) + take));
    return take;
  };
  const mine = (r: Transaction, x: Receivable) => rests.get(r.id)! > 0.01 && x.date <= r.date.slice(0, 10) && (!x.who || x.who === personOf(r));
  for (const r of pix)
    for (const x of list) if (x.left > 0.01 && mine(r, x) && (!x.month || x.month <= r.date.slice(0, 7))) x.left = cents(x.left - pay(r, x, x.left));
  for (const r of pix)
    for (const x of list) { const open = byHand.get(x.id) || 0; if (open > 0.01 && mine(r, x)) byHand.set(x.id, cents(open - pay(r, x, open))); }
  const done = new Map(list.map((x) => [x.id, x.left <= 0.5]));
  const out = txs.flatMap((t): Transaction[] => {
    const q = used.get(t.id);
    if (q) return t.amount - q < 0.5 ? [{ ...t, settles: true }] : [{ ...t, amount: cents(t.amount - q), whole: t.amount }, { ...t, id: `${t.id}#s`, amount: q, whole: t.amount, settles: true }];
    if (t.amount >= 0) return [t];
    const s = share.get((t.totalInstallments || 1) > 1 ? installmentKey(t) : t.id);
    if (!s) return [t];
    const reimb = done.get(s.id) ? ("ok" as const) : ("pendente" as const);
    if (s.part > 0.995) return [{ ...t, reimb }];
    const back = cents(t.amount * s.part);
    return [{ ...t, amount: cents(t.amount - back), whole: t.amount }, { ...t, id: `${t.id}#r`, amount: back, whole: t.amount, reimb }];
  });
  return { txs: out, receivables: list.map(({ out: _, ...x }) => x) };
}

/** Salário cheio que cai nos 3 últimos dias do mês é o do mês seguinte (quando o dia 1º não é útil o banco adianta). */
function shiftSalary(txs: Transaction[]): Transaction[] {
  const sal = txs.filter((t) => t.amount > 500 && isSalary(t) && !isInternal(t));
  if (sal.length < 3) return txs;
  const sorted = sal.map((t) => t.amount).sort((a, b) => a - b);
  const typical = sorted[Math.floor(sorted.length / 2)];
  const moved = new Map<string, string>();
  for (const t of sal) {
    const [y, m, d] = t.date.slice(0, 10).split("-").map(Number);
    if (t.amount >= typical * 0.75 && d >= new Date(y, m, 0).getDate() - 2) moved.set(t.id, addMonths(t.date.slice(0, 7), 1));
  }
  return moved.size ? txs.map((t) => (moved.has(t.id) ? { ...t, incomeMonth: moved.get(t.id) } : t)) : txs;
}

/** Separa o adiantamento das férias: o terço é dinheiro a mais no mês, o resto completa o salário seguinte. */
function holdVacation(txs: Transaction[], list: Vacation[]): Transaction[] {
  const sal = txs.filter((t) => t.amount > 300 && isSalary(t) && !isInternal(t));
  if (!list.length || sal.length < 3) return txs;
  const typical = sal.map((t) => t.amount).sort((a, b) => a - b)[Math.floor(sal.length / 2)];
  const lastDay = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate();
  const split = new Map<string, { extra: number; month: string }>();
  const late = new Map<string, string>();
  const full = (n: number) => Math.abs(n - typical) <= typical * 0.05;
  for (const v of list) {
    const pay = v.pay ?? v.est;
    if (!pay) continue;
    const prev = addMonths(v.month, -1);
    // o dinheiro cai até dois dias antes das férias: para quem sai no começo do mês, ainda no mês anterior
    const from = `${prev}-${String(lastDay(prev) - 5).padStart(2, "0")}`;
    const hit = sal
      .filter((t) => !split.has(t.id) && t.date.slice(0, 10) >= from && t.date.slice(0, 7) <= v.month && Math.abs(t.amount - pay) <= pay * 0.15 && (!full(t.amount) || full(pay)))
      .sort((a, b) => Math.abs(a.amount - pay) - Math.abs(b.amount - pay))[0];
    if (!hit) continue;
    split.set(hit.id, { extra: vacationExtra(v, hit.amount), month: v.month });
    // o salário menor que cai nos últimos dias do mês é o do mês seguinte (em novembro pode ser o 13º)
    const small = v.month.endsWith("-11") ? undefined : sal.find((t) => t.id !== hit.id && !t.incomeMonth && t.date.slice(0, 7) === v.month && Number(t.date.slice(8, 10)) >= lastDay(v.month) - 2 && t.amount >= typical * 0.3);
    if (small) late.set(small.id, addMonths(v.month, 1));
  }
  if (!split.size) return txs;
  return txs.flatMap((t): Transaction[] => {
    const s = split.get(t.id);
    if (!s) return [late.has(t.id) ? { ...t, incomeMonth: late.get(t.id) } : t];
    const month = s.month === t.date.slice(0, 7) ? undefined : s.month;
    return [
      { ...t, amount: s.extra, whole: t.amount, incomeMonth: month, vac: "extra" },
      { ...t, id: `${t.id}#f`, amount: Math.round((t.amount - s.extra) * 100) / 100, whole: t.amount, incomeMonth: addMonths(s.month, 1), vac: "held" },
    ];
  });
}

/** "Pagamento efetuado|CLARO" aparece só como "CLARO" (feito no fim: as regras acima usam o texto original). */
const tidyName = (t: Transaction): Transaction => (/^(Pagamento efetuado|Transfer[eê]ncia (enviada|recebida)[^|]*|Compra no d[eé]bito[^|]*)\|./i.test(t.description) ? { ...t, description: cleanName(t.description) } : t);

/**
 * Créditos no cartão que não são pagamento (estorno, desconto de antecipação) abatem dos gastos em vez de virar renda.
 * Alguns bancos datam o estorno no dia da compra original, meses antes: aí vale a data da fatura em que ele entrou.
 */
function markRefunds(txs: Transaction[], data: FinanceData): Transaction[] {
  const credit = new Set(data.accounts.filter((a) => a.type === "CREDIT").map((a) => a.id));
  const due = new Map(data.bills.map((b) => [b.id, b.dueDate.slice(0, 7)]));
  const lastInBill = new Map<string, string>();
  for (const t of txs)
    if (t.billId && t.amount < 0 && !(t.installmentNumber && t.installmentNumber > 1) && (lastInBill.get(t.billId) || "") < t.date) lastInBill.set(t.billId, t.date);
  return txs.map((t) => {
    if (t.amount <= 0 || !credit.has(t.accountId) || isInternal(t)) return t;
    const dueKey = t.billId ? due.get(t.billId) : undefined;
    const late = dueKey ? monthsBetween(t.date.slice(0, 7), dueKey) >= 3 : false;
    return { ...t, refund: true, date: (late && lastInBill.get(t.billId!)) || t.date };
  });
}
