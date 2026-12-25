import type { Account, FinanceData, Transaction } from "./types";
import type { Settings } from "./settings";
import { EXT_CARD_CAT } from "./categorize";
import { eventLeft, planEvents } from "./cats";
import { eventIn, homeCosts, monthlyIn, payersOf, up, isCondo, payoffOf, salaryIn, settled } from "./debt";
import { REFUND_CAT, brl, catPt, incomeMonth, isFuture, isInternal, monthKey } from "./analytics";

// ---------- datas ----------
export function addMonths(key: string, n: number) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export const monthsBetween = (a: string, b: string) => {
  const [y1, m1] = a.split("-").map(Number);
  const [y2, m2] = b.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
};
export const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
function dayIn(key: string, day: number) {
  const [y, m] = key.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return new Date(y, m - 1, Math.min(day, last), 12);
}
const startOfToday = () => {
  const t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate(), 12);
};

// ---------- ciclo do cartão ----------
export interface Cycle {
  closeDay: number;
  dueDay: number;
  source: "config" | "banco" | "histórico" | "padrão";
  /** dia que você informou, quando o histórico das faturas mostrou outro */
  informed?: number;
}

/** Dia do mês de uma data da Pluggy, sem erro de fuso (as datas vêm em UTC). */
const dayOfIso = (iso: string) => Number(iso.slice(8, 10));
/** Data da transação ao meio-dia local, para não "voltar" um dia por causa do fuso. */
export const txDate = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`);
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/**
 * Descobre o último dia de compras de cada fatura pelo histórico: testa todos os dias do mês e fica
 * com o que mais acerta em que fatura cada compra antiga realmente caiu (a Pluggy informa isso
 * para as faturas fechadas).
 */
function learnCycle(a: Account, data?: FinanceData) {
  if (!data) return {};
  const bills = data.bills.filter((b) => b.accountId === a.id).sort((x, y) => y.dueDate.localeCompare(x.dueDate)).slice(0, 8);
  const dueDay = bills.length >= 2 ? median(bills.map((b) => dayOfIso(b.dueDate))) : undefined;
  if (!dueDay) return {};
  const due = new Map(bills.map((b) => [b.id, b.dueDate.slice(0, 7)]));
  const sample = data.transactions.filter(
    (t) => t.accountId === a.id && t.amount < 0 && t.billId && due.has(t.billId) && !(t.installmentNumber && t.installmentNumber > 1),
  );
  const errors = (closeDay: number) =>
    sample.filter((t) => dueMonthFor(txDate(t.date), { closeDay, dueDay, source: "histórico" }) !== due.get(t.billId!)).length;
  if (sample.length < 15) return { dueDay };
  const scores = Array.from({ length: 31 }, (_, k) => ({ day: k + 1, e: errors(k + 1) }));
  const best = Math.min(...scores.map((x) => x.e));
  const tied = scores.filter((x) => x.e === best).map((x) => x.day);
  return { dueDay, closeDay: tied[Math.floor(tied.length / 2)], errors, best };
}

export function cardCycle(a: Account, s: Settings, data?: FinanceData): Cycle {
  const cfg = s.cards[a.id] || {};
  const bankClose = a.balanceCloseDate ? dayOfIso(a.balanceCloseDate) : undefined;
  const bankDue = a.balanceDueDate ? dayOfIso(a.balanceDueDate) : undefined;
  const learned = learnCycle(a, data);
  const dueDay = cfg.dueDay ?? bankDue ?? learned.dueDay ?? (bankClose ? ((bankClose + 6) % 28) + 1 : 10);
  // o dia informado vale, a não ser que o histórico das suas faturas mostre claramente outro
  const contradicted = Boolean(cfg.closeDay && learned.errors && learned.errors(cfg.closeDay) > learned.best + 5);
  if (contradicted) return { closeDay: learned.closeDay!, dueDay, source: "histórico", informed: cfg.closeDay };
  const closeDay = cfg.closeDay ?? bankClose ?? learned.closeDay ?? (dueDay > 7 ? dueDay - 7 : dueDay + 21);
  const source = cfg.closeDay || cfg.dueDay ? "config" : bankClose ? "banco" : learned.closeDay ? "histórico" : bankDue ? "banco" : "padrão";
  return { closeDay, dueDay, source };
}

/** Mês (YYYY-MM) do vencimento da fatura em que uma compra feita em `date` cai. */
export function dueMonthFor(date: Date, c: Cycle) {
  let closeKey = keyOf(date);
  if (date.getDate() > c.closeDay) closeKey = addMonths(closeKey, 1);
  return c.dueDay > c.closeDay ? closeKey : addMonths(closeKey, 1);
}
export function closeDateFor(dueKey: string, c: Cycle) {
  const closeKey = c.dueDay > c.closeDay ? dueKey : addMonths(dueKey, -1);
  return dayIn(closeKey, c.closeDay);
}
export const dueDateFor = (dueKey: string, c: Cycle) => dayIn(dueKey, c.dueDay);

const stripInst = (s: string) => s.replace(/\s*(PARC(ELA)?\s*)?\d{1,2}\s*\/\s*\d{1,2}\s*$/i, "").trim();

/**
 * Identifica a compra parcelada: pela data da compra que o banco informa (as parcelas podem vir
 * com centavos de diferença, ex.: 426,38 e 426,36); sem ela, pela descrição e valor arredondado.
 */
export function installmentKey(t: Transaction) {
  const name = stripInst(t.description).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
  return t.purchaseDate
    ? `${t.accountId}|${t.purchaseDate}|${t.totalInstallments}|${name}`
    : `${t.accountId}|${name}|${t.totalInstallments}|${Math.round(Math.abs(t.amount))}`;
}

/** Atribui cada transação de cartão a uma fatura (mês de vencimento). */
function assignCardTx(txs: Transaction[], c: Cycle, billDue: Map<string, string>) {
  const out = new Map<string, string>(); // txId -> dueKey
  const groups = new Map<string, Transaction[]>();
  for (const t of txs) {
    // a Pluggy já diz a fatura: usa o vencimento dela
    const official = t.billId ? billDue.get(t.billId) : undefined;
    if (t.totalInstallments && t.totalInstallments > 1 && t.installmentNumber) {
      const k = installmentKey(t);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(t);
      if (official) out.set(t.id, official);
    } else {
      out.set(t.id, official ?? dueMonthFor(txDate(t.date), c));
    }
  }
  // A Pluggy marca com billId as compras das faturas já fechadas. Uma compra sem billId que o
  // ciclo jogaria na última fatura fechada na verdade ficou para a fatura seguinte
  // (ex.: compras no próprio dia do fechamento).
  const billed = new Set(txs.filter((t) => t.billId && billDue.has(t.billId)).map((t) => billDue.get(t.billId!)!));
  const lastClosed = [...billed].sort().pop();
  if (lastClosed)
    for (const t of txs) {
      if (t.billId || isFuture(t)) continue;
      if (out.get(t.id) === lastClosed) out.set(t.id, addMonths(lastClosed, 1));
    }
  for (const g of groups.values()) {
    // alguns bancos repetem a data da compra original em todas as parcelas
    const sameDate = g.length > 1 && g.every((t) => t.date.slice(0, 10) === g[0].date.slice(0, 10));
    for (const t of g) {
      if (out.has(t.id)) continue;
      const base = dueMonthFor(txDate(t.date), c);
      let k = sameDate ? addMonths(base, t.installmentNumber! - 1) : base;
      if (lastClosed && k === lastClosed && !isFuture(t)) k = addMonths(lastClosed, 1);
      out.set(t.id, k);
    }
  }
  return { out, groups };
}

export interface CardBill {
  dueKey: string;
  dueDate: Date;
  closeDate: Date;
  posted: number; // já lançado
  installments: number; // parcelas previstas ainda não lançadas
  estimated: number; // estimativa de gastos que ainda vão entrar
  paidEarly: number; // pagamentos antecipados desta fatura (já saíram da conta)
  net: number; // total da fatura, antes dos pagamentos feitos depois do fechamento
  credit: number; // crédito que sobrou da fatura anterior (estorno maior que as compras)
  paid: number; // quanto já foi pago depois do fechamento
  known: number; // o que ainda falta pagar (negativo = crédito a seu favor)
  total: number; // valor usado na previsão
  overridden: boolean; // valor informado por você
  status: "fechada" | "aberta" | "futura";
  txs: Transaction[];
}

/** Uma compra parcelada com parcelas ainda por cair. */
export interface InstallmentPlan {
  description: string;
  category: string;
  accountId: string;
  value: number; // valor da parcela
  total: number; // total de parcelas
  paid: number; // última parcela já lançada (até hoje)
  remaining: number;
  totalLeft: number;
  byDue: Record<string, number>; // mês de vencimento (AAAA-MM) -> valor
}

export interface CardForecast {
  account: Account;
  cycle: Cycle;
  avgVariable: number;
  detectedAvg: number;
  bills: CardBill[];
  plans: InstallmentPlan[]; // da fatura aberta/fechada a vencer em diante
}

export function cardForecast(data: FinanceData, s: Settings, months = 6): CardForecast[] {
  const today = startOfToday();
  return data.accounts
    .filter((a) => a.type === "CREDIT")
    .map((a) => {
      const cycle = cardCycle(a, s, data);
      const txs = data.transactions.filter((t) => t.accountId === a.id && !isInternal(t));
      const billDue = new Map(data.bills.filter((b) => b.accountId === a.id).map((b) => [b.id, b.dueDate.slice(0, 7)]));
      const { out, groups } = assignCardTx(txs, cycle, billDue);

      // pagamentos que entraram no cartão, por data
      const payments = data.transactions
        .filter((t) => t.accountId === a.id && t.amount > 0 && isInternal(t) && !isFuture(t))
        .map((t) => ({ at: txDate(t.date).getTime(), v: t.amount }));
      const paidBetween = (from: Date, to: Date) => payments.filter((p) => p.at > from.getTime() && p.at <= to.getTime()).reduce((x, p) => x + p.v, 0);
      const officialOf = (k: string) => data.bills.find((b) => b.accountId === a.id && b.dueDate.slice(0, 7) === k);

      // primeira fatura ainda não vencida
      let first = dueMonthFor(today, cycle);
      const prev = addMonths(first, -1);
      if (dueDateFor(prev, cycle) >= today) first = prev;

      const byDue = new Map<string, Transaction[]>();
      for (const t of txs) {
        const k = out.get(t.id)!;
        if (!byDue.has(k)) byDue.set(k, []);
        byDue.get(k)!.push(t);
      }

      // média de gastos "variáveis" (sem parcelas) das últimas 3 faturas fechadas
      const openKey = dueMonthFor(today, cycle);
      const closedKeys = [1, 2, 3].map((i) => addMonths(openKey, -i)).filter((k) => k !== first || closeDateFor(k, cycle) < today);
      const sums = closedKeys
        .map((k) => (byDue.get(k) || []).filter((t) => !t.refund && !t.reimb && !t.apart && (!t.totalInstallments || t.totalInstallments < 2)).reduce((s, t) => s - t.amount, 0))
        .filter((v) => v > 0);
      const detected = sums.length ? sums.reduce((x, y) => x + y, 0) / sums.length : 0;
      const avgVariable = s.cardAvgOverride?.[a.id] ?? detected;

      // parcelas futuras ainda não lançadas. Se o banco já manda as parcelas futuras como
      // lançamentos (com data futura), não projeta nada: elas já estão nas faturas.
      const futureInst = new Map<string, number>();
      const bankSendsFuture = txs.some((t) => isFuture(t) && t.totalInstallments && t.totalInstallments > 1);
      const plans: InstallmentPlan[] = [];
      for (const g of groups.values()) {
        const last = g.reduce((a, b) => (b.installmentNumber! > a.installmentNumber! ? b : a));
        const N = last.totalInstallments!;
        // "pagas" = parcelas em faturas que já venceram; as da fatura aberta/a vencer ainda contam como "a pagar"
        const paidTx = g.filter((t) => out.get(t.id)! < first);
        const paidN = paidTx.length ? Math.max(...paidTx.map((t) => t.installmentNumber!)) : 0;
        const unpaidPosted = g.filter((t) => !isFuture(t) && out.get(t.id)! >= first);
        const value = Math.abs(last.amount);
        const plan: InstallmentPlan = {
          description: stripInst(last.description), category: catPt(last.category), accountId: a.id, value, total: N, paid: paidN, remaining: 0, totalLeft: 0, byDue: {},
        };
        for (const t of unpaidPosted) {
          const k = out.get(t.id)!;
          plan.byDue[k] = (plan.byDue[k] || 0) + Math.abs(t.amount);
          plan.remaining++;
          plan.totalLeft += Math.abs(t.amount);
        }
        if (bankSendsFuture) {
          // o banco já manda as parcelas futuras: são elas que faltam
          const fut = g.filter((t) => isFuture(t));
          for (const t of fut) {
            const k = out.get(t.id)!;
            plan.byDue[k] = (plan.byDue[k] || 0) + Math.abs(t.amount);
            plan.remaining++;
            plan.totalLeft += Math.abs(t.amount);
          }
          // às vezes falta uma parcela no meio da lista do banco (vem a 8ª e a 10ª, sem a 9ª): completa
          if (fut.length) {
            const have = new Set(g.map((t) => t.installmentNumber!));
            const ref = fut.reduce((a, b) => (b.installmentNumber! < a.installmentNumber! ? b : a));
            const lastPosted = Math.max(0, ...g.filter((t) => !isFuture(t)).map((t) => t.installmentNumber!));
            for (let n = lastPosted + 1; n <= N; n++) {
              if (have.has(n)) continue;
              const k = addMonths(out.get(ref.id)!, n - ref.installmentNumber!);
              if (k < first) continue;
              futureInst.set(k, (futureInst.get(k) || 0) + value);
              plan.byDue[k] = (plan.byDue[k] || 0) + value;
              plan.remaining++;
              plan.totalLeft += value;
            }
          }
        } else {
          // sem parcelas futuras do banco: projeta a partir da última, se ela for recente
          // (se a última parcela é antiga e não veio outra, a compra foi quitada ou antecipada)
          const lastDate = txDate(last.date).getTime();
          const stale = Date.now() - lastDate > 45 * 864e5;
          const left = stale ? 0 : N - last.installmentNumber!;
          const lastDue = out.get(last.id)!;
          for (let i = 1; i <= left; i++) {
            const k = addMonths(lastDue, i);
            futureInst.set(k, (futureInst.get(k) || 0) + value);
            plan.byDue[k] = (plan.byDue[k] || 0) + value;
          }
          plan.remaining += left;
          plan.totalLeft += left * value;
        }
        if (plan.remaining > 0) plans.push(plan);
      }

      const bills: CardBill[] = [];
      for (let i = 0; i < months; i++) {
        const dueKey = addMonths(first, i);
        const closeDate = closeDateFor(dueKey, cycle);
        const prevClose = closeDateFor(addMonths(dueKey, -1), cycle);
        const list = byDue.get(dueKey) || [];
        const posted = list.reduce((s, t) => s - t.amount, 0);
        const official = closeDate < today ? officialOf(dueKey) : undefined;
        const installments = futureInst.get(dueKey) || 0;
        let status: CardBill["status"];
        let estimated = 0;
        if (closeDate < today) status = "fechada";
        else if (prevClose < today) {
          status = "aberta";
          const span = closeDate.getTime() - prevClose.getTime();
          const left = Math.max(0, Math.min(1, (closeDate.getTime() - today.getTime()) / span));
          estimated = avgVariable * left;
        } else {
          status = "futura";
          estimated = avgVariable;
        }
        if (s.includeCardEstimate === false || s.forecastMode !== "completa") estimated = 0;
        // Quanto a fatura anterior cobrou. O que foi pago além disso desde que ela fechou é antecipação
        // desta; se ela fechou negativa (estorno), o crédito passa para esta.
        const before = i > 0 ? bills[i - 1].net : officialOf(addMonths(dueKey, -1))?.totalAmount;
        const paidIn = paidBetween(prevClose, closeDate < today ? closeDate : today);
        const credit = before !== undefined ? Math.max(0, -before) : 0;
        const paidEarly = before !== undefined ? Math.max(0, paidIn - Math.max(0, before)) : 0;
        // fatura fechada: vale o total do banco, que já desconta antecipações e estornos
        const net = official ? official.totalAmount : posted + installments - paidEarly - credit;
        const paid = status === "fechada" ? Math.min(Math.max(0, net), paidBetween(closeDate, today)) : 0;
        const known = Math.abs(net - paid) < 0.05 ? 0 : net - paid;
        const ov = s.billOverride?.[`${a.id}|${dueKey}`];
        bills.push({
          dueKey, dueDate: dueDateFor(dueKey, cycle), closeDate, posted, installments, paidEarly, credit, paid, net, estimated, known,
          total: ov ?? known + estimated, overridden: ov !== undefined, status, txs: list.sort((x, y) => y.date.localeCompare(x.date)),
        });
      }
      return { account: a, cycle, avgVariable, detectedAvg: detected, bills, plans };
    });
}

// ---------- recorrências ----------
export interface Recurring {
  key: string;
  name: string;
  amount: number; // positivo
  income: boolean;
  day: number;
  source: "bank" | "card";
  months: number; // em quantos dos últimos 4 meses apareceu
  paidThisMonth: boolean;
  category: string;
}

export const descKey = (s: string) => norm(s);
/** "Pagamento efetuado|CLARO" -> "CLARO" */
export const cleanName = (n: string) => (n.split("|").pop() || n).replace(/\s+/g, " ").trim();
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[0-9]/g, " ")
    .replace(/[^A-Z ]/g, " ")
    .replace(/\b(PIX|TED|DOC|COMPRA|PAGAMENTO|PAGTO|DEB|DEBITO|CREDITO|AUT|BOLETO|ENVIADO|ENVIADA|RECEBIDO|RECEBIDA|EFETUADO|PELO|TRANSF|TRANSFERENCIA|DES|REM|QR|CODE|DINAMICO|ESTATICO)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 3)
    .join(" ");

export function detectRecurring(data: FinanceData): Recurring[] {
  const today = startOfToday();
  const cur = keyOf(today);
  const last4 = [1, 2, 3, 4].map((i) => addMonths(cur, -i));
  const credit = new Set(data.accounts.filter((a) => a.type === "CREDIT").map((a) => a.id));
  const map = new Map<string, { tx: Transaction[]; byMonth: Record<string, number> }>();
  for (const t of data.transactions) {
    // fatura de cartão de fora já é prevista à parte: aqui contaria em dobro quando o valor ficasse parecido
    if (isInternal(t) || isFuture(t) || t.category === REFUND_CAT || t.category === EXT_CARD_CAT || t.loan || (t.totalInstallments && t.totalInstallments > 1)) continue;
    if (t.category === "Taxes" && t.amount <= -150) continue; // IPVA parcelado tem fim: quem prevê é o cartão Carro
    const n = norm(t.merchant || t.description);
    if (!n) continue;
    const key = `${t.amount > 0 ? "+" : "-"}${n}`;
    if (!map.has(key)) map.set(key, { tx: [], byMonth: {} });
    const e = map.get(key)!;
    e.tx.push(t);
    const mk = monthKey(t.date);
    e.byMonth[mk] = (e.byMonth[mk] || 0) + Math.abs(t.amount);
  }
  const out: Recurring[] = [];
  for (const [key, e] of map) {
    const vals = last4.filter((m) => e.byMonth[m]).map((m) => e.byMonth[m]);
    if (vals.length < 3) continue;
    const sorted = [...vals].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    // valor estável (contas fixas) — gasto do dia a dia (mercado, uber) varia muito e fica de fora
    if (!vals.every((v) => Math.abs(v - median) <= median * 0.35)) continue;
    // muitas ocorrências por mês = gasto frequente, não conta fixa
    const perMonth = e.tx.filter((t) => last4.includes(monthKey(t.date))).length / vals.length;
    if (perMonth > 2.5) continue;
    if (key.startsWith("+") && median < 20) continue; // centavos de rendimento não são renda recorrente
    const days = e.tx.map((t) => dayOfIso(t.date)).sort((a, b) => a - b);
    const recent = last4.slice(0, 3).filter((m) => e.byMonth[m]).map((m) => e.byMonth[m]);
    const amount = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : median;
    const onCard = e.tx.filter((t) => credit.has(t.accountId)).length > e.tx.length / 2;
    const latest = e.tx.reduce((a, b) => (b.date > a.date ? b : a));
    out.push({
      key,
      name: (latest.merchant || stripInst(latest.description)).slice(0, 40),
      amount: Math.round(amount * 100) / 100,
      income: key.startsWith("+"),
      day: days[Math.floor(days.length / 2)],
      source: onCard ? "card" : "bank",
      months: vals.length,
      paidThisMonth: Boolean(e.byMonth[cur]),
      category: latest.category,
    });
  }
  return out.sort((a, b) => Number(b.income) - Number(a.income) || b.amount - a.amount);
}

const fmtDM = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
function purchaseRange(txs: Transaction[]) {
  const ds = txs.filter((t) => t.amount < 0).map((t) => t.date.slice(0, 10)).sort();
  if (!ds.length) return "";
  const f = (x: string) => `${x.slice(8, 10)}/${x.slice(5, 7)}`;
  return ds[0] === ds[ds.length - 1] ? f(ds[0]) : `${f(ds[0])} a ${f(ds[ds.length - 1])}`;
}

/** Primeira palavra "de verdade" de um nome, para reconhecer a mesma loja escrita de jeitos diferentes. */
const firstWord = (n: string) => norm(cleanName(n)).split(" ").find((w) => w.length >= 4) || "";

/** Conta fixa cobrada no cartão: devolve o cartão em que ela apareceu nos últimos 4 meses. */
export function billCard(b: { name: string; amount: number }, data: FinanceData): string | undefined {
  const word = firstWord(b.name);
  if (!word) return undefined;
  const credit = new Set(data.accounts.filter((a) => a.type === "CREDIT").map((a) => a.id));
  const since = addMonths(keyOf(new Date()), -4);
  const seen = data.transactions.filter(
    (t) => t.amount < 0 && !isFuture(t) && monthKey(t.date) >= since && firstWord(t.merchant || t.description) === word && Math.abs(-t.amount - b.amount) <= b.amount * 0.2,
  );
  const cards = seen.filter((t) => credit.has(t.accountId));
  return seen.length >= 2 && cards.length === seen.length ? cards[cards.length - 1].accountId : undefined;
}

export interface ExternalCard {
  key: string;
  name: string;
  payments: { date: string; month: string; amount: number }[]; // mais recente primeiro
  average: number;
  match: string[]; // como o pagamento aparece no extrato
}

/** Cartões que você paga mas que não vêm pela Pluggy (descobertos pelos pagamentos de fatura). */
export function externalCards(data: FinanceData): ExternalCard[] {
  const map = new Map<string, ExternalCard>();
  for (const t of data.transactions) {
    if (t.category !== EXT_CARD_CAT || t.amount >= 0 || isFuture(t)) continue;
    const payee = cleanName(t.merchant || t.description);
    const porto = /PORTO/i.test(`${payee} ${t.description}`);
    const key = `ext:${porto ? "porto" : norm(payee)}`;
    if (!map.has(key)) map.set(key, { key, name: porto ? "Porto Seguro" : payee, payments: [], average: 0, match: [] });
    map.get(key)!.payments.push({ date: t.date.slice(0, 10), month: monthKey(t.date), amount: -t.amount });
    map.get(key)!.match.push(norm(t.merchant || t.description));
  }
  for (const c of map.values()) {
    c.payments.sort((a, b) => b.date.localeCompare(a.date));
    const last = c.payments.slice(0, 3);
    c.average = Math.round((last.reduce((x, p) => x + p.amount, 0) / last.length) * 100) / 100;
  }
  // parou de pagar há mais de 3 meses: não entra mais
  const since = addMonths(keyOf(new Date()), -3);
  return [...map.values()].filter((c) => c.payments[0].month >= since && c.average >= 20);
}

/** Contas fixas cujo último pagamento veio com valor diferente do cadastrado. */
export function outdatedBills(data: FinanceData, s: Settings) {
  return s.bills
    .filter((b) => b.repeat === "monthly" && b.matchKey)
    .map((b) => {
      const last = data.transactions
        .filter((t) => t.amount < 0 && !isFuture(t) && norm(t.merchant || t.description) === b.matchKey)
        .sort((x, y) => y.date.localeCompare(x.date))[0];
      // conta dividida com alguém: vale o valor cheio da cobrança, não só a sua parte
      return last ? { bill: b, last: -(last.whole ?? last.amount), date: last.date.slice(0, 10) } : null;
    })
    .filter((x): x is { bill: Settings["bills"][number]; last: number; date: string } => Boolean(x && Math.abs(x.last - x.bill.amount) >= 1));
}

/** Quanto vai para cada dívida do plano no mês (parcela + entradas reservadas para ela), até quitar. */
function planPayments(data: FinanceData, s: Settings, month: string) {
  const plan = s.plan;
  if (!plan?.debts?.length) return [];
  const cur = keyOf(new Date());
  const debts = plan.debts.map((d) => ({ d, p: payoffOf(d, data, cur) }));
  const lefts = debts.map((x) => x.p.left);
  let out: { name: string; value: number }[] = [];
  for (let k = cur; k <= month; k = addMonths(k, 1)) {
    let extra = plan.events.filter((e) => e.kind === "entrada" && e.toDebt && eventIn(e, k)).reduce((x, e) => x + e.amount, 0);
    out = [];
    debts.forEach(({ d, p }, i) => {
      const pay = Math.min(lefts[i], (p.takesExtra ? extra : 0) + p.pay(k));
      if (p.takesExtra) extra = Math.max(0, extra - pay);
      lefts[i] -= pay;
      if (pay > 0.01) out.push({ name: d.name, value: pay });
    });
  }
  return out;
}

// ---------- previsão de caixa ----------
export interface ForecastRow {
  month: string;
  entradas: number;
  fixas: number;
  cartoes: number;
  manuais: number;
  variaveis: number;
  saidas: number;
  resultado: number;
  saldoFinal: number;
  detail: { label: string; value: number; kind: "entrada" | "fixa" | "cartao" | "manual" | "variavel" | "paga"; sub?: string; date?: string }[];
}

/**
 * Quanto você costuma comprar parcelado por mês (valor cheio das compras) e em quantas vezes.
 * Últimos 6 meses fechados, sem compras excepcionais, reembolsáveis ou estornadas.
 */
export function newInstallments(data: FinanceData) {
  const cur = keyOf(startOfToday());
  const first = data.transactions.reduce((x, t) => (t.date < x ? t.date : x), "9999").slice(0, 7);
  const months = [1, 2, 3, 4, 5, 6].map((i) => addMonths(cur, -i)).filter((m) => m > first);
  if (!months.length) return { value: 0, n: 1 };
  const credit = new Set(data.accounts.filter((a) => a.type === "CREDIT").map((a) => a.id));
  const seen = new Map<string, { total: number; n: number; name: string }>();
  const undone: Record<string, number> = {};
  for (const t of data.transactions) {
    if (!credit.has(t.accountId)) continue;
    if (t.refund && !t.settles) { const k = descKey(t.description); undone[k] = (undone[k] || 0) + t.amount; }
    if (t.amount >= 0 || t.reimb || t.apart || (t.totalInstallments || 0) < 2) continue;
    const m = t.purchaseDate ? t.purchaseDate.slice(0, 7) : addMonths(t.date.slice(0, 7), 1 - (t.installmentNumber || 1));
    const total = -t.amount * t.totalInstallments!;
    if (!months.includes(m) || total >= 3000) continue;
    const k = installmentKey(t);
    if (!seen.has(k)) seen.set(k, { total, n: t.totalInstallments!, name: descKey(t.description) });
  }
  let sum = 0;
  let weight = 0;
  for (const x of seen.values()) {
    const back = Math.min(x.total, undone[x.name] || 0);
    if (back > 0) undone[x.name] -= back;
    sum += x.total - back;
    weight += (x.total - back) * x.n;
  }
  return { value: Math.round(sum / months.length / 10) * 10, n: sum > 0 ? Math.max(1, Math.round((weight / sum) * 10) / 10) : 1 };
}
/** Quanto dessas compras novas pesa no mês i (0 = mês atual): compra no mês que vem, primeira parcela no seguinte. */
export const instFlow = (x: { value: number; n: number }, i: number) => (i < 2 ? 0 : (x.value / x.n) * Math.min(x.n, i - 1));

/** Quando deve voltar: no mês que você escolheu; sem escolha, no mês seguinte ao gasto; se atrasou, no mês atual (ou no próximo, depois do dia 20). */
export function receivableDue(r: { date: string; month?: string }, now = new Date()) {
  const cur = keyOf(now);
  const m = r.month || addMonths(r.date.slice(0, 7), 1);
  if (r.month === cur) return cur;
  return m > cur ? m : now.getDate() <= 20 ? cur : addMonths(cur, 1);
}

export function cashForecast(data: FinanceData, s: Settings, payers = payersOf(s.plan)) {
  const today = startOfToday();
  const cur = keyOf(today);
  const N = s.forecastMonths || 6;
  const months = Array.from({ length: N }, (_, i) => addMonths(cur, i));
  const rec = detectRecurring(data).filter((r) => !s.ignoredRecurring.includes(r.key));
  const cards = cardForecast(data, s, N + 1);
  const banks = data.accounts.filter((a) => a.type === "BANK");
  const bankIds = new Set(banks.map((a) => a.id));
  const inAccounts = banks.reduce((x, a) => x + a.balance, 0);
  const savings = data.investments.reduce((x, i) => x + i.balance, 0);
  const startBalance = inAccounts;

  // gastos variáveis da conta (pix, saques, débitos avulsos): média dos últimos 3 meses
  const recKeys = new Set(rec.map((r) => r.key));
  const last3 = [1, 2, 3].map((i) => addMonths(cur, -i));
  // contas que você cadastrou já entram com o próprio valor
  const billKeys = new Set(s.bills.map((b) => b.matchKey).filter(Boolean));
  const billWords = new Set(s.bills.map((b) => firstWord(b.name)).filter(Boolean));
  let varSum = 0;
  for (const t of data.transactions) {
    if (!bankIds.has(t.accountId) || t.amount >= 0 || isInternal(t) || isFuture(t)) continue;
    if (!last3.includes(monthKey(t.date)) || t.reimb || t.apart) continue;
    if (recKeys.has(`-${norm(t.merchant || t.description)}`)) continue;
    if (billKeys.has(norm(t.merchant || t.description)) || billWords.has(firstWord(t.merchant || t.description))) continue;
    if (t.category === EXT_CARD_CAT || t.loan || t.amount <= -3000 || (t.category === "Taxes" && t.amount < -150)) continue; // fatura de fora, dívida e compras excepcionais
    varSum += -t.amount;
  }
  const monthsWithData = last3.filter((m) => data.transactions.some((t) => monthKey(t.date) === m)).length || 1;
  const full = s.forecastMode === "completa";
  const varAvg = s.bankVarOverride ?? (full ? varSum / monthsWithData : 0);
  // o que volta de quem você marcou como reembolso: o gasto adiantado está na média do cartão, então desconta aqui
  const backAvg = s.refundOverride ?? (full ? data.transactions.filter((t) => t.refund && !t.settles && t.category === REFUND_CAT && bankIds.has(t.accountId) && last3.includes(monthKey(t.date))).reduce((x, t) => x + t.amount, 0) / monthsWithData : 0);
  const backNow = data.transactions.filter((t) => t.refund && t.category === REFUND_CAT && monthKey(t.date) === cur).reduce((x, t) => x + t.amount, 0);
  // reembolso não pinga todo dia: vem em um ou dois Pix. No mês atual, espera o que costuma cair de hoje em diante (com 3 dias de tolerância)
  const backs = data.transactions.filter((t) => t.refund && !t.settles && t.category === REFUND_CAT && bankIds.has(t.accountId) && last3.includes(monthKey(t.date)));
  const backAll = backs.reduce((x, t) => x + t.amount, 0);
  const backLate = backAll > 0 ? backs.filter((t) => dayOfIso(t.date) > today.getDate() - 3).reduce((x, t) => x + t.amount, 0) / backAll : 0;
  const inst = s.instOverride ?? (full ? newInstallments(data) : { value: 0, n: 1 });
  const daysInCur = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const curLeft = (daysInCur - today.getDate()) / daysInCur;

  // quem você cadastrou em "Todo mês" entra pelo valor certo, não pela média
  const steadyFrom = (n: string) => payers.has(up(n.split("|").pop() || n));
  const incomeRec = rec.filter((r) => r.income && r.amount >= 50 && !steadyFrom(r.name));
  // sem salário recorrente detectado: usa a média das entradas reais dos últimos 3 meses
  const incomeByMonth = last3.map((m) =>
    data.transactions.filter((t) => bankIds.has(t.accountId) && t.amount > 0 && !t.refund && !isInternal(t) && incomeMonth(t) === m && !steadyFrom(t.description)));
  const avgIncome = incomeByMonth.reduce((x, l) => x + l.reduce((y, t) => y + t.amount, 0), 0) / 3;
  const bigDays = incomeByMonth.map((l) => l.sort((a, b) => b.amount - a.amount)[0]).filter(Boolean).map((t) => dayOfIso(t.date));
  const incomeDay = bigDays.length ? bigDays.sort((a, b) => a - b)[Math.floor(bigDays.length / 2)] : 5;
  // o que já entrou para cada mês (o salário de janeiro pode cair em 31/12)
  const receivedIn = (m: string) => data.transactions
    .filter((t) => bankIds.has(t.accountId) && t.amount > 0 && !isInternal(t) && !isFuture(t) && incomeMonth(t) === m)
    .reduce((x, t) => x + t.amount, 0);

  const events = planEvents(s, today);
  const hasSalary = last3.some((m) => salaryIn(data, m) > 0);

  // conta fixa que na verdade é cobrada no cartão (ex.: academia): entra na fatura, não sai da conta
  const onCard = new Map(s.bills.map((b) => [b.id, billCard(b, data)]));
  // se você cadastrou essa fatura como conta fixa, vale o cadastro
  const ext = externalCards(data).filter((x) => !s.bills.some((b) => b.repeat === "monthly" && b.matchKey && x.match.includes(b.matchKey)));

  // contas cadastradas que já aparecem pagas no extrato deste mês
  const paidKeysThisMonth = new Set(
    data.transactions.filter((t) => t.amount < 0 && monthKey(t.date) === cur && !isFuture(t)).map((t) => norm(t.merchant || t.description)),
  );

  let saldo = startBalance + (s.countSavings === false ? 0 : savings);
  const rows: ForecastRow[] = months.map((m, idx) => {
    const isCur = m === cur;
    const detail: ForecastRow["detail"] = [];
    const on = (day?: number) => {
      if (!day) return undefined;
      const n = new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate();
      return `${m}-${String(Math.min(n, day)).padStart(2, "0")}`;
    };
    const pending = (day: number, paid: boolean) => !isCur || (!paid && day >= today.getDate());

    // entradas
    if (s.incomeOverride && s.incomeOverride > 0) {
      // com salário reconhecido no extrato, só ele abate da renda esperada (Pix de outras pessoas não)
      // férias: o terço não é salário do mês, e o que ficou guardado do adiantamento já é parte do salário seguinte
      const part = (k: string) => data.transactions.filter((t) => t.vac === k && incomeMonth(t) === m).reduce((x, t) => x + t.amount, 0);
      const [extra, held] = [part("extra"), part("held")];
      const sal = salaryIn(data, m) - extra - held;
      const v = sal >= (s.incomeOverride - held) * 0.5 ? 0 : Math.max(0, hasSalary ? s.incomeOverride - held - sal : s.incomeOverride - receivedIn(m) + extra);
      if (v > 0) detail.push({ label: "Renda esperada", value: v, kind: "entrada" });
    } else if (incomeRec.length) {
      for (const r of incomeRec) if (pending(r.day, r.paidThisMonth)) detail.push({ label: r.name, value: r.amount, kind: "entrada" });
    } else if (avgIncome > 0) {
      const v = Math.max(0, avgIncome - receivedIn(m));
      if (v > 0) detail.push({ label: "Renda média dos últimos 3 meses", value: v, kind: "entrada", sub: `por volta do dia ${incomeDay} · ajuste em ⚙ → Renda mensal esperada` });
    }
    for (const x of s.plan?.monthly || []) {
      const v = monthlyIn(x, m, data);
      if (v > 0) detail.push({ label: x.name, value: v, kind: x.kind === "entrada" ? "entrada" : "manual", sub: "todo mês", date: x.kind === "gasto" ? on(x.day) : undefined });
    }
    const owed = (data.receivables || []).filter((r) => r.left > 0.5 && receivableDue(r, today) === m);
    const due = owed.reduce((x, r) => x + r.left, 0);
    if (due > 0) detail.push({ label: "Reembolsos a receber", value: due, kind: "entrada", sub: owed.length === 1 ? owed[0].name : `${owed.length} gastos que você adiantou` });
    // contas fixas pagas na conta (as do cartão já entram na fatura)
    // no modo "só compromissos", contas fixas = as que você cadastrou (as detectadas viram sugestão)
    if (full)
      for (const r of rec) {
        if (r.income || r.source !== "bank" || !pending(r.day, r.paidThisMonth)) continue;
        // já cadastrada por você: não conta de novo
        if (s.bills.some((b) => b.matchKey === r.key.slice(1) || cleanName(b.name).toUpperCase() === cleanName(r.name).toUpperCase())) continue;
        detail.push({ label: cleanName(r.name), value: r.amount, kind: "fixa", sub: "detectada no seu histórico", date: on(r.day) });
      }
    // contas cadastradas manualmente
    const home = homeCosts(s.plan, m, s.bills);
    if (home.rent > 0) detail.push({ label: "Aluguel", value: home.rent, kind: "manual", sub: "da casa nova" });
    if (home.other > 0) detail.push({ label: "Condomínio da casa nova", value: home.other, kind: "manual" });
    for (const b of s.bills) {
      if (home.drop > 0 && isCondo(b)) continue; // deixou de pagar com a mudança
      const card = onCard.get(b.id);
      if (card && b.repeat === "monthly") {
        if (full) continue; // já está na média de gastos do cartão
        const c = cards.find((x) => x.account.id === card);
        const bill = c?.bills.find((x) => keyOf(x.dueDate) === m);
        if (!c || !bill || bill.status === "fechada") continue;
        // cobrança que cai nesta fatura e o banco ainda não lançou
        const word = firstWord(b.name);
        if (bill.txs.some((t) => firstWord(t.merchant || t.description) === word)) continue;
        if (b.until && m > b.until) continue;
        detail.push({ label: b.name, value: b.amount, kind: "manual", sub: `cobrada no ${c.account.name}, entra na fatura de ${fmtDM(bill.dueDate)}` });
        continue;
      }
      if (b.repeat === "monthly") {
        if (b.until && m > b.until) continue;
        const paid = isCur && b.matchKey && paidKeysThisMonth.has(b.matchKey);
        const left = b.until ? monthsBetween(m, b.until) + 1 : undefined;
        // já paga neste mês: aparece na lista, mas não entra na conta
        if (paid) detail.push({ label: b.name, value: b.amount, kind: "paga", sub: "já paga este mês (está no extrato)" });
        if (!paid && (!isCur || (b.dueDay ?? 1) >= today.getDate() || b.matchKey))
          detail.push({
            label: b.name,
            value: b.amount,
            kind: "manual",
            date: on(b.dueDay),
            sub: b.kind === "financiamento" ? `financiamento${left ? ` · ${left === 1 ? "última parcela" : `faltam ${left} parcelas`}` : ""}` : undefined,
          });
      } else if (b.date && monthKey(b.date) === m) {
        if (!isCur || new Date(b.date + "T12:00:00") >= today) detail.push({ label: b.name, value: b.amount, kind: "manual", date: b.date });
      }
    }
    // faturas que vencem no mês
    for (const c of cards)
      for (const b of c.bills) {
        if (keyOf(b.dueDate) !== m || b.dueDate < today) continue;
        const label = `Fatura ${c.account.name}`;
        if (!b.overridden && b.net < 0 && b.status === "fechada") {
          detail.push({ label, value: 0, kind: "paga", sub: `nada a pagar: fechou com ${brl(-b.net)} de crédito, que abate da próxima` });
          continue;
        }
        if (!b.overridden && b.known <= 0 && b.paid > 0) {
          detail.push({ label, value: b.net, kind: "paga", sub: "já paga" });
          continue;
        }
        if (b.total > 0)
          detail.push({
            label,
            value: b.total,
            kind: "cartao",
            date: on(b.dueDate.getDate()),
            sub: b.overridden
              ? "valor informado por você"
              : [
                  `vence ${fmtDM(b.dueDate)}`,
                  b.txs.length ? `compras de ${purchaseRange(b.txs)}` : "parcelas",
                  b.paidEarly > 0 ? `já descontados ${brl(b.paidEarly)} pagos antes` : "",
                  b.credit > 0 ? `já descontado crédito de ${brl(b.credit)}` : "",
                  b.estimated > 0 ? `inclui estimativa de novas compras até ${fmtDM(b.closeDate)}: ${brl(b.estimated, true)}` : "",
                ].filter(Boolean).join(" · "),
          });
      }
    // cartões que a Pluggy não traz: valor informado por você ou a média das últimas faturas pagas
    for (const x of ext) {
      const done = x.payments.filter((p) => p.month === m).reduce((a, p) => a + p.amount, 0);
      if (done > 0) { detail.push({ label: `Fatura ${x.name}`, value: done, kind: "paga", sub: "já paga" }); continue; }
      const payDay = Number(x.payments[0].date.slice(8, 10));
      if (isCur && today.getDate() > payDay + 10) continue; // passou da época de pagar e não apareceu: não insiste
      const own = s.billOverride?.[`${x.key}|${m}`];
      const v = own ?? x.average;
      if (v > 0) detail.push({ label: `Fatura ${x.name}`, value: v, kind: "cartao", date: on(Number(x.payments[0].date.slice(8, 10))), sub: own !== undefined ? "valor informado por você" : `cartão não conectado: média das últimas ${Math.min(3, x.payments.length)} faturas` });
    }
    // do seu planejamento: gastos e entradas fora da rotina e a parcela da dívida
    for (const e of events) {
      if (!eventIn(e, m) || (m <= addMonths(cur, 1) && settled(e, m, data, s.incomeOverride, events))) continue;
      if (e.kind === "entrada") detail.push({ label: e.name, value: e.amount, kind: "entrada", sub: e.toDebt && s.plan?.debts.some((d) => d.mode !== "grandes") ? "do seu plano · vai para a dívida" : "do seu plano" });
      else {
        const left = eventLeft(e, data, s, today);
        if (left > 0.5) detail.push({ label: e.name, value: left, kind: "manual", sub: left < e.amount ? `do seu plano, o resto de ${brl(e.amount)}` : "do seu plano", date: on(e.day) });
      }
    }
    for (const p of planPayments(data, s, m)) detail.push({ label: p.name, value: p.value, kind: "manual", sub: "do seu plano, pagamento do empréstimo" });
    const fresh = full ? instFlow(inst, idx) : 0;
    if (fresh > 0.5) detail.push({ label: "Compras parceladas novas", value: fresh, kind: "cartao", sub: `se você parcelar uns ${brl(inst.value)} por mês` });
    // variáveis
    const v = isCur ? varAvg * curLeft : varAvg;
    if (v > 0) detail.push({ label: "Outros gastos da conta (média)", value: v, kind: "variavel" });
    // o que está marcado para voltar neste mês entra no lugar da média, não por cima dela
    const back = Math.max(0, (isCur ? Math.min(backAvg * backLate, Math.max(0, backAvg - backNow)) : backAvg) - due);
    if (back > 0) detail.push({ label: "Reembolsos que voltam (média)", value: -back, kind: "variavel", sub: "do que você adianta para outros" });

    const sum = (k: string) => detail.filter((d) => d.kind === k).reduce((x, d) => x + d.value, 0);
    const entradas = sum("entrada");
    const fixas = sum("fixa");
    const cartoes = sum("cartao");
    const manuais = sum("manual");
    const variaveis = sum("variavel");
    const saidas = fixas + cartoes + manuais + variaveis;
    saldo += entradas - saidas;
    return { month: m, entradas, fixas, cartoes, manuais, variaveis, saidas, resultado: entradas - saidas, saldoFinal: saldo, detail };
  });

  return { rows, startBalance, savings, recurring: detectRecurring(data), cards, varAvg, backAvg, inst, varDetected: varSum / monthsWithData };
}
