import { activeIn, payoffOf } from "./debt";
import { planBase, simulate } from "./plan";
import type { FinanceData } from "./types";
import type { Settings } from "./settings";
import { brl, catPt, isFuture, isInternal, isSpend, lastMonths, monthKey, monthLabel, pct, spendByCategory } from "./analytics";
import { addMonths, cardForecast, cashForecast, detectRecurring, keyOf } from "./forecast";

export interface Insight {
  level: "bad" | "warn" | "good" | "info";
  title: string;
  text: string;
}

/** Gastos (sem movimentações internas) por mês. */
function spendByMonth(data: FinanceData) {
  const m: Record<string, number> = {};
  for (const t of data.transactions) {
    if (!isSpend(t) || t.apart) continue;
    const k = monthKey(t.date);
    m[k] = (m[k] || 0) + -t.amount;
  }
  return m;
}

export function buildInsights(data: FinanceData, s: Settings) {
  const out: Insight[] = [];
  const today = new Date();
  const [cur, ...prevDesc] = lastMonths(5).reverse(); // cur, m-1, m-2, m-3, m-4
  const last3 = prevDesc.slice(0, 3);
  const byMonth = spendByMonth(data);
  const avg3 = last3.reduce((x, k) => x + (byMonth[k] || 0), 0) / 3;
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const frac = today.getDate() / daysInMonth;

  // 1) previsão de caixa
  // com plano, avisa se nem ele segura; sem folga no ritmo atual, avisa também, mesmo que a tela Previsão esteja em outra visão
  const plan = s.plan;
  const pots = plan && (plan.debts.length || plan.events.length) ? simulate(planBase(data, s, plan.meetGoals ?? false), plan.debts.map((d) => payoffOf(d, data, keyOf(today)))).rows.slice(0, 13) : null;
  const broke = pots?.find((r) => r.pot < 0);
  const pace = cashForecast(data, { ...s, forecastMode: "completa" }).rows.find((r) => r.saldoFinal < 0);
  if (broke) out.push({ level: "bad", title: `Mesmo com o plano, o dinheiro acaba em ${monthLabel(broke.month, true)}`, text: `Chega a ${brl(broke.pot)} no fim do mês. Em Metas, Cenários, veja o que resolve.` });
  else if (pace && pots) {
    const low = pots.reduce((a, b) => (b.pot < a.pot ? b : a));
    out.push({ level: "bad", title: `No ritmo atual, o dinheiro acaba em ${monthLabel(pace.month, true)}`, text: `É o que acontece se você gastar como nos últimos 3 meses. Seguindo o plano, não: o menor valor guardado é ${brl(low.pot)}, em ${monthLabel(low.month, true)}.` });
  } else if (pace) out.push({ level: "bad", title: `No ritmo atual, o dinheiro acaba em ${monthLabel(pace.month, true)}`, text: `A previsão chega a ${brl(pace.saldoFinal)} no fim do mês. Abra a aba Previsão para ver o que pesa.` });

  // 2) ritmo do mês
  const soFar = byMonth[cur] || 0;
  if (avg3 > 0 && today.getDate() >= 5) {
    // compara com o que você costuma ter gasto até este mesmo dia (contas fixas concentram no começo do mês)
    const dom = today.getDate();
    const toDate = (k: string) =>
      data.transactions
        .filter((t) => isSpend(t) && !t.apart && monthKey(t.date) === k && Number(t.date.slice(8, 10)) <= dom)
        .reduce((x, t) => x - t.amount, 0);
    const avgToDate = last3.reduce((x, k) => x + toDate(k), 0) / 3;
    const projected = Math.max(soFar, soFar + (avg3 - avgToDate));
    const diff = projected / avg3 - 1;
    if (diff > 0.15)
      out.push({ level: "warn", title: `Gastos de ${monthLabel(cur)} acima do ritmo`, text: `No ritmo atual o mês fecha com ~${brl(projected, true)}, ${pct(diff)} acima da média dos últimos 3 meses (${brl(avg3, true)}).` });
    else
      out.push({ level: "good", title: `Gastos de ${monthLabel(cur)} dentro do ritmo`, text: `Projeção de ~${brl(projected, true)} para o mês, contra média de ${brl(avg3, true)}.` });
  }

  // 3) categorias que subiram (último mês fechado vs média dos 3 anteriores)
  const lastClosed = prevDesc[0];
  const base = prevDesc.slice(1, 4);
  const catLast = Object.fromEntries(spendByCategory(data, new Set([lastClosed]), true).map((c) => [c.category, c.total]));
  const catBase = Object.fromEntries(spendByCategory(data, new Set(base), true).map((c) => [c.category, c.total / base.length]));
  const ups = Object.entries(catLast)
    .map(([c, v]) => ({ c, v, b: catBase[c] || 0 }))
    .filter((x) => !/^(Financiamento|Moradia|Cartão não conectado|Pagamento de empréstimo)$/.test(x.c)) // contas fixas não "sobem"
    .filter((x) => x.v - x.b > 150 && (x.b === 0 || x.v / x.b > 1.3))
    .sort((a, b) => b.v - b.b - (a.v - a.b))
    .slice(0, 3);
  for (const u of ups)
    out.push({ level: "warn", title: `${u.c} subiu em ${monthLabel(lastClosed)}`, text: `${brl(u.v)} contra média de ${brl(u.b)} nos 3 meses anteriores (+${brl(u.v - u.b)}).` });

  // 4) orçamentos estourados
  const catCur = Object.fromEntries(spendByCategory(data, new Set([cur]), true).map((c) => [c.category, c.total]));
  for (const [c, lim] of Object.entries(s.budgets)) {
    const used = catCur[c] || 0;
    if (used > lim) out.push({ level: "bad", title: `Meta de ${c} estourada`, text: `${brl(used)} de ${brl(lim)} em ${monthLabel(cur)}.` });
    else if (used > lim * Math.min(1, frac * 1.15) && used > lim * 0.5)
      out.push({ level: "warn", title: `${c} perto do limite`, text: `${brl(used)} de ${brl(lim)} e o mês ainda está em ${pct(frac)}.` });
  }

  // 5) limite de cartão
  for (const a of data.accounts)
    if (a.type === "CREDIT" && a.creditLimit && a.availableCreditLimit !== undefined) {
      const used = 1 - a.availableCreditLimit / a.creditLimit;
      if (used > 0.8) out.push({ level: "warn", title: `${a.name} com ${pct(used)} do limite usado`, text: `Disponível: ${brl(a.availableCreditLimit)}.` });
    }

  // 6) maior gasto do mês
  const biggest = data.transactions
    .filter((t) => t.amount < 0 && !t.loan && isSpend(t) && monthKey(t.date) === cur)
    .sort((a, b) => a.amount - b.amount)[0];
  if (biggest) out.push({ level: "info", title: "Maior gasto do mês", text: `${biggest.description}: ${brl(-biggest.amount)} (${catPt(biggest.category)}).` });

  // 7) renda comprometida com contas fixas + parcelas
  const recAll = detectRecurring(data).filter((r) => !s.ignoredRecurring.includes(r.key));
  const steady = (s.plan?.monthly || []).filter((x) => x.kind === "entrada" && activeIn(x, addMonths(keyOf(today), 1))).reduce((x, m) => x + m.amount, 0);
  const income = s.incomeOverride ? s.incomeOverride + steady : recAll.filter((r) => r.income).reduce((x, r) => x + r.amount, 0);
  const fixedAll = recAll.filter((r) => !r.income).reduce((x, r) => x + r.amount, 0);
  const next = addMonths(keyOf(today), 1);
  const instNext = cardForecast(data, s, 3)
    .flatMap((c) => c.bills)
    .filter((b) => keyOf(b.dueDate) === next)
    .reduce((x, b) => x + b.installments + b.txs.filter((t) => t.totalInstallments && t.totalInstallments > 1).reduce((y, t) => y - t.amount, 0), 0);
  const committed = income > 0 ? (fixedAll + instNext) / income : 0;
  if (income > 0)
    out.push({
      level: committed > 0.6 ? "bad" : committed > 0.45 ? "warn" : "good",
      title: `${pct(committed)} da renda já comprometida`,
      text: `Contas fixas (${brl(fixedAll, true)}) + parcelas do próximo mês (${brl(instNext, true)}) sobre renda de ${brl(income, true)}. Acima de 50% sobra pouca folga.`,
    });

  // 8) possíveis cobranças duplicadas (mesma loja e valor em até 2 dias, últimos 60 dias)
  const since = new Date(today.getTime() - 60 * 864e5).toISOString().slice(0, 10);
  const recent = data.transactions
    .filter((t) => t.amount < 0 && !isInternal(t) && !isFuture(t) && !(t.totalInstallments && t.totalInstallments > 1) && t.date.slice(0, 10) >= since)
    .sort((a, b) => a.date.localeCompare(b.date));
  const dups: string[] = [];
  for (let i = 0; i < recent.length && dups.length < 3; i++)
    for (let j = i + 1; j < recent.length; j++) {
      const a = recent[i], b = recent[j];
      const gap = (new Date(b.date).getTime() - new Date(a.date).getTime()) / 864e5;
      if (gap > 2) break;
      if (a.accountId === b.accountId && a.amount === b.amount && Math.abs(a.amount) >= 20 && (a.merchant || a.description) === (b.merchant || b.description)) {
        dups.push(`${a.description} ${brl(-a.amount)} em ${a.date.slice(8, 10)}/${a.date.slice(5, 7)} e ${b.date.slice(8, 10)}/${b.date.slice(5, 7)}`);
        break;
      }
    }
  if (dups.length) out.push({ level: "warn", title: `Possível cobrança duplicada (${dups.length})`, text: dups.join(" · ") + ". Confira se as duas foram de verdade." });

  // 9) tarifas, juros, IOF e multas nos últimos 12 meses
  const yearAgo = new Date(today.getTime() - 365 * 864e5).toISOString().slice(0, 10);
  const feeRe = /bank fees|interest|late payment|tarifa|juros|iof|multa|anuidade|encargo/i;
  const fees = data.transactions.filter((t) => t.amount < 0 && t.date.slice(0, 10) >= yearAgo && (feeRe.test(t.category) || feeRe.test(t.description)));
  const feeTotal = fees.reduce((x, t) => x - t.amount, 0);
  if (feeTotal > 0)
    out.push({ level: feeTotal > 300 ? "warn" : "info", title: `${brl(feeTotal)} em tarifas, juros e IOF em 12 meses`, text: `${fees.length} cobranças. Vale negociar pacote de tarifas e anuidade com o banco.` });

  // fixos x variáveis e reserva
  const rec = detectRecurring(data).filter((r) => !r.income && !s.ignoredRecurring.includes(r.key));
  const fixed = rec.reduce((x, r) => x + r.amount, 0);
  const liquid = data.accounts.filter((a) => a.type === "BANK").reduce((x, a) => x + a.balance, 0);
  const invested = data.investments.reduce((x, i) => x + i.balance, 0);
  const reserveMonths = avg3 > 0 ? (liquid + invested) / avg3 : 0;
  const fixedShare = avg3 > 0 ? Math.min(1, fixed / avg3) : 0;

  const order = { bad: 0, warn: 1, info: 2, good: 3 };
  return {
    insights: out.sort((a, b) => order[a.level] - order[b.level]),
    avg3,
    fixed,
    fixedShare,
    variable: Math.max(0, avg3 - fixed),
    reserveMonths,
    reserveFixedMonths: fixed > 0 ? (liquid + invested) / fixed : 0,
    recurringExpenses: rec,
    fixedYear: fixed * 12,
    subscriptions: rec.filter((r) => /digital|streaming|software|subscription|servi[cç]os digitais|assinatura/i.test(r.category)),
  };
}
