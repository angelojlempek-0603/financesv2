"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FinanceData } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { brl0, monthLabel } from "@/lib/analytics";
import { addMonths, cleanName, keyOf } from "@/lib/forecast";
import { EMPTY_PLAN, condoOf, payoffOf, planBase, type Monthly, type Plan } from "@/lib/plan";
import {
  applyScenario, evaluate, fixes, fromPlan, incomes, isMove, movable, moveTo, openMonth, outcome, payoffsOf, regular, rentLadder, salaryOf, steadyIn, steadyOut, stress, toSettings, changes,
  type Extra, type Line as MonthLine, type Outcome, type Scenario, type Verdict,
} from "@/lib/scenario";
import { C, ChartTip, Money, Stat, axisProps, yFmt } from "./ui";

const V: Record<Verdict, { label: string; cls: string; hero: string }> = {
  cabe: { label: "Cabe", cls: "ok", hero: "Cabe, com a reserva intacta" },
  aperta: { label: "Aperta", cls: "warn", hero: "Aperta: usa parte da reserva" },
  nao: { label: "Não cabe", cls: "bad", hero: "Não cabe assim" },
};
const cur = () => keyOf(new Date());
const months = (n: number, from = 0) => Array.from({ length: n }, (_, i) => addMonths(cur(), i + from));
const money = (v: number) => (v < 0 ? `−${brl0(-v)}` : brl0(v));

// o rascunho continua aqui se você trocar de aba
let draft: Scenario | null = null;

