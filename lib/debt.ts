import type { FinanceData, Transaction } from "./types";
import { incomeMonth, isFuture, isIncome, isInternal, isSalary } from "./analytics";

export interface Debt {
  id: string;
  name: string;
  total: number;
  /** nome de quem emprestou, como aparece no extrato: ajuda a lembrar de marcar o Pix que for pagamento */
  who?: string;
  since?: string; // AAAA-MM-DD
  /** pagamentos que você registrou à mão */
  paid: { date: string; amount: number }[];
  /** cópia dos pagamentos marcados no extrato: o banco só mostra 12 meses, e sem isso a dívida voltaria a crescer */
  kept?: { id: string; date: string; amount: number }[];
  /** "grandes": poucas parcelas em meses escolhidos; "mensal": valor fixo todo mês */
  mode?: "mensal" | "grandes";
  lumps?: { month: string; amount: number }[];
  monthly?: number;
  start?: string; // AAAA-MM do primeiro pagamento mensal
}
export interface PlanEvent {
  id: string;
  name: string;
  amount: number; // sempre positivo
  month: string; // AAAA-MM
  kind: "gasto" | "entrada";
  /** entrada que vai inteira para a dívida (só no pagamento mensal) */
  toDebt?: boolean;
  /** repete no mesmo mês todo ano (13º, FGTS, IPVA) */
  yearly?: boolean;
  day?: number; // dia do vencimento, quando se sabe
  /** já aconteceu: o dinheiro já está (ou já saiu) da conta, não projeta de novo */
  done?: boolean;
}
export interface Routine {
  cards: Record<string, number>; // gasto médio por fatura em cada cartão, sem parcelas
  bank: number; // outros gastos da conta por mês
  fixed: number; // recorrentes detectadas que você não cadastrou
  other: number; // outras entradas por mês
  back?: number; // reembolsos que voltam por mês
  inst?: { value: number; n: number }; // compras parceladas novas por mês
  goalCut: number; // economia por cumprir as metas
  catDaily?: Record<string, number>; // o mesmo, sem as parcelas: é a parte que dá para cortar
  catAvg?: Record<string, number>; // média de cada categoria quando o plano foi salvo: mede quanto as metas economizam
}
/** IPVA e licenciamento: o app monta as datas pelo final da placa. */
export interface CarTaxes {
  plate?: string; // último número da placa
  ipva?: number; // valor cheio
  ipvaEst?: boolean; // é estimativa, ainda não o valor oficial
  ipvaMode?: "vista" | "fevereiro" | "parcelado";
  lic?: number;
}
/** Entra ou sai todo mês, além do salário e das contas fixas: ajuda em casa, fim do vale, mesada. */
export interface Monthly {
  id: string;
  name: string;
  amount: number;
  kind: "entrada" | "gasto";
  from?: string; // AAAA-MM do primeiro; vazio = já vale
  until?: string; // AAAA-MM do último; vazio = sem fim
  day?: number;
  /** quem manda o Pix: o app reconhece quando já caiu no mês */
  who?: string;
  /** compra parcelada: não aumenta o limite do dia a dia */
  inst?: boolean;
}
/**
 * Férias: o adiantamento traz o salário dos dias parados mais um terço. O plano conta o salário normal todo mês
 * e só o terço como dinheiro a mais; o resto fica guardado para completar o salário seguinte, que vem menor.
 */
export interface Vacation {
  month: string; // mês em que o adiantamento cai
  days: number;
  sell?: number; // dias vendidos
  pay?: number; // valor que você informou para o adiantamento
  est?: number; // valor estimado, quando você não informou
  less?: number; // de versões antigas
}
/** Do adiantamento, quanto é dinheiro a mais: o terço dos dias parados e os dias vendidos inteiros. */
export const vacationExtra = (v: Vacation, pay: number) => Math.round(pay * (1 - (0.75 * v.days) / (v.days + (v.sell || 0))));
/** Os períodos de férias do plano, do mais próximo ao mais distante. */
export const vacationsOf = (p: { vacation?: Vacation; vacations?: Vacation[] }): Vacation[] =>
  [...(p.vacations ?? (p.vacation ? [p.vacation] : []))].sort((a, b) => a.month.localeCompare(b.month));
