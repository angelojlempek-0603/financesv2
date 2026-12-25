"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import type { FinanceData } from "@/lib/types";
import { DEFAULT_SETTINGS, type ManualBill, type Settings, type SyncStatus } from "@/lib/settings";
import { addMonths, cardCycle, cardForecast, cashForecast, detectRecurring, keyOf, monthsBetween } from "@/lib/forecast";
import { buildView } from "@/lib/view";
import { BenefitManager } from "./Beneficio";
import { catPt, internalWhy, monthKey } from "@/lib/analytics";
import { brl, lastMonths, spendByCategory } from "@/lib/analytics";

/** "faltam N parcelas" <-> mês da última parcela (contando a deste mês). */
export const leftFromUntil = (until: string) => Math.max(0, monthsBetween(keyOf(new Date()), until) + 1);
export const untilFromLeft = (v: string) => (v && Number(v) > 0 ? addMonths(keyOf(new Date()), Number(v) - 1) : undefined);
const mLabel = (k: string) => k.split("-").reverse().join("/");
const numOrUndef = (v: string) => (v === "" ? undefined : Math.min(31, Math.max(1, Number(v))));

export default function Config({ data, settings, setSettings, syncStatus, onClose, onBenefit, goMetas }: {
  data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void; syncStatus: SyncStatus; onClose: () => void;
  onBenefit: () => void; goMetas: () => void;
}) {
  const cards = data.accounts.filter((a) => a.type === "CREDIT");
  const cats = useMemo(() => spendByCategory(data, new Set(lastMonths(4).slice(0, 3))), [data]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [nb, setNb] = useState<ManualBill>({ id: "", name: "", amount: 0, repeat: "monthly", dueDay: 10 });

  const setCard = (id: string, field: "closeDay" | "dueDay", v: string) =>
    setSettings((s) => ({ ...s, cards: { ...s.cards, [id]: { ...s.cards[id], [field]: numOrUndef(v) } } }));
  const setBudget = (cat: string, v: string) =>
    setSettings((s) => {
      const budgets = { ...s.budgets };
      if (!v || Number(v) <= 0) delete budgets[cat];
      else budgets[cat] = Number(v);
      return { ...s, budgets };
    });
  const addBill = () => {
    if (!nb.name || !nb.amount) return;
    setSettings((s) => ({ ...s, bills: [...s.bills, { ...nb, id: String(Date.now()) }] }));
    setNb({ id: "", name: "", amount: 0, repeat: "monthly", dueDay: 10 });
  };
  const exportJson = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" }));
    a.download = "financas-config.json";
    a.click();
  };
  const importJson = async (f?: File) => {
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      setSettings(() => ({ ...DEFAULT_SETTINGS, ...j }));
      alert("Configurações importadas.");
    } catch {
      alert("Arquivo inválido.");
    }
  };

  return (
    <>
      <div className="row-between">
        <h1 style={{ fontSize: 18 }}>Configurações</h1>
        <button className="chip" onClick={onClose}>✕ Fechar</button>
      </div>
      {syncStatus === "local" ? (
        <p className="muted xsmall">💾 Salvas só neste aparelho. Ligue o banco de dados na Vercel (veja o README) para sincronizar entre celular e PC.</p>
      ) : (
        <p className={`xsmall ${syncStatus === "erro" ? "neg" : "pos"}`}>
          ☁ {{ carregando: "Carregando…", sincronizado: "Sincronizado com o servidor", salvando: "Salvando…", erro: "Erro ao salvar no servidor (ficou salvo neste aparelho)", local: "" }[syncStatus]}
        </p>
      )}

      <Biometria />

      <section className="card">
        <h2>Cartões: fechamento e vencimento</h2>
        <p className="muted xsmall">Deixe vazio para usar a data informada pelo banco. Compras feitas depois do fechamento entram na fatura seguinte.</p>
        {cards.length === 0 && <p className="muted small">Nenhum cartão conectado.</p>}
        {cards.map((c) => {
          const cyc = cardCycle(c, { ...settings, cards: {} }, data);
          const cfg = settings.cards[c.id] || {};
          return (
            <div key={c.id} className="cfg-card">
              <b>{c.name}</b>
              <span className="muted xsmall">{c.institution} · {cyc.source === "histórico" ? "pelo seu histórico" : cyc.source === "banco" ? "pelo banco" : "estimado"}: fecha dia {cyc.closeDay}, vence dia {cyc.dueDay}</span>
              <div className="grid2">
                <label className="field">Dia de fechamento
                  <input type="number" inputMode="numeric" min={1} max={31} placeholder={String(cyc.closeDay)} value={cfg.closeDay ?? ""} onChange={(e) => setCard(c.id, "closeDay", e.target.value)} />
                </label>
                <label className="field">Dia de vencimento
                  <input type="number" inputMode="numeric" min={1} max={31} placeholder={String(cyc.dueDay)} value={cfg.dueDay ?? ""} onChange={(e) => setCard(c.id, "dueDay", e.target.value)} />
                </label>
              </div>
            </div>
          );
        })}
      </section>

      <section className="card">
        <h2>Contas a pagar</h2>
        <p className="muted xsmall">A Pluggy não traz boletos pendentes. Cadastre aqui o que vai vencer: entra na previsão e no calendário.</p>
        <ul className="list">
          {settings.bills.map((b) => (
            <BillItem key={b.id} b={b} setSettings={setSettings} />
          ))}
        </ul>
        <div className="form">
          <input placeholder="Nome (ex.: IPVA, escola, boleto internet)" value={nb.name} onChange={(e) => setNb({ ...nb, name: e.target.value })} />
          <div className="grid2">
            <input type="number" inputMode="decimal" placeholder="Valor (R$)" value={nb.amount || ""} onChange={(e) => setNb({ ...nb, amount: Number(e.target.value) })} />
            <select value={nb.repeat} onChange={(e) => setNb({ ...nb, repeat: e.target.value as ManualBill["repeat"] })}>
              <option value="monthly">Todo mês</option>
              <option value="once">Uma vez</option>
            </select>
            {nb.repeat === "monthly" ? (
              <>
                <label className="field">Dia do vencimento
                  <input type="number" min={1} max={31} value={nb.dueDay ?? ""} onChange={(e) => setNb({ ...nb, dueDay: numOrUndef(e.target.value) })} />
                </label>
                <label className="field">Parcelas restantes (opcional)
                  <input type="number" min={1} max={600} placeholder="sem fim" value={nb.until ? leftFromUntil(nb.until) : ""} onChange={(e) => setNb({ ...nb, until: untilFromLeft(e.target.value) })} />
                </label>
                <label className="check small" style={{ gridColumn: "1 / -1" }}>
                  <input type="checkbox" checked={nb.kind === "financiamento"} onChange={(e) => setNb({ ...nb, kind: e.target.checked ? "financiamento" : undefined })} />
                  É financiamento ou empréstimo
                </label>
              </>
            ) : (
              <label className="field">Data
                <input type="date" value={nb.date ?? ""} onChange={(e) => setNb({ ...nb, date: e.target.value })} />
              </label>
            )}
          </div>
          <button className="btn primary" onClick={addBill} disabled={!nb.name || !nb.amount || (nb.repeat === "once" && !nb.date)}>Adicionar conta</button>
        </div>
      </section>

      <section className="card">
        <h2>Transferências entre suas contas</h2>
        <p className="muted xsmall">
          Alguns bancos não informam o CPF de quem recebe o PIX. Escreva seu nome como aparece no extrato (as duas primeiras palavras bastam, ex.: "Maria Silva") para o app reconhecer quando o dinheiro vai de uma conta sua para outra.
          {data.ownNames?.length ? ` A Pluggy já informou: ${data.ownNames.join(", ")}.` : ""}
        </p>
        <input className="inp" placeholder="Seu nome no PIX" value={settings.myNames ?? ""} onChange={(e) => setSettings((s) => ({ ...s, myNames: e.target.value }))} />
      </section>

      <BenefitManager settings={settings} setSettings={setSettings} onAdd={onBenefit} />

      <ForecastAdjust data={data} settings={settings} setSettings={setSettings} />

      {(settings.rules || []).length > 0 && (
        <section className="card">
          <h2>Regras de categoria</h2>
          <p className="muted xsmall">Criadas ao marcar "Aplicar a todas as transações parecidas". Valem também para as próximas.</p>
          <ul className="list">
            {settings.rules.map((r) => (
              <li key={r.key}>
                <div><b>{r.key}</b><span className="muted xsmall">→ {r.category}</span></div>
                <button className="link" onClick={() => setSettings((s) => ({ ...s, rules: s.rules.filter((x) => x.key !== r.key) }))}>remover</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2>Renda e benefícios</h2>
        <label className="field">Salário / renda mensal esperada (opcional)
          <input type="number" inputMode="decimal" placeholder="Se vazio, usa a média das entradas" value={settings.incomeOverride ?? ""}
            onChange={(e) => setSettings((s) => ({ ...s, incomeOverride: e.target.value ? Number(e.target.value) : undefined }))} />
        </label>
        <p className="muted xsmall" style={{ marginTop: 8 }}>Ajuda de alguém e outras rendas mensais ficam em Previsão, em "Todo mês".</p>
        <p className="muted xsmall" style={{ marginTop: 14 }}>
          Quanto cai por mês em cada vale. O app credita sozinho no dia informado, todo mês, e o saldo do vale fica certo sem você lançar a recarga.
        </p>
        {([["alimentacao", "Alelo Alimentação"], ["refeicao", "Alelo Refeição"]] as const).map(([kind, defName]) => {
          const card = settings.benefitCards.find((c) => c.kind === kind);
          const setMonthly = (field: "monthly" | "creditDay" | "until", raw: string) =>
            setSettings((s) => {
              const v: any = raw === "" ? undefined : field === "until" ? raw : Number(raw);
              const cur = s.benefitCards.find((c) => c.kind === kind);
              const since = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
              if (!cur) {
                if (v === undefined) return s;
                return { ...s, benefitCards: [...s.benefitCards, { id: `ben-${Date.now()}`, name: defName, kind, creditDay: 1, since, [field]: v }] };
              }
              return {
                ...s,
                benefitCards: s.benefitCards.map((c) => (c.id === cur.id ? { ...c, [field]: v, since: c.since || since, creditDay: c.creditDay || 1 } : c)),
              };
            });
          return (
            <div key={kind} className="grid2" style={{ marginTop: 8 }}>
              <label className="field">{card?.name || defName} (R$/mês)
                <input type="number" inputMode="decimal" placeholder="não tenho" value={card?.monthly ?? ""} onChange={(e) => setMonthly("monthly", e.target.value)} />
              </label>
              <label className="field">Dia do crédito
                <input type="number" min={1} max={31} placeholder="1" value={card?.creditDay ?? ""} onChange={(e) => setMonthly("creditDay", e.target.value)} disabled={!card?.monthly} />
              </label>
              {card?.monthly ? (
                <label className="field">Recebo até
                  <select value={card.until || ""} onChange={(e) => setMonthly("until", e.target.value)}>
                    <option value="">sem fim</option>
                    {Array.from({ length: 24 }, (_, i) => { const d = new Date(new Date().getFullYear(), new Date().getMonth() + i, 1); const m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; return <option key={m} value={m}>{d.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }).replace(". de ", "/")}</option>; })}
                  </select>
                </label>
              ) : null}
            </div>
          );
        })}
      </section>

      <section className="card">
        <div className="row-between"><h2>Limites por categoria</h2><button className="chip" onClick={goMetas}>abrir Metas</button></div>
        <p className="muted xsmall">Os mesmos limites que aparecem em Metas e em Gastos. Ao lado, a média dos últimos 3 meses.</p>
        <ul className="list">
          {cats.slice(0, 20).map((c) => (
            <li key={c.category}>
              <div><b>{c.category}</b><span className="muted xsmall">média {brl(c.total / 3)}/mês</span></div>
              <input className="inp small-inp" type="number" inputMode="decimal" placeholder="sem limite" value={settings.budgets[c.category] ?? ""} onChange={(e) => setBudget(c.category, e.target.value)} />
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Previsão</h2>
        <label className="field">Quantos meses prever
          <select value={settings.forecastMonths} onChange={(e) => setSettings((s) => ({ ...s, forecastMonths: Number(e.target.value) }))}>
            {[3, 6, 9, 12].map((n) => <option key={n} value={n}>{n} meses</option>)}
          </select>
        </label>
      </section>

      <section className="card">
        <h2>Contas consideradas</h2>
        <p className="muted xsmall">Desmarque contas que não quer nas análises (ex.: conta da empresa).</p>
        <ul className="list">
          {data.accounts.map((a) => (
            <li key={a.id}>
              <label className="check grow">
                <input type="checkbox" checked={!settings.hiddenAccounts.includes(a.id)}
                  onChange={() => setSettings((s) => ({ ...s, hiddenAccounts: s.hiddenAccounts.includes(a.id) ? s.hiddenAccounts.filter((x) => x !== a.id) : [...s.hiddenAccounts, a.id] }))} />
                <div><b>{a.name}</b><span className="muted xsmall">{a.institution} · {a.type === "CREDIT" ? "Cartão" : "Conta"}</span></div>
              </label>
            </li>
          ))}
        </ul>
      </section>

      <Diagnostico settings={settings} />

      <section className="card">
        <h2>Backup</h2>
        <div className="grid2">
          <button className="btn" onClick={exportJson}>⇩ Exportar</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>⇧ Importar</button>
        </div>
        <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => importJson(e.target.files?.[0])} />
      </section>
    </>
  );
}

const LOCKS = [
  { v: 1, l: "1 minuto" }, { v: 5, l: "5 minutos" }, { v: 30, l: "30 minutos" }, { v: 240, l: "4 horas" }, { v: 1440, l: "1 dia" }, { v: 10080, l: "7 dias" },
];

function Biometria() {
  const [st, setSt] = useState<{ available: boolean; passkeys: { id: string; label: string; createdAt: string }[]; lockMinutes: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => fetch("/api/passkey", { cache: "no-store" }).then((r) => r.json()).then(setSt).catch(() => setSt(null));
  useEffect(() => { load(); }, []);

  const add = async () => {
    setMsg(null);
    try {
      const opts = await (await fetch("/api/passkey/register", { cache: "no-store" })).json();
      if (opts.error) throw new Error(opts.error);
      const response = await startRegistration({ optionsJSON: opts });
      const label = /android/i.test(navigator.userAgent) ? "Android" : /iphone|ipad/i.test(navigator.userAgent) ? "iPhone" : /mac/i.test(navigator.userAgent) ? "Mac" : /windows/i.test(navigator.userAgent) ? "Windows" : "Aparelho";
      const r = await fetch("/api/passkey/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ response, label }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMsg("✓ Biometria ativada neste aparelho.");
      load();
    } catch (e: any) {
      setMsg(e?.name === "InvalidStateError" ? "Este aparelho já está cadastrado." : e?.name === "NotAllowedError" ? "Cancelado." : `Não deu certo: ${e.message}`);
    }
  };
  const remove = async (id: string) => {
    if (!confirm("Remover a biometria deste aparelho?")) return;
    await fetch(`/api/passkey?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    load();
  };
  const setLock = async (m: number) => {
    await fetch("/api/passkey", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lockMinutes: m }) });
    await fetch("/api/ping", { method: "POST" });
    load();
  };

  return (
    <section className="card">
      <h2>🔒 Biometria</h2>
      {!st ? (
        <p className="muted small">Carregando…</p>
      ) : !st.available ? (
        <p className="muted xsmall">Para usar digital ou reconhecimento facial, ligue primeiro o banco de dados na Vercel (passo 5 do guia).</p>
      ) : (
        <>
          <p className="muted xsmall">Usa a digital, o rosto ou o PIN do próprio aparelho. A biometria nunca sai do seu celular: o app só recebe uma confirmação assinada. A senha continua funcionando como reserva.</p>
          <ul className="list">
            {st.passkeys.map((k) => (
              <li key={k.id}>
                <div><b>{k.label}</b><span className="muted xsmall">ativado em {new Date(k.createdAt).toLocaleDateString("pt-BR")}</span></div>
                <button className="link" onClick={() => remove(k.id)}>remover</button>
              </li>
            ))}
          </ul>
          <button className="btn primary full" onClick={add}>Ativar biometria neste aparelho</button>
          {st.passkeys.length > 0 && (
            <label className="field" style={{ marginTop: 12 }}>Pedir de novo depois de o app ficar fechado por
              <select value={st.lockMinutes} onChange={(e) => setLock(Number(e.target.value))}>
                {LOCKS.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
              </select>
            </label>
          )}
          {msg && <p className="small">{msg}</p>}
        </>
      )}
    </section>
  );
}

function ForecastAdjust({ data, settings, setSettings }: { data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void }) {
  const cards = useMemo(() => cardForecast(data, { ...settings, cardAvgOverride: {} }, 2), [data, settings]);
  const varDetected = useMemo(() => cashForecast(data, { ...settings, bankVarOverride: undefined }).varDetected, [data, settings]);
  const setCardAvg = (id: string, v: string) =>
    setSettings((s) => {
      const o = { ...(s.cardAvgOverride || {}) };
      if (v === "") delete o[id];
      else o[id] = Number(v);
      return { ...s, cardAvgOverride: o };
    });
  return (
    <section className="card">
      <h2>Ajustes da previsão</h2>
      <p className="muted xsmall">Se a previsão estiver alta ou baixa, corrija aqui. Vazio = usa a média calculada (mostrada no campo).</p>
      {cards.map((c) => (
        <label key={c.account.id} className="field" style={{ marginTop: 10 }}>
          Gasto médio por fatura · {c.account.name} (sem parcelas)
          <input type="number" inputMode="decimal" placeholder={`calculado: ${brl(c.detectedAvg)}`} value={settings.cardAvgOverride?.[c.account.id] ?? ""} onChange={(e) => setCardAvg(c.account.id, e.target.value)} />
        </label>
      ))}
      <label className="field" style={{ marginTop: 10 }}>
        Outros gastos da conta por mês (PIX a terceiros, débitos, saques)
        <input type="number" inputMode="decimal" placeholder={`calculado: ${brl(varDetected)}`} value={settings.bankVarOverride ?? ""}
          onChange={(e) => setSettings((s) => ({ ...s, bankVarOverride: e.target.value === "" ? undefined : Number(e.target.value) }))} />
      </label>
    </section>
  );
}

/** Temporário: gera um arquivo com tudo o que é preciso para ajustar as contas do app. */
function Diagnostico({ settings }: { settings: Settings }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/export", { cache: "no-store" });
      const raw: FinanceData = await r.json();
      if (!r.ok) throw new Error((raw as any).error || "falhou");
      const view = buildView(raw, settings);
      const byId = new Map(view.transactions.map((t) => [t.id, t]));
      const accName = Object.fromEntries(raw.accounts.map((a) => [a.id, `${a.name} (${a.type === "CREDIT" ? "cartão" : "conta"})`]));

      const transacoes = raw.transactions
        .map((t) => {
          const v = byId.get(t.id);
          const why = v ? internalWhy(v) : "conta oculta";
          return {
            id: t.id,
            data: t.date.slice(0, 10),
            conta: accName[t.accountId],
            descricao: t.description,
            valor: t.amount,
            categoriaPluggy: catPt(t.category),
            categoriaNoApp: v ? catPt(v.category) : null,
            contaComo: !v ? "ignorada" : why ? "interna" : v.refund ? "estorno" : t.amount < 0 ? "gasto" : "entrada",
            motivoInterna: why,
            contraparte: t.counterpart,
            comerciante: t.merchant,
            parcela: t.totalInstallments ? `${t.installmentNumber}/${t.totalInstallments}` : undefined,
            nota: v?.note,
            pluggy: t.raw,
          };
        })
        .sort((a, b) => b.data.localeCompare(a.data));

      const meses: Record<string, { entradas: number; gastos: number; internasSaida: number; internasEntrada: number }> = {};
      for (const t of transacoes) {
        if (t.contaComo === "ignorada") continue;
        const m = (meses[monthKey(t.data)] ??= { entradas: 0, gastos: 0, internasSaida: 0, internasEntrada: 0 });
        const v = Math.abs(t.valor);
        if (t.contaComo === "gasto") m.gastos += v;
        else if (t.contaComo === "estorno") m.gastos -= v;
        else if (t.contaComo === "entrada") m.entradas += v;
        else if (t.valor < 0) m.internasSaida += v;
        else m.internasEntrada += v;
      }
      const round = (o: any) => JSON.parse(JSON.stringify(o, (_k, v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v)));

      const fc = cashForecast(view, settings);
      const out = {
        sobre: "Arquivo de diagnóstico do app Minhas Finanças. CPFs/CNPJs mascarados. Envie para ajustar as regras do app.",
        geradoEm: new Date().toISOString(),
        demo: raw.demo,
        conexoes: raw.items,
        avisos: raw.warnings,
        contas: raw.accounts,
        investimentos: raw.investments,
        resumoPorMes: round(meses),
        faturasDoBanco: raw.bills,
        previsao: round({
          saldoInicial: fc.startBalance,
          outrosGastosMediaMes: fc.varAvg,
          meses: fc.rows,
          cartoes: cardForecast(view, settings, settings.forecastMonths).map((c) => ({
            cartao: c.account.name,
            ciclo: c.cycle,
            mediaGastosPorFatura: c.avgVariable,
            faturas: c.bills.map(({ txs, ...b }) => ({ ...b, qtdTransacoes: txs.length })),
          })),
          recorrencias: detectRecurring(view),
        }),
        configuracoes: { ...settings, notes: undefined },
        transacoes,
      };
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" }));
      a.download = `diagnostico-financas-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setMsg(`Arquivo gerado com ${transacoes.length} transações.`);
    } catch (e: any) {
      setMsg(`Não deu certo: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h2>Dados para ajuste (temporário)</h2>
      <p className="muted xsmall">
        Gera um arquivo com as transações como a Pluggy entrega, como o app classificou cada uma (gasto, entrada ou transferência interna, e o motivo) e a previsão.
        Os CPFs aparecem mascarados. Esse botão sai numa versão futura.
      </p>
      <button className="btn primary full" onClick={run} disabled={busy}>{busy ? "Gerando arquivo…" : "Exportar dados para ajuste"}</button>
      {msg && <p className="small">{msg}</p>}
    </section>
  );
}

function BillItem({ b, setSettings }: { b: ManualBill; setSettings: (fn: (s: Settings) => Settings) => void }) {
  const [edit, setEdit] = useState(false);
  const [d, setD] = useState<ManualBill>(b);
  const save = () => {
    setSettings((s) => ({ ...s, bills: s.bills.map((x) => (x.id === b.id ? { ...d, amount: Number(d.amount) || 0 } : x)) }));
    setEdit(false);
  };
  const left = b.until ? leftFromUntil(b.until) : undefined;
  if (!edit)
    return (
      <li>
        <div>
          <b>{b.name}{b.kind === "financiamento" && <span className="tag-int" style={{ marginLeft: 6 }}>financiamento</span>}</b>
          <span className="muted xsmall">
            {b.repeat === "monthly"
              ? `todo dia ${b.dueDay}${b.until ? ` · ${left === 0 ? "encerrado" : `faltam ${left} (até ${mLabel(b.until)}) · ${brl((left || 0) * b.amount)} no total`}` : ""}`
              : `em ${b.date?.split("-").reverse().join("/")}`}
          </span>
        </div>
        <div className="right">
          <b>{brl(b.amount)}</b>
          <span>
            <button className="link" onClick={() => { setD(b); setEdit(true); }}>editar</button>
            {" · "}
            <button className="link" onClick={() => setSettings((s) => ({ ...s, bills: s.bills.filter((x) => x.id !== b.id) }))}>remover</button>
          </span>
        </div>
      </li>
    );
  return (
    <li style={{ display: "block" }}>
      <div className="form" style={{ marginTop: 4 }}>
        <input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} aria-label="Nome" />
        <div className="grid2">
          <label className="field">Valor (R$)<input type="number" inputMode="decimal" value={d.amount || ""} onChange={(e) => setD({ ...d, amount: Number(e.target.value) })} /></label>
          {d.repeat === "monthly" ? (
            <label className="field">Dia do vencimento<input type="number" min={1} max={31} value={d.dueDay ?? ""} onChange={(e) => setD({ ...d, dueDay: numOrUndef(e.target.value) })} /></label>
          ) : (
            <label className="field">Data<input type="date" value={d.date ?? ""} onChange={(e) => setD({ ...d, date: e.target.value })} /></label>
          )}
          {d.repeat === "monthly" && (
            <label className="field">Parcelas restantes<input type="number" min={1} placeholder="sem fim" value={d.until ? leftFromUntil(d.until) : ""} onChange={(e) => setD({ ...d, until: untilFromLeft(e.target.value) })} /></label>
          )}
          <label className="check small" style={{ alignSelf: "end", paddingBottom: 10 }}>
            <input type="checkbox" checked={d.kind === "financiamento"} onChange={(e) => setD({ ...d, kind: e.target.checked ? "financiamento" : undefined })} />
            Financiamento
          </label>
        </div>
        <div className="grid2">
          <button className="btn" onClick={() => setEdit(false)}>Cancelar</button>
          <button className="btn primary" onClick={save}>Salvar</button>
        </div>
      </div>
    </li>
  );
}
