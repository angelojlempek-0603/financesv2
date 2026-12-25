import "server-only";
import type { Account, Bill, FinanceData, Investment, ItemInfo, Transaction } from "./types";

const BASE = "https://api.pluggy.ai";

let cachedKey: { key: string; exp: number } | null = null;
let cachedData: { data: FinanceData; exp: number } | null = null;

export function isConfigured() {
  return Boolean(process.env.PLUGGY_CLIENT_ID && process.env.PLUGGY_CLIENT_SECRET && process.env.PLUGGY_ITEM_IDS);
}

function itemIds(): string[] {
  return (process.env.PLUGGY_ITEM_IDS || "")
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

async function apiKey(): Promise<string> {
  if (cachedKey && cachedKey.exp > Date.now()) return cachedKey.key;
  const res = await fetch(`${BASE}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientId: process.env.PLUGGY_CLIENT_ID,
      clientSecret: process.env.PLUGGY_CLIENT_SECRET,
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Falha ao autenticar na Pluggy (${res.status}). Confira Client ID e Secret.`);
  const json = await res.json();
  // a apiKey vale 2h; renovamos com folga
  cachedKey = { key: json.apiKey, exp: Date.now() + 100 * 60 * 1000 };
  return json.apiKey;
}

async function get<T = any>(path: string): Promise<T> {
  const key = await apiKey();
  const res = await fetch(`${BASE}${path}`, {
    headers: { "X-API-KEY": key, Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`GET ${path.split("?")[0]} → ${res.status} ${body.slice(0, 160)}`);
  }
  return res.json();
}

const num = (v: any) => (typeof v === "number" && isFinite(v) ? v : 0);
const optNum = (v: any) => (typeof v === "number" && isFinite(v) ? v : undefined);

function months(): number {
  const m = Number(process.env.HISTORY_MONTHS || 12);
  return Math.min(Math.max(m, 1), 24);
}

/** Transações pela API v2 (paginação por cursor; o GET /transactions antigo foi desativado). */
async function fetchTransactions(accountId: string, from: string): Promise<any[]> {
  const out: any[] = [];
  const first = `/v2/transactions?accountId=${encodeURIComponent(accountId)}&dateFrom=${from}T00:00:00.000Z`;
  let path: string | null = first;
  const seen = new Set<string>();
  for (let i = 0; path && i < 200; i++) {
    if (seen.has(path)) break; // cursor repetido: evita laço infinito
    seen.add(path);
    const r: any = await get<any>(path);
    out.push(...(r.results || []));
    path = nextPath(r.next, accountId);
  }
  return out;
}

/** O "next" da Pluggy costuma vir como query string ("?accountId=…&after=…"). */
function nextPath(next: unknown, accountId: string): string | null {
  if (!next || typeof next !== "string") return null;
  if (next.startsWith("?")) return `/v2/transactions${next}`;
  if (next.startsWith("/v2/transactions")) return next;
  if (next.startsWith("http")) {
    const u = new URL(next);
    if (u.host !== "api.pluggy.ai") return null; // nunca manda a chave para outro servidor
    return `${u.pathname}${u.search}`;
  }
  return `/v2/transactions?accountId=${encodeURIComponent(accountId)}&after=${encodeURIComponent(next)}`;
}

const digits = (v: any) => String(v ?? "").replace(/\D/g, "");
const normName = (v: any) =>
  String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();

/** É transferência para/de você mesmo? Usa CPF/CNPJ e nome do PIX/TED. */
function isSelfTransfer(t: any, amount: number, ownDocs: Set<string>, ownNames: Set<string>) {
  const pd = t.paymentData;
  if (!pd) return false;
  const other = amount < 0 ? pd.receiver : pd.payer;
  if (!other) return false;
  const doc = digits(other.documentNumber?.value ?? other.documentNumber);
  if (doc && ownDocs.has(doc)) return true;
  // mesmo CPF mascarado (ex.: ***.123.456-**): compara os dígitos do meio
  if (doc && doc.length >= 6) for (const d of ownDocs) if (d.length === 11 && d.includes(doc)) return true;
  // o CPF veio e não é o seu: é outra pessoa, ainda que o nome seja quase igual (pai, filho)
  if (doc.length >= 6 && ownDocs.size) return false;
  const name = normName(other.name);
  return Boolean(name && ownNames.has(name));
}

/** O CPF/CNPJ de quem pagou/recebeu veio preenchido e não é o seu? */
function isSomeoneElse(t: any, amount: number, ownDocs: Set<string>, ownNames: Set<string>) {
  const other = amount < 0 ? t.paymentData?.receiver : t.paymentData?.payer;
  const doc = digits(other?.documentNumber?.value ?? other?.documentNumber);
  return doc.length >= 6 && ownDocs.size > 0 && !isSelfTransfer(t, amount, ownDocs, ownNames);
}

/** Campos da Pluggy úteis para diagnóstico; CPF/CNPJ mascarados. */
function rawSubset(t: any, ownDocs: Set<string>, ownNames: Set<string>) {
  const party = (x: any) => {
    if (!x) return undefined;
    const doc = digits(x.documentNumber?.value ?? x.documentNumber);
    return {
      name: x.name,
      document: doc ? `***${doc.slice(-2)}` : undefined,
      isYou: Boolean((doc && [...ownDocs].some((d) => d === doc || (doc.length >= 6 && d.includes(doc)))) || (x.name && ownNames.has(normName(x.name)))),
      bank: x.routingNumber || x.branchNumber ? `${x.routingNumber ?? ""}/${x.branchNumber ?? ""}` : undefined,
    };
  };
  const pd = t.paymentData;
  return {
    type: t.type,
    amount: t.amount,
    amountInAccountCurrency: t.amountInAccountCurrency,
    status: t.status,
    category: t.category,
    categoryId: t.categoryId,
    descriptionRaw: t.descriptionRaw,
    operationType: t.operationType,
    balance: t.balance,
    paymentData: pd ? { paymentMethod: pd.paymentMethod, payer: party(pd.payer), receiver: party(pd.receiver), reason: pd.reason } : undefined,
    creditCardMetadata: t.creditCardMetadata
      ? { installmentNumber: t.creditCardMetadata.installmentNumber, totalInstallments: t.creditCardMetadata.totalInstallments, totalAmount: t.creditCardMetadata.totalAmount, purchaseDate: t.creditCardMetadata.purchaseDate, billId: t.creditCardMetadata.billId }
      : undefined,
  };
}

function signedAmount(t: any, accountType: string): number {
  const a = Math.abs(num(t.amount));
  if (t.type === "CREDIT") return a;
  if (t.type === "DEBIT") return -a;
  // fallback: em conta corrente negativo = saída; em cartão positivo = compra
  return accountType === "CREDIT" ? -num(t.amount) : num(t.amount);
}

export async function loadFinanceData(force = false, includeRaw = false): Promise<FinanceData> {
  if (!force && !includeRaw && cachedData && cachedData.exp > Date.now()) return cachedData.data;

  const fromDate = new Date();
  fromDate.setMonth(fromDate.getMonth() - months());
  fromDate.setDate(1);
  const from = fromDate.toISOString().slice(0, 10);

  const items: ItemInfo[] = [];
  const accounts: Account[] = [];
  const transactions: Transaction[] = [];
  const bills: Bill[] = [];
  const investments: Investment[] = [];
  const warnings: string[] = [];

  // seus documentos e nome (para reconhecer PIX/TED entre suas contas)
  const ownDocs = new Set<string>(digits(process.env.MY_CPF).length >= 11 ? [digits(process.env.MY_CPF)] : []);
  const ownNames = new Set<string>((process.env.MY_NAME || "").split(",").map(normName).filter(Boolean));
  for (const id of itemIds()) {
    try {
      const idt = await get<any>(`/identity?itemId=${id}`);
      if (digits(idt.document).length >= 11) ownDocs.add(digits(idt.document));
      if (idt.fullName) ownNames.add(normName(idt.fullName));
    } catch {
      // nem todo conector entrega identidade
    }
  }

  for (const id of itemIds()) {
    let institution = "Instituição";
    try {
      const item = await get<any>(`/items/${id}`);
      institution = item.connector?.name || institution;
      items.push({
        id,
        institution,
        status: item.status,
        lastUpdatedAt: item.lastUpdatedAt || item.updatedAt,
        nextAutoSyncAt: item.nextAutoSyncAt || undefined,
        meuPluggy: /meu ?pluggy/i.test(item.connector?.name || ""),
        error: item.error?.message,
      });
    } catch (e: any) {
      items.push({ id, institution: "?", status: "ERROR", error: e.message });
      warnings.push(`Item ${id.slice(0, 8)}…: ${e.message}`);
      continue;
    }

    try {
      const acc = await get<any>(`/accounts?itemId=${id}`);
      for (const a of acc.results || []) {
        const type: "BANK" | "CREDIT" = a.type === "CREDIT" ? "CREDIT" : "BANK";
        accounts.push({
          id: a.id,
          itemId: id,
          institution,
          name: a.marketingName || a.name || a.number || "Conta",
          type,
          subtype: a.subtype || "",
          balance: num(a.balance),
          creditLimit: optNum(a.creditData?.creditLimit),
          availableCreditLimit: optNum(a.creditData?.availableCreditLimit),
          balanceCloseDate: a.creditData?.balanceCloseDate,
          balanceDueDate: a.creditData?.balanceDueDate,
        });
        try {
          const txs = await fetchTransactions(a.id, from);
          for (const t of txs) {
            const meta = t.creditCardMetadata || {};
            const amount = signedAmount(t, type);
            const pd = t.paymentData;
            const other = pd ? (amount < 0 ? pd.receiver : pd.payer) : undefined;
            transactions.push({
              id: t.id,
              accountId: a.id,
              date: t.date,
              description: t.description || t.descriptionRaw || "",
              amount,
              ...(type === "BANK" && isSelfTransfer(t, amount, ownDocs, ownNames)
                ? { internal: true, internalReason: "PIX/TED com o seu próprio CPF ou nome" }
                : type === "BANK" && isSomeoneElse(t, amount, ownDocs, ownNames) ? { notSelf: true } : {}),
              raw: includeRaw ? rawSubset(t, ownDocs, ownNames) : undefined,
              counterpart: other?.name || undefined,
              billId: meta.billId || undefined,
              purchaseDate: typeof meta.purchaseDate === "string" ? meta.purchaseDate.slice(0, 10) : undefined,
              category: t.category || "Sem categoria",
              merchant: t.merchant?.businessName || t.merchant?.name,
              installmentNumber: optNum(meta.installmentNumber),
              totalInstallments: optNum(meta.totalInstallments),
            });
          }
        } catch (e: any) {
          warnings.push(`Transações de ${institution}: ${e.message}`);
        }
        if (type === "CREDIT") {
          try {
            const b = await get<any>(`/bills?accountId=${a.id}`);
            for (const bill of b.results || []) {
              bills.push({
                id: bill.id,
                accountId: a.id,
                dueDate: bill.dueDate,
                totalAmount: num(bill.totalAmount),
                minimumPaymentAmount: optNum(bill.minimumPaymentAmount),
              });
            }
          } catch {
            // nem todo conector entrega faturas
          }
        }
      }
    } catch (e: any) {
      warnings.push(`Contas de ${institution}: ${e.message}`);
    }

    try {
      const inv = await get<any>(`/investments?itemId=${id}&pageSize=500`);
      for (const i of inv.results || []) {
        if (i.status && i.status !== "ACTIVE") continue;
        investments.push({
          id: i.id,
          itemId: id,
          institution,
          name: i.name || i.code || "Investimento",
          type: i.type || "OTHER",
          subtype: i.subtype,
          balance: num(i.balance),
          amountInvested: optNum(i.amountOriginal ?? i.amount),
          amountProfit: optNum(i.amountProfit),
          lastMonthRate: optNum(i.lastMonthRate),
          lastTwelveMonthsRate: optNum(i.lastTwelveMonthsRate),
          dueDate: i.dueDate,
        });
      }
    } catch {
      // item sem produto de investimentos
    }
  }

  const data: FinanceData = {
    demo: false,
    fetchedAt: new Date().toISOString(),
    items,
    accounts,
    transactions,
    bills,
    investments,
    warnings,
    ownNames: [...ownNames].map((n) => n.split(" ").slice(0, 2).join(" ")).filter((n) => n.length >= 5),
  };
  if (!includeRaw) cachedData = { data, exp: Date.now() + 10 * 60 * 1000 };
  return data;
}

/**
 * Pede à Pluggy para sincronizar os itens de novo (PATCH /items/:id).
 * Conexões do Meu Pluggy não aceitam atualização manual (o Meu Pluggy atualiza sozinho a cada 24h),
 * então são puladas.
 */
export async function refreshItems(): Promise<string[]> {
  const key = await apiKey();
  const results: string[] = [];
  for (const id of itemIds()) {
    const item = await get<any>(`/items/${id}`).catch(() => null);
    const name = item?.connector?.name || id.slice(0, 8);
    if (/meu ?pluggy/i.test(item?.connector?.name || "")) {
      results.push(`${name}: atualiza sozinho a cada 24h (não aceita atualização manual)`);
      continue;
    }
    const res = await fetch(`${BASE}/items/${id}`, {
      method: "PATCH",
      headers: { "X-API-KEY": key, "Content-Type": "application/json" },
      body: "{}",
      cache: "no-store",
    });
    results.push(`${name}: ${res.ok ? "atualização iniciada" : `erro ${res.status}`}`);
  }
  cachedData = null;
  return results;
}