/** Casa nova: aluguel e o que muda a partir da mudança. */
export interface NewHome {
  from?: string; // AAAA-MM do primeiro aluguel
  rent?: number;
  other?: number; // condomínio e contas da casa nova
  deposit?: number; // caução, uma vez
  /** continua pagando o condomínio atual depois da mudança */
  keepCondo?: boolean;
}
export interface Baseline {
  savedAt: string; // AAAA-MM-DD
  /** primeira vez que o plano foi salvo: a economia das metas vale desde então */
  startedAt?: string;
  /** resumo do que estava planejado, para avisar quando você muda algo depois de salvar */
  sign?: string;
  /** a rotina que o plano supôs. Fica congelada: senão um mês ruim mudaria a régua junto */
  routine?: Routine;
  /** gasto médio do dia a dia por mês quando o plano foi salvo */
  daily?: number;
  /** real = quanto havia de verdade quando o mês fechou, guardado para depois que sair do extrato */
  rows: { month: string; pot: number; debtLeft: number; real?: number }[];
}
export interface Plan {
  debts: Debt[];
  events: PlanEvent[];
  /** parcelas que você vai pagar com o dinheiro guardado (chave do parcelamento) */
  fromSavings: string[];
  /** o que entra ou sai todo mês além do salário */
  monthly?: Monthly[];
  /** quem só devolve o que você adiantou (empresa, pai): abate dos gastos em vez de virar renda */
  refunders?: { name: string; who: string }[];
  /** entradas incertas que você quer contar mesmo assim, por mês; vazio = nada */
  otherIncome?: number;
  /** quanto quer manter sempre guardado */
  reserveMin?: number;
  /** contar com o cumprimento das metas por categoria */
  meetGoals?: boolean;
  /** corte extra por mês, além das metas */
  extraCut?: number;
  /** "não foi empréstimo": não sugerir de novo */
  dismissed?: string[];
  car?: CarTaxes;
  home?: NewHome;
  /** versões antigas guardavam um período só */
  vacation?: Vacation;
  vacations?: Vacation[];
  /** limite de compras parceladas novas por mês (valor cheio); vazio = a sua média */
  newInst?: number;
  /** foto do plano para comparar com o que acontece de verdade */
  baseline?: Baseline;
}
export const EMPTY_PLAN: Plan = { debts: [], events: [], fromSavings: [] };
export const LOAN_CAT = "Empréstimo recebido";
/** Só o que você marcar com esta categoria abate da dívida. */
export const LOAN_BACK_CAT = "Pagamento de empréstimo";

export const up = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
export const personKey = up;
export const personOf = (t: Transaction) => up(t.description.split("|").pop() || t.description);

export const activeIn = (x: Monthly, month: string) => (!x.from || month >= x.from) && (!x.until || month <= x.until);
export const payersOf = (p?: Plan) => new Set((p?.monthly || []).filter((x) => x.kind === "entrada" && x.who).map((x) => up(x.who!)));
/** Quanto deste item ainda vale para o mês. No mês atual, o que já caiu não conta de novo. */
export function monthlyIn(x: Monthly, month: string, data: FinanceData, now = new Date()) {
  if (!activeIn(x, month)) return 0;
  const cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  if (month !== cur) return x.amount;
  if (x.kind === "gasto") return 0; // o que já saiu está no saldo; o resto está na média do mês
  const who = x.who ? up(x.who) : "";
  const got = who ? data.transactions.filter((t) => isIncome(t) && t.date.slice(0, 7) === month && personOf(t) === who).reduce((s, t) => s + t.amount, 0) : 0;
  if (got >= x.amount * 0.5) return 0; // já mandou deste mês
  return now.getDate() <= (x.day ?? 5) + 10 ? x.amount - got : 0;
}

