"use client";

import { useEffect, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FinanceData } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { brl0, monthLabel } from "@/lib/analytics";
import { addMonths, keyOf } from "@/lib/forecast";
import { EMPTY_PLAN, condoOf, payoffOf, planBase } from "@/lib/plan";
import {
  applyScenario, evaluate, fixes, fromPlan, isMove, monthlySwing, movable, moveTo, payoffsOf, quicks, rentLadder, stress, toPlan,
  type Extra, type Outcome, type Scenario, type Verdict,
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
  const swing = useMemo(() => monthlySwing(data, settings), [data, settings]);
  // só vale o que ainda existe no plano
  const fit = (s: Scenario): Scenario => ({ ...start, ...s, events: { ...start.events, ...Object.fromEntries(Object.entries(s.events || {}).filter(([k]) => start.events[k])) } });
  const [sc, setSc] = useState<Scenario>(() => (draft ? fit(draft) : start));
  const [name, setName] = useState("");
  const [margin, setMargin] = useState(true);
  useEffect(() => { draft = sc; }, [sc]);
  const set = (patch: Partial<Scenario>) => setSc((s) => ({ ...s, ...patch }));

  const pay = useMemo(() => payoffsOf(sc, debts), [sc, debts]);
  const now = useMemo(() => evaluate(base, debts, reserve, start.from), [base, debts, reserve, start]);
  const sim = useMemo(() => applyScenario(base, plan, settings, sc), [base, plan, settings, sc]);
  const o = useMemo(() => evaluate(sim, pay, reserve, sc.from), [sim, pay, reserve, sc.from]);
  const ways = useMemo(() => fixes(base, plan, settings, sc, pay, reserve), [base, plan, settings, sc, pay, reserve]);
  const ladder = useMemo(() => rentLadder(base, plan, settings, sc, pay, reserve), [base, plan, settings, sc, pay, reserve]);
  const hard = useMemo(() => stress(sim, plan, sc, pay, reserve), [sim, plan, sc, pay, reserve]);
  const saved = settings.scenarios || [];
  const savedOut = useMemo(
    () => saved.map((x) => { const f = fit(x); return { f, o: evaluate(applyScenario(base, plan, settings, f), payoffsOf(f, debts), reserve, f.from) }; }),
    [saved, base, plan, settings, debts, reserve], // eslint-disable-line
  );

  const changed = JSON.stringify({ ...sc, id: "", name: "" }) !== JSON.stringify({ ...start, id: "", name: "" });
  const owe = debts.reduce((x, d) => x + d.left, 0) > 0;
  const condo = condoOf(settings.bills);
  const v = V[o.verdict];
  const len = Math.min(o.rows.length, Math.max(18, o.rows.findIndex((r) => r.month === sc.from) + 13));
  const chart = o.rows.slice(0, len).map((r, i) => ({
    label: monthLabel(r.month, r.month.endsWith("-01")), tipLabel: monthLabel(r.month, true),
    plano: Math.round(now.rows[i].pot), cenario: Math.round(r.pot),
    faixa: swing && margin ? [Math.round(r.pot - swing.sd * Math.sqrt(i)), Math.round(r.pot + swing.sd * Math.sqrt(i))] : null,
  }));
  const lowIdx = o.rows.findIndex((r) => r.month === o.low.month);
  const save = () => {
    const x = { ...sc, id: `s${Date.now()}`, name: name.trim() || `Cenário ${saved.length + 1}` };
    setSettings((s) => ({ ...s, scenarios: [...(s.scenarios || []), x] }));
    setName("");
  };
  const apply = () => {
    if (!confirm("Trocar o plano por este cenário? Os valores entram também na Previsão.")) return;
    setSettings((s) => ({ ...s, plan: toPlan(s.plan || EMPTY_PLAN, sc) }));
    draft = null;
  };
  // depois de levar para o plano, o simulador recomeça a partir dele
  useEffect(() => { if (!draft) setSc(start); }, [start]);
  const status = <div className="sc-now"><span className={`badge ${v.cls}`}>{v.label}</span><span className="small">menor valor <b className={o.low.pot < 0 ? "neg" : ""}>{money(o.low.pot)}</b> em {monthLabel(o.low.month, true)}</span></div>;

  return (
    <>
      <section className="card hero">
        <span className="hero-k">{changed ? v.hero : "Seu plano de hoje. Mude algo abaixo"}</span>
        <Money v={Math.round(o.low.pot)} className="hero-n" />
        <span className="hero-sub">é o menor valor em contas + guardado, em {monthLabel(o.low.month, true)}{changed ? `. No plano de hoje, ${money(now.low.pot)}` : ""}</span>
        <div className="stats3">
          {owe
            ? <Stat label="Quita em" value={o.verdict === "nao" ? "não fecha" : o.done ? monthLabel(o.done, true) : "sem data"} sub={changed && now.done ? `plano: ${monthLabel(now.done, true)}` : undefined} />
            : <Stat label="Hoje" value={brl0(base.start)} />}
          <Stat label="Em 12 meses" value={money(o.year)} sub={changed ? `plano: ${money(now.year)}` : undefined} />
          <Stat label="Sobra/mês" value={money(o.spare)} sub={`1º ano após ${monthLabel(addMonths(sc.from, -1), true)}`} />
        </div>
      </section>

      <section className="card">
        <div className="row-between"><h2>E se…</h2>{changed && <button className="link" onClick={() => setSc(start)}>voltar ao plano</button>}</div>
        {status}
        <Slide label="Aluguel por mês" value={sc.rent} max={4000} step={50} onChange={(rent) => set({ rent })} />
        <Slide label="Condomínio novo por mês" value={sc.other} max={2000} step={50} onChange={(other) => set({ other })} />
        {sc.rent > 0 && (
          <p className="small sc-total">
            Moradia nova: <b>{brl0(sc.rent + sc.other)} por mês</b>{condo > 0 && !sc.keepCondo ? `, contra ${brl0(condo)} de condomínio hoje` : ""}.{!sc.other ? " Falta somar o condomínio novo." : ""}
          </p>
        )}
        <label className="field sc-sub">Primeiro pagamento na casa nova
          <select value={sc.from} onChange={(e) => set({ from: e.target.value })}>{months(30, 1).map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select>
        </label>
        {condo > 0 && (
          <label className="check sc-sub">
            <input type="checkbox" checked={!sc.keepCondo} onChange={(e) => set({ keepCondo: !e.target.checked })} />
            <span>Paro de pagar o condomínio atual ({brl0(condo)})</span>
          </label>
        )}
        {movable(plan).map((e) => {
          const x = sc.events[e.id];
          if (!x) return null;
          const put = (p: Partial<typeof x>) => (p.month && isMove(e) ? setSc((s) => moveTo(s, e.id, p.month!)) : set({ events: { ...sc.events, [e.id]: { ...x, ...p } } }));
          return (
            <Slide key={e.id} label={e.name} value={x.amount} max={Math.max(6000, Math.ceil((e.amount * 2.5) / 1000) * 1000)} step={250} onChange={(amount) => put({ amount })}>
              <select className="sc-month" aria-label={`Mês de ${e.name}`} value={x.month} onChange={(ev) => put({ month: ev.target.value })}>
                {months(30, 1).map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}
              </select>
            </Slide>
          );
        })}
        <Slide label="Economia por mês, além das metas" value={sc.cut} max={2000} step={50} onChange={(cut) => set({ cut })} />
        <Slide label="Compras parceladas novas por mês" value={sc.inst} max={2500} step={50} onChange={(inst) => set({ inst })} />
        <Slide label="Renda a mais ou a menos por mês" value={sc.income} min={-3000} max={3000} step={100} onChange={(income) => set({ income })} />
      </section>

      <section className="card">
        <h2>Gastos e entradas extras</h2>
        <p className="muted xsmall">Esperados ou não. Toque para adicionar e depois ajuste valor, mês e parcelas.</p>
        <div className="sc-quick">
          {quicks(plan, settings, sc).map((q) => (
            <button key={q.label} className="chip" onClick={() => set({ extras: [...sc.extras, { ...q.extra, id: `x${Date.now()}` }] })}>＋ {q.label}</button>
          ))}
        </div>
        {sc.extras.map((x) => <ExtraRow key={x.id} x={x} set={(p) => set({ extras: sc.extras.map((y) => (y.id === x.id ? { ...y, ...p } : y)) })} remove={() => set({ extras: sc.extras.filter((y) => y.id !== x.id) })} />)}
      </section>

      {ways.length === 0 && o.verdict !== "cabe" && (
        <section className="card">
          <h2>Nenhum ajuste sozinho resolve</h2>
          <p className="muted small">Combine: aumente a economia por mês, adie a mudança e teste um aluguel menor. O aviso do topo muda na hora.</p>
        </section>
      )}
      {ways.length > 0 && (
        <section className="card">
          <h2>Para caber, escolha um caminho</h2>
          <ul className="list">
            {ways.map((w) => (
              <li key={w.title}><div><b className="sc-wrap">{w.title}</b><span className="muted xsmall">{w.text}</span></div><button className="chip" onClick={() => set(w.patch)}>Testar</button></li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2>Contas + guardado no fim de cada mês</h2>
        <div className="legend sc-legend">
          <span><i className="lg" style={{ background: C.s2 }} />Este cenário</span>
          <span><i className="lg" style={{ background: C.s1 }} />Plano de hoje</span>
        </div>
        <div className="chart">
          <ResponsiveContainer width="100%" height={220}>
            <ComposedChart data={chart} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" {...axisProps} fontSize={10} interval={2} />
              <YAxis {...axisProps} tickFormatter={yFmt} width={38} domain={["auto", "auto"]} />
              <ReferenceLine y={0} stroke={C.axis} />
              <Tooltip cursor={{ stroke: C.axis }} content={(p: any) => <ChartTip {...p} payload={p.payload?.filter((y: any) => !Array.isArray(y.value))} />} />
              {swing && margin && <Area dataKey="faixa" name="Margem" stroke="none" fill={C.s2} fillOpacity={0.14} isAnimationActive={false} />}
              <Line dataKey="plano" name="Plano de hoje" stroke={C.s1} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
              <Line dataKey="cenario" name="Este cenário" stroke={C.s2} strokeWidth={2.5} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        {swing && (
          <>
            <label className="check"><input type="checkbox" checked={margin} onChange={(e) => setMargin(e.target.checked)} /><span>Mostrar a margem de erro</span></label>
            <p className="muted xsmall note">
              Seus gastos livres variaram cerca de {brl0(swing.sd)} para mais ou para menos por mês nos últimos {swing.n} meses. Em {monthLabel(o.low.month, true)} isso dá uma margem de uns {brl0(swing.sd * Math.sqrt(lowIdx))} se nada for corrigido no caminho.
              Cada fechamento de mês encurta essa distância.
            </p>
          </>
        )}
      </section>

      <section className="card">
        <h2>Comparar aluguéis</h2>
        <p className="muted xsmall">{sc.other > 0 ? `Já somando ${brl0(sc.other)} de condomínio novo` : "Sem condomínio: leia cada valor como aluguel + condomínio"}, a partir de {monthLabel(sc.from, true)}.</p>
        <ul className="list">
          {ladder.map((r) => (
            <li key={r.rent}>
              <div>
                <b>{brl0(r.rent)}{sc.other > 0 ? ` + ${brl0(sc.other)}` : ""} <span className={`badge ${V[r.o.verdict].cls}`}>{V[r.o.verdict].label}</span></b>
                <span className="muted xsmall">
                  {r.o.spare >= 0 ? `Sobram ${brl0(r.o.spare)} por mês no 1º ano` : `Faltam ${brl0(-r.o.spare)} por mês no 1º ano`}
                  {r.cut ? `. Para caber: mais ${brl0(r.cut)} de economia por mês${owe ? r.done ? `, ou quitar em ${monthLabel(r.done, true)}` : ". Só adiando o empréstimo não resolve" : ""}` : r.cut === null ? ". O aperto vem antes de dar tempo de economizar" : ""}.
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
        <p className="small sc-shock">{hard.shock > 0 ? <>Aguenta um imprevisto de até <b>{brl0(hard.shock)}</b> sem zerar o guardado.</> : <>Já fica sem dinheiro antes de qualquer imprevisto.</>}</p>
        <ul className="list">
          {hard.tests.map((t) => <StressRow key={t.name} name={t.name} o={t.o} />)}
        </ul>
      </section>

      <section className="card">
        <h2>Guardar e comparar</h2>
        {savedOut.length > 0 && (
          <ul className="list">
            {savedOut.map(({ f, o: r }) => (
              <li key={f.id}>
                <div>
                  <b className="sc-wrap">{f.name} <span className={`badge ${V[r.verdict].cls}`}>{V[r.verdict].label}</span></b>
                  <span className="muted xsmall">Aluguel {brl0(f.rent)}{f.other ? ` + ${brl0(f.other)} de condomínio` : ""}. Menor valor {money(r.low.pot)} em {monthLabel(r.low.month, true)}. Sobra {money(r.spare)} por mês.</span>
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
          {changed && <button className="btn" onClick={apply}>Usar este cenário como meu plano</button>}
        </div>
      </section>
    </>
  );
}

function Slide({ label, value, min = 0, max, step, onChange, children }: { label: string; value: number; min?: number; max: number; step: number; onChange: (v: number) => void; children?: React.ReactNode }) {
  return (
    <div className="sl">
      <div className="row-between">
        <span className="sl-l">{label}</span>
        <span className="sl-v">{children}<input type="number" inputMode="decimal" aria-label={label} value={value || ""} placeholder="0" onChange={(e) => onChange(Number(e.target.value))} /></span>
      </div>
      <input type="range" aria-label={`${label}, deslizar`} min={min} max={Math.max(max, value)} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function ExtraRow({ x, set, remove }: { x: Extra; set: (p: Partial<Extra>) => void; remove: () => void }) {
  return (
    <div className="sc-extra">
      <div className="row-between">
        <input className="inp" aria-label="Nome" value={x.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} />
        <button className="link" onClick={remove} aria-label={`Remover ${x.name}`}>remover</button>
      </div>
      <div className="sc-extra-g">
        <label className="field">{x.kind === "entrada" ? "Entra" : x.parts ? "Total" : "Por mês"}
          <input type="number" inputMode="decimal" min={0} value={x.amount || ""} placeholder="0" onChange={(e) => set({ amount: Math.max(0, Number(e.target.value)) })} />
        </label>
        <label className="field">A partir de
          <select value={x.month} onChange={(e) => set({ month: e.target.value })}>{months(30, 1).map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select>
        </label>
        <label className="field">Vezes
          <select value={x.parts} onChange={(e) => set({ parts: Number(e.target.value) })}>{[1, 0, 2, 3, 4, 5, 6, 8, 10, 12, 18, 24].map((n) => <option key={n} value={n}>{n === 1 ? "1 vez" : n === 0 ? "todo mês" : `${n}x`}</option>)}</select>
        </label>
      </div>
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
        <span className="muted xsmall">{first ? `O dinheiro acaba em ${monthLabel(first.month, true)}` : `Chega a ${brl0(o.low.pot)} em ${monthLabel(o.low.month, true)}`}</span>
      </div>
      <span className={`badge ${V[o.verdict].cls}`}>{o.verdict === "cabe" ? "Aguenta" : o.verdict === "aperta" ? "Usa a reserva" : "Não aguenta"}</span>
    </li>
  );
}
