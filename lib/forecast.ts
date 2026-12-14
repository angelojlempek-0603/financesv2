import type { Account, FinanceData, Transaction } from "./types";
import type { Settings } from "./settings";
import { brl, isFuture, isInternal, monthKey } from "./analytics";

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
}

/** Dia do mês de uma data da Pluggy, sem erro de fuso (as datas vêm em UTC). */
const dayOfIso = (iso: string) => Number(iso.slice(8, 10));
/** Data da transação ao meio-dia local, para não "voltar" um dia por causa do fuso. */
export const txDate = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`);
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/**
 * Descobre o dia de fechamento pelo histórico: em cada fatura antiga, a última compra
 * que entrou nela mostra até que dia aquela fatura ficou aberta.
 */
function learnCycle(a: Account, data?: FinanceData) {
  if (!data) return {};
  const bills = data.bills.filter((b) => b.accountId === a.id);
  const lastPurchase: number[] = [];
  const dueDays: number[] = [];
  for (const b of bills) {
    dueDays.push(dayOfIso(b.dueDate));
    const ds = data.transactions.filter((t) => t.billId === b.id && t.amount < 0 && !(t.installmentNumber && t.installmentNumber > 1)).map((t) => t.date.slice(0, 10));
    if (ds.length >= 3) lastPurchase.push(dayOfIso(ds.sort()[ds.length - 1]));
  }
  return {
    closeDay: lastPurchase.length >= 2 ? median(lastPurchase) : undefined,
    dueDay: dueDays.length >= 2 ? median(dueDays) : undefined,
  };
}

export function cardCycle(a: Account, s: Settings, data?: FinanceData): Cycle {
  const cfg = s.cards[a.id] || {};
  const bankClose = a.balanceCloseDate ? dayOfIso(a.balanceCloseDate) : undefined;
  const bankDue = a.balanceDueDate ? dayOfIso(a.balanceDueDate) : undefined;
  const learned = learnCycle(a, data);
  const dueDay = cfg.dueDay ?? bankDue ?? learned.dueDay ?? (bankClose ? ((bankClose + 6) % 28) + 1 : 10);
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

/** Atribui cada transação de cartão a uma fatura (mês de vencimento). */
function assignCardTx(txs: Transaction[], c: Cycle, billDue: Map<string, string>) {
  const out = new Map<string, string>(); // txId -> dueKey
  const groups = new Map<string, Transaction[]>();
  for (const t of txs) {
    // a Pluggy já diz a fatura: usa o vencimento dela
    const official = t.billId ? billDue.get(t.billId) : undefined;
    if (t.totalInstallments && t.totalInstallments > 1 && t.installmentNumber) {
      const k = `${stripInst(t.description)}|${t.totalInstallments}|${Math.round(Math.abs(t.amount))}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(t);
      if (official) out.set(t.id, official);
    } else {
      out.set(t.id, official ?? dueMonthFor(txDate(t.date), c));
    }
  }
  for (const g of groups.values()) {
    // alguns bancos repetem a data da compra original em todas as parcelas
    const sameDate = g.length > 1 && g.every((t) => t.date.slice(0, 10) === g[0].date.slice(0, 10));
    for (const t of g) {
      if (out.has(t.id)) continue;
      const base = dueMonthFor(txDate(t.date), c);
      out.set(t.id, sameDate ? addMonths(base, t.installmentNumber! - 1) : base);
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
  known: number; // o que o banco já mostra: lançado + parcelas
  total: number; // valor usado na previsão
  overridden: boolean; // valor informado por você
  status: "fechada" | "aberta" | "futura";
  txs: Transaction[];
}

export interface CardForecast {
  account: Account;
  cycle: Cycle;
  avgVariable: number;
  detectedAvg: number;
  bills: CardBill[]; // da fatura aberta/fechada a vencer em diante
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
        .map((k) => (byDue.get(k) || []).filter((t) => !t.totalInstallments || t.totalInstallments < 2).reduce((s, t) => s - t.amount, 0))
        .filter((v) => v > 0);
      const detected = sums.length ? sums.reduce((x, y) => x + y, 0) / sums.length : 0;
      const avgVariable = s.cardAvgOverride?.[a.id] ?? detected;

      // parcelas futuras ainda não lançadas. Se o banco já manda as parcelas futuras como
      // lançamentos (com data futura), não projeta nada: elas já estão nas faturas.
      const futureInst = new Map<string, number>();
      const bankSendsFuture = txs.some((t) => isFuture(t) && t.totalInstallments && t.totalInstallments > 1);
      if (!bankSendsFuture)
        for (const g of groups.values()) {
          const last = g.reduce((a, b) => (b.installmentNumber! > a.installmentNumber! ? b : a));
          const lastDue = out.get(last.id)!;
          for (let i = 1; i <= last.totalInstallments! - last.installmentNumber!; i++) {
            const k = addMonths(lastDue, i);
            futureInst.set(k, (futureInst.get(k) || 0) + Math.abs(last.amount));
          }
        }

      const bills: CardBill[] = [];
      for (let i = 0; i < months; i++) {
        const dueKey = addMonths(first, i);
        const closeDate = closeDateFor(dueKey, cycle);
        const prevClose = closeDateFor(addMonths(dueKey, -1), cycle);
        const list = byDue.get(dueKey) || [];
        let posted = list.reduce((s, t) => s - t.amount, 0);
        // fatura já fechada: usa o valor oficial que o banco informou, quando existe
        const official = data.bills.find((b) => b.accountId === a.id && b.dueDate.slice(0, 7) === dueKey);
        if (official && closeDate < today && official.totalAmount > 0) posted = official.totalAmount;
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
        const known = Math.max(0, posted) + installments;
        const ov = s.billOverride?.[`${a.id}|${dueKey}`];
        bills.push({
          dueKey, dueDate: dueDateFor(dueKey, cycle), closeDate, posted: Math.max(0, posted), installments, estimated, known,
          total: ov ?? known + estimated, overridden: ov !== undefined, status, txs: list.sort((x, y) => y.date.localeCompare(x.date)),
        });
      }
      return { account: a, cycle, avgVariable, detectedAvg: detected, bills };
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
    if (isInternal(t) || isFuture(t) || (t.totalInstallments && t.totalInstallments > 1)) continue;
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
  detail: { label: string; value: number; kind: "entrada" | "fixa" | "cartao" | "manual" | "variavel" | "paga"; sub?: string }[];
}

export function cashForecast(data: FinanceData, s: Settings) {
  const today = startOfToday();
  const cur = keyOf(today);
  const N = s.forecastMonths || 6;
  const months = Array.from({ length: N }, (_, i) => addMonths(cur, i));
  const rec = detectRecurring(data).filter((r) => !s.ignoredRecurring.includes(r.key));
  const cards = cardForecast(data, s, N + 1);
  const banks = data.accounts.filter((a) => a.type === "BANK");
  const bankIds = new Set(banks.map((a) => a.id));
  const startBalance = banks.reduce((x, a) => x + a.balance, 0);

  // gastos variáveis da conta (pix, saques, débitos avulsos): média dos últimos 3 meses
  const recKeys = new Set(rec.map((r) => r.key));
  const last3 = [1, 2, 3].map((i) => addMonths(cur, -i));
  let varSum = 0;
  for (const t of data.transactions) {
    if (!bankIds.has(t.accountId) || t.amount >= 0 || isInternal(t) || isFuture(t)) continue;
    if (!last3.includes(monthKey(t.date))) continue;
    if (recKeys.has(`-${norm(t.merchant || t.description)}`)) continue;
    varSum += -t.amount;
  }
  const monthsWithData = last3.filter((m) => data.transactions.some((t) => monthKey(t.date) === m)).length || 1;
  const full = s.forecastMode === "completa";
  const varAvg = s.bankVarOverride ?? (full ? varSum / monthsWithData : 0);
  const daysInCur = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const curLeft = (daysInCur - today.getDate()) / daysInCur;

  const incomeRec = rec.filter((r) => r.income && r.amount >= 50);
  // sem salário recorrente detectado: usa a média das entradas reais dos últimos 3 meses
  const incomeByMonth = last3.map((m) =>
    data.transactions.filter((t) => bankIds.has(t.accountId) && t.amount > 0 && !isInternal(t) && monthKey(t.date) === m));
  const avgIncome = incomeByMonth.reduce((x, l) => x + l.reduce((y, t) => y + t.amount, 0), 0) / 3;
  const bigDays = incomeByMonth.map((l) => l.sort((a, b) => b.amount - a.amount)[0]).filter(Boolean).map((t) => dayOfIso(t.date));
  const incomeDay = bigDays.length ? bigDays.sort((a, b) => a - b)[Math.floor(bigDays.length / 2)] : 5;
  const receivedThisMonth = data.transactions
    .filter((t) => bankIds.has(t.accountId) && t.amount > 0 && !isInternal(t) && monthKey(t.date) === cur)
    .reduce((x, t) => x + t.amount, 0);

  // fatura já fechada e com pagamento lançado na conta depois do fechamento = considerada paga
  const payments = data.transactions.filter((t) => bankIds.has(t.accountId) && t.amount < 0 && /credit card payment|pagamento de fatura|FATURA|CARTAO DE CREDITO|CARTÃO DE CRÉDITO/i.test(`${t.category} ${t.description}`));
  const billPaid = (closeDate: Date) => closeDate < today && payments.some((t) => txDate(t.date) >= closeDate);

  // contas cadastradas que já aparecem pagas no extrato deste mês
  const paidKeysThisMonth = new Set(
    data.transactions.filter((t) => t.amount < 0 && monthKey(t.date) === cur && !isFuture(t)).map((t) => norm(t.merchant || t.description)),
  );

  let saldo = startBalance;
  const rows: ForecastRow[] = months.map((m) => {
    const isCur = m === cur;
    const detail: ForecastRow["detail"] = [];
    const pending = (day: number, paid: boolean) => !isCur || (!paid && day >= today.getDate());

    // entradas
    if (s.incomeOverride && s.incomeOverride > 0) {
      const v = isCur ? Math.max(0, s.incomeOverride - receivedThisMonth) : s.incomeOverride;
      if (v > 0) detail.push({ label: "Renda esperada", value: v, kind: "entrada" });
    } else if (incomeRec.length) {
      for (const r of incomeRec) if (pending(r.day, r.paidThisMonth)) detail.push({ label: r.name, value: r.amount, kind: "entrada" });
    } else if (avgIncome > 0) {
      const v = isCur ? Math.max(0, avgIncome - receivedThisMonth) : avgIncome;
      if (v > 0) detail.push({ label: "Renda média dos últimos 3 meses", value: v, kind: "entrada", sub: `por volta do dia ${incomeDay} · ajuste em ⚙ → Renda mensal esperada` });
    }
    // contas fixas pagas na conta (as do cartão já entram na fatura)
    // no modo "só compromissos", contas fixas = as que você cadastrou (as detectadas viram sugestão)
    if (full)
      for (const r of rec) {
        if (r.income || r.source !== "bank" || !pending(r.day, r.paidThisMonth)) continue;
        // já cadastrada por você: não conta de novo
        if (s.bills.some((b) => b.matchKey === r.key.slice(1) || cleanName(b.name).toUpperCase() === cleanName(r.name).toUpperCase())) continue;
        detail.push({ label: cleanName(r.name), value: r.amount, kind: "fixa", sub: "detectada no seu histórico" });
      }
    // contas cadastradas manualmente
    for (const b of s.bills) {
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
            sub: b.kind === "financiamento" ? `financiamento${left ? ` · ${left === 1 ? "última parcela" : `faltam ${left} parcelas`}` : ""}` : undefined,
          });
      } else if (b.date && monthKey(b.date) === m) {
        if (!isCur || new Date(b.date + "T12:00:00") >= today) detail.push({ label: b.name, value: b.amount, kind: "manual" });
      }
    }
    // faturas que vencem no mês
    for (const c of cards)
      for (const b of c.bills)
        if (keyOf(b.dueDate) === m && b.dueDate >= today && b.total > 0 && !billPaid(b.closeDate))
          detail.push({
            label: `Fatura ${c.account.name}`,
            value: b.total,
            kind: "cartao",
            sub: b.overridden
              ? "valor informado por você"
              : `vence ${fmtDM(b.dueDate)} · já lançado ${brl(b.known, true)}${b.txs.length ? ` (compras de ${purchaseRange(b.txs)})` : ""}${
                  b.estimated > 0 ? ` + estimativa de novas compras até o fechamento em ${fmtDM(b.closeDate)}: ${brl(b.estimated, true)}` : ""
                }`,
          });
    // variáveis
    const v = isCur ? varAvg * curLeft : varAvg;
    if (v > 0) detail.push({ label: "Outros gastos da conta (média)", value: v, kind: "variavel" });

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

  return { rows, startBalance, recurring: detectRecurring(data), cards, varAvg, varDetected: varSum / monthsWithData };
}
