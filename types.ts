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
