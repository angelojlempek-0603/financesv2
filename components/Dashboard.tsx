"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { FinanceData, Transaction } from "@/lib/types";
import { REFUND_CAT,
  INV_TYPE, accountMap, balanceHistory, brl, cashflow, catPt, isFuture, isInternal, isSpend, lastMonths,
  monthKey, monthLabel, pct, spendByCategory, topMerchants,
} from "@/lib/analytics";
import Previsao from "./Previsao";
import { IAuto, ICalendar, ICard, IForecast, IGear, IGoal, IHome, IInvest, ILock, ILogout, IMoon, IPie, IRefresh, ISun, Logo } from "./icons";
import Metas, { type MetasPart } from "./Metas";
import { ClosingMini } from "./Fechamento";
import { ReceivableCard } from "./Extras";
import { CatsCard, TripMini, useBulk } from "./Categorias";
import { keepRecords, pixPeople } from "@/lib/plan";
import { DuesCard, PlanMini } from "./Acompanhar";
import { FocusCard } from "./Foco";
import { BenefitEntrySheet } from "./Beneficio";
import { useTheme, type ThemeMode } from "@/lib/theme";
import Config, { leftFromUntil } from "./Config";
import Calendario from "./Calendario";
import TxEditor from "./TxEditor";
import { useSettings, type Settings } from "@/lib/settings";
import { addMonths, cardForecast, descKey, externalCards, keyOf, type ExternalCard } from "@/lib/forecast";
import { buildView } from "@/lib/view";
import { staleBanks, staleText } from "@/lib/health";
import { buildInsights } from "@/lib/insights";
import { Money, Spark, setChartTheme, C, ChartTip, HBars, Skeleton, Stat, TxRow, axisProps, yFmt } from "./ui";

type Tab = "resumo" | "gastos" | "cartoes" | "previsao" | "metas" | "invest" | "extrato" | "config";
const TABS: { id: Exclude<Tab, "config" | "invest">; label: string; Icon: (p: { size?: number }) => React.ReactElement }[] = [
  { id: "resumo", label: "Resumo", Icon: IHome },
  { id: "gastos", label: "Gastos", Icon: IPie },
  { id: "cartoes", label: "Cartões", Icon: ICard },
  { id: "previsao", label: "Previsão", Icon: IForecast },
  { id: "metas", label: "Metas", Icon: IGoal },
  { id: "extrato", label: "Extrato", Icon: ICalendar },
];