const samePay = (k: { date: string; amount: number }, t: Transaction) => t.date.slice(0, 10) === k.date && Math.abs(-t.amount - k.amount) < 0.01;
/** Pagamentos guardados que não estão mais no extrato. Se o gasto ainda está lá, vale a categoria dele. */
const lostPayments = (d: Debt, txs: Transaction[]) => {
  const ids = new Set(txs.map((t) => t.id));
  return (d.kept || []).filter((k) => !ids.has(k.id) && !txs.some((t) => t.loan === d.id && samePay(k, t)));
};
/** Pagamentos da dívida: os registrados à mão e os gastos que você marcou com a categoria "Pagamento de empréstimo". */
export function debtPayments(d: Debt, data: FinanceData) {
  const auto = data.transactions
    .filter((t) => t.loan === d.id && t.amount < 0)
    .map((t) => ({ date: t.date.slice(0, 10), amount: -t.amount, auto: true, kept: undefined as string | undefined }));
  const old = (d.kept || []).length ? lostPayments(d, data.transactions).map((k) => ({ date: k.date, amount: k.amount, auto: true, kept: k.id as string | undefined })) : [];
  return [...auto, ...old, ...d.paid.map((p) => ({ ...p, auto: false, kept: undefined as string | undefined }))].sort((a, b) => b.date.localeCompare(a.date));
}
/** Liga cada pagamento marcado à dívida certa: a de quem recebeu o Pix ou, sem nome que bata, a mais antiga que já existia. */
export function markLoanPayments(txs: Transaction[], debts: Debt[]): Transaction[] {
  if (!debts.length) return txs;
  // o banco reconectou e mandou o mesmo Pix com outro código: continua sendo pagamento
  const lost = debts.some((d) => d.kept?.length) ? debts.flatMap((d) => lostPayments(d, txs).map((k) => ({ k, id: d.id }))) : [];
  return txs.map((t) => {
    if (t.amount >= 0) return t;
    if (t.category !== LOAN_BACK_CAT) {
      const x = lost.length && !t.originalCategory && !isInternal(t) ? lost.find((y) => samePay(y.k, t)) : undefined;
      return x ? { ...t, category: LOAN_BACK_CAT, originalCategory: t.category, loan: x.id, apart: true } : t;
    }
    const day = t.date.slice(0, 10);
    const open = debts.filter((d) => !d.since || day >= d.since);
    const d = open.find((x) => x.who && up(x.who) === personOf(t)) || open[0];
    // tem dinheiro separado no plano: fora das metas e das médias
    return d ? { ...t, loan: d.id, apart: true } : t;
  });
}
/** Pix para quem te emprestou, dos últimos 45 dias e de valor alto, que você ainda não disse se foi pagamento. */
export function maybeLoanPayments(debts: Debt[], data: FinanceData, now = new Date()) {
  const from = new Date(now.getTime() - 45 * 864e5).toISOString().slice(0, 10);
  return debts.filter((d) => d.who).flatMap((d) => {
    const first = [...(d.lumps || [])].sort((a, b) => a.month.localeCompare(b.month))[0]?.amount || d.monthly || d.total;
    const min = Math.max(300, Math.min(1000, first * 0.4));
    return data.transactions.filter((t) => t.amount <= -min && !t.originalCategory && !t.reimb && !isInternal(t) && t.date.slice(0, 10) >= from && (!d.since || t.date.slice(0, 10) >= d.since) && personOf(t) === up(d.who!));
  });
}
export const debtLeft = (d: Debt, data: FinanceData) => Math.max(0, d.total - debtPayments(d, data).reduce((x, p) => x + p.amount, 0));

/** O item acontece neste mês? (considera os que repetem todo ano) */
export const eventIn = (e: PlanEvent, month: string) =>
  (e.month === month && !e.done) || Boolean(e.yearly && month > e.month && month.slice(5) === e.month.slice(5));

