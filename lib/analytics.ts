import type { Account, FinanceData, Transaction } from "./types";

// ---------- categorias ----------
const PT: Record<string, string> = {
  Income: "Renda", Salary: "Salário", Retirement: "Aposentadoria", "Entrepreneurial activities": "Atividade empresarial",
  "Government aid": "Auxílio do governo", "Non-recurring income": "Renda extra", Loans: "Empréstimos",
  Investments: "Investimentos", "Fixed income": "Renda fixa", "Variable income": "Renda variável", Proceeds: "Rendimentos",
  "Same person transfer": "Transf. entre contas próprias", Transfers: "Transferências", "Transfer - PIX": "PIX",
  "Transfer - TED": "TED", "Transfer - Bank slip": "Boleto", "Credit card payment": "Pagamento de fatura",
  "Legal obligations": "Obrigações legais", Services: "Serviços", Telecommunications: "Telecom", Internet: "Internet",
  Mobile: "Celular", "Digital services": "Serviços digitais", Education: "Educação", Wellness: "Bem-estar",
  "Gyms and fitness centers": "Academia", Leisure: "Lazer", Sports: "Esportes", Shopping: "Compras",
  "Online shopping": "Compras online", Electronics: "Eletrônicos", "Clothing": "Vestuário", Housing: "Moradia",
  Rent: "Aluguel", Utilities: "Contas da casa", Electricity: "Energia", Water: "Água", Healthcare: "Saúde",
  Dentist: "Dentista", Pharmacy: "Farmácia", "Health insurance": "Plano de saúde", "Food and drinks": "Alimentação",
  "Eating out": "Restaurantes", "Food delivery": "Delivery", Groceries: "Mercado", Travel: "Viagem",
  "Airport and airlines": "Passagens aéreas", Accommodation: "Hospedagem", Transportation: "Transporte",
  "Taxi and ride-hailing": "Táxi e apps", "Public transportation": "Transporte público", "Gas stations": "Combustível",
  Parking: "Estacionamento", "Vehicle maintenance": "Manutenção do carro", Insurance: "Seguros", Taxes: "Impostos",
  "Bank fees": "Tarifas bancárias", "Interests charged": "Juros", Donations: "Doações", "Pet supplies and vet": "Pet",
  "Sem categoria": "Sem categoria",
};
export const catPt = (c: string) => PT[c] || c;

/** Movimentações que não são gasto/renda real (evita contar duas vezes). */
const INTERNAL = /same person transfer|entre contas próprias|^investimentos$|renda fixa|renda variável|credit card payment|^investments$|fixed income|variable income|investment|mesma titularidade|pagamento de fatura|resgate|aplica/i;
const INTERNAL_DESC = /PAGAMENTO (DE )?FATURA|PAGTO\.? (DE )?FATURA|PGTO\.? (DE )?FATURA|PAG FATURA|FATURA CARTAO|PAGAMENTO RECEBIDO|PAGTO\.? POR DEB|PAGTO ANTECIPADO|GASTOS CARTAO DE CREDITO|DEB(ITO)? AUT(OMATICO)?\.? FATURA|MESMA TITULARIDADE|ENTRE CONTAS|APLICACAO|APLICAÇÃO|RESGATE|\bRDB\b|CAIXINHA|PORQUINHO|COFRINHO|TESOURO DIRETO|POUPANCA AUTOMATICA/i;
/** Explica por que a transação não conta como gasto/renda (ou null se conta). */
export function internalWhy(t: Transaction): string | null {
  if (!isInternal(t)) return null;
  if (t.originalCategory) return `categoria escolhida por você ou regra: ${t.category}`;
  if (t.internal) return t.internalReason || "marcada como interna";
  if (INTERNAL.test(t.category)) return `categoria da Pluggy: ${t.category}`;
  if (INTERNAL_DESC.test(t.description)) return "descrição parece pagamento de fatura, aplicação ou resgate";
  return "outra regra";
}

export function isInternal(t: Transaction) {
  if (t.internal !== undefined && t.originalCategory === undefined) return t.internal;
  return INTERNAL.test(t.category) || INTERNAL_DESC.test(t.description) || /PAGAMENTO FATURA|PAGTO FATURA|MESMA TITULARIDADE/i.test(t.description);
}

