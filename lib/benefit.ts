import type { Settings } from "./settings";

export type BenefitTx = Settings["benefitTx"][number];
export const ADJUST_CAT = "Ajuste de saldo";

const isoToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

/** Crédito automático do vale: todo mês, desde o mês em que você informou o valor. */
export function autoCredits(settings: Settings): BenefitTx[] {
  const out: BenefitTx[] = [];
  const todayIso = isoToday();
  for (const c of settings.benefitCards || []) {
    if (!c.monthly || !c.since || c.kind === "dinheiro") continue;
    let [y, m] = c.since.split("-").map(Number);
    for (let guard = 0; guard < 60; guard++) {
      const last = new Date(y, m, 0).getDate();
      const date = `${y}-${String(m).padStart(2, "0")}-${String(Math.min(c.creditDay || 1, last)).padStart(2, "0")}`;
      if (date > todayIso || (c.until && date.slice(0, 7) > c.until)) break;
      out.push({ id: `auto-${c.id}-${y}-${m}`, cardId: c.id, date, description: `Crédito mensal ${c.name}`, amount: c.monthly, category: "Benefício" });
      m++;
      if (m > 12) { m = 1; y++; }
    }
  }
  return out;
}

export function allBenefitTx(settings: Settings): BenefitTx[] {
  return [...(settings.benefitTx || []), ...autoCredits(settings)];
}

/** Saldo de cada vale/dinheiro: créditos − gastos ± ajustes. */
export function benefitBalances(settings: Settings): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of settings.benefitCards || []) out[c.id] = 0;
  for (const t of allBenefitTx(settings)) if (t.cardId in out) out[t.cardId] += t.amount;
  for (const k in out) out[k] = Math.round(out[k] * 100) / 100;
  return out;
}

/** Lançamento que acerta o saldo para o valor informado (não conta como gasto nem renda). */
export function adjustTo(settings: Settings, cardId: string, target: number): Settings {
  const cur = benefitBalances(settings)[cardId] ?? 0;
  const diff = Math.round((target - cur) * 100) / 100;
  if (Math.abs(diff) < 0.005) return settings;
  return {
    ...settings,
    benefitTx: [...(settings.benefitTx || []), { id: `bt-${Date.now()}`, cardId, date: isoToday(), description: "Saldo informado por você", amount: diff, category: ADJUST_CAT }],
  };
}
