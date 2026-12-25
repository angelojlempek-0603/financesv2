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
Object.assign(PT, {
  // nomes que a Pluggy manda e que faltavam traduzir; parecidos viram uma categoria só
  Automotive: "Carro", "Tolls and in vehicle payment": "Pedágio", "Sports goods": "Esportes", "Sporting goods": "Esportes",
  Houseware: "Casa", "Kids and toys": "Brinquedos", Bookstore: "Livros", "Office supplies": "Papelaria",
  University: "Educação", School: "Educação", "Online courses": "Educação", Gaming: "Jogos", Gas: "Gás",
  Accomodation: "Hospedagem", "Video streaming": "Assinaturas", "Music streaming": "Assinaturas", "Digital services": "Assinaturas",
  "Cinema, theater and concerts": "Cinema e shows", Tickets: "Cinema e shows", "Hospital clinics and labs": "Saúde",
  "Wellness and fitness": "Academia", "Tax on financial operations": "IOF e tarifas", "Credit card fees": "IOF e tarifas",
  "Bank fees": "IOF e tarifas", "Proceeds interests and dividends": "Rendimentos", "Loans and financing": "Financiamento",
  "Automatic investment": "Investimentos", "Transfer - Internal": "Transf. entre contas próprias",
  Telecommunications: "Internet e telefone", Internet: "Internet e telefone", Mobile: "Internet e telefone",
  "Online shopping": "Compras", Transfers: "Pix e transferências", "Transfer - PIX": "Pix e transferências",
  "Transfer - TED": "Pix e transferências", "Transfer - Bank Slip": "Pix e transferências", "Transfer - Bank slip": "Pix e transferências",
});
export const catPt = (c: string) => PT[c] || c;

/** Movimentações que não são gasto/renda real (evita contar duas vezes). */
const INTERNAL = /empréstimo recebido|same person transfer|entre contas próprias|^investimentos$|renda fixa|renda variável|credit card payment|^investments$|fixed income|variable income|investment|mesma titularidade|pagamento de fatura|resgate|aplica/i;
const INTERNAL_DESC = /PAGAMENTO (DE )?FATURA|PAGTO\.? (DE )?FATURA|PGTO\.? (DE )?FATURA|PAG FATURA|FATURA CARTAO|PAGAMENTO RECEBIDO|PAGTO\.? POR DEB|PAGTO ANTECIPADO|GASTOS CARTAO DE CREDITO|DEB(ITO)? AUT(OMATICO)?\.? FATURA|MESMA TITULARIDADE|ENTRE CONTAS|APLICACAO|APLICAÇÃO|RESGATE|\bRDB\b|CAIXINHA|PORQUINHO|COFRINHO|TESOURO DIRETO|POUPANCA AUTOMATICA|TRANSFER SALDO POUPANCA|BAIXA AUTOM(AT)? (C CORRENTE|POUPANCA)/i;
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

/** Conta como gasto? Compras (negativas) e estornos no cartão (positivos, que abatem). Some sempre `-t.amount`. */
export const isSpend = (t: Transaction) => (t.amount < 0 || t.refund === true) && !t.reimb && !t.settles && !isInternal(t) && !isFuture(t);
/** Mês a que a renda pertence: salário adiantado para o dia 30 ou 31 conta no mês seguinte. */
export const incomeMonth = (t: Transaction) => t.incomeMonth || t.date.slice(0, 7);
/** Pix de quem devolve o que você adiantou: abate do gasto, não é renda */
export const REFUND_CAT = "Reembolsos";
export const isSalary = (t: Transaction) => /sal[aá]rio|salary/i.test(t.category) || /SALARIO|SALDO C\/SAL/i.test(t.description);
/** Conta como renda? */
export const isIncome = (t: Transaction) => t.amount > 0 && !t.refund && !isInternal(t) && !isFuture(t);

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
/** sem centavos, para simulações */
export const brl0 = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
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
    const i = idx[isIncome(t) ? incomeMonth(t) : monthKey(t.date)];
    if (i === undefined) continue;
    if (isIncome(t)) rows[i].entradas += t.amount;
    else if (isSpend(t)) rows[i].saidas += -t.amount;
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

/** `routine`: sem os gastos com orçamento próprio (viagem particular) */
export function spendByCategory(data: FinanceData, monthsSet: Set<string>, routine = false) {
  const map: Record<string, { total: number; count: number }> = {};
  for (const t of data.transactions) {
    if (!isSpend(t) || !monthsSet.has(monthKey(t.date)) || (routine && t.apart)) continue;
    const c = catPt(t.category);
    map[c] ??= { total: 0, count: 0 };
    map[c].total += -t.amount;
    map[c].count++;
  }
  return Object.entries(map)
    .map(([category, v]) => ({ category, ...v }))
    .filter((c) => c.total > 0.005)
    .sort((a, b) => b.total - a.total);
}

export function topMerchants(data: FinanceData, monthsSet: Set<string>, n = 10) {
  const map: Record<string, { total: number; count: number }> = {};
  for (const t of data.transactions) {
    if (!isSpend(t) || !monthsSet.has(monthKey(t.date))) continue;
    const name = (t.merchant || t.description.replace(/\s+\d+\/\d+$/, "").replace(/\s{2,}.*/, "")).trim().toUpperCase().slice(0, 32);
    map[name] ??= { total: 0, count: 0 };
    map[name].total += -t.amount;
    map[name].count++;
  }
  return Object.entries(map)
    .map(([name, v]) => ({ name, ...v }))
    .filter((c) => c.total > 0.005)
    .sort((a, b) => b.total - a.total)
    .slice(0, n);
}

export const INV_TYPE: Record<string, string> = {
  FIXED_INCOME: "Renda fixa", MUTUAL_FUND: "Fundos", EQUITY: "Ações", ETF: "ETFs", SECURITY: "Previdência",
  COE: "COE", OTHER: "Outros",
};
