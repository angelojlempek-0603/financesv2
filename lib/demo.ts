import type { Account, Bill, FinanceData, Investment, Transaction } from "./types";

// Dados fictícios para testar o app sem credenciais.
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

export function demoData(): FinanceData {
  const r = rng(42);
  const today = new Date();
  const accounts: Account[] = [
    { id: "acc-nu-cc", itemId: "demo-1", institution: "Nubank", name: "Conta Nubank", type: "BANK", subtype: "CHECKING_ACCOUNT", balance: 4820.35 },
    { id: "acc-itau-cc", itemId: "demo-2", institution: "Itaú", name: "Conta Corrente Itaú", type: "BANK", subtype: "CHECKING_ACCOUNT", balance: 12310.9 },
    {
      id: "acc-nu-card", itemId: "demo-1", institution: "Nubank", name: "Nubank Ultravioleta", type: "CREDIT", subtype: "CREDIT_CARD",
      balance: 3240.12, creditLimit: 15000, availableCreditLimit: 9850.4,
      balanceCloseDate: new Date(today.getFullYear(), today.getMonth(), 3).toISOString(),
      balanceDueDate: new Date(today.getFullYear(), today.getMonth(), 10).toISOString(),
    },
    {
      id: "acc-itau-card", itemId: "demo-2", institution: "Itaú", name: "Itaú Personnalité Black", type: "CREDIT", subtype: "CREDIT_CARD",
      balance: 1875.6, creditLimit: 22000, availableCreditLimit: 18400,
      balanceCloseDate: new Date(today.getFullYear(), today.getMonth(), 20).toISOString(),
      balanceDueDate: new Date(today.getFullYear(), today.getMonth(), 28).toISOString(),
    },
  ];

  const spend: [string, string[], number, number][] = [
    ["Groceries", ["Pão de Açúcar", "Carrefour", "Hortifruti"], 6, 180],
    ["Eating out", ["iFood", "Outback", "Padaria Real", "Rappi"], 10, 75],
    ["Taxi and ride-hailing", ["Uber", "99"], 9, 28],
    ["Gas stations", ["Shell", "Ipiranga"], 2, 210],
    ["Digital services", ["Netflix", "Spotify", "Amazon Prime"], 3, 40],
    ["Shopping", ["Amazon", "Mercado Livre", "Renner"], 3, 160],
    ["Pharmacy", ["Drogasil", "Raia"], 2, 70],
    ["Leisure", ["Ingresso.com", "Cinemark"], 1, 120],
  ];
  const transactions: Transaction[] = [];
  let id = 0;
  for (let m = 11; m >= 0; m--) {
    const base = new Date(today.getFullYear(), today.getMonth() - m, 1);
    const days = m === 0 ? today.getDate() : new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
    const d = (day: number) => new Date(base.getFullYear(), base.getMonth(), Math.min(day, days), 12).toISOString();
    if (days >= 5) transactions.push({ id: `t${id++}`, accountId: "acc-itau-cc", date: d(5), description: "SALARIO EMPRESA XYZ LTDA", amount: 14500, category: "Salary" });
    if (days >= 15 && r() > 0.5) transactions.push({ id: `t${id++}`, accountId: "acc-nu-cc", date: d(15), description: "PIX RECEBIDO - FREELA", amount: Math.round(1200 + r() * 2500), category: "Income" });
    if (days >= 10) {
      transactions.push({ id: `t${id++}`, accountId: "acc-itau-cc", date: d(10), description: "ALUGUEL APTO", amount: -3800, category: "Rent" });
      transactions.push({ id: `t${id++}`, accountId: "acc-itau-cc", date: d(10), description: "CONDOMINIO", amount: -890, category: "Housing" });
      transactions.push({ id: `t${id++}`, accountId: "acc-itau-cc", date: d(10), description: "ENEL ENERGIA", amount: -Math.round(180 + r() * 120), category: "Electricity" });
      transactions.push({ id: `t${id++}`, accountId: "acc-nu-cc", date: d(10), description: "PAGAMENTO FATURA NUBANK", amount: -Math.round(4300 + r() * 900), category: "Credit card payment" });
      transactions.push({ id: `t${id++}`, accountId: "acc-itau-cc", date: d(12), description: "APLICACAO CDB", amount: -3000, category: "Investments" });
      transactions.push({ id: `t${id++}`, accountId: "acc-itau-cc", date: d(12), description: "PAGAMENTO FATURA ITAU", amount: -Math.round(1900 + r() * 600), category: "Credit card payment" });
      transactions.push({ id: `t${id++}`, accountId: "acc-itau-cc", date: d(8), description: "TED MESMA TITULARIDADE", amount: -1500, category: "Same person transfer" });
      transactions.push({ id: `t${id++}`, accountId: "acc-nu-cc", date: d(8), description: "TED MESMA TITULARIDADE", amount: 1500, category: "Same person transfer" });
      transactions.push({ id: `t${id++}`, accountId: "acc-itau-cc", date: d(20), description: "PLANO DE SAUDE", amount: -640, category: "Health insurance" });
      transactions.push({ id: `t${id++}`, accountId: "acc-itau-cc", date: d(6), description: "ACADEMIA SMARTFIT", amount: -129.9, category: "Gyms and fitness centers" });
      transactions.push({ id: `t${id++}`, accountId: "acc-itau-cc", date: d(2), description: "TARIFA PACOTE SERVICOS", amount: -39.9, category: "Bank fees" });
      transactions.push({ id: `t${id++}`, accountId: "acc-nu-card", date: d(3), description: "NETFLIX.COM", amount: -55.9, category: "Digital services", merchant: "Netflix" });
      transactions.push({ id: `t${id++}`, accountId: "acc-nu-card", date: d(3), description: "SPOTIFY", amount: -21.9, category: "Digital services", merchant: "Spotify" });
    }
    for (const [cat, merchants, n, avg] of spend) {
      const count = Math.max(0, Math.round(n * (m === 0 ? days / 30 : 1) * (0.7 + r() * 0.6)));
      for (let k = 0; k < count; k++) {
        const merchant = merchants[Math.floor(r() * merchants.length)];
        transactions.push({
          id: `t${id++}`,
          accountId: r() > 0.35 ? "acc-nu-card" : "acc-itau-card",
          date: d(1 + Math.floor(r() * days)),
          description: merchant.toUpperCase(),
          amount: -Math.round(avg * (0.4 + r() * 1.3) * 100) / 100,
          category: cat,
          merchant,
        });
      }
    }
  }
  // PIX entre as próprias contas sem marcação da Pluggy (o app deve reconhecer)
  for (let m = 3; m >= 1; m--) {
    const dt = new Date(today.getFullYear(), today.getMonth() - m, 18, 12).toISOString();
    transactions.push({ id: `t${id++}`, accountId: "acc-itau-cc", date: dt, description: "PIX ENVIADO FULANO DE TAL", amount: -800, category: "Transfer - PIX" });
    transactions.push({ id: `t${id++}`, accountId: "acc-nu-cc", date: dt, description: "PIX RECEBIDO FULANO DE TAL", amount: 800, category: "Transfer - PIX" });
  }
  // cobrança duplicada de exemplo
  {
    const dt = new Date(today.getFullYear(), today.getMonth(), Math.max(1, today.getDate() - 3), 20).toISOString();
    transactions.push({ id: `t${id++}`, accountId: "acc-nu-card", date: dt, description: "IFOOD *RESTAURANTE", amount: -87.4, category: "Food delivery", merchant: "iFood" });
    transactions.push({ id: `t${id++}`, accountId: "acc-nu-card", date: dt, description: "IFOOD *RESTAURANTE", amount: -87.4, category: "Food delivery", merchant: "iFood" });
  }
  // compras parceladas
  const parc: [string, number, number, number][] = [["SAMSUNG TV 55", 10, 419.9, 4], ["PASSAGEM LATAM", 6, 380, 2], ["MAGALU GELADEIRA", 12, 290, 7]];
  for (const [desc, total, val, startAgo] of parc) {
    for (let k = 1; k <= Math.min(total, startAgo + 1); k++) {
      const dt = new Date(today.getFullYear(), today.getMonth() - startAgo + k - 1, 4, 12);
      transactions.push({
        id: `t${id++}`, accountId: "acc-nu-card", date: dt.toISOString(), description: `${desc} ${k}/${total}`,
        amount: -val, category: desc.includes("PASSAGEM") ? "Airport and airlines" : "Electronics", installmentNumber: k, totalInstallments: total,
      });
    }
  }

  const bills: Bill[] = [];
  for (let m = 6; m >= 1; m--) {
    for (const accountId of ["acc-nu-card", "acc-itau-card"]) {
      bills.push({
        id: `b-${accountId}-${m}`, accountId,
        dueDate: new Date(today.getFullYear(), today.getMonth() - m + 1, accountId === "acc-nu-card" ? 10 : 28).toISOString(),
        totalAmount: Math.round((accountId === "acc-nu-card" ? 3000 : 1600) * (0.8 + r() * 0.5) * 100) / 100,
      });
    }
  }

  const investments: Investment[] = [
    { id: "i1", itemId: "demo-2", institution: "Itaú", name: "CDB Itaú 110% CDI", type: "FIXED_INCOME", subtype: "CDB", balance: 48230.5, amountInvested: 42000, amountProfit: 6230.5, lastMonthRate: 0.0098, lastTwelveMonthsRate: 0.1192 },
    { id: "i2", itemId: "demo-2", institution: "Itaú", name: "Tesouro IPCA+ 2035", type: "FIXED_INCOME", subtype: "TREASURY", balance: 31890.1, amountInvested: 29000, amountProfit: 2890.1, lastMonthRate: 0.0071, lastTwelveMonthsRate: 0.0954 },
    { id: "i3", itemId: "demo-1", institution: "Nubank", name: "Caixinha Reserva", type: "FIXED_INCOME", subtype: "CDB", balance: 18400, amountInvested: 17200, amountProfit: 1200, lastMonthRate: 0.0089, lastTwelveMonthsRate: 0.105 },
    { id: "i4", itemId: "demo-2", institution: "Itaú", name: "IVVB11", type: "ETF", balance: 15620.0, amountInvested: 12000, amountProfit: 3620, lastMonthRate: 0.021, lastTwelveMonthsRate: 0.24 },
    { id: "i5", itemId: "demo-2", institution: "Itaú", name: "ITSA4", type: "EQUITY", subtype: "STOCK", balance: 8930.4, amountInvested: 9500, amountProfit: -569.6, lastMonthRate: -0.012, lastTwelveMonthsRate: 0.064 },
    { id: "i6", itemId: "demo-2", institution: "Itaú", name: "Itaú Multimercado FIC", type: "MUTUAL_FUND", subtype: "MULTIMARKET_FUND", balance: 11250.75, amountInvested: 10000, amountProfit: 1250.75, lastMonthRate: 0.0082, lastTwelveMonthsRate: 0.112 },
  ];

  return {
    demo: true,
    fetchedAt: new Date().toISOString(),
    items: [
      { id: "demo-1", institution: "Nubank", status: "UPDATED", lastUpdatedAt: new Date().toISOString() },
      { id: "demo-2", institution: "Itaú", status: "UPDATED", lastUpdatedAt: new Date().toISOString() },
    ],
    accounts,
    transactions,
    bills,
    investments,
    warnings: [],
  };
}
