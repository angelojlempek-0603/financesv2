"use client";

import { splitMonths, type Part, type Split } from "@/lib/split";
import { OddIncome } from "./Cenarios";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FinanceData } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { cashForecast, cleanName, outdatedBills, type CardBill } from "@/lib/forecast";
import { brl, catPt, monthLabel } from "@/lib/analytics";
import { EMPTY_PLAN, planForecast, type Plan } from "@/lib/plan";
import { CarCard, EventsCard, HomeCard, MonthlyCard, ReceivableCard, VacationCard } from "./Extras";
import { C, ChartTip, Money, Stat, axisProps, yFmt } from "./ui";

const fmtD = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });

export default function Previsao({ data, settings, setSettings, openConfig, goCenarios }: {
  data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void; openConfig: () => void; goCenarios: () => void;
}) {
  const hasPlan = Boolean(settings.plan && (settings.plan.debts.length || settings.plan.events.length || settings.plan.monthly?.length));
  const view = settings.forecastView === "plano" && !hasPlan ? "ritmo" : settings.forecastView || (hasPlan ? "plano" : settings.forecastMode === "completa" ? "ritmo" : "marcados");
  const f = useMemo(
    () => (view === "plano" ? planForecast(data, settings, settings.forecastMonths || 6) : cashForecast(data, { ...settings, forecastMode: view === "ritmo" ? "completa" : "compromissos" })),
    [data, settings, view],
  );
  const rows = f.rows.map((r) => ({ ...r, label: monthLabel(r.month), tipLabel: monthLabel(r.month, true) }));
  const split = useMemo(() => splitMonths(data, settings, f.rows, f.cards, view === "plano"), [data, settings, f, view]);
  const goalNames = [...new Set(split.flatMap((x) => x.parts.metas.map((g) => g.label)))];
  const last = rows[rows.length - 1];
  const negMonth = rows.find((r) => r.saldoFinal < 0);
  const deficit = rows.slice(1).filter((r) => r.resultado < 0);
  const ignored = new Set(settings.ignoredRecurring);
  const toggleRec = (key: string) =>
    setSettings((s) => ({
      ...s,
      ignoredRecurring: s.ignoredRecurring.includes(key) ? s.ignoredRecurring.filter((k) => k !== key) : [...s.ignoredRecurring, key],
    }));

  const plan = settings.plan || EMPTY_PLAN;
  const setPlan = (fn: (p: Plan) => Plan) => setSettings((s) => ({ ...s, plan: fn(s.plan || EMPTY_PLAN) }));
  const withSavings = view === "plano" || settings.countSavings !== false;
  const stale = useMemo(() => outdatedBills(data, settings), [data, settings]);
  const pick = (v: NonNullable<Settings["forecastView"]>) => setSettings((s) => ({ ...s, forecastView: v }));
  const linked = new Set(settings.bills.map((b) => b.matchKey).filter(Boolean));
  const manualNames = new Set(settings.bills.map((b) => b.name.toLowerCase()));
  const addAsBill = (r: { key: string; name: string; amount: number; day: number; category: string }) =>
    setSettings((s) => ({
      ...s,
      bills: [...s.bills, {
        id: String(Date.now()), name: cleanName(r.name), amount: Math.round(r.amount * 100) / 100, repeat: "monthly", dueDay: r.day,
        matchKey: r.key.slice(1), kind: /loan|financ|empr[eé]stimo/i.test(r.category) ? "financiamento" : undefined,
      }],
    }));
  return (
    <>
      <div className="seg many" role="group" aria-label="O que a previsão considera">
        {hasPlan && <button className={view === "plano" ? "on" : ""} onClick={() => pick("plano")}>Com o plano</button>}
        <button className={view === "ritmo" ? "on" : ""} onClick={() => pick("ritmo")}>No ritmo atual</button>
        <button className={view === "marcados" ? "on" : ""} onClick={() => pick("marcados")}>Só o marcado</button>
      </div>
      <p className="muted xsmall mode-note">
        {view === "plano"
          ? "Os mesmos números do Plano: seu gasto médio, menos a economia que você se propôs, com viagem, mudança e empréstimo."
          : view === "ritmo"
            ? "Como fica se você continuar gastando como nos últimos 3 meses, sem a economia do plano."
            : "Só faturas e parcelas já lançadas e contas cadastradas. Não inclui o gasto do dia a dia, então serve para conferir o próximo mês, não para prever saldo."}
      </p>
      <OddIncome plan={plan} setSettings={setSettings} />
      {negMonth ? (
        <div className="card alert bad">
          <b>⚠ Saldo pode ficar negativo em {monthLabel(negMonth.month, true)}</b>
          <p className="small">Previsão de {brl(negMonth.saldoFinal)} no fim do mês. Veja abaixo o que pesa mais.</p>
        </div>
      ) : deficit.length > 0 ? (
        <div className="card alert warn2">
          <b>Atenção: {deficit.length} {deficit.length === 1 ? "mês fecha" : "meses fecham"} com mais saídas que entradas</b>
          <p className="small">{deficit.map((r) => `${monthLabel(r.month)} (${brl(r.resultado, true)})`).join(" · ")}</p>
        </div>
      ) : (
        <div className="card alert good">
          <b>✓ Todos os meses previstos fecham no azul</b>
        </div>
      )}

      <section className="card hero">
        <span className="hero-k">{withSavings && f.savings > 0 ? "Contas + guardado" : "Saldo previsto nas contas"}, fim de {monthLabel(last.month, true)}{view === "marcados" ? ", antes do gasto do dia a dia" : ""}</span>
        <Money v={last.saldoFinal} className={`hero-n ${last.saldoFinal < 0 ? "neg" : ""}`} />
        <div className="stats3">
          <Stat label="Hoje" value={brl(f.startBalance + (withSavings ? f.savings : 0), true)} />
          <Stat label="Entra / mês" value={brl(rows.slice(1).reduce((s, r) => s + r.entradas, 0) / Math.max(1, rows.length - 1), true)} />
          <Stat label="Sai / mês" value={brl(rows.slice(1).reduce((s, r) => s + r.saidas, 0) / Math.max(1, rows.length - 1), true)} />
        </div>
      </section>

      {f.savings > 0 && view !== "plano" && (
        <label className="card check pl-check">
          <input type="checkbox" checked={withSavings} onChange={(e) => setSettings((s) => ({ ...s, countSavings: e.target.checked }))} />
          <span>Somar o que está guardado ({brl(f.savings)})</span>
        </label>
      )}

      {stale.length > 0 && (
        <section className="card alert warn2">
          <b>{stale.length === 1 ? "Uma conta fixa mudou" : `${stale.length} contas fixas mudaram`} de valor</b>
          <ul className="list pl-stale">
            {stale.map((x) => <li key={x.bill.id}><div><b>{cleanName(x.bill.name)}</b></div><span>{brl(x.bill.amount)} → <b>{brl(x.last)}</b></span></li>)}
          </ul>
          <button className="chip on" onClick={() => setSettings((s) => ({ ...s, bills: s.bills.map((b) => { const n = stale.find((x) => x.bill.id === b.id); return n ? { ...b, amount: n.last } : b; }) }))}>Usar o último valor pago</button>
        </section>
      )}

      <MonthlyCard data={data} settings={settings} setSettings={setSettings} plan={plan} setPlan={setPlan} />
      <ReceivableCard data={data} settings={settings} setSettings={setSettings} />
      <CarCard data={data} plan={plan} setPlan={setPlan} />
      <HomeCard data={data} settings={settings} plan={plan} setPlan={setPlan} onSimulate={goCenarios} />
      <VacationCard data={data} settings={settings} plan={plan} setPlan={setPlan} />
      <EventsCard data={data} settings={settings} plan={plan} setPlan={setPlan} />

      <section className="card">
        <h2>Entradas e saídas previstas</h2>
        <p className="muted xsmall">O mês atual ({rows[0].label}) conta só o que ainda falta acontecer.</p>
        <div className="chart">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={rows} barGap={2} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" {...axisProps} />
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
        <h2>Saldo previsto no fim de cada mês</h2>
        <div className="chart">
          <ResponsiveContainer width="100%" height={170}>
            <LineChart data={rows}>
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} tickFormatter={yFmt} width={34} domain={["auto", "auto"]} />
              <ReferenceLine y={0} stroke={C.axis} strokeDasharray="3 3" />
              <Tooltip content={<ChartTip />} cursor={{ stroke: C.axis }} />
              <Line animationDuration={500} dataKey="saldoFinal" name="Saldo" stroke={C.s1} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5, stroke: C.ring, strokeWidth: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="card">
        <h2>Para onde vão as saídas previstas</h2>
        <p className="muted xsmall">{view === "marcados" ? "Aqui entra só o que já está lançado ou cadastrado, sem estimar o dia a dia. Por isso Metas fica zerada."
          : goalNames.length
          ? `Metas é o dia a dia em ${goalNames.join(", ")}${view === "plano" ? ", já no limite que você definiu" : ", pela sua média"}. Esse gasto também cai no cartão, então não entra de novo em Cartões.`
          : "Cadastre limites em Metas para separar o dia a dia do resto do cartão."}</p>
        <div className="chart">
          <ResponsiveContainer width="100%" height={210}>
            <BarChart data={split} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} tickFormatter={yFmt} width={34} />
              <Tooltip content={<ChartTip />} cursor={{ fill: C.cursor, stroke: "none" }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              <Bar animationDuration={500} stackId="s" dataKey="fixo" name="Custo fixo" fill={C.s2} stroke={C.ring} strokeWidth={2} />
              <Bar animationDuration={500} stackId="s" dataKey="metas" name="Metas" fill={C.s3} stroke={C.ring} strokeWidth={2} />
              <Bar animationDuration={500} stackId="s" dataKey="cartoes" name="Cartões" fill={C.s1} stroke={C.ring} strokeWidth={2} />
              <Bar animationDuration={500} stackId="s" dataKey="extras" name="Só no mês" fill={C.s4} stroke={C.ring} strokeWidth={2} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="ftable six xsmall">
          <b className="ft-m">R$</b><b>Fixo</b><b>Metas</b><b>Cartões</b><b>Só no mês</b><b>Entra</b>
          {split.map((r) => <FRow key={r.month} r={r} />)}
        </div>
        <p className="muted xsmall note">Cartões: parcelas, Porto e outros cartões de fora, e compras sem meta, menos o que te devolvem. Só no mês: viagem, IPVA e outros gastos do plano.</p>
      </section>

      <section className="card">
        <h2>Mês a mês</h2>
        <p className="muted xsmall">Toque num mês para ver cada item.</p>
        {rows.map((r, idx) => {
          const p = split[idx].parts;
          const paid = r.detail.filter((d) => d.kind === "paga");
          const blocks: { title: string; items: Part[]; sign: "+" | "−" | "✓" }[] = [
            { title: "Entradas", items: p.entra, sign: "+" },
            { title: "Custo fixo", items: p.fixo, sign: "−" },
            { title: "Metas", items: p.metas, sign: "−" },
            { title: "Cartões", items: p.cartoes, sign: "−" },
            { title: "Só neste mês", items: p.extras, sign: "−" },
            { title: "Já pagas este mês (não entram na conta)", items: paid, sign: "✓" },
          ];
          return (
            <details key={r.month} className="fmonth">
              <summary>
                <span className="fm-name"><span className="cap">{monthLabel(r.month, true)}</span>{idx === 0 && <span className="muted xsmall"> (restante do mês)</span>}</span>
                <span className={`fm-res ${r.resultado >= 0 ? "pos" : "neg"}`}>{r.resultado >= 0 ? "+" : ""}{brl(r.resultado, true)}</span>
                <span className="muted xsmall fm-bal">saldo {brl(r.saldoFinal, true)}</span>
              </summary>
              {blocks.map((bl) => {
                if (!bl.items.length) return null;
                const items = [...bl.items].sort((a, b) => b.value - a.value);
                const tot = items.reduce((x, d) => x + d.value, 0);
                return (
                  <div key={bl.title} className={`fblock ${bl.sign === "✓" ? "fb-paid" : ""}`}>
                    <div className="row-between fb-h"><b>{bl.title}</b><b className={bl.sign === "+" ? "pos" : ""}>{bl.sign === "✓" ? "" : bl.sign}{brl(tot)}</b></div>
                    <ul className="list">
                      {items.map((d, i) => (
                        <li key={i}>
                          <div><span>{d.label}</span>{d.sub && <span className="muted xsmall">{d.sub}</span>}</div>
                          <span>{brl(d.value)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </details>
          );
        })}
      </section>

      <section className="card">
        <h2>Próximas faturas</h2>
        <p className="muted xsmall">
          "Já na fatura" é o que o banco já mostra (compras lançadas + parcelas). Se o app do banco mostrar outro valor, toque em editar e informe o certo.
        </p>
        {f.cards.map((c) => (
          <div key={c.account.id} className="fcard">
            <div className="row-between">
              <b>{c.account.name}</b>
              <span className="muted xsmall">compras até dia {c.cycle.closeDay} · vence dia {c.cycle.dueDay}{c.cycle.source === "histórico" ? " (pelo histórico)" : ""}</span>
            </div>
            <ul className="list">
              {c.bills.slice(0, settings.forecastMonths).map((b) => (
                <BillRow key={b.dueKey} accountId={c.account.id} b={b} setSettings={setSettings} />
              ))}
            </ul>
          </div>
        ))}
        <button className="btn full" onClick={openConfig}>Ajustar fechamento, vencimento e média do cartão</button>
      </section>

      <section className="card">
        <h2>Contas recorrentes detectadas</h2>
        <p className="muted xsmall">Encontradas em pelo menos 3 dos últimos 4 meses, com valor parecido. Toque em "cadastrar como fixa" para levar para as suas contas fixas (você ajusta valor e dia em ⚙). Desmarque o que não deve entrar na previsão completa.</p>
        <ul className="list">
          {f.recurring.map((r) => (
            <li key={r.key}>
              <label className="check grow">
                <input type="checkbox" checked={!ignored.has(r.key)} onChange={() => toggleRec(r.key)} />
                <div>
                  <b>{r.name}</b>
                  <span className="muted xsmall">{r.income ? "Entrada" : catPt(r.category)} · dia ~{r.day} · {r.source === "card" ? "no cartão" : "na conta"} · {r.months}/4 meses{r.paidThisMonth ? " · já caiu este mês" : ""}</span>
                </div>
              </label>
              <div className="right">
                <b className={r.income ? "pos" : ""}>{r.income ? "+" : ""}{brl(r.amount)}</b>
                {!r.income && r.source === "bank" && (linked.has(r.key.slice(1)) || manualNames.has(cleanName(r.name).toLowerCase())
                  ? <span className="muted xsmall">cadastrada</span>
                  : <button className="link" onClick={() => addAsBill(r)}>＋ cadastrar como fixa</button>)}
              </div>
            </li>
          ))}
          {f.recurring.length === 0 && <li className="muted small">Nenhuma recorrência encontrada ainda.</li>}
        </ul>
        <button className="btn full" onClick={openConfig}>Cadastrar contas a pagar / renda esperada</button>
      </section>

      <p className="muted xsmall note">
        Como a previsão é feita: saldo atual das contas + renda recorrente − faturas (o que já foi lançado + parcelas futuras + média dos seus gastos no cartão
        nas últimas 3 faturas) − contas fixas − contas cadastradas − média de outros gastos da conta ({brl(f.varAvg)}/mês). É uma estimativa, não uma certeza.
      </p>
    </>
  );
}

const k = (v: number) =>
  Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : Math.round(v).toLocaleString("pt-BR");

function FRow({ r }: { r: Split }) {
  return (
    <>
      <span className="ft-m">{r.label}</span>
      <span>{k(r.fixo)}</span><span>{k(r.metas)}</span><span>{k(r.cartoes)}</span><span>{k(r.extras)}</span>
      <span className="pos">{k(r.entra)}</span>
    </>
  );
}

function BillRow({ accountId, b, setSettings }: { accountId: string; b: CardBill; setSettings: (fn: (s: Settings) => Settings) => void }) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(String(Math.round(b.total * 100) / 100));
  const key = `${accountId}|${b.dueKey}`;
  const save = (v?: number) => {
    setSettings((s) => {
      const o = { ...(s.billOverride || {}) };
      if (v === undefined || isNaN(v)) delete o[key];
      else o[key] = v;
      return { ...s, billOverride: o };
    });
    setEdit(false);
  };
  return (
    <li className="bill-li">
      <div>
        <b>Vence {fmtD(b.dueDate)} <span className={`badge ${b.status === "fechada" ? "ok" : b.status === "futura" ? "muted" : ""}`}>{b.known < 0 ? "crédito" : b.paid > 0 && b.known === 0 ? "paga" : b.status}</span></b>
        <span className="muted xsmall">
          {b.overridden ? "valor informado por você" : (
            <>{b.known < 0 ? "crédito de" : b.paid > 0 && b.known === 0 ? "paga" : "a pagar"} {brl(b.paid > 0 && b.known === 0 ? b.net : Math.abs(b.known), true)}{b.credit > 0 && ` · já com crédito de ${brl(b.credit, true)}`}{b.installments > 0 && ` (parcelas ${brl(b.installments, true)})`}{b.paidEarly > 0 && ` · já pago antecipado ${brl(b.paidEarly, true)}`}{b.estimated > 0 && ` + estimativa de novas compras até ${b.closeDate.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}: ${brl(b.estimated, true)}`}</>
          )}
        </span>
        {edit && (
          <span className="bill-edit">
            <input type="number" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} autoFocus />
            <button className="chip on" onClick={() => save(Number(val))}>salvar</button>
            {b.overridden && <button className="chip" onClick={() => save(undefined)}>usar calculado</button>}
          </span>
        )}
      </div>
      <div className="right">
        <b>{brl(b.total)}</b>
        {!edit && <button className="link" onClick={() => setEdit(true)}>editar</button>}
      </div>
    </li>
  );
}