/** Salário que já caiu para o mês (o de janeiro pode cair em 31/12). */
export const salaryIn = (data: FinanceData, month: string) =>
  data.transactions.filter((t) => isIncome(t) && isSalary(t) && incomeMonth(t) === month).reduce((x, t) => x + t.amount, 0);

/** Já dá para ver no extrato que o item aconteceu? Evita contar duas vezes sem você precisar marcar. */
export function settled(e: PlanEvent, month: string, data: FinanceData, salary?: number, all: PlanEvent[] = []) {
  if (e.kind === "entrada") {
    const exact = (x: PlanEvent) => (x.id.startsWith("vac-pay") && data.transactions.find((t) => t.vac === "extra" && incomeMonth(t) === month)) || data.transactions.find((t) => isIncome(t) && incomeMonth(t) === month && Math.abs(t.amount - x.amount) <= x.amount * 0.05);
    if (exact(e)) return true;
    if (!salary) return false;
    // extra que veio junto do salário: com dois extras no mês (bônus e férias), cada um precisa do seu dinheiro
    let extra = salaryIn(data, month) - salary;
    const list = [...all.filter((x) => x.kind === "entrada" && x.id !== e.id && eventIn(x, month)), e].sort((a, b) => b.amount - a.amount);
    for (const x of list) {
      const t = x.id === e.id ? undefined : exact(x);
      if (t) { if (isSalary(t)) extra -= t.amount; continue; }
      const came = extra >= x.amount * 0.9;
      if (x.id === e.id) return came;
      if (came) extra -= x.amount;
    }
    return false;
  }
  if (e.id.startsWith("vac-less")) return salaryIn(data, month) > 500; // o salário menor já caiu, o saldo já mostra
  if (!e.id.startsWith("car-")) return false;
  return Boolean(taxPaid(data, month, e.amount, e.id.startsWith("car-ipva") ? 0.3 : 0.15));
}
/** O imposto do carro já foi pago no mês? A folga existe porque o valor costuma ser estimado. */
export const taxPaid = (data: FinanceData, month: string, amount: number, slack: number) =>
  data.transactions.find((t) => t.amount < 0 && !isInternal(t) && !isFuture(t) && t.category === "Taxes" && t.date.slice(0, 7) === month && Math.abs(-t.amount - amount) <= amount * slack);

/** Parcelas grandes que ainda faltam: o que já foi pago abate das primeiras. */
export function lumpsLeft(d: Debt, paidTotal: number, cur: string) {
  let paid = paidTotal;
  const out: { month: string; amount: number }[] = [];
  for (const l of [...(d.lumps || [])].sort((a, b) => a.month.localeCompare(b.month))) {
    const used = Math.min(paid, l.amount);
    paid -= used;
    const amount = l.amount - used;
    // parcela atrasada continua devida: cai no mês atual
    if (amount > 0.01) out.push({ month: l.month < cur ? cur : l.month, amount });
  }
  return out;
}

/** Como a dívida será paga daqui para frente. */
export interface Payoff { left: number; takesExtra: boolean; pay: (month: string) => number }
export function payoffOf(d: Debt, data: FinanceData, cur: string): Payoff {
  const payments = debtPayments(d, data);
  const total = payments.reduce((x, p) => x + p.amount, 0);
  const left = Math.max(0, d.total - total);
  if (d.mode === "grandes") {
    const lumps = lumpsLeft(d, total, cur);
    return { left, takesExtra: false, pay: (m) => lumps.filter((l) => l.month === m).reduce((x, l) => x + l.amount, 0) };
  }
  const thisMonth = payments.filter((p) => p.date.slice(0, 7) === cur).reduce((x, p) => x + p.amount, 0);
  return { left, takesExtra: true, pay: (m) => (d.monthly && d.start && m >= d.start ? Math.max(0, d.monthly - (m === cur ? thisMonth : 0)) : 0) };
}

