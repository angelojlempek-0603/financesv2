/** BENEFIT = cartão de benefício lançado à mão (não entra no saldo nem na previsão de caixa) */
export type AccountType = "BANK" | "CREDIT" | "BENEFIT";

export interface Account {
  id: string;
  itemId: string;
  institution: string;
  name: string;
  type: AccountType;
  subtype: string;
  balance: number;
  creditLimit?: number;
  availableCreditLimit?: number;
  balanceCloseDate?: string;
  balanceDueDate?: string;
}

export interface Transaction {
  id: string;
  accountId: string;
  date: string; // ISO
  description: string;
  amount: number; // signed: + entrada, - saída
  category: string;
  merchant?: string;
  installmentNumber?: number;
  totalInstallments?: number;
  /** data da compra original (parcelados), AAAA-MM-DD */
  purchaseDate?: string;
  note?: string; // observação sua
  /** movimentação entre contas suas (não é gasto nem renda) */
  internal?: boolean;
  /** o banco informou o CPF/CNPJ de quem pagou/recebeu e não é o seu (mesmo que o nome seja parecido) */
  notSelf?: boolean;
  /** salário que caiu nos últimos dias do mês e é do mês seguinte (AAAA-MM) */
  incomeMonth?: string;
  /** adiantamento de férias: "extra" é o terço, "held" é o que fica guardado para completar o salário seguinte */
  vac?: "extra" | "held";
  /** crédito no cartão que devolve uma compra: abate dos gastos, não é renda */
  refund?: boolean;
  /** a categoria veio de outra parcela da mesma compra */
  autoCat?: boolean;
  /** pagamento de empréstimo: de qual dívida do plano abate */
  loan?: string;
  /** gasto com orçamento próprio: fora das metas e da média */
  apart?: boolean;
  /** gasto que alguém vai devolver: não conta como seu ("ok" = já devolveram) */
  reimb?: "pendente" | "ok";
  /** Pix que quitou um gasto marcado: nem renda, nem desconto no gasto */
  settles?: boolean;
  /** valor original, quando só parte do gasto volta */
  whole?: number;
  /** quem pagou/recebeu (PIX/TED), quando a Pluggy informa */
  counterpart?: string;
  /** por que foi considerada transferência interna */
  internalReason?: string;
  /** fatura do cartão a que a compra pertence (Pluggy) */
  billId?: string;
  /** campos originais da Pluggy (só no arquivo de diagnóstico) */
  raw?: Record<string, unknown>;
  originalCategory?: string; // categoria da Pluggy, quando você trocou
}

/** Gasto que você adiantou e alguém vai devolver. */
export interface Receivable {
  id: string; // transação marcada
  name: string;
  date: string;
  who?: string; // quem devolve; vazio = qualquer um dos seus reembolsos
  month?: string; // AAAA-MM em que você espera receber
  group?: string; // nome da viagem
  want: number;
  left: number; // quanto ainda falta voltar
  manual?: boolean; // você marcou como recebido à mão
}

export interface Bill {
  id: string;
  accountId: string;
  dueDate: string;
  totalAmount: number;
  minimumPaymentAmount?: number;
}

export interface Investment {
  id: string;
  itemId: string;
  institution: string;
  name: string;
  type: string;
  subtype?: string;
  balance: number;
  amountInvested?: number;
  amountProfit?: number;
  lastMonthRate?: number;
  lastTwelveMonthsRate?: number;
  dueDate?: string;
}

export interface ItemInfo {
  id: string;
  institution: string;
  status: string;
  lastUpdatedAt?: string;
  nextAutoSyncAt?: string;
  error?: string;
  /** conexão via Meu Pluggy: atualiza sozinha a cada 24h e não aceita atualização manual */
  meuPluggy?: boolean;
}

export interface FinanceData {
  /** gastos marcados como "vão me devolver" (montado no app) */
  receivables?: Receivable[];
  demo: boolean;
  fetchedAt: string;
  items: ItemInfo[];
  accounts: Account[];
  transactions: Transaction[];
  bills: Bill[];
  investments: Investment[];
  warnings: string[];
  /** seu nome (primeiras palavras), para reconhecer PIX entre suas contas pela descrição */
  ownNames?: string[];

}
