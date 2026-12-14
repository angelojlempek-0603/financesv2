"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface ManualBill {
  id: string;
  name: string;
  amount: number;
  /** "monthly": todo mês no dia dueDay; "once": uma vez na data `date` */
  repeat: "monthly" | "once";
  dueDay?: number;
  date?: string; // YYYY-MM-DD
  /** mês (YYYY-MM) até quando repete; vazio = sem fim */
  until?: string;
  /** financiamento/empréstimo: mostra parcelas restantes e o total que falta */
  kind?: "conta" | "financiamento";
  /** descrição (normalizada) do pagamento no extrato: reconhece quando já foi pago no mês */
  matchKey?: string;
}

export interface Settings {
  cards: Record<string, { closeDay?: number; dueDay?: number }>;
  budgets: Record<string, number>; // categoria (pt) -> limite mensal
  bills: ManualBill[];
  ignoredRecurring: string[]; // chaves de recorrências a ignorar na previsão
  hiddenAccounts: string[]; // contas fora de todas as análises
  incomeOverride?: number; // renda mensal esperada (substitui a detectada)
  forecastMonths: number;
  notes: Record<string, string>; // txId -> observação
  catOverride: Record<string, string>; // txId -> categoria escolhida por você
  rules: { key: string; category: string }[]; // descrição parecida -> categoria
  cardAvgOverride: Record<string, number>; // cartão -> gasto médio mensal estimado (previsão)
  bankVarOverride?: number; // outros gastos da conta por mês (previsão)
  billOverride: Record<string, number>; // "cartão|AAAA-MM" -> valor que você informou para a fatura
  includeCardEstimate: boolean; // somar estimativa de novos gastos nas faturas futuras
  /** "compromissos": só o que já está marcado (faturas lançadas/parcelas + contas cadastradas); "completa": soma estimativas */
  forecastMode: "compromissos" | "completa";
  myNames?: string; // seu nome como aparece no PIX (separe por vírgula)
  /** metas de gasto total, por cartão e de quanto sobrar (as de categoria ficam em `budgets`) */
  goals: { id: string; type: "gasto_total" | "cartao" | "sobrar"; target: number; accountId?: string }[];
  /** cartões de benefício que a Pluggy não lê (Alelo, VR, Ticket...): lançados à mão */
  benefitCards: {
    id: string; name: string; kind: "refeicao" | "alimentacao" | "dinheiro" | "outro";
    /** crédito automático todo mês (só vale/benefício) */
    monthly?: number; creditDay?: number; since?: string; // since = AAAA-MM do primeiro crédito
  }[];
  benefitTx: { id: string; cardId: string; date: string; description: string; amount: number; category?: string }[];
  /** como as metas projetam o fim do mês: pelo ritmo típico do mês ou rotina + compras grandes */
  goalMethod: "ritmo" | "grandes";
}

export const DEFAULT_SETTINGS: Settings = {
  cards: {},
  budgets: {},
  bills: [],
  ignoredRecurring: [],
  hiddenAccounts: [],
  forecastMonths: 6,
  notes: {},
  catOverride: {},
  rules: [],
  cardAvgOverride: {},
  billOverride: {},
  includeCardEstimate: true,
  forecastMode: "compromissos",
  goals: [],
  benefitCards: [],
  benefitTx: [],
  goalMethod: "grandes",
};

const KEY = "pf_settings_v1";

function read(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export type SyncStatus = "local" | "carregando" | "sincronizado" | "salvando" | "erro";

const hasContent = (s: Settings) =>
  Object.keys(s.cards).length + Object.keys(s.budgets).length + s.bills.length + Object.keys(s.notes).length +
    Object.keys(s.catOverride).length + s.ignoredRecurring.length + s.hiddenAccounts.length > 0 || s.incomeOverride !== undefined;

/**
 * Configurações do app. Ficam no aparelho (localStorage) e, se o banco de dados
 * estiver ligado na Vercel, também no servidor — iguais em todos os aparelhos.
 */
export function useSettings() {
  const [settings, setState] = useState<Settings>(DEFAULT_SETTINGS);
  const [status, setStatus] = useState<SyncStatus>("carregando");
  const remote = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const push = useCallback((next: Settings) => {
    if (!remote.current) return;
    if (timer.current) clearTimeout(timer.current);
    setStatus("salvando");
    timer.current = setTimeout(async () => {
      try {
        const r = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
        setStatus(r.ok ? "sincronizado" : "erro");
      } catch {
        setStatus("erro");
      }
    }, 800);
  }, []);

  useEffect(() => {
    const local = read();
    setState(local);
    (async () => {
      try {
        const r = await fetch("/api/settings", { cache: "no-store" });
        const j = await r.json();
        if (!j.enabled) return setStatus("local");
        remote.current = true;
        if (j.settings) {
          const merged = { ...DEFAULT_SETTINGS, ...j.settings };
          setState(merged);
          try { localStorage.setItem(KEY, JSON.stringify(merged)); } catch {}
          setStatus("sincronizado");
        } else if (hasContent(local)) {
          push(local); // primeira vez: leva o que já estava no aparelho para o servidor
        } else setStatus("sincronizado");
      } catch {
        setStatus("local");
      }
    })();
  }, [push]);

  const setSettings = useCallback((fn: (s: Settings) => Settings) => {
    setState((prev) => {
      const next = fn(prev);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* armazenamento indisponível */
      }
      push(next);
      return next;
    });
  }, [push]);

  return [settings, setSettings, status] as const;
}