/** Muda quando o plano muda de verdade (marcar um item como feito não conta). */
export const planSign = (p: Plan) =>
  JSON.stringify([
    [...p.events].map((e) => [e.name, e.amount, e.month, e.kind, Boolean(e.yearly)]).sort(),
    p.debts.map((d) => [d.total, d.mode || "", d.lumps || [], d.monthly || 0, d.start || ""]),
    p.home?.rent ? [p.home.from, p.home.rent, p.home.other || 0, Boolean(p.home.keepCondo)] : 0,
    (p.refunders || []).map((r) => r.who).sort(),
    p.newInst ?? null,
    p.monthly?.length ? p.monthly.map((x) => [x.name, x.amount, x.kind, x.from || "", x.until || ""]) : 0,
    p.extraCut || 0, p.meetGoals || false, p.otherIncome ?? null,
  ]);

type MiniBill = { name: string; amount: number; repeat: string };
export const isCondo = (b: { name: string }) => /condom[ií]nio/i.test(b.name);
/** O que a casa nova soma e tira das contas de cada mês. Só vale depois de você informar o aluguel. */
export const condoOf = (bills: MiniBill[]) => bills.filter((b) => isCondo(b) && b.repeat === "monthly").reduce((x, b) => x + b.amount, 0);
export const isRent = (b: { name: string }) => /alugu[eé]l/i.test(b.name);
export function homeCosts(plan: Plan | undefined, month: string, bills: MiniBill[]) {
  const h = plan?.home;
  if (!h?.rent || !h.from || month < h.from) return { rent: 0, other: 0, drop: 0 };
  const registered = bills.some(isRent); // já virou conta fixa
  return { rent: registered ? 0 : h.rent, other: h.other || 0, drop: h.keepCondo ? 0 : condoOf(bills) };
}

const IPVA_DAY_2027 = [22, 11, 12, 13, 14, 15, 18, 19, 20, 21]; // São Paulo, pelo final da placa (0 a 9)
const LIC_MONTH = [12, 7, 7, 8, 8, 9, 9, 10, 10, 11]; // São Paulo: mês do licenciamento pelo final da placa
export const ipvaDay = (plate: string | undefined, year: number) => (plate && year === 2027 ? IPVA_DAY_2027[Number(plate)] : undefined);
export const licMonth = (plate?: string) => (plate ? LIC_MONTH[Number(plate)] : 12);
/** Ano do próximo IPVA: de junho em diante já é o do ano que vem. */
export const ipvaYear = (now = new Date()) => now.getFullYear() + (now.getMonth() >= 5 ? 1 : 0);

export function carEvents(c: CarTaxes, old: PlanEvent[], now = new Date()): PlanEvent[] {
  const y = ipvaYear(now);
  const mm = (m: number) => String(m).padStart(2, "0");
  const day = ipvaDay(c.plate, y);
  const out: PlanEvent[] = [];
  if (c.ipva) {
    const mode = c.ipvaMode || "vista";
    if (mode === "vista") out.push({ id: "car-ipva-1", name: "IPVA à vista, com 3% de desconto", amount: Math.round(c.ipva * 97) / 100, month: `${y}-01`, day, kind: "gasto", yearly: true });
    else if (mode === "fevereiro") out.push({ id: "car-ipva-1", name: "IPVA à vista", amount: c.ipva, month: `${y}-02`, day, kind: "gasto", yearly: true });
    else for (let i = 1; i <= 5; i++) out.push({ id: `car-ipva-${i}`, name: `IPVA ${i}/5`, amount: Math.round((c.ipva / 5) * 100) / 100, month: `${y}-${mm(i)}`, day, kind: "gasto", yearly: true });
  }
  if (c.lic) {
    const m = licMonth(c.plate);
    const ly = now.getFullYear() + (m <= now.getMonth() + 1 && now.getMonth() === 11 ? 1 : m < now.getMonth() + 1 ? 1 : 0);
    out.push({ id: "car-lic", name: "Licenciamento", amount: c.lic, month: `${ly}-${mm(m)}`, kind: "gasto", yearly: true });
  }
  // o que você já marcou como feito continua feito
  return out.map((e) => ({ ...e, done: old.find((o) => o.id === e.id && o.month === e.month)?.done }));
}