export default function Cenarios({ data, settings, setSettings }: { data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void }) {
  const plan = settings.plan || EMPTY_PLAN;
  const reserve = plan.reserveMin ?? 1000;
  const base = useMemo(() => planBase(data, settings, plan.meetGoals ?? false), [data, settings]); // eslint-disable-line
  const debts = useMemo(() => plan.debts.map((d) => payoffOf(d, data, cur())), [plan.debts, data]);
  const start = useMemo(() => fromPlan(plan, base), [plan, base]);
  // só vale o que ainda existe no plano
  const only = (o: Record<string, number> | undefined, ids: string[]) => { const e = Object.entries(o || {}).filter(([k]) => ids.includes(k)); return e.length ? Object.fromEntries(e) : undefined; };
  const fit = (s: Scenario): Scenario => ({
    ...start, ...s, events: { ...start.events, ...Object.fromEntries(Object.entries(s.events || {}).filter(([k]) => start.events[k])) },
    monthly: only(s.monthly, (plan.monthly || []).map((x) => x.id)), got: only(s.got, incomes(plan).map((e) => e.id)),
    bills: only(s.bills, settings.bills.map((b) => b.id)), cats: only(s.cats, base.cats.map((c) => c.category)),
  });
  const [sc, setSc] = useState<Scenario>(() => (draft ? fit(draft) : start));
  const [name, setName] = useState("");
  useEffect(() => { draft = sc; }, [sc]);
  const set = (patch: Partial<Scenario>) => setSc((s) => ({ ...s, ...patch }));

  const ctx = useMemo(() => ({ base, plan, s: settings, debts, reserve }), [base, plan, settings, debts, reserve]);
  const now = useMemo(() => evaluate(base, debts, reserve, start.from), [base, debts, reserve, start]);
  const o = useMemo(() => outcome(ctx, sc), [ctx, sc]);
  const saved = settings.scenarios || [];
  const savedOut = useMemo(() => saved.map((x) => { const f = fit(x); return { f, o: outcome(ctx, f) }; }), [saved, ctx]); // eslint-disable-line
  const items = useMemo(() => regular(data, settings, plan, base.months.length), [data, settings, plan, base]);
  const salary = salaryOf(items, o.common.month);
  const [seen, setSeen] = useState<string | null>(null); // mês aberto na lista
  const [span, setSpan] = useState(12);
  const [more, setMore] = useState(false);
  const [allCats, setAllCats] = useState(false);
  const list = useMemo(() => base.months.slice(1, span + 1).map((m) => ({ month: m.month, d: openMonth(ctx, sc, o, items, m.month) })), [base, span, ctx, sc, o, items]);

  const changed = JSON.stringify({ ...sc, id: "", name: "" }) !== JSON.stringify({ ...start, id: "", name: "" });
  const owe = debts.reduce((x, d) => x + d.left, 0) > 0;
  const condo = condoOf(settings.bills);
  const v = V[o.verdict];
  const len = Math.min(o.rows.length, 25);
  const chart = o.rows.slice(0, len).map((r, i) => ({
    label: monthLabel(r.month, r.month.endsWith("-01")), tipLabel: monthLabel(r.month, true),
    plano: Math.round(now.rows[i].pot), cenario: Math.round(r.pot),
  }));
  const save = () => {
    const x = { ...sc, id: `s${Date.now()}`, name: name.trim() || `Cenário ${saved.length + 1}` };
    setSettings((s) => ({ ...s, scenarios: [...(s.scenarios || []), x] }));
    setName("");
  };
  const apply = () => {
    if (!confirm(`Trocar o plano por este cenário?\n\n${diff.map((x) => `• ${x}`).join("\n")}\n\nOs valores entram também na Previsão.`)) return;
    setSettings((s) => toSettings(data, { ...s, plan: s.plan || EMPTY_PLAN }, { ...sc, lumps: o.refit ?? sc.lumps }, base));
    draft = null;
  };
  // depois de levar para o plano, o simulador recomeça a partir dele
  useEffect(() => { if (!draft) setSc(start); }, [start]);
  const paid = o.rows.filter((r) => r.debt > 0.5);
  // o que sai num mês comum, linha por linha
  const day = useMemo(() => openMonth(ctx, sc, o, items, o.common.month), [ctx, sc, o, items]);
  const listed = (items.get(o.common.month) || []).filter((x) => x.kind === "manual" || x.kind === "fixa");
  const bills = settings.bills.filter((b) => b.repeat === "monthly" && listed.some((x) => x.label === b.name));
  const found = listed.filter((x) => !settings.bills.some((b) => b.name === x.label) && !steadyOut(plan).some((y) => y.name === x.label));
  const lineOf = (re: RegExp) => day.out.filter((x) => re.test(x.label)).reduce((x, y) => x + y.value, 0);
  const catSum = base.cats.reduce((x, c) => x + (sc.cats?.[c.category] ?? c.value), 0);
  const adjust = lineOf(/^Gastos do dia a dia$/) - catSum + sc.cut; // reembolsos que voltam e arredondamentos
  const outside = day.out.filter((x) => /^Cartão /.test(x.label));
  const here = bills.reduce((x, b) => x + (sc.bills?.[b.id] ?? b.amount), 0) + found.reduce((x, y) => x + y.value, 0) + catSum - sc.cut + adjust + outside.reduce((x, y) => x + y.value, 0) + lineOf(/^Compras parceladas novas/);
  const rest = o.common.out - here; // casa nova e gastos novos, que ficam no cartão de baixo
  const cats = allCats ? base.cats : base.cats.slice(0, 8);
  const diff = changes(plan, start, sc, base, settings);
  const add = (x: Omit<Extra, "id">) => set({ extras: [...sc.extras, { ...x, id: `x${Date.now()}${Math.random().toString(36).slice(2, 6)}` }] });
  const row = (x: Extra) => <ExtraRow key={x.id} x={x} set={(p) => set({ extras: sc.extras.map((y) => (y.id === x.id ? { ...y, ...p } : y)) })} remove={() => set({ extras: sc.extras.filter((y) => y.id !== x.id) })} />;
  const next = addMonths(cur(), 1);

  return (
    <>
      <section className="card hero">
        <span className="hero-k">{changed ? v.hero : "Seu plano de hoje. Mude algo abaixo"}</span>
        <Money v={Math.round(o.common.left)} className="hero-n" />
        <span className="hero-sub">{o.common.left < 0 ? "faltam" : "sobram"} num mês comum{sc.rent > 0 ? " na casa nova" : ""}: entram {brl0(o.common.income)} e saem {brl0(o.common.out)}{changed ? `. No plano de hoje, ${now.common.left < 0 ? "faltam" : "sobram"} ${brl0(Math.abs(now.common.left))}` : ""}</span>
        <div className="stats3">
          <Stat label="Média no ano" value={money(o.spare)} sub="com 13º, FGTS e IPVA" />
          {o.broke
            ? <Stat label="Dinheiro acaba" value={monthLabel(o.broke, true)} sub={changed && !now.broke ? "no plano, não acaba" : undefined} />
            : <Stat label="Menor guardado" value={money(o.low.pot)} sub={`em ${monthLabel(o.low.month, true)}`} />}
          {owe
            ? <Stat label="Quita em" value={o.verdict === "nao" ? "não fecha" : o.done ? monthLabel(o.done, true) : "sem data"} sub={(changed || o.refit) && now.done && now.done !== o.done ? `plano: ${monthLabel(now.done, true)}` : undefined} />
            : <Stat label="Em 12 meses" value={money(o.year)} />}
        </div>
        {o.refit && <span className="hero-sub">Para caber, o empréstimo muda para {o.refit.map((x) => `${brl0(x.amount)} em ${monthLabel(x.month, true)}`).join(", ")}.</span>}
      </section>

      <OddIncome plan={plan} setSettings={setSettings} />

      <section className="card">
        <div className="row-between"><h2>Ganho todo mês</h2>{changed && <button className="link" onClick={() => setSc(start)}>voltar ao plano</button>}</div>
        <Val label="Salário" value={Math.round(salary + sc.income)} onChange={(x) => set({ income: x - Math.round(salary) })}>
          {sc.income !== 0 && <MonthPick label="Mês em que o salário muda" value={sc.incomeFrom || next} onChange={(m) => set({ incomeFrom: m })} />}
        </Val>
        {steadyIn(plan).map((x) => <Val key={x.id} label={x.name} sub={[x.from && x.from > cur() ? `de ${monthLabel(x.from, true)}` : "", x.until ? `até ${monthLabel(x.until, true)}` : ""].filter(Boolean).join(" ") || undefined} value={sc.monthly?.[x.id] ?? x.amount} onChange={(n) => set({ monthly: { ...sc.monthly, [x.id]: Math.max(0, n) } })} />)}
        {sc.extras.filter((x) => x.kind === "entrada" && x.parts === 0 && !x.yearly).map(row)}
        <div className="sc-sum"><span>Entra por mês</span><b className="pos">{brl0(o.common.income)}</b></div>
        <div className="sc-quick"><button className="chip" onClick={() => add({ name: "", kind: "entrada", amount: 0, month: next, parts: 0 })}>＋ Outra renda todo mês</button></div>
      </section>

      <section className="card">
        <h2>Sai todo mês</h2>
        <p className="muted xsmall">Baixe um valor para ver quanto ajuda. Se virar o seu plano, cada corte vira uma meta.</p>
        <h3 className="sc-h3">Contas fixas</h3>
        {bills.map((b) => <Val key={b.id} label={cleanName(b.name)} sub={b.kind === "financiamento" ? "financiamento" : undefined} value={sc.bills?.[b.id] ?? b.amount} onChange={(n) => set({ bills: { ...sc.bills, [b.id]: Math.max(0, n) } })} />)}
        {[...found, ...outside].map((x) => <div key={x.label} className="sc-line"><span>{cleanName(x.label)}</span><span>{brl0(x.value)}</span></div>)}
        <h3 className="sc-h3">Cartões e dia a dia</h3>
        {cats.map((c) => {
          const v = sc.cats?.[c.category] ?? c.value;
          return <Val key={c.category} label={c.category} sub={`média ${brl0(c.avg)}${c.avg - v >= 1 ? `, corta ${brl0(c.avg - v)}` : ""}`} value={Math.round(v)} onChange={(n) => set({ cats: { ...sc.cats, [c.category]: Math.max(0, n) } })} />;
        })}
        {base.cats.length > 8 && <button className="link sc-more" onClick={() => setAllCats(!allCats)}>{allCats ? "mostrar menos" : `mais ${base.cats.length - 8} categorias, ${brl0(base.cats.slice(8).reduce((x, c) => x + (sc.cats?.[c.category] ?? c.value), 0))}`}</button>}
        <Val label="Compras parceladas novas" sub="valor cheio do que você parcela por mês" value={sc.inst} onChange={(inst) => set({ inst: Math.max(0, inst) })} />
        {(sc.cut !== 0 || start.cut !== 0) && <Val label="Corte ainda sem categoria" sub="diminui o total" value={sc.cut} onChange={(cut) => set({ cut })} />}
        {Math.abs(adjust) >= 1 && <div className="sc-line"><span>Reembolsos que voltam<span className="muted xsmall">e pequenos ajustes da média</span></span><span>{money(adjust)}</span></div>}
        {Math.abs(rest) >= 1 && <div className="sc-line"><span>Gastos novos<span className="muted xsmall">do cartão "Dívidas e gastos que vão entrar"</span></span><span>{money(rest)}</span></div>}
        <div className="sc-sum"><span>Sai por mês</span><b>{brl0(o.common.out)}</b></div>
        <div className="sc-sum"><span>{o.common.left < 0 ? "Faltam por mês" : "Sobram por mês"}</span><b className={o.common.left < 0 ? "neg" : "pos"}>{brl0(Math.abs(o.common.left))}</b></div>
      </section>

      <section className="card">
        <h2>Vou ganhar a mais</h2>
        {incomes(plan).map((e) => <Val key={e.id} label={e.name} sub={e.yearly ? `todo ano, em ${monthLabel(e.month)}` : `em ${monthLabel(e.month, true)}`} value={sc.got?.[e.id] ?? e.amount} onChange={(n) => set({ got: { ...sc.got, [e.id]: Math.max(0, n) } })} />)}
        {sc.extras.filter((x) => x.kind === "entrada" && (x.parts > 0 || x.yearly)).map(row)}
        <div className="sc-quick">
          <button className="chip" onClick={() => add({ name: "", kind: "entrada", amount: 0, month: next, parts: 1 })}>＋ Uma vez</button>
          <button className="chip" onClick={() => add({ name: "", kind: "entrada", amount: 0, month: next, parts: 1, yearly: true })}>＋ Todo ano</button>
        </div>
      </section>

      <section className="card">
        <h2>Dívidas e gastos que vão entrar</h2>
        {steadyOut(plan).map((x) => <Val key={x.id} label={x.name} sub={`por mês${x.from && x.from > cur() ? `, de ${monthLabel(x.from, true)}` : ""}${x.until ? ` até ${monthLabel(x.until, true)}` : ""}`} value={sc.monthly?.[x.id] ?? x.amount} onChange={(n) => set({ monthly: { ...sc.monthly, [x.id]: Math.max(0, n) } })} />)}
        {movable(plan).map((e) => {
          const x = sc.events[e.id];
          if (!x) return null;
          const put = (p: Partial<typeof x>) => (p.month && isMove(e) ? setSc((s) => moveTo(s, e.id, p.month!)) : set({ events: { ...sc.events, [e.id]: { ...x, ...p } } }));
          return <Val key={e.id} label={e.name} value={x.amount} onChange={(n) => put({ amount: Math.max(0, n) })}><MonthPick label={`Mês de ${e.name}`} value={x.month} onChange={(m) => put({ month: m })} /></Val>;
        })}
        <Val label="Aluguel novo" sub="por mês" value={sc.rent} onChange={(rent) => set({ rent: Math.max(0, rent) })}>{sc.rent + sc.other > 0 && <MonthPick label="Primeiro aluguel" value={sc.from} onChange={(from) => set({ from })} />}</Val>
        {(sc.rent > 0 || sc.other > 0) && <Val label="Condomínio novo" sub="por mês" value={sc.other} onChange={(other) => set({ other: Math.max(0, other) })} />}
        {sc.rent > 0 && condo > 0 && (
          <label className="check sc-sub">
            <input type="checkbox" checked={!sc.keepCondo} onChange={(e) => set({ keepCondo: !e.target.checked })} />
            <span>Paro de pagar o condomínio atual ({brl0(condo)})</span>
          </label>
        )}
        {sc.extras.filter((x) => x.kind === "gasto").map(row)}
        <div className="sc-quick">
          <button className="chip" onClick={() => add({ name: "", kind: "gasto", amount: 0, month: next, parts: 1 })}>＋ Uma vez</button>
          <button className="chip" onClick={() => add({ name: "", kind: "gasto", amount: 0, month: next, parts: 10 })}>＋ Parcelado</button>
          <button className="chip" onClick={() => add({ name: "", kind: "gasto", amount: 0, month: next, parts: 0 })}>＋ Todo mês</button>
        </div>
        {owe && <p className="muted xsmall note">{plan.debts.map((d) => d.name).join(", ")}: {money(debts.reduce((x, d) => x + d.left, 0))} já {plan.debts.length > 1 ? "estão" : "está"} na conta{paid.length ? `, com ${paid.map((r) => `${brl0(r.debt)} em ${monthLabel(r.month, true)}`).join(" e ")}` : ""}.</p>}
      </section>

      <section className="card">
        <h2>Mês a mês</h2>
        <p className="muted xsmall">Já com as contas fixas, os cartões e o dia a dia. Toque num mês para abrir.</p>
        <div className="chart">
          <ResponsiveContainer width="100%" height={180}>
            <ComposedChart data={chart} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" {...axisProps} fontSize={10} interval={3} />
              <YAxis {...axisProps} tickFormatter={yFmt} width={38} domain={["auto", "auto"]} />
              <ReferenceLine y={0} stroke={C.axis} />
              <Tooltip cursor={{ stroke: C.axis }} content={(p: any) => <ChartTip {...p} />} />
              {changed && <Line dataKey="plano" name="Plano de hoje" stroke={C.s1} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />}
              <Line dataKey="cenario" name="Guardado neste cenário" stroke={C.s2} strokeWidth={2.5} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="sc-m sc-mh"><span>Mês</span><span>Entra</span><span>Sai</span><span>Guardado</span></div>
        {list.map(({ month, d }) => {
          const plus = d.once.filter((x) => x.value > 0).reduce((x, y) => x + y.value, 0), minus = -d.once.filter((x) => x.value < 0).reduce((x, y) => x + y.value, 0);
          return (
            <div key={month} className={seen === month ? "sc-mo on" : "sc-mo"}>
              <button className="sc-m" aria-expanded={seen === month} onClick={() => setSeen(seen === month ? null : month)}>
                <b>{monthLabel(month, true)}</b><span>{brl0(d.totalIn + plus)}</span><span>{brl0(d.totalOut + minus)}</span><b className={d.pot < 0 ? "neg" : ""}>{money(d.pot)}</b>
              </button>
              {seen === month && (
                <div className="sc-md">
                  <Lines title="Entra" list={d.in} />
                  <Lines title="Sai" list={d.out} />
                  {d.once.length > 0 && <Lines title="Só neste mês" list={d.once} />}
                  <div className="sc-sum"><span>{d.pot < d.before ? "Falta no mês" : "Sobra no mês"}</span><b className={d.pot < d.before ? "neg" : "pos"}>{brl0(Math.abs(d.pot - d.before))}</b></div>
                </div>
              )}
            </div>
          );
        })}
        {span < 36 && <button className="link sc-more" onClick={() => setSpan(span + 12)}>ver mais 12 meses</button>}
      </section>

      <section className="card">
        <button className="row-between sc-toggle" aria-expanded={more} onClick={() => setMore(!more)}><h2>Mais análises</h2><span className="link">{more ? "fechar" : "abrir"}</span></button>
        {!more && <p className="muted xsmall">O que faria caber, comparação de aluguéis e imprevistos.</p>}
      </section>
      {more && <More {...{ ctx, sc, o, set, debts, reserve }} />}

      <section className="card">
        <h2>Guardar e comparar</h2>
        {savedOut.length > 0 && (
          <ul className="list">
            {savedOut.map(({ f, o: r }) => (
              <li key={f.id}>
                <div>
                  <b className="sc-wrap">{f.name} <span className={`badge ${V[r.verdict].cls}`}>{V[r.verdict].label}</span></b>
                  <span className="muted xsmall">Aluguel {brl0(f.rent)}{f.other ? ` + ${brl0(f.other)} de condomínio` : ""}. {r.common.left < 0 ? "Faltam" : "Sobram"} {brl0(Math.abs(r.common.left))} num mês comum. {r.broke ? `O dinheiro acaba em ${monthLabel(r.broke, true)}` : `Menor guardado ${money(r.low.pot)} em ${monthLabel(r.low.month, true)}`}.</span>
                  <span className="sc-acts"><button className="link" onClick={() => setSc(f)}>abrir</button><button className="link" onClick={() => setSettings((s) => ({ ...s, scenarios: (s.scenarios || []).filter((x) => x.id !== f.id) }))}>apagar</button></span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="form">
          <label className="field">Nome do cenário
            <input value={name} maxLength={40} placeholder="Ex.: Apartamento de 2 quartos" onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="btn" onClick={save}>Guardar cenário</button>
          {changed && diff.length > 0 && (
            <div className="sc-total">
              <b className="small">Se virar o seu plano, muda isto:</b>
              <ul className="sc-diff">{diff.map((x) => <li key={x}>{x}</li>)}</ul>
              <button className="btn" onClick={apply}>Usar este cenário como meu plano</button>
            </div>
          )}
        </div>
      </section>
    </>
  );
}

/** Renda a menos que veio de um cenário: já aconteceu de entrar sem querer. */
export function OddIncome({ plan, setSettings }: { plan: Plan; setSettings: (fn: (s: Settings) => Settings) => void }) {
  const odd = (plan.monthly || []).filter((x) => x.kind === "gasto" && x.id.startsWith("inc-"));
  const put = (fn: (l: Monthly[]) => Monthly[]) => { draft = null; setSettings((s) => (s.plan ? { ...s, plan: { ...s.plan, monthly: fn(s.plan.monthly || []) } } : s)); };
  return (
    <>
      {odd.map((x) => (
        <section key={x.id} className="card alert warn2">
          <b>"{x.name}" tira {brl0(x.amount)} por mês do seu plano</b>
          <p className="small">Isso entrou quando um cenário virou plano. Se não foi de propósito, tire: ele pesa em todas as previsões.</p>
          <div className="row-gap">
            <button className="chip on" onClick={() => put((l) => l.filter((y) => y.id !== x.id))}>Tirar do plano</button>
            <button className="chip" onClick={() => put((l) => l.map((y) => (y.id === x.id ? { ...y, id: `m${Date.now()}` } : y)))}>É isso mesmo</button>
          </div>
        </section>
      ))}
    </>
  );
}

type Ctx = Parameters<typeof fixes>[0];
/** O que faria caber, aluguéis lado a lado e imprevistos. Só calcula quando aberto. */
function More({ ctx, sc, o, set, debts, reserve }: { ctx: Ctx; sc: Scenario; o: Outcome; set: (p: Partial<Scenario>) => void; debts: Ctx["debts"]; reserve: number }) {
  const slow = useDeferredValue(sc); // a digitação não espera estas contas
  const ways = useMemo(() => fixes(ctx, slow), [ctx, slow]);
  const ladder = useMemo(() => rentLadder(ctx, slow), [ctx, slow]);
  const hard = useMemo(() => stress(applyScenario(ctx.base, ctx.plan, ctx.s, slow), ctx.plan, slow, payoffsOf(slow, debts), reserve), [ctx, slow, debts, reserve]);
  const owe = debts.reduce((x, d) => x + d.left, 0) > 0;
  return (
    <>
      {o.verdict !== "cabe" && (
        <section className="card">
          <h2>{ways.length ? "Para caber, escolha um caminho" : "Nenhum ajuste sozinho resolve"}</h2>
          {!ways.length && <p className="muted small">Combine: mais renda, mais economia por mês, mudança mais tarde ou aluguel menor.</p>}
          <ul className="list">
            {ways.map((w) => <li key={w.title}><div><b className="sc-wrap">{w.title}</b><span className="muted xsmall">{w.text}</span></div><button className="chip" onClick={() => set(w.patch)}>Testar</button></li>)}
          </ul>
        </section>
      )}
      <section className="card">
        <h2>Comparar aluguéis</h2>
        <p className="muted xsmall">{sc.other > 0 ? `Já somando ${brl0(sc.other)} de condomínio novo` : "Sem condomínio: leia cada valor como aluguel + condomínio"}, a partir de {monthLabel(sc.from, true)}.</p>
        <ul className="list">
          {ladder.map((r) => (
            <li key={r.rent}>
              <div>
                <b>{brl0(r.rent)}{sc.other > 0 ? ` + ${brl0(sc.other)}` : ""} <span className={`badge ${V[r.o.verdict].cls}`}>{V[r.o.verdict].label}</span></b>
                <span className="muted xsmall">
                  {r.o.common.left >= 0 ? `Sobram ${brl0(r.o.common.left)}` : `Faltam ${brl0(-r.o.common.left)}`} num mês comum{r.o.verdict === "cabe" ? (owe && r.o.refit && r.o.done ? `. Empréstimo quitado em ${monthLabel(r.o.done, true)}` : "") : `${r.o.broke ? `. O dinheiro acaba em ${monthLabel(r.o.broke, true)}` : ""}${r.cut ? `. Para caber: mais ${brl0(r.cut)} de economia ou de renda por mês` : ""}`}.
                </span>
              </div>
              {r.rent === sc.rent ? <span className="badge">em teste</span> : <button className="chip" onClick={() => set({ rent: r.rent })}>Testar</button>}
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>E se der errado?</h2>
        <p className="muted xsmall">Um problema de cada vez, em cima deste cenário.</p>
        <ul className="list">{hard.tests.map((t) => <StressRow key={t.name} name={t.name} o={t.o} />)}</ul>
      </section>
    </>
  );
}

const MonthPick = ({ label, value, onChange }: { label: string; value: string; onChange: (m: string) => void }) => (
  <select className="sc-month" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{months(30, 1).map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select>
);

/** Rótulo e caixa de valor, com um mês ao lado quando precisa. */
function Val({ label, sub, value, onChange, children }: { label: string; sub?: string; value: number; onChange: (v: number) => void; children?: React.ReactNode }) {
  return (
    <div className="vl">
      <span className="vl-l">{label}{sub && <span className="muted xsmall">{sub}</span>}</span>
      <span className="sl-v">{children}<input type="number" inputMode="decimal" min={0} aria-label={label} value={value || ""} placeholder="0" onFocus={(e) => e.target.select()} onChange={(e) => onChange(Number(e.target.value))} /></span>
    </div>
  );
}

function Lines({ title, total, list }: { title: string; total?: number; list: MonthLine[] }) {
  return (
    <div className="sc-lines">
      <div className="row-between"><b>{title}</b>{total !== undefined && <b>{money(total)}</b>}</div>
      {list.map((x, i) => (
        <div key={i} className="sc-line"><span>{x.label}{x.sub && <span className="muted xsmall">{x.sub}</span>}</span><span>{money(x.value)}</span></div>
      ))}
    </div>
  );
}

function ExtraRow({ x, set, remove }: { x: Extra; set: (p: Partial<Extra>) => void; remove: () => void }) {
  const income = x.kind === "entrada";
  const when = x.yearly ? "ano" : x.parts === 0 ? "mes" : String(x.parts);
  const pick = (v: string) => set(v === "ano" ? { yearly: true, parts: 1, until: undefined } : v === "mes" ? { yearly: undefined, parts: 0 } : { yearly: undefined, parts: Number(v), until: undefined });
  return (
    <div className="sc-extra">
      <div className="row-between">
        <input className="inp" aria-label="Nome" value={x.name} placeholder={income ? "De onde vem?" : "O que é?"} autoFocus={!x.name && !x.amount} maxLength={40} onChange={(e) => set({ name: e.target.value })} />
        <button className="link" onClick={remove} aria-label={`Remover ${x.name}`}>remover</button>
      </div>
      <div className="sc-extra-g">
        <label className="field">{x.parts > 1 ? "Total" : "Valor"}
          <input type="number" inputMode="decimal" min={0} value={x.amount || ""} placeholder="0" onChange={(e) => set({ amount: Math.max(0, Number(e.target.value)) })} />
        </label>
        <label className="field">{when === "1" || when === "ano" ? "Em" : "A partir de"}
          <select value={x.month} onChange={(e) => set({ month: e.target.value, until: x.until && x.until < e.target.value ? undefined : x.until })}>{months(30, 1).map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select>
        </label>
        <label className="field">Quando
          <select value={when} onChange={(e) => pick(e.target.value)}>
            <option value="1">uma vez</option><option value="mes">todo mês</option><option value="ano">todo ano</option>
            {(income && x.parts <= 1 ? [] : [2, 3, 4, 5, 6, 8, 10, 12, 18, 24]).map((n) => <option key={n} value={String(n)}>{n}x</option>)}
          </select>
        </label>
      </div>
      {when === "mes" && (
        <label className="field">Até
          <select value={x.until || ""} onChange={(e) => set({ until: e.target.value || undefined })}><option value="">sem data para acabar</option>{months(36, 1).filter((m) => m >= x.month).map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select>
        </label>
      )}
      {x.parts > 1 && <span className="muted xsmall">{x.parts}x de {brl0(x.amount / x.parts)}</span>}
    </div>
  );
}

function StressRow({ name, o }: { name: string; o: Outcome }) {
  const first = o.rows.find((r) => r.pot < 0);
  return (
    <li>
      <div>
        <b className="sc-wrap">{name}</b>
        <span className="muted xsmall">{first ? `O dinheiro acaba em ${monthLabel(first.month, true)}` : `Chega a ${brl0(o.low.pot)} em ${monthLabel(o.low.month, true)}${o.refit && o.done ? `, com o empréstimo quitado em ${monthLabel(o.done, true)}` : ""}`}</span>
      </div>
      <span className={`badge ${V[o.verdict].cls}`}>{o.verdict === "cabe" ? "Aguenta" : o.verdict === "aperta" ? "Usa a reserva" : "Não aguenta"}</span>
    </li>
  );
}
