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
  /** gastos que vão te devolver: txId -> quem devolve, quanto (vazio = tudo) e se você marcou como recebido */
  reimb?: Record<string, { who?: string; amount?: number; got?: boolean; off?: boolean; month?: string; group?: string }>;
  /** categorias criadas por você */
  myCats?: import("./cats").MyCat[];
  /** Pix de reembolso que não deve dar baixa nos gastos marcados (era de algo antigo) */
  reimbSkip?: string[];
  /** lojas que sempre voltam (assinatura dividida, por exemplo): parte de 0 a 1, a partir de uma data */
  reimbRules?: { key: string; who?: string; part: number; since: string }[];
  catOverride: Record<string, string>; // txId -> categoria escolhida por você
  rules: { key: string; category: string }[]; // descrição parecida -> categoria
  cardAvgOverride: Record<string, number>; // cartão -> gasto médio mensal estimado (previsão)
  bankVarOverride?: number; // outros gastos da conta por mês (previsão)
  instOverride?: { value: number; n: number }; // compras parceladas novas por mês, definidas pelo plano
  /** o que a Previsão mostra; vazio = com o plano, se houver um */
  forecastView?: "plano" | "ritmo" | "marcados";
  /** hora da última mudança (ms), para saber qual versão é a mais nova */
  savedAt?: number;
  refundOverride?: number; // reembolsos por mês (previsão), congelado pelo plano salvo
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
    until?: string; // AAAA-MM do último crédito
  }[];
  benefitTx: { id: string; cardId: string; date: string; description: string; amount: number; category?: string }[];
  /** como as metas projetam o fim do mês: pelo ritmo típico do mês ou rotina + compras grandes */
  goalMethod: "ritmo" | "grandes";
  /** planejamento: dívidas, gastos e entradas fora da rotina */
  plan?: import("./debt").Plan;
  /** cenários salvos no simulador */
  scenarios?: import("./scenario").Scenario[];
  /** somar investimentos/caixinha ao saldo na Previsão (padrão: sim) */
  countSavings?: boolean;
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
  const latest = useRef<Settings | null>(null); // última versão ainda não confirmada pelo servidor

  const send = useCallback(async (leaving = false) => {
    const next = latest.current;
    if (!remote.current || !next) return;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const body = JSON.stringify(next);
    try {
      const r = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body, keepalive: leaving && body.length < 60_000 });
      if (!r.ok) throw new Error();
      if (latest.current === next) { latest.current = null; writeSync({ dirty: false, base: next.savedAt || 0 }); setStatus("sincronizado"); }
    } catch {
      setStatus("erro"); // continua marcado como pendente: tenta de novo quando a internet ou o app voltar
    }
  }, []);

  const push = useCallback((next: Settings) => {
    latest.current = next;
    if (!remote.current) return;
    if (timer.current) clearTimeout(timer.current);
    setStatus("salvando");
    timer.current = setTimeout(() => void send(), 800);
  }, [send]);

  const store = useCallback((next: Settings) => {
    setState(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* armazenamento indisponível */ }
  }, []);

  /** Compara com o servidor: fica com a versão mais nova e, se os dois lados mudaram, junta. */
  const pull = useCallback(async () => {
    try {
      const r = await fetch("/api/settings", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error();
      if (!j.enabled) return setStatus("local");
      remote.current = true;
      const local = latest.current || read();
      const sync = readSync();
      const dirty = Boolean(latest.current) || sync.dirty;
      const server: Settings | null = j.settings ? { ...DEFAULT_SETTINGS, ...j.settings } : null;
      if (!server) {
        if (hasContent(local)) push(local); // primeira vez: leva o que já estava no aparelho para o servidor
        else setStatus("sincronizado");
      } else if (dirty) {
        const next = (server.savedAt || 0) === sync.base ? local : mergeSettings(server, local);
        store(next);
        push(next);
      } else {
        if ((server.savedAt || 0) !== (local.savedAt || 0) || !local.savedAt) store(server);
        writeSync({ dirty: false, base: server.savedAt || 0 });
        setStatus("sincronizado");
      }
    } catch {
      setStatus(remote.current || readSync().dirty ? "erro" : "local");
    }
  }, [push, store]);

  useEffect(() => {
    setState(read());
    void pull();
    let seen = Date.now();
    const back = () => { if (latest.current || !remote.current) void pull(); };
    const vis = () => {
      if (document.visibilityState === "hidden") { seen = Date.now(); void send(true); }
      else if (latest.current || Date.now() - seen > 60_000) void pull();
    };
    const leave = () => void send(true);
    window.addEventListener("online", back);
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", vis);
    const retry = setInterval(() => { if (latest.current && !timer.current) void send(); }, 30_000);
    return () => { window.removeEventListener("online", back); window.removeEventListener("pagehide", leave); document.removeEventListener("visibilitychange", vis); clearInterval(retry); };
  }, [pull, send]);

  const setSettings = useCallback((fn: (s: Settings) => Settings) => {
    setState((prev) => {
      const next = { ...fn(prev), savedAt: Date.now() };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
        writeSync({ ...readSync(), dirty: true });
      } catch {
        /* armazenamento indisponível */
      }
      push(next);
      return next;
    });
  }, [push]);

  return [settings, setSettings, status] as const;
}

// ---------- o que falta mandar para o servidor ----------
const SYNC = "pf_sync_v1";
interface Sync { dirty: boolean; base: number } // base = versão do servidor que este aparelho conhece
const readSync = (): Sync => { try { return { dirty: false, base: 0, ...JSON.parse(localStorage.getItem(SYNC) || "{}") }; } catch { return { dirty: false, base: 0 }; } };
const writeSync = (s: Sync) => { try { localStorage.setItem(SYNC, JSON.stringify(s)); } catch {} };

/** Dois aparelhos mudaram ao mesmo tempo: vale o deste aparelho, sem apagar anotações e marcações feitas no outro. */
export function mergeSettings(server: Settings, local: Settings): Settings {
  const byId = <T extends { id: string }>(a: T[] = [], b: T[] = []) => [...a.filter((x) => !b.some((y) => y.id === x.id)), ...b];
  return {
    ...server, ...local,
    notes: { ...server.notes, ...local.notes },
    catOverride: { ...server.catOverride, ...local.catOverride },
    reimb: { ...(server.reimb || {}), ...(local.reimb || {}) },
    myCats: byId(server.myCats, local.myCats),
    benefitTx: byId(server.benefitTx, local.benefitTx),
    scenarios: byId(server.scenarios, local.scenarios),
    savedAt: Date.now(),
  };
}