export default function Dashboard({ canLogout }: { canLogout: boolean }) {
  const [data, setData] = useState<FinanceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("resumo");
  const [extratoFilter, setExtratoFilter] = useState<{ category?: string; months?: string[] }>({});
  const [toast, setToast] = useState<string | null>(null);
  const [settings, setSettings, syncStatus] = useSettings();
  const theme = useTheme();
  setChartTheme(theme.resolved);
  const nextTheme: Record<ThemeMode, ThemeMode> = { auto: "light", light: "dark", dark: "auto" };
  const themeLabel = { auto: "Tema automático", light: "Tema claro", dark: "Tema escuro" }[theme.mode];
  const [editTx, setEditTx] = useState<Transaction | null>(null);
  const [metasPart, setMetasPart] = useState<MetasPart>("mes");
  const [checking, setChecking] = useState(false);
  const [benefitOpen, setBenefitOpen] = useState<false | string>(false);

  // contas ocultas ficam fora de todas as análises
  const view = useMemo<FinanceData | null>(
    () => (data ? buildView(data, settings) : data),
    [data, settings.hiddenAccounts, settings.notes, settings.catOverride, settings.rules, settings.bills, settings.myNames, settings.benefitCards, settings.benefitTx, settings.plan, settings.reimb, settings.reimbRules, settings.reimbSkip, settings.myCats], // eslint-disable-line
  );
  const stopped = useMemo(() => (view ? staleBanks(view) : []), [view]);
  // o extrato só vai até 12 meses atrás: guarda os pagamentos do empréstimo e o fechamento de cada mês
  useEffect(() => {
    if (view && syncStatus !== "carregando" && keepRecords(view, settings) !== settings) setSettings((s) => keepRecords(view, s));
  }, [view, settings, syncStatus, setSettings]);
  // cada aba entra no histórico (#aba): o gesto de voltar do celular volta para a aba anterior, não para o login
  const go = (t: Tab) => {
    if (t !== tab) history.pushState(history.state, "", `#${t}`);
    setTab(t);
    window.scrollTo({ top: 0 });
  };
  useEffect(() => {
    const fromHash = () => {
      const h = location.hash.slice(1) as Tab;
      setTab(TABS.some((x) => x.id === h) || h === "config" ? h : "resumo");
      window.scrollTo({ top: 0 });
    };
    if (location.hash) fromHash();
    const onPop = () => fromHash();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const loadedAt = useRef(0);
  const load = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/api/data${force ? "?force=1" : ""}`, { cache: "no-store" });
      if (r.status === 401) return void (location.href = "/login");
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Erro ao carregar");
      setData(j);
      loadedAt.current = Date.now();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // trava: mantém a sessão viva com o app aberto; ao voltar depois do tempo de trava, pede biometria/senha de novo
  useEffect(() => {
    let hiddenAt = 0;
    const ping = async () => {
      if (document.visibilityState !== "visible") {
        hiddenAt = Date.now();
        return;
      }
      // esconde os valores enquanto confere a sessão, se o app ficou em segundo plano
      if (hiddenAt && Date.now() - hiddenAt > 30_000) setChecking(true);
      try {
        const r = await fetch("/api/ping", { method: "POST" });
        if (r.status === 401) return void location.replace("/login");
        // o app ficou aberto em segundo plano: busca os dados de novo em vez de mostrar os de ontem
        if (loadedAt.current && Date.now() - loadedAt.current > 30 * 60_000) { loadedAt.current = Date.now(); void load(); }
      } catch { /* sem rede */ }
      setChecking(false);
    };
    ping();
    const id = setInterval(ping, 60_000);
    document.addEventListener("visibilitychange", ping);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", ping); };
  }, [load]);

  const sync = async () => {
    setToast("Pedindo atualização aos bancos…");
    const r = await fetch("/api/refresh", { method: "POST" });
    const j = await r.json();
    setToast(j.error ? `Erro: ${j.error}` : "Sincronização iniciada. Recarregando em 1 min…");
    if (!j.error) setTimeout(() => { load(true); setToast(null); }, 60_000);
    else setTimeout(() => setToast(null), 5000);
  };

  const openExtrato = (f: { category?: string; months?: string[] }) => {
    setExtratoFilter(f);
    setTab("extrato");
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <Logo size={34} />
          <div>
            <h1>Minhas Finanças</h1>
            {data && (
              <p className="sync">
                <i className={data.demo ? "dot demo" : stopped.length ? "dot off" : "dot"} />
                {data.demo ? "Dados de demonstração" : `Bancos ${bankDate(data)}`}
              </p>
            )}
          </div>
        </div>
        <div className="top-actions">
          <button className="icon-btn" onClick={() => theme.setMode(nextTheme[theme.mode])} aria-label={themeLabel} title={themeLabel}>
            {theme.mode === "auto" ? <IAuto size={20} /> : theme.mode === "light" ? <ISun size={20} /> : <IMoon size={20} />}
          </button>
          <button className={`icon-btn ${loading ? "spin" : ""}`} onClick={async () => {
              await load(true);
              if (data?.items.some((i) => i.meuPluggy)) {
                setToast("Recarregado. Se faltar algo recente, toque em \"Atualizar no Meu Pluggy\" (Resumo → Conexões) e depois em ↻ de novo.");
                setTimeout(() => setToast(null), 7000);
              }
            }} disabled={loading} aria-label="Recarregar dados" title="Recarregar dados">
            <IRefresh size={20} />
          </button>
          <button className={`icon-btn ${tab === "config" ? "on" : ""}`} onClick={() => go("config")} aria-label="Configurações" title="Configurações">
            <IGear size={20} />
          </button>
          {canLogout && (
            <form method="post" action="/api/logout">
              <button className="icon-btn" aria-label="Sair" title="Sair"><ILogout size={20} /></button>
            </form>
          )}
        </div>
      </header>

      {checking && <div className="lock"><ILock size={36} /></div>}
      {toast && <div className="toast">{toast}</div>}
      {error && (
        <div className="card err-card">
          <b>Não consegui carregar seus dados.</b>
          <p className="small">{error}</p>
          <button className="btn" onClick={() => load(true)}>Tentar de novo</button>
        </div>
      )}
      {!data && loading && <Skeleton />}
      {data && (
        <main>
          {syncStatus === "erro" && (
            <p className="card small save-warn" role="status">Suas últimas mudanças estão salvas neste aparelho e ainda não chegaram ao servidor. O app tenta de novo sozinho.</p>
          )}
          {stopped.length > 0 && (
            <section className="card alert bad" role="alert">
              <b>{staleText(stopped)}</b>
              <p className="small">Os gastos de lá não estão entrando, então o app pode mostrar mais folga do que você tem. Abra o Meu Pluggy, atualize a conexão e depois toque em ↻ aqui.</p>
              <div className="row-gap"><a className="chip on" href="https://passport.pluggy.ai/connections" target="_blank" rel="noopener noreferrer">Abrir o Meu Pluggy</a></div>
            </section>
          )}
          {data.warnings.length > 0 && (
            <details className="card warn">
              <summary>{data.warnings.length} aviso(s) da Pluggy</summary>
              <ul className="small">
                {Object.entries(data.warnings.reduce<Record<string, number>>((m, w) => ((m[w] = (m[w] || 0) + 1), m), {})).map(([w, n]) => (
                  <li key={w}>{n > 1 ? `(${n}×) ` : ""}{w.slice(0, 240)}</li>
                ))}
              </ul>
            </details>
          )}
          {view && tab === "resumo" && <Resumo data={view} settings={settings} setSettings={setSettings} openExtrato={openExtrato} onSync={sync} goPrev={() => go("previsao")} goInvest={() => go("invest")} goMetas={() => go("metas")} goPlano={() => { setMetasPart("plano"); go("metas"); }} goFechamento={() => { setMetasPart("fechamento"); go("metas"); }} onBenefit={() => setBenefitOpen("")} />}
          {view && tab === "metas" && <Metas key={metasPart} start={metasPart} data={view} settings={settings} setSettings={setSettings} />}
          {view && tab === "gastos" && <Gastos data={view} settings={settings} setSettings={setSettings} openExtrato={openExtrato} openConfig={() => go("metas")} onEdit={setEditTx} onBenefit={(k?: string) => setBenefitOpen(k || "")} />}
          {view && tab === "cartoes" && <Cartoes data={view} settings={settings} setSettings={setSettings} openConfig={() => go("config")} />}
          {view && tab === "previsao" && <Previsao data={view} settings={settings} setSettings={setSettings} openConfig={() => go("config")} goCenarios={() => { setMetasPart("cenarios"); go("metas"); }} />}
          {view && tab === "invest" && <Invest data={view} />}
          {view && tab === "extrato" && <Extrato data={view} settings={settings} setSettings={setSettings} initial={extratoFilter} onEdit={setEditTx} />}
          {tab === "config" && <Config data={data} settings={settings} setSettings={setSettings} syncStatus={syncStatus} onClose={() => go("resumo")} onBenefit={() => setBenefitOpen("")} goMetas={() => go("metas")} />}
        </main>
      )}

      {benefitOpen !== false && <BenefitEntrySheet initialPlace={benefitOpen || undefined} settings={settings} setSettings={setSettings} onClose={() => setBenefitOpen(false)} categories={view ? [...new Set(view.transactions.filter((t) => t.amount < 0).map((t) => catPt(t.category)))] : []} />}

      {editTx && view && (
        <TxEditor
          tx={editTx}
          data={view}
          accountName={view.accounts.find((a) => a.id === editTx.accountId)?.name}
          isBank={view.accounts.find((a) => a.id === editTx.accountId)?.type === "BANK"}
          categories={[...new Set(view.transactions.map((t) => catPt(t.category)))]}
          people={pixPeople(view)}
          settings={settings}
          setSettings={setSettings}
          onClose={() => setEditTx(null)}
        />
      )}

      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => { if (t.id === "metas" && tab !== "metas") setMetasPart("mes"); go(t.id); }} aria-current={tab === t.id ? "page" : undefined}>
            <span className="ti"><t.Icon size={21} /></span>
            <span className="tl">{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

// ---------------- RESUMO ----------------
function Resumo({ data, settings, openExtrato, onSync, goPrev, goInvest, goMetas, goPlano, goFechamento, onBenefit, setSettings }: {
  data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void; openExtrato: (f: { category?: string; months?: string[] }) => void; onSync: () => void; goPrev: () => void; goInvest: () => void; goMetas: () => void; goPlano: () => void; goFechamento: () => void; onBenefit: () => void;
}) {
  const ins = useMemo(() => buildInsights(data, settings), [data, settings]);
  const [allIns, setAllIns] = useState(false);
  const months = useMemo(() => lastMonths(12), []);
  const flow = useMemo(() => cashflow(data, months).map((r) => ({ ...r, tipLabel: monthLabel(r.month, true) })), [data, months]);
  const bal = useMemo(() => balanceHistory(data, months).map((r) => ({ ...r, tipLabel: monthLabel(r.month, true) })), [data, months]);

  const banks = data.accounts.filter((a) => a.type === "BANK");
  const cards = data.accounts.filter((a) => a.type === "CREDIT");
  const emConta = banks.reduce((s, a) => s + a.balance, 0);
  const investido = data.investments.reduce((s, i) => s + i.balance, 0);
  const dividaCartao = cards.reduce((s, a) => s + Math.max(0, a.balance), 0);
  const patrimonio = emConta + investido - dividaCartao;

  const cur = flow[flow.length - 1];
  const prev = flow[flow.length - 2];
  const full = flow.slice(0, -1).filter((r) => r.entradas || r.saidas);
  const avgSaidas = full.length ? full.reduce((s, r) => s + r.saidas, 0) / full.length : 0;
  const avgEntradas = full.length ? full.reduce((s, r) => s + r.entradas, 0) / full.length : 0;
  const taxaPoupanca = avgEntradas > 0 ? (avgEntradas - avgSaidas) / avgEntradas : 0;

  return (
    <>
      <section className="card hero">
        <span className="hero-k">Patrimônio líquido</span>
        <Money v={patrimonio} className="hero-n" />
        <Spark values={bal.map((b) => b.saldo)} labels={[`saldo em contas · ${monthLabel(bal[0].month, true)}`, "hoje"]} />
        <div className="stats3">
          <Stat label="Em contas" value={brl(emConta, true)} />
          <button className="stat stat-btn" onClick={goInvest} aria-label="Ver carteira de investimentos">
            <span className="muted small">Investido ›</span>
            <b>{brl(investido, true)}</b>
          </button>
          <Stat label="Cartões" value={brl(-dividaCartao, true)} tone="neg" />
        </div>
      </section>

      <FocusCard data={data} settings={settings} onOpen={(category) => openExtrato({ category })} onGoals={goMetas} />
      <ClosingMini data={data} settings={settings} onOpen={goFechamento} />
      <TripMini data={data} settings={settings} setSettings={setSettings} />
      <ReceivableCard data={data} settings={settings} setSettings={setSettings} mini />
      <PlanMini data={data} settings={settings} onOpen={goPlano} />
      <DuesCard data={data} settings={settings} />

      <section className="card">
        <h2>Pontos de atenção</h2>
        <ul className="ins">
          {(allIns ? ins.insights : ins.insights.slice(0, 4)).map((i, k) => (
            <li key={k} className={i.level}>
              <span className="ins-ic">{{ bad: "⚠", warn: "▲", good: "✓", info: "•" }[i.level]}</span>
              <div><b>{i.title}</b><span className="muted xsmall">{i.text}</span></div>
            </li>
          ))}
        </ul>
        {ins.insights.length > 4 && <button className="link ins-more" onClick={() => setAllIns((v) => !v)}>{allIns ? "mostrar menos" : `ver mais ${ins.insights.length - 4}`}</button>}
        <button className="btn full" onClick={goPrev}>Ver previsão dos próximos meses</button>
      </section>

      <section className="card">
        <h2>Saúde financeira</h2>
        <div className="stats3">
          <Stat label="Gasto médio" value={brl(ins.avg3, true)} sub="por mês (3m)" />
          <Stat label="Custo fixo" value={brl(ins.fixed, true)} sub={`${pct(ins.fixedShare)} do gasto`} />
          <Stat label="Reserva" value={ins.reserveMonths.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} sub="meses de gasto" />
        </div>
        <div className="split" aria-label="Custo fixo versus variável">
          <div style={{ width: `${ins.fixedShare * 100}%` }} />
        </div>
        <div className="row-between xsmall">
          <span><i className="lg lg-blue" /> Fixo {brl(ins.fixed, true)}</span>
          <span><i className="lg lg-grey" /> Variável {brl(ins.variable, true)}</span>
        </div>
        <p className="muted xsmall note">
          Reserva = saldo em conta + investimentos ÷ gasto médio. Cobrindo só os custos fixos, ela dura {ins.reserveFixedMonths.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} meses.
          O ideal costuma ser de 6 a 12 meses de gasto. Seus custos fixos somam {brl(ins.fixedYear)} por ano.
        </p>
        {(() => {
          const fin = settings.bills.filter((b) => b.kind === "financiamento" && (!b.until || leftFromUntil(b.until) > 0));
          if (!fin.length) return null;
          const mensal = fin.reduce((x, b) => x + b.amount, 0);
          const resta = fin.reduce((x, b) => x + (b.until ? leftFromUntil(b.until) * b.amount : 0), 0);
          return (
            <p className="small note">
              <b>Financiamentos</b>: {brl(mensal)}/mês
              {resta > 0 && <> · faltam {brl(resta)} ({fin.map((b) => `${b.name}: ${b.until ? leftFromUntil(b.until) : "?"} parcelas`).join(", ")})</>}
            </p>
          );
        })()}
        {ins.subscriptions.length > 0 && (
          <p className="small note">
            📺 <b>{ins.subscriptions.length} assinaturas</b>: {brl(ins.subscriptions.reduce((x, r) => x + r.amount, 0))}/mês
            ({brl(ins.subscriptions.reduce((x, r) => x + r.amount, 0) * 12)}/ano) · {ins.subscriptions.map((r) => r.name).join(", ")}
          </p>
        )}
        {ins.recurringExpenses.length > 0 && (
          <details className="note">
            <summary className="small">Ver os {ins.recurringExpenses.length} custos fixos detectados</summary>
            <ul className="list">
              {ins.recurringExpenses.map((r) => (
                <li key={r.key}><div><b>{r.name}</b><span className="muted xsmall">{catPt(r.category)} · dia ~{r.day} · {r.source === "card" ? "cartão" : "conta"}</span></div><b>{brl(r.amount)}</b></li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="card">
        <h2>Este mês ({monthLabel(cur.month)})</h2>
        <div className="stats3">
          <Stat label="Entradas" value={brl(cur.entradas, true)} />
          <Stat label="Saídas" value={brl(cur.saidas, true)} sub={prev ? `mês passado ${brl(prev.saidas, true)}` : undefined} />
          <Stat label="Resultado" value={brl(cur.saldo, true)} tone={cur.saldo >= 0 ? "pos" : "neg"} />
        </div>
        <p className="muted xsmall note">
          Média mensal (últimos {full.length} meses fechados): entra {brl(avgEntradas, true)}, sai {brl(avgSaidas, true)} · você guarda {pct(Math.max(-9.99, taxaPoupanca))} da renda.
        </p>
      </section>

      <section className="card">
        <h2>Entradas e saídas por mês</h2>
        <p className="muted xsmall">Sem transferências entre suas contas, pagamento de fatura e aplicações.</p>
        <div className="chart">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={flow} barGap={2} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" {...axisProps} interval={0} fontSize={10} />
              <YAxis {...axisProps} tickFormatter={yFmt} width={34} />
              <Tooltip content={<ChartTip />} cursor={{ fill: C.cursor, stroke: "none" }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              <Bar animationDuration={500} dataKey="entradas" name="Entradas" fill={C.s1} radius={[4, 4, 0, 0]} />
              <Bar animationDuration={500} dataKey="saidas" name="Saídas" fill={C.s2} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="card">
        <h2>Saldo somado das contas</h2>
        <p className="muted xsmall">Fim de cada mês, calculado a partir do saldo atual e das transações.</p>
        <div className="chart">
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={bal}>
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" {...axisProps} interval={1} />
              <YAxis {...axisProps} tickFormatter={yFmt} width={34} domain={["auto", "auto"]} />
              <Tooltip content={<ChartTip />} cursor={{ stroke: C.axis }} />
              <Line animationDuration={500} dataKey="saldo" name="Saldo" stroke={C.s1} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: C.ring, strokeWidth: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="card">
        <h2>Contas</h2>
        <ul className="list">
          {banks.map((a) => (
            <li key={a.id}>
              <div><b>{a.name}</b><span className="muted xsmall">{a.institution} · {a.subtype === "SAVINGS_ACCOUNT" ? "Poupança" : "Conta corrente"}</span></div>
              <b>{brl(a.balance)}</b>
            </li>
          ))}
          {cards.map((a) => (
            <li key={a.id}>
              <div><b>{a.name}</b><span className="muted xsmall">{a.institution} · Cartão de crédito</span></div>
              <b className="neg">{brl(-a.balance)}</b>
            </li>
          ))}
          {data.accounts.filter((a) => a.type === "BENEFIT").map((a) => (
            <li key={a.id}>
              <div>
                <b>{a.name}</b>
                <span className="muted xsmall">
                  {a.subtype === "dinheiro"
                    ? "Dinheiro · lançado por você"
                    : (() => {
                        const c = settings.benefitCards.find((x) => x.id === a.id);
                        return c?.monthly ? `Vale · ${brl(c.monthly)} todo dia ${c.creditDay || 1}` : "Vale · informe o valor mensal em ⚙";
                      })()}
                </span>
              </div>
              <b>{brl(a.balance)}</b>
            </li>
          ))}
        </ul>
        {(settings.benefitCards || []).length > 0 && <button className="btn full" onClick={onBenefit}>＋ Lançar gasto (vale ou dinheiro)</button>}
      </section>

      <section className="card">
        <h2>Conexões</h2>
        <ul className="list">
          {data.items.map((i) => (
            <li key={i.id}>
              <div>
                <b>{i.institution}</b>
                <span className="muted xsmall">
                  {i.lastUpdatedAt ? `dados de ${new Date(i.lastUpdatedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : "—"}
                  {i.nextAutoSyncAt ? ` · próxima ${new Date(i.nextAutoSyncAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : ""}
                  {i.error ? ` · ${i.error}` : ""}
                </span>
              </div>
              <span className={`badge ${i.status === "UPDATED" ? "ok" : i.status === "UPDATING" ? "" : "bad"}`}>
                {i.status === "UPDATED" ? "✓ ok" : i.status === "UPDATING" ? "atualizando" : `⚠ ${i.status}`}
              </span>
            </li>
          ))}
        </ul>
        {data.items.some((i) => i.meuPluggy) && (
          <>
            <p className="muted xsmall note">
              O Meu Pluggy busca nos bancos sozinho mais ou menos 1 vez por dia, e o app não consegue pedir isso por ele.
              Para trazer agora: abra o Meu Pluggy, toque em Update em cada banco, espere ficar "Updated" e volte aqui no ↻.
            </p>
            <a className="btn full" href="https://passport.pluggy.ai/connections" target="_blank" rel="noopener noreferrer">Atualizar no Meu Pluggy ↗</a>
          </>
        )}
        {data.items.some((i) => !i.meuPluggy) && (
          <button className="btn full" onClick={onSync}>Sincronizar com os bancos agora</button>
        )}
      </section>
    </>
  );
}

// ---------------- GASTOS ----------------
const PERIODS = [
  { id: "cur", label: "Este mês" },
  { id: "prev", label: "Mês passado" },
  { id: "3", label: "3 meses" },
  { id: "6", label: "6 meses" },
  { id: "12", label: "12 meses" },
] as const;

function periodMonths(id: string) {
  const all = lastMonths(13);
  if (id === "cur") return [all[12]];
  if (id === "prev") return [all[11]];
  return all.slice(13 - Number(id));
}

function Gastos({ data: all, settings, setSettings, openExtrato, openConfig, onEdit, onBenefit }: {
  data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void; openExtrato: (f: { category?: string; months?: string[] }) => void; openConfig: () => void; onEdit: (t: Transaction) => void;
  onBenefit: (placeKey?: string) => void;
}) {
  const benefits = all.accounts.filter((a) => a.type === "BENEFIT");
  const bulk = useBulk(all, settings, setSettings);
  const [period, setPeriod] = useState<string>("prev");
  const [acct, setAcct] = useState("all");
  const data = useMemo(() => {
    if (acct === "all") return all;
    const type = Object.fromEntries(all.accounts.map((a) => [a.id, a.type]));
    const keep = (id: string) => (acct === "card" ? type[id] === "CREDIT" : acct === "bank" ? type[id] === "BANK" : id === acct);
    return { ...all, transactions: all.transactions.filter((t) => keep(t.accountId)) };
  }, [all, acct]);
  const curKey = keyOf(new Date());
  const curSpend = useMemo(() => Object.fromEntries(spendByCategory(all, new Set([curKey])).map((c) => [c.category, c.total])), [all, curKey]);
  const budgets = Object.entries(settings.budgets);
  const dayFrac = new Date().getDate() / new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
  const [selCat, setSelCat] = useState<string | null>(null);
  const months = periodMonths(period);
  const set = useMemo(() => new Set(months), [period]); // eslint-disable-line
  const cats = useMemo(() => spendByCategory(data, set), [data, set]);
  const catData = useMemo(
    () => (selCat ? { ...data, transactions: data.transactions.filter((t) => catPt(t.category) === selCat) } : data),
    [data, selCat],
  );
  const merchants = useMemo(() => topMerchants(catData, set, 10), [catData, set]);
  const catTxs = useMemo(
    () =>
      selCat
        ? catData.transactions
            .filter((t) => isSpend(t) && set.has(monthKey(t.date)))
            .sort((a, b) => b.date.localeCompare(a.date))
        : [],
    [catData, set, selCat],
  );
  const chartRef = useRef<HTMLElement>(null);
  const total = cats.reduce((s, c) => s + c.total, 0);
  const paidBack = useMemo(() => data.transactions.filter((t) => t.refund && t.category === REFUND_CAT && set.has(monthKey(t.date))).reduce((x, t) => x + t.amount, 0), [data, set]);
  const nMonths = months.length;

  // série mensal de gasto (total ou da categoria escolhida)
  const months12 = useMemo(() => lastMonths(12), []);
  const series = useMemo(() => {
    const rows = months12.map((m) => ({ month: m, label: monthLabel(m), tipLabel: monthLabel(m, true), valor: 0 }));
    const idx = Object.fromEntries(months12.map((m, i) => [m, i]));
    for (const t of data.transactions) {
      if (!isSpend(t)) continue;
      if (selCat && catPt(t.category) !== selCat) continue;
      const i = idx[monthKey(t.date)];
      if (i !== undefined) rows[i].valor += -t.amount;
    }
    return rows;
  }, [data, months12, selCat]);

  const weekday = useMemo(() => {
    const names = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
    const sum = Array(7).fill(0);
    for (const t of catData.transactions) {
      if (!isSpend(t) || !set.has(monthKey(t.date))) continue;
      sum[new Date(t.date.slice(0, 10) + "T12:00:00").getDay()] += -t.amount;
    }
    // quantas vezes cada dia da semana aparece no período (até hoje)
    const count = Array(7).fill(0);
    const today = new Date();
    for (const m of months) {
      const [y, mo] = m.split("-").map(Number);
      for (let d = new Date(y, mo - 1, 1); d.getMonth() === mo - 1 && d <= today; d.setDate(d.getDate() + 1)) count[d.getDay()]++;
    }
    return names.map((label, i) => ({ label, tipLabel: label, valor: count[i] ? sum[i] / count[i] : 0 }));
  }, [catData, set, months]);

  const shown = cats.slice(0, 12);
  const rest = cats.slice(12).reduce((s, c) => s + c.total, 0);

  return (
    <>
      <button className="fab" onClick={() => onBenefit()} aria-label="Lançar gasto (vale ou dinheiro)" title="Lançar gasto">
        <span aria-hidden="true">＋</span>
      </button>
      {benefits.length > 0 && (
        <div className="ben-strip" aria-label="Saldos de vale e dinheiro">
          {benefits.map((a) => (
            <button key={a.id} className="ben-pill" onClick={() => onBenefit(a.id)} title={`Lançar gasto em ${a.name}`}>
              <span className="muted xsmall">{a.name}</span>
              <b className={a.balance < 0 ? "neg" : ""}>{brl(a.balance)}</b>
            </button>
          ))}
        </div>
      )}
      <div className="chips">
        {PERIODS.map((p) => (
          <button key={p.id} className={`chip ${period === p.id ? "on" : ""}`} onClick={() => setPeriod(p.id)}>{p.label}</button>
        ))}
      </div>
      <select className="inp" value={acct} onChange={(e) => setAcct(e.target.value)}>
        <option value="all">Todas as contas e cartões</option>
        <option value="card">Só cartões de crédito</option>
        <option value="bank">Só contas (débito, pix, boletos)</option>
        {all.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>

      {budgets.length > 0 ? (
        <section className="card">
          <div className="row-between"><h2>Metas por categoria · {monthLabel(curKey)}</h2><button className="chip" onClick={openConfig}>ver metas</button></div>
          <p className="muted xsmall">A linha mostra onde você deveria estar hoje ({pct(dayFrac)} do mês).</p>
          <ul className="hbars">
            {budgets.sort((a, b) => (curSpend[b[0]] || 0) / b[1] - (curSpend[a[0]] || 0) / a[1]).map(([cat, lim]) => {
              const used = curSpend[cat] || 0;
              const r = used / lim;
              return (
                <li key={cat}>
                  <div className="hb-top"><span>{cat}</span><b>{brl(used, true)} <span className="muted">/ {brl(lim, true)}</span></b></div>
                  <div className="hb-track budget">
                    <div className={`hb-fill ${r > 1 ? "over" : r > dayFrac * 1.1 ? "ahead" : ""}`} style={{ width: `${Math.min(100, r * 100)}%` }} />
                    <i style={{ left: `${dayFrac * 100}%` }} />
                  </div>
                  <span className="muted xsmall">{r > 1 ? `⚠ estourou em ${brl(used - lim)}` : r > dayFrac * 1.1 ? `▲ acima do ritmo · restam ${brl(lim - used)}` : `restam ${brl(lim - used)}`}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <button className="btn" onClick={openConfig}>＋ Criar metas de gasto por categoria</button>
      )}

      <section className="card hero">
        <span className="hero-k">Gasto total · {nMonths === 1 ? monthLabel(months[0], true) : `${monthLabel(months[0], true)} a ${monthLabel(months[nMonths - 1], true)}`}</span>
        <Money v={total - paidBack} className="hero-n" />
        {nMonths > 1 && <span className="hero-sub">média de {brl((total - paidBack) / nMonths)} por mês</span>}
        {paidBack > 0 && <span className="hero-sub">já sem {brl(paidBack)} de reembolsos que voltaram</span>}
      </section>

      <CatsCard data={all} settings={settings} setSettings={setSettings} />

      {selCat && (
        <div className="selbar" role="status">
          <span className="selbar-dot" />
          <span>Mostrando <b>{selCat}</b> · {brl(cats.find((c) => c.category === selCat)?.total || 0)}</span>
          <button onClick={() => setSelCat(null)} aria-label="Mostrar todas as categorias">✕</button>
        </div>
      )}

      <section className="card">
        <h2>Por categoria</h2>
        <p className="muted xsmall">Toque numa categoria para ver a evolução e as transações.</p>
        <HBars
          rows={[
            ...shown.map((c) => ({ label: c.category, value: c.total, sub: `${pct(c.total / (total || 1))} · ${c.count} ${c.count === 1 ? "transação" : "transações"}${nMonths > 1 ? ` · ${brl(c.total / nMonths)}/mês` : ""}` })),
            ...(rest > 0 ? [{ label: "Outras", value: rest }] : []),
          ]}
          selected={selCat}
          onClick={(l) => {
            if (l === "Outras") return;
            const next = selCat === l ? null : l;
            setSelCat(next);
            if (next) setTimeout(() => chartRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
          }}
        />
      </section>

      <section className={`card ${selCat ? "card-sel" : ""}`} ref={chartRef} style={{ scrollMarginTop: 130 }}>
        <div className="row-between">
          <h2>{selCat ? selCat : "Gasto total"} · 12 meses</h2>
          {selCat && <button className="chip" onClick={() => setSelCat(null)}>✕ limpar</button>}
        </div>
        <div className="chart">
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={series} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" {...axisProps} interval={0} fontSize={10} />
              <YAxis {...axisProps} tickFormatter={yFmt} width={34} />
              <Tooltip content={<ChartTip />} cursor={{ fill: C.cursor, stroke: "none" }} />
              <Bar animationDuration={500} dataKey="valor" name={selCat || "Gastos"} fill={C.s2} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {selCat && (
        <section className="card card-sel">
          <div className="row-between">
            <h2>Gastos em {selCat}</h2>
            <span className="row-gap" style={{ marginTop: 0, alignItems: "center" }}><span className="muted xsmall">{catTxs.length} no período</span>{bulk.button}</span>
          </div>
          <div className="tx">
            {catTxs.slice(0, 15).map((t) => (
              <TxRow key={t.id} t={t} accName={data.accounts.find((a) => a.id === t.accountId)?.name} picked={bulk.has(t)} onClick={() => (bulk.selecting ? bulk.toggle(t) : onEdit(t))} />
            ))}
            {catTxs.length === 0 && <p className="muted small">Nenhum gasto nesta categoria no período.</p>}
            {bulk.bar}
          </div>
          {catTxs.length > 15 && (
            <button className="btn full" onClick={() => openExtrato({ category: selCat, months })}>Ver todos os {catTxs.length} no extrato</button>
          )}
        </section>
      )}

      <section className="card">
        <h2>Gasto médio por dia da semana{selCat ? ` · ${selCat}` : ""}</h2>
        <p className="muted xsmall">No período escolhido{selCat ? ", só nesta categoria" : ""}. Mostra em que dias você costuma gastar mais.</p>
        <div className="chart">
          <ResponsiveContainer width="100%" height={160}>
            <BarChart data={weekday} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} tickFormatter={yFmt} width={34} />
              <Tooltip content={<ChartTip />} cursor={{ fill: C.cursor, stroke: "none" }} />
              <Bar animationDuration={500} dataKey="valor" name="Média" fill={C.s2} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="card">
        <h2>Onde você mais gastou{selCat ? ` em ${selCat}` : ""}</h2>
        {merchants.length === 0 && <p className="muted small">Nada no período.</p>}
        <ol className="rank">
          {merchants.map((m, i) => (
            <li key={m.name}>
              <span className="muted">{i + 1}</span>
              <div><b>{m.name}</b><span className="muted xsmall">{m.count}× · média {brl(m.total / m.count)}</span></div>
              <b>{brl(m.total)}</b>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

// ---------------- CARTÕES ----------------
function ExternalCardBox({ x, settings, setSettings }: { x: ExternalCard; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void }) {
  const next = addMonths(x.payments[0].month, 1);
  const key = `${x.key}|${next}`;
  const own = settings.billOverride?.[key];
  return (
    <section className="card">
      <div className="row-between">
        <div><h2>{x.name}</h2><span className="muted xsmall">não vem pela Pluggy</span></div>
        <b className="big">{brl(own ?? x.average)}</b>
      </div>
      <p className="muted xsmall">
        As compras deste cartão não chegam ao app, então o pagamento da fatura conta como gasto. {own === undefined ? `Para ${monthLabel(next, true)} a Previsão usa a média das últimas faturas.` : `Valor que você informou para ${monthLabel(next, true)}.`}
      </p>
      <div className="form">
        <label className="field">Valor da fatura de {monthLabel(next, true)}
          <input type="number" inputMode="decimal" placeholder={String(x.average)} value={own ?? ""} onChange={(e) => setSettings((s) => {
            const o = { ...(s.billOverride || {}) };
            if (e.target.value === "") delete o[key];
            else o[key] = Number(e.target.value);
            return { ...s, billOverride: o };
          })} />
        </label>
      </div>
      <ul className="list">
        {x.payments.slice(0, 6).map((p) => (
          <li key={p.date}><div><b>Paga em {p.date.split("-").reverse().join("/")}</b></div><b>{brl(p.amount)}</b></li>
        ))}
      </ul>
    </section>
  );
}

function Cartoes({ data, settings, setSettings, openConfig }: { data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void; openConfig: () => void }) {
  const externals = useMemo(() => externalCards(data), [data]);
  const cards = data.accounts.filter((a) => a.type === "CREDIT");
  const fc = useMemo(() => Object.fromEntries(cardForecast(data, settings, 4).map((f) => [f.account.id, f])), [data, settings]);
  const accs = accountMap(data.accounts);
  // parcelas que faltam, pelo vencimento das faturas (sem contar as já pagas ou antecipadas)
  const { purchases, projection } = useMemo(() => {
    const plans = cardForecast(data, settings, 13).flatMap((c) => c.plans).sort((a, b) => b.totalLeft - a.totalLeft);
    const byDue: Record<string, number> = {};
    for (const p of plans) for (const [k, v] of Object.entries(p.byDue)) byDue[k] = (byDue[k] || 0) + v;
    const keys = Object.keys(byDue).sort();
    const projection = keys.map((k) => ({ month: k, label: monthLabel(k, true), valor: byDue[k] }));
    return { purchases: plans, projection };
  }, [data, settings]);

  const billsChart = useMemo(() => {
    const byMonth: Record<string, Record<string, number>> = {};
    for (const b of data.bills) {
      const k = monthKey(b.dueDate);
      byMonth[k] ??= {};
      byMonth[k][b.accountId] = (byMonth[k][b.accountId] || 0) + b.totalAmount;
    }
    return Object.keys(byMonth).sort().slice(-12).map((k) => ({ label: monthLabel(k), tipLabel: monthLabel(k, true), ...byMonth[k] }));
  }, [data.bills]);
  const cardColors = [C.s1, C.s2, C.s3, C.s4];
  const billCards = cards.filter((c) => data.bills.some((b) => b.accountId === c.id)).slice(0, 4);

  if (!cards.length) return <div className="card">Nenhum cartão de crédito conectado.</div>;

  return (
    <>
      {cards.map((c) => {
        const limit = c.creditLimit || 0;
        const used = limit ? limit - (c.availableCreditLimit ?? limit - c.balance) : c.balance;
        const usedPct = limit ? used / limit : 0;
        return (
          <section key={c.id} className="card">
            <div className="row-between">
              <div><h2>{c.name}</h2><span className="muted xsmall">{c.institution}</span></div>
              {(() => {
                // o número grande é a fatura a pagar; o total usado do limite (com as parcelas futuras) fica na barra
                const b = fc[c.id]?.bills.find((x) => x.known !== 0) || fc[c.id]?.bills[0];
                if (!b) return <b className="big">{brl(c.balance)}</b>;
                const v = b.overridden ? b.total : b.known;
                return (
                  <div className="right">
                    <b className={`big ${v < 0 ? "pos" : ""}`}>{brl(v)}</b>
                    <span className="muted xsmall">{v < 0 ? "crédito na fatura de" : "fatura de"} {monthLabel(b.dueKey)}</span>
                  </div>
                );
              })()}
            </div>
            <p className="muted xsmall">Compras até dia {fc[c.id]?.cycle.closeDay} · vence dia {fc[c.id]?.cycle.dueDay}{fc[c.id]?.cycle.informed ? ` (pelo histórico das faturas; você informou dia ${fc[c.id]?.cycle.informed})` : ""} <button className="link" onClick={openConfig}>ajustar</button></p>
            {limit > 0 && (
              <>
                <div className="meter" role="meter" aria-valuenow={Math.round(usedPct * 100)} aria-valuemin={0} aria-valuemax={100}>
                  <div style={{ width: `${Math.min(100, usedPct * 100)}%` }} />
                </div>
                <div className="row-between xsmall">
                  <span>Limite usado {brl(used, true)} ({pct(usedPct)})</span>
                  <span className="muted">disponível {brl(c.availableCreditLimit ?? limit - used, true)} de {brl(limit, true)}</span>
                </div>
              </>
            )}
            {fc[c.id] && (
              <div className="cyc">
                {fc[c.id].bills.slice(0, 3).map((bl) => (
                  <details key={bl.dueKey} className="cyc-bill">
                    <summary>
                      <span>Vence {bl.dueDate.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })} <span className="badge">{bl.known < 0 ? "crédito" : bl.paid > 0 && bl.known === 0 ? "paga" : bl.status}</span></span>
                      <span className="right">
                        <b className={!bl.overridden && bl.known < 0 ? "pos" : ""}>{brl(bl.overridden ? bl.total : bl.known < 0 ? bl.known : bl.paid > 0 && bl.known === 0 ? bl.net : bl.known)}</b>
                        {!bl.overridden && bl.estimated > 0 && <span className="muted xsmall">prev. {brl(bl.total, true)}</span>}
                      </span>
                    </summary>
                    <p className="muted xsmall">
                      Fecha {bl.closeDate.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })} · lançado {brl(bl.posted)}
                      {bl.installments > 0 && ` · parcelas a lançar ${brl(bl.installments)}`}
                      {bl.paidEarly > 0 && ` · já pago antecipado ${brl(bl.paidEarly)}`}
                      {bl.credit > 0 && ` · crédito da fatura anterior ${brl(bl.credit)}`}
                      {bl.known < 0 && " · nada a pagar, o crédito abate da próxima"}
                      {bl.estimated > 0 && ` · estimativa de novos gastos ${brl(bl.estimated)} (só na previsão)`}
                      {bl.overridden && " · valor informado por você na Previsão"}
                    </p>
                    <ul className="list">
                      {bl.txs.slice(0, 60).map((t) => (
                        <li key={t.id}>
                          <div><b>{t.description}</b><span className="muted xsmall">{new Date(t.date).toLocaleDateString("pt-BR")} · {catPt(t.category)}</span></div>
                          <b className={t.amount > 0 ? "pos" : ""}>{brl(-t.amount)}</b>
                        </li>
                      ))}
                      {bl.txs.length === 0 && <li className="muted xsmall">Nada lançado ainda.</li>}
                    </ul>
                  </details>
                ))}
              </div>
            )}
          </section>
        );
      })}

      {externals.map((x) => <ExternalCardBox key={x.key} x={x} settings={settings} setSettings={setSettings} />)}

      {billsChart.length > 0 && (
        <section className="card">
          <h2>Histórico de faturas</h2>
          <div className="chart">
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={billsChart} barGap={2} barCategoryGap="22%">
                <CartesianGrid vertical={false} stroke={C.grid} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} tickFormatter={yFmt} width={34} />
                <Tooltip content={<ChartTip />} cursor={{ fill: C.cursor, stroke: "none" }} />
                {billCards.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
                {billCards.map((c, i) => (
                  <Bar key={c.id} dataKey={c.id} name={c.name} fill={cardColors[i]} radius={[4, 4, 0, 0]} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      <section className="card">
        <h2>Parcelas que ainda vão cair</h2>
        {purchases.length === 0 ? (
          <p className="muted small">Nenhuma compra parcelada em aberto encontrada.</p>
        ) : (
          <>
            <div className="stats3">
              <Stat label="Total a pagar" value={brl(purchases.reduce((s, p) => s + p.totalLeft, 0), true)} />
              <Stat label={projection[0] ? `Fatura ${projection[0].label}` : "Próx. fatura"} value={brl(projection[0]?.valor || 0, true)} />
              <Stat label="Compras" value={String(purchases.length)} />
            </div>
            <div className="chart">
              <ResponsiveContainer width="100%" height={160}>
                <BarChart data={projection.map((p) => ({ ...p, tipLabel: p.label }))} barCategoryGap="22%">
                  <CartesianGrid vertical={false} stroke={C.grid} />
                  <XAxis dataKey="label" {...axisProps} fontSize={10} />
                  <YAxis {...axisProps} tickFormatter={yFmt} width={34} />
                  <Tooltip content={<ChartTip />} cursor={{ fill: C.cursor, stroke: "none" }} />
                  <Bar animationDuration={500} dataKey="valor" name="Parcelas" fill={C.s2} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ul className="list">
              {purchases.map((p, i) => (
                <li key={i}>
                  <div><b>{p.description}</b><span className="muted xsmall">{accs[p.accountId]?.name} · pagas {p.paid}/{p.total} · faltam {p.remaining} de {brl(p.value)}</span></div>
                  <b>{brl(p.totalLeft)}</b>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
}

// ---------------- INVESTIMENTOS ----------------
function Invest({ data }: { data: FinanceData }) {
  const inv = [...data.investments].sort((a, b) => b.balance - a.balance);
  const total = inv.reduce((s, i) => s + i.balance, 0);
  const invested = inv.reduce((s, i) => s + (i.amountInvested ?? 0), 0);
  const profit = inv.reduce((s, i) => s + (i.amountProfit ?? 0), 0);
  const byType: Record<string, number> = {};
  for (const i of inv) byType[INV_TYPE[i.type] || i.type] = (byType[INV_TYPE[i.type] || i.type] || 0) + i.balance;
  const byInst: Record<string, number> = {};
  for (const i of inv) byInst[i.institution] = (byInst[i.institution] || 0) + i.balance;

  if (!inv.length) return <div className="card">Nenhum investimento encontrado nas conexões. Alguns bancos só enviam investimentos via Open Finance.</div>;

  return (
    <>
      <section className="card hero">
        <span className="hero-k">Total investido</span>
        <Money v={total} className="hero-n" />
        <div className="stats3">
          <Stat label="Aplicado" value={invested ? brl(invested, true) : "—"} />
          <Stat label="Rendimento" value={profit ? brl(profit, true) : "—"} tone={profit >= 0 ? "pos" : "neg"} />
          <Stat label="Rent. total" value={invested ? pct(profit / invested) : "—"} />
        </div>
      </section>

      <section className="card">
        <h2>Por tipo</h2>
        <HBars rows={Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value, sub: pct(value / total) }))} />
      </section>

      {Object.keys(byInst).length > 1 && (
        <section className="card">
          <h2>Por instituição</h2>
          <HBars rows={Object.entries(byInst).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value, sub: pct(value / total) }))} />
        </section>
      )}

      <section className="card">
        <h2>Ativos</h2>
        <ul className="list">
          {inv.map((i) => (
            <li key={i.id}>
              <div>
                <b>{i.name}</b>
                <span className="muted xsmall">
                  {INV_TYPE[i.type] || i.type} · {i.institution}
                  {i.lastTwelveMonthsRate !== undefined && ` · 12m ${pct(i.lastTwelveMonthsRate)}`}
                  {i.lastMonthRate !== undefined && ` · mês ${pct(i.lastMonthRate)}`}
                  {i.dueDate && ` · vence ${new Date(i.dueDate).toLocaleDateString("pt-BR")}`}
                </span>
              </div>
              <div className="right">
                <b>{brl(i.balance)}</b>
                {i.amountProfit !== undefined && <span className={`xsmall ${i.amountProfit >= 0 ? "pos" : "neg"}`}>{i.amountProfit >= 0 ? "+" : ""}{brl(i.amountProfit)}</span>}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

// ---------------- EXTRATO ----------------
function Extrato({ data, settings, setSettings, initial, onEdit }: {
  data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void; initial: { category?: string; months?: string[] }; onEdit: (t: Transaction) => void;
}) {
  const [mode, setMode] = useState<"cal" | "list">(initial.category ? "list" : "cal");
  const [q, setQ] = useState("");
  const [acc, setAcc] = useState("");
  const [cat, setCat] = useState(initial.category || "");
  const [month, setMonth] = useState(initial.months?.length === 1 ? initial.months[0] : "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [onlyNotes, setOnlyNotes] = useState(false);
  const [future, setFuture] = useState(false);
  const bulk = useBulk(data, settings, setSettings);
  const [hideInternal, setHideInternal] = useState(true);
  const [limit, setLimit] = useState(100);
  const accs = accountMap(data.accounts);

  const allCats = useMemo(() => [...new Set(data.transactions.map((t) => catPt(t.category)))].sort(), [data]);
  const allMonths = useMemo(() => [...new Set(data.transactions.map((t) => monthKey(t.date)))].sort().reverse(), [data]);
  const monthSet = useMemo(
    () => (!month && initial.months && initial.category === cat ? new Set(initial.months) : null),
    [month, initial, cat],
  );

  const list = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return data.transactions
      .filter((t) => {
        const d = t.date.slice(0, 10);
        return (!acc || t.accountId === acc) &&
          (!cat || catPt(t.category) === cat) &&
          (month === "custom" ? (!from || d >= from) && (!to || d <= to) : !month || monthKey(t.date) === month) &&
          (!monthSet || monthSet.has(monthKey(t.date))) &&
          (!hideInternal || !isInternal(t)) &&
          (!onlyNotes || Boolean(t.note)) &&
          (future || Boolean(month) || !isFuture(t)) &&
          (!qq || t.description.toLowerCase().includes(qq) || (t.merchant || "").toLowerCase().includes(qq) || (t.note || "").toLowerCase().includes(qq));
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [data, q, acc, cat, month, from, to, hideInternal, onlyNotes, monthSet, future]);

  const totIn = list.reduce((s, t) => s + (t.amount > 0 ? t.amount : 0), 0);
  const totOut = list.reduce((s, t) => s + (t.amount < 0 ? -t.amount : 0), 0);

  const groups: [string, Transaction[]][] = [];
  for (const t of list.slice(0, limit)) {
    const d = t.date.slice(0, 10);
    if (!groups.length || groups[groups.length - 1][0] !== d) groups.push([d, []]);
    groups[groups.length - 1][1].push(t);
  }

  const exportCsv = () => {
    const rows = [["data", "descricao", "categoria", "conta", "valor", "observacao"], ...list.map((t) => [t.date.slice(0, 10), t.description, catPt(t.category), accs[t.accountId]?.name || "", t.amount.toFixed(2).replace(".", ","), t.note || ""])];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
    a.download = "extrato.csv";
    a.click();
  };

  return (
    <>
      <div className="seg">
        <button className={mode === "cal" ? "on" : ""} onClick={() => setMode("cal")}>▦ Calendário</button>
        <button className={mode === "list" ? "on" : ""} onClick={() => setMode("list")}>≡ Lista</button>
      </div>

      {mode === "cal" ? (
        <Calendario data={data} settings={settings} onEdit={onEdit} />
      ) : (
        <>
          <section className={`card filters ${bulk.selecting ? "loose" : ""}`}>
            <input type="search" placeholder="Buscar descrição, loja ou observação…" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="grid2">
              <select value={acc} onChange={(e) => setAcc(e.target.value)}>
                <option value="">Todas as contas</option>
                {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <select value={month} onChange={(e) => setMonth(e.target.value)}>
                <option value="">{monthSet ? "Período do filtro" : "Todos os meses"}</option>
                <option value="custom">Escolher datas…</option>
                {allMonths.map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}
              </select>
              {month === "custom" && (
                <>
                  <label className="field">De<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
                  <label className="field">Até<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
                </>
              )}
              <select value={cat} onChange={(e) => setCat(e.target.value)}>
                <option value="">Todas as categorias</option>
                {allCats.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <div className="checks">
                <label className="check"><input type="checkbox" checked={hideInternal} onChange={(e) => setHideInternal(e.target.checked)} /> Ocultar transf. internas</label>
                <label className="check"><input type="checkbox" checked={onlyNotes} onChange={(e) => setOnlyNotes(e.target.checked)} /> Só com observação</label>
                <label className="check"><input type="checkbox" checked={future} onChange={(e) => setFuture(e.target.checked)} /> Mostrar parcelas futuras</label>
              </div>
            </div>
            <div className="row-between small">
              <span>{list.length} {list.length === 1 ? "transação" : "transações"} · <span className="pos">+{brl(totIn, true)}</span> · <span className="neg">−{brl(totOut, true)}</span></span>
              <button className="chip" onClick={exportCsv}>⇩ CSV</button>
            </div>
          </section>

          <section className="card tx">
            <div className="row-between"><p className="muted xsmall" style={{ margin: 0 }}>{bulk.selecting ? "Toque nos gastos para marcar." : "Toque num gasto para abrir, ou selecione vários."}</p>{bulk.button}</div>
            {groups.length === 0 && <p className="muted small">Nada encontrado.</p>}
            {groups.map(([d, txs]) => (
              <div key={d}>
                <div className="tx-day">{new Date(d + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short", year: "numeric" })}</div>
                {txs.map((t) => <TxRow key={t.id} t={t} accName={accs[t.accountId]?.name} picked={bulk.has(t)} onClick={() => (bulk.selecting ? bulk.toggle(t) : onEdit(t))} />)}
              </div>
            ))}
            {list.length > limit && <button className="btn full" onClick={() => setLimit(limit + 200)}>Mostrar mais</button>}
            {bulk.bar}
          </section>
        </>
      )}
    </>
  );
}


/** Data mais antiga em que a Pluggy buscou dados nos bancos (o banco mais desatualizado). */
function bankDate(d: FinanceData) {
  const ds = d.items.map((i) => i.lastUpdatedAt).filter(Boolean).map((x) => new Date(x!).getTime());
  const t = ds.length ? Math.min(...ds) : new Date(d.fetchedAt).getTime();
  return new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
}