// ---------- datas ----------
export const monthKey = (iso: string) => iso.slice(0, 7);
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** Lançamento com data futura (ex.: parcelas que o cartão já mostra). Não entra nos gastos "já feitos". */
export const isFuture = (t: Transaction) => t.date.slice(0, 10) > todayIso();
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const monthLabel = (key: string, withYear = false) => {
  const [y, m] = key.split("-");
  return `${MESES[Number(m) - 1]}${withYear ? `/${y.slice(2)}` : ""}`;
};
export function lastMonths(n: number, from = new Date()): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(from.getFullYear(), from.getMonth() - i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export const brl = (v: number, compact = false) =>
  compact && Math.abs(v) >= 1000
    ? `${v < 0 ? "-" : ""}R$ ${(Math.abs(v) / 1000).toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(v) >= 100000 ? 0 : 1 })} mil`
    : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const pct = (v: number) => `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

// ---------- análises ----------
export function accountMap(accounts: Account[]) {
  return Object.fromEntries(accounts.map((a) => [a.id, a]));
}

export function cashflow(data: FinanceData, months: string[]) {
  const rows = months.map((m) => ({ month: m, label: monthLabel(m), entradas: 0, saidas: 0, saldo: 0 }));
  const idx = Object.fromEntries(months.map((m, i) => [m, i]));
  for (const t of data.transactions) {
    if (isInternal(t) || isFuture(t)) continue;
    const i = idx[monthKey(t.date)];
    if (i === undefined) continue;
    if (t.amount > 0) rows[i].entradas += t.amount;
    else rows[i].saidas += -t.amount;
  }
  for (const r of rows) r.saldo = r.entradas - r.saidas;
  return rows;
}

/** Saldo das contas (corrente/poupança) reconstruído para trás a partir do saldo atual. */
export function balanceHistory(data: FinanceData, months: string[]) {
  const banks = new Set(data.accounts.filter((a) => a.type === "BANK").map((a) => a.id));
  let current = data.accounts.filter((a) => a.type === "BANK").reduce((s, a) => s + a.balance, 0);
  const flowByMonth: Record<string, number> = {};
  for (const t of data.transactions) {
    if (!banks.has(t.accountId)) continue;
    const k = monthKey(t.date);
    flowByMonth[k] = (flowByMonth[k] || 0) + t.amount;
  }
  const out: { month: string; label: string; saldo: number }[] = [];
  for (let i = months.length - 1; i >= 0; i--) {
    out.unshift({ month: months[i], label: monthLabel(months[i]), saldo: Math.round(current * 100) / 100 });
    current -= flowByMonth[months[i]] || 0;
  }
  return out;
}

export function spendByCategory(data: FinanceData, monthsSet: Set<string>) {
  const map: Record<string, { total: number; count: number }> = {};
  for (const t of data.transactions) {
    if (t.amount >= 0 || isInternal(t) || isFuture(t) || !monthsSet.has(monthKey(t.date))) continue;
    const c = catPt(t.category);
    map[c] ??= { total: 0, count: 0 };
    map[c].total += -t.amount;
    map[c].count++;
  }
  return Object.entries(map)
    .map(([category, v]) => ({ category, ...v }))
    .sort((a, b) => b.total - a.total);
}

export function topMerchants(data: FinanceData, monthsSet: Set<string>, n = 10) {
  const map: Record<string, { total: number; count: number }> = {};
  for (const t of data.transactions) {
    if (t.amount >= 0 || isInternal(t) || isFuture(t) || !monthsSet.has(monthKey(t.date))) continue;
    const name = (t.merchant || t.description.replace(/\s+\d+\/\d+$/, "").replace(/\s{2,}.*/, "")).trim().toUpperCase().slice(0, 32);
    map[name] ??= { total: 0, count: 0 };
    map[name].total += -t.amount;
    map[name].count++;
  }
  return Object.entries(map)
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.total - a.total)
    .slice(0, n);
}

/** Parcelas que ainda vão cair, projetadas por mês. */
export function futureInstallments(data: FinanceData) {
  // pega a última parcela vista de cada compra parcelada
  const latest: Record<string, Transaction> = {};
  for (const t of data.transactions) {
    if (!t.totalInstallments || t.totalInstallments < 2 || !t.installmentNumber) continue;
    const key = `${t.accountId}|${t.description.replace(/\s*\d+\s*\/\s*\d+\s*$/, "").trim()}|${t.totalInstallments}|${Math.abs(t.amount).toFixed(2)}`;
    if (!latest[key] || latest[key].installmentNumber! < t.installmentNumber) latest[key] = t;
  }
  const purchases = Object.values(latest)
    .filter((t) => t.installmentNumber! < t.totalInstallments!)
    .map((t) => {
      const remaining = t.totalInstallments! - t.installmentNumber!;
      return {
        description: t.description.replace(/\s*\d+\s*\/\s*\d+\s*$/, "").trim(),
        accountId: t.accountId,
        value: Math.abs(t.amount),
        remaining,
        totalLeft: remaining * Math.abs(t.amount),
        progress: `${t.installmentNumber}/${t.totalInstallments}`,
        lastDate: t.date,
      };
    })
    .sort((a, b) => b.totalLeft - a.totalLeft);

  const ahead = lastMonths(1)[0];
  const [y, m] = ahead.split("-").map(Number);
  const proj: { month: string; label: string; valor: number }[] = [];
  for (let i = 1; i <= 12; i++) {
    const d = new Date(y, m - 1 + i, 1);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    proj.push({ month: k, label: monthLabel(k, true), valor: 0 });
  }
  for (const p of purchases) for (let i = 0; i < p.remaining && i < 12; i++) proj[i].valor += p.value;
  return { purchases, projection: proj.filter((p, i) => p.valor > 0 || i < 3) };
}

export const INV_TYPE: Record<string, string> = {
  FIXED_INCOME: "Renda fixa", MUTUAL_FUND: "Fundos", EQUITY: "Ações", ETF: "ETFs", SECURITY: "Previdência",
  COE: "COE", OTHER: "Outros",
};
