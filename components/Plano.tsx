"use client";

import { useMemo, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FinanceData } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { brl, monthLabel, pct } from "@/lib/analytics";
import { addMonths, cardForecast, keyOf } from "@/lib/forecast";
import {
  EMPTY_PLAN, LOAN_BACK_CAT, LOAN_CAT, freshPlan, maybeLoanPayments, debtLeft, debtPayments, goalSavings, loanCandidates, lumpsLeft, otherIncomeAvg, parsePlan, payoffOf, personOf, planBase, planKey, planTips,
  simulate, suggest, suggestLumps, monthBudget, planSign, track, type Debt, type Plan,
} from "@/lib/plan";
import { FitCard } from "./AjusteMetas";
import { TipsCard, TrackCard } from "./Acompanhar";
import { EventsCard } from "./Extras";
import { C, ChartTip, Money, Stat, axisProps, yFmt } from "./ui";

type SetSettings = (fn: (s: Settings) => Settings) => void;
const title = (s: string) => s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const cur = () => keyOf(new Date());
const nextMonths = (n: number) => Array.from({ length: n }, (_, i) => addMonths(cur(), i));
const ago = (d: string) => d.split("-").reverse().join("/");

export default function Plano({ data, settings, setSettings }: { data: FinanceData; settings: Settings; setSettings: SetSettings }) {
  const plan = settings.plan || EMPTY_PLAN;
  const setPlan = (fn: (p: Plan) => Plan) => setSettings((s) => ({ ...s, plan: fn(s.plan || EMPTY_PLAN) }));
  const [adding, setAdding] = useState<"debt" | null>(null);

  const savings = useMemo(() => goalSavings(data, settings), [data, settings]);
  const goalCut = savings.reduce((x, g) => x + g.save, 0);
  const meet = plan.meetGoals ?? false;
  const base = useMemo(() => planBase(data, settings, meet), [data, settings, meet]);
  const debts = plan.debts.map((d) => ({ d, left: debtLeft(d, data), payments: debtPayments(d, data) }));
  const left = debts.reduce((x, d) => x + d.left, 0);
  const total = plan.debts.reduce((x, d) => x + d.total, 0);
  const reserveMin = plan.reserveMin ?? 1000;
  const payoffs = useMemo(() => plan.debts.map((d) => payoffOf(d, data, cur())), [plan.debts, data]);
  const sim = useMemo(() => simulate(base, payoffs), [base, payoffs]);
  const tr = useMemo(() => track(data, plan, sim.rows), [data, plan, sim]);
  const tips = useMemo(() => planTips(data, settings, sim.rows, tr, payoffs), [data, settings, sim, tr, payoffs]);
  const hasPlan = plan.debts.length > 0 || plan.events.length > 0;
  const saveBaseline = () => {
    const n = new Date();
    const today = `${keyOf(n)}-${String(n.getDate()).padStart(2, "0")}`;
    const old = plan.baseline;
    const startedAt = old?.startedAt || old?.savedAt || today;
    // ao salvar de novo: refaz as médias com os meses mais recentes e guarda o que já passou
    const { plan: next, base: fresh } = freshPlan(data, settings, plan);
    const past = (old?.rows || []).filter((r) => r.month < cur());
    const rows = simulate(fresh, payoffs).rows.slice(0, 25).map((r) => ({ month: r.month, pot: Math.round(r.pot), debtLeft: Math.round(r.debtLeft) }));
    const daily = monthBudget(data, { ...settings, plan: { ...plan, baseline: { savedAt: today, rows: [] } } })?.avg;
    setPlan(() => ({ ...next, baseline: { savedAt: today, startedAt, sign: planSign(next), daily: daily && Math.round(daily), rows: [...past, ...rows], routine: fresh.routine } }));
  };
  const horizon = Math.max(13, sim.done ? sim.rows.findIndex((r) => r.month === sim.done) + 3 : 13);
  const rows = sim.rows.slice(0, horizon).map((r) => ({ ...r, label: monthLabel(r.month, r.month.endsWith("-01")), tipLabel: monthLabel(r.month, true) }));
  const year = sim.rows.slice(0, 13);
  const low = year.reduce((a, b) => (b.pot < a.pot ? b : a));
  const broke = year.find((r) => r.pot < 0);

  const candidates = loanCandidates(data, plan).filter((t) => !plan.debts.some((d) => d.since === t.date.slice(0, 10) && d.total === t.amount));
  const installments = useMemo(
    () => cardForecast(data, settings, 13).flatMap((c) => c.plans.map((p) => ({ ...p, card: c.account.name }))).filter((p) => p.value >= 100 && p.remaining > 1).sort((a, b) => b.totalLeft - a.totalLeft),
    [data, settings],
  );
  const chosen = installments.filter((p) => plan.fromSavings.includes(planKey(p)));
  const reserved = chosen.reduce((x, p) => x + p.totalLeft, 0);
  const asks = maybeLoanPayments(plan.debts, data).filter((t) => !(plan.dismissed || []).includes(t.id));
  const planned = plan.events.filter((e) => e.kind === "gasto" && !e.done && e.month >= cur() && e.month <= addMonths(cur(), 3));
  const plannedSum = planned.reduce((x, e) => x + e.amount, 0);
  const free = base.start - reserved - plannedSum;

  const createLoan = (t: (typeof candidates)[number]) => {
    const who = personOf(t);
    setSettings((s) => ({
      ...s,
      catOverride: { ...s.catOverride, [t.id]: LOAN_CAT },
      plan: { ...(s.plan || EMPTY_PLAN), debts: [...(s.plan?.debts || []), { id: `d${Date.now()}`, name: `Empréstimo de ${title(who.split(" ").slice(0, 2).join(" "))}`, total: t.amount, who, since: t.date.slice(0, 10), paid: [], mode: "grandes" }] },
    }));
  };
  const setDebt = (id: string, patch: Partial<Debt>) => setPlan((p) => ({ ...p, debts: p.debts.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));

  return (
    <>
      <section className="card hero">
        <span className="hero-k">{plan.debts.length ? "Falta pagar" : "Seu dinheiro hoje (contas + guardado)"}</span>
        <Money v={plan.debts.length ? left : base.start} className="hero-n" />
        {plan.debts.length > 0 && (
          <>
            <div className="pl-track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((1 - left / (total || 1)) * 100)} aria-label="Quanto da dívida já foi pago">
              <div style={{ width: `${Math.min(100, (1 - left / (total || 1)) * 100)}%` }} />
            </div>
            <span className="hero-sub">
              {left <= 0 ? "Quitado" : sim.done ? `Neste plano, quita em ${monthLabel(sim.done, true)}` : "Escolha abaixo como pagar"}
            </span>
          </>
        )}
        <div className="stats3">
          <Stat label="Hoje" value={brl(base.start, true)} sub="contas + guardado" />
          <Stat label="Ponto mais baixo" value={brl(low.pot, true)} sub={monthLabel(low.month, true)} tone={low.pot < 0 ? "neg" : undefined} />
          <Stat label="Em 12 meses" value={brl(year[year.length - 1].pot, true)} />
        </div>
      </section>

      {candidates.map((t) => (
        <section key={t.id} className="card alert warn2">
          <b>Foi um empréstimo?</b>
          <p className="small">Entraram {brl(t.amount)} de {title(personOf(t))} em {ago(t.date.slice(0, 10))}. Se foi, o app deixa de contar como renda e acompanha o pagamento.</p>
          <div className="row-gap">
            <button className="chip on" onClick={() => createLoan(t)}>Sim, acompanhar</button>
            <button className="chip" onClick={() => setPlan((p) => ({ ...p, dismissed: [...(p.dismissed || []), t.id] }))}>Não foi</button>
          </div>
        </section>
      ))}

      {left > 0 && asks.map((t) => (
        <section key={t.id} className="card alert warn2">
          <b>Este Pix foi pagamento do empréstimo?</b>
          <p className="small">{brl(-t.amount)} para {title(personOf(t))} em {ago(t.date.slice(0, 10))}. Se foi, ele abate do que falta. Se não foi, continua como gasto comum.</p>
          <div className="row-gap">
            <button className="chip on" onClick={() => setSettings((s) => ({ ...s, catOverride: { ...s.catOverride, [t.id]: LOAN_BACK_CAT } }))}>Sim, abater</button>
            <button className="chip" onClick={() => setPlan((p) => ({ ...p, dismissed: [...(p.dismissed || []), t.id] }))}>Não foi</button>
          </div>
        </section>
      ))}

      {tr && plan.baseline ? (
        <TrackCard tr={tr} savedAt={plan.baseline.savedAt} onSave={saveBaseline} />
      ) : hasPlan && (
        <section className="card alert good">
          <b>Pronto para acompanhar?</b>
          <p className="small">Salve o plano quando ele estiver do seu jeito. O app passa a comparar o fim de cada mês com o que você planejou e avisa se sair do rumo.</p>
          <div className="row-gap"><button className="chip on" onClick={saveBaseline}>Salvar e acompanhar</button></div>
        </section>
      )}
      {hasPlan && <TipsCard tips={tips} />}

      {hasPlan ? null : broke ? (
        <section className="card alert bad">
          <b>Neste ritmo, o dinheiro acaba em {monthLabel(broke.month, true)}</b>
          <p className="small">
            {meet || goalCut < 1 ? "Aumente o corte por mês ou adie algum gasto planejado." : `Cumprir as metas que você já cadastrou libera ${brl(goalCut)} por mês. Ligue essa opção abaixo para ver a diferença.`}
          </p>
        </section>
      ) : (
        <section className="card alert good"><b>O plano se sustenta nos próximos 12 meses</b><p className="small">O menor valor guardado seria {brl(low.pot)}, em {monthLabel(low.month, true)}.</p></section>
      )}

      {debts.map(({ d, left: l, payments }) => (
        <DebtCard key={d.id} d={d} left={l} payments={payments} base={debts.length === 1 ? base : null} reserveMin={reserveMin} set={(patch) => setDebt(d.id, patch)}
          onRemove={() => { if (confirm(`Remover ${d.name} do plano?`)) setPlan((p) => ({ ...p, debts: p.debts.filter((x) => x.id !== d.id) })); }} />
      ))}
      {adding === "debt" ? (
        <NewDebt onCancel={() => setAdding(null)} onSave={(d) => { setPlan((p) => ({ ...p, debts: [...p.debts, d] })); setAdding(null); }} />
      ) : (
        <button className="btn" onClick={() => setAdding("debt")}>＋ Adicionar dívida ou empréstimo</button>
      )}

      <section className="card">
        <h2>De quanto dá para abrir mão</h2>
        <label className="check pl-check">
          <input type="checkbox" checked={meet} onChange={(e) => setPlan((p) => ({ ...p, meetGoals: e.target.checked }))} />
          <span>Contar com minhas metas cumpridas <b className="pos">+{brl(goalCut)}/mês</b></span>
        </label>
        {savings.length > 0 ? (
          <ul className="list pl-cuts">
            {savings.map((g) => (
              <li key={g.category}>
                <div><b>{g.category}</b><span className="muted xsmall">média de {brl(g.avg)} · meta {brl(g.limit)}</span></div>
                <b className={g.save > 0 ? "pos" : "muted"}>{g.save > 0 ? `+${brl(g.save)}` : "já cumpre"}</b>
              </li>
            ))}
          </ul>
        ) : <p className="muted small">Cadastre limites por categoria em Metas do mês para ver quanto eles liberam.</p>}
        <div className="grid2 form">
          <NumField label="Corte extra por mês" value={plan.extraCut} placeholder="0" onChange={(v) => setPlan((p) => ({ ...p, extraCut: v }))} />
          <NumField label="Manter sempre guardado" value={plan.reserveMin} placeholder="1000" onChange={(v) => setPlan((p) => ({ ...p, reserveMin: v }))} />
        </div>
        <div className="form" style={{ marginTop: 8 }}>
          <NumField label="Compras parceladas novas por mês, no máximo" value={plan.newInst} placeholder={`${base.inst.value} (sua média)`} onChange={(v) => setPlan((p) => ({ ...p, newInst: v }))} />
          <p className="muted xsmall">Valor cheio das compras. {plan.newInst === undefined ? "Sem um limite, o plano supõe que você continua na sua média." : "O app avisa quando você passar disso no mês."}</p>
          <p className="muted xsmall">Além do salário, o plano conta só com o que está em "Todo mês", na Previsão{(plan.monthly || []).length ? `: ${plan.monthly!.map((x) => `${x.name} ${x.kind === "entrada" ? "+" : "−"}${brl(x.amount)}`).join(", ")}` : ". Ainda não há nada lá"}.</p>
          <NumField label="Contar também com entradas incertas, por mês" value={plan.otherIncome} placeholder={`0 (a média de tudo que entrou foi ${otherIncomeAvg(data)})`} onChange={(v) => setPlan((p) => ({ ...p, otherIncome: v }))} />
        </div>
      </section>

      <EventsCard data={data} settings={settings} plan={plan} setPlan={setPlan} />

      <section className="card">
        <h2>O que já tem destino no guardado</h2>
        <div className="cash-sum">
          <div><span>Contas + guardado hoje</span><b>{brl(base.start)}</b></div>
          {chosen.map((p) => <div key={planKey(p)}><span>{title(p.description)} <small className="muted">{p.remaining}x de {brl(p.value)}</small></span><b>−{brl(p.totalLeft)}</b></div>)}
          {planned.map((e) => <div key={e.id}><span>{e.name}</span><b>−{brl(e.amount)}</b></div>)}
          <div className="cash-tot"><span>Livre hoje</span><b className={free < 0 ? "neg" : ""}>{brl(free)}</b></div>
        </div>
        {installments.length > 0 && (
          <details className="note">
            <summary className="small">Escolher parcelas que vou pagar com o guardado</summary>
            <ul className="list">
              {installments.map((p) => {
                const k = planKey(p);
                return (
                  <li key={k}>
                    <label className="check grow">
                      <input type="checkbox" checked={plan.fromSavings.includes(k)} onChange={() => setPlan((x) => ({ ...x, fromSavings: x.fromSavings.includes(k) ? x.fromSavings.filter((y) => y !== k) : [...x.fromSavings, k] }))} />
                      <div><b>{title(p.description)}</b><span className="muted xsmall">{p.card} · faltam {p.remaining} de {brl(p.value)}</span></div>
                    </label>
                    <b>{brl(p.totalLeft)}</b>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </section>

      <section className="card">
        <h2>Como fica mês a mês</h2>
        <div className="chart">
          <ResponsiveContainer width="100%" height={210}>
            <LineChart data={rows}>
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" {...axisProps} fontSize={10} interval={rows.length > 12 ? 1 : 0} />
              <YAxis {...axisProps} tickFormatter={yFmt} width={34} domain={["auto", "auto"]} />
              <ReferenceLine y={0} stroke={C.axis} strokeDasharray="3 3" />
              <Tooltip content={<ChartTip />} cursor={{ stroke: C.axis }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              <Line animationDuration={500} dataKey="pot" name="Contas + guardado" stroke={C.s1} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: C.ring, strokeWidth: 2 }} />
              {plan.debts.length > 0 && <Line animationDuration={500} dataKey="debtLeft" name="Falta da dívida" stroke={C.s2} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: C.ring, strokeWidth: 2 }} />}
            </LineChart>
          </ResponsiveContainer>
        </div>
        {rows.map((r) => (
          <details key={r.month} className="fmonth">
            <summary>
              <span className="fm-name cap">{r.tipLabel}</span>
              <span className="fm-res">{r.debt > 0 ? `paga ${brl(r.debt, true)}` : ""}</span>
              <span className={`xsmall fm-bal ${r.pot < 0 ? "neg" : "muted"}`}>fica {brl(r.pot, true)}</span>
            </summary>
            <div className="cash-sum">
              <div><span>Entra</span><b className="pos">+{brl(r.income)}</b></div>
              <div><span>Contas fixas, faturas e rotina</span><b>−{brl(r.out - r.repair)}</b></div>
              {r.repair > 0 && <div><span>Parcelas pagas com o guardado</span><b>−{brl(r.repair)}</b></div>}
              {r.saved > 0 && <div><span>Economia das metas e do corte</span><b className="pos">+{brl(r.saved)}</b></div>}
              {r.events !== 0 && <div><span>Fora da rotina</span><b className={r.events > 0 ? "pos" : ""}>{r.events > 0 ? "+" : "−"}{brl(Math.abs(r.events))}</b></div>}
              {r.debt > 0 && <div><span>Pagamento do empréstimo</span><b>−{brl(r.debt)}</b></div>}
              <div className="cash-tot"><span>Contas + guardado no fim do mês</span><b className={r.pot < 0 ? "neg" : ""}>{brl(r.pot)}</b></div>
            </div>
          </details>
        ))}
        <p className="muted xsmall note">
          Conta com a renda esperada, as outras entradas, as contas fixas, as parcelas já lançadas e a média do que você gasta nos cartões e na conta. O corte de gastos só aparece dois meses depois, porque a compra de agora cai na fatura seguinte.
        </p>
        <PastePlan onLoad={(text) => {
          const r = parsePlan(text);
          if (!r) return false;
          if (plan.debts.length + plan.events.length > 0 && !confirm("Trocar o plano atual por este?")) return true;
          setSettings((s) => {
            const next: Plan = { ...EMPTY_PLAN, dismissed: s.plan?.dismissed, otherIncome: s.plan?.otherIncome, ...r.plan };
            if (r.saveTotal !== undefined) {
              const goals = next.meetGoals ? goalSavings(data, { ...s, plan: next }).reduce((x, g) => x + g.save, 0) : 0;
              next.extraCut = Math.max(0, Math.round((r.saveTotal - goals) / 10) * 10) || undefined;
            }
            return {
            ...s,
            bills: s.bills.map((b) => { const x = r.bills.find((y) => y.name === b.name); return x ? { ...b, amount: x.amount ?? b.amount, until: x.until ?? b.until, kind: x.kind ?? b.kind } : b; }),
            myCats: [...(s.myCats || []), ...r.cats.filter((x) => !(s.myCats || []).some((y) => y.name === x.name)).map((x, i) => ({ ...x, id: `c${Date.now()}${i}` }))],
            catOverride: r.loanTx && data.transactions.some((t) => t.id === r.loanTx) ? { ...s.catOverride, [r.loanTx]: LOAN_CAT } : s.catOverride,
            plan: next,
            };
          });
          window.scrollTo({ top: 0, behavior: "smooth" });
          return true;
        }} />
      </section>
    </>
  );
}

function PastePlan({ onLoad }: { onLoad: (text: string) => boolean }) {
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  return (
    <details className="note">
      <summary className="small">Colar um plano pronto</summary>
      <div className="form">
        <textarea rows={4} value={text} onChange={(e) => { setText(e.target.value); setBad(false); }} placeholder="Cole aqui o texto do plano" aria-label="Texto do plano" />
        {bad && <p className="small neg">Não consegui ler esse texto. Copie o bloco inteiro, da primeira à última chave.</p>}
        <button className="btn" disabled={!text.trim()} onClick={() => { if (onLoad(text)) setText(""); else setBad(true); }}>Carregar plano</button>
      </div>
    </details>
  );
}

function NumField({ label, value, placeholder, onChange }: { label: string; value?: number; placeholder?: string; onChange: (v: number | undefined) => void }) {
  return (
    <label className="field">{label}
      <input type="number" inputMode="decimal" min={0} value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value === "" ? undefined : Math.max(0, Number(e.target.value)))} />
    </label>
  );
}

function DebtCard({ d, left, payments, base, reserveMin, set, onRemove }: {
  d: Debt; left: number; payments: ReturnType<typeof debtPayments>; base: ReturnType<typeof planBase> | null; reserveMin: number; set: (p: Partial<Debt>) => void; onRemove: () => void;
}) {
  const [pay, setPay] = useState("");
  const [n, setN] = useState(2);
  const months = nextMonths(25);
  const v = Number(pay);
  const mode = d.mode || "grandes";
  const paidTotal = payments.reduce((x, p) => x + p.amount, 0);
  const best = useMemo(() => (base && mode === "mensal" ? suggest(base, left, reserveMin) : null), [base, left, reserveMin, mode]);
  const lumps = useMemo(() => (base && mode === "grandes" ? suggestLumps(base, left, reserveMin, n) : null), [base, left, reserveMin, n, mode]);
  const pending = lumpsLeft(d, paidTotal, cur());
  const planned = pending.reduce((x, l) => x + l.amount, 0);
  const same = mode === "mensal"
    ? Boolean(best && d.monthly === best.monthly && d.start === best.start)
    : Boolean(lumps && JSON.stringify(lumps.lumps) === JSON.stringify(pending));
  const setLump = (i: number, patch: Partial<{ month: string; amount: number }>) => set({ mode: "grandes", lumps: (d.lumps || []).map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  return (
    <section className="card">
      <div className="row-between"><h2>{d.name}</h2><b>{brl(d.total)}</b></div>
      <p className="muted xsmall">{d.since ? `Recebido em ${ago(d.since)} · ` : ""}{payments.length ? `já pagou ${brl(d.total - left)} (${pct((d.total - left) / d.total)})` : "nenhum pagamento ainda"}</p>
      <div className="seg" role="group" aria-label="Como pagar" style={{ marginTop: 12 }}>
        <button className={mode === "grandes" ? "on" : ""} onClick={() => set({ mode: "grandes" })}>Parcelas grandes</button>
        <button className={mode === "mensal" ? "on" : ""} onClick={() => set({ mode: "mensal" })}>Todo mês</button>
      </div>

      {left > 0 && mode === "grandes" && (
        <>
          <div className="row-gap pl-n">
            <span className="muted small">Sugestão em até</span>
            {[1, 2, 3].map((k) => <button key={k} className={`chip ${n === k ? "on" : ""}`} onClick={() => setN(k)}>{k}x</button>)}
          </div>
          {lumps ? (
            <div className="pl-best">
              <div>
                {lumps.lumps.map((l) => <b key={l.month}>{brl(l.amount)} em {monthLabel(l.month, true)}</b>)}
                <span className="muted xsmall">Só depois do mês mais apertado, e sem o guardado cair abaixo de {brl(reserveMin)}</span>
              </div>
              {same ? <span className="badge ok">em uso</span> : <button className="chip on" onClick={() => set({ mode: "grandes", lumps: [...(d.lumps || []).filter((l) => l.month < cur()), ...lumps.lumps] })}>Usar</button>}
            </div>
          ) : <p className="small pl-none">O guardado zera antes de dar para quitar. Ligue as metas ou aumente o corte abaixo.</p>}
          {(d.lumps || []).map((l, i) => (
            <div key={i} className="pl-lump">
              <select value={l.month} onChange={(e) => setLump(i, { month: e.target.value })} aria-label={`Mês da parcela ${i + 1}`}>
                {(months.includes(l.month) ? months : [l.month, ...months]).map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}
              </select>
              <input type="number" inputMode="decimal" value={l.amount || ""} onChange={(e) => setLump(i, { amount: Math.max(0, Number(e.target.value)) })} aria-label={`Valor da parcela ${i + 1}`} />
              <button className="link" onClick={() => set({ lumps: (d.lumps || []).filter((_, k) => k !== i) })} aria-label={`Remover parcela ${i + 1}`}>✕</button>
            </div>
          ))}
          <div className="row-between">
            <button className="link" onClick={() => set({ mode: "grandes", lumps: [...(d.lumps || []), { month: addMonths(d.lumps?.length ? d.lumps[d.lumps.length - 1].month : cur(), 1), amount: Math.max(0, Math.round(left - planned)) }] })}>＋ parcela</button>
            {(d.lumps || []).length > 0 && Math.abs(planned - left) > 1 && <span className="small pl-gap">{planned < left ? `faltam ${brl(left - planned)} sem data` : `${brl(planned - left)} além da dívida`}</span>}
          </div>
        </>
      )}

      {left > 0 && mode === "mensal" && (
        <>
          {best ? (
            <div className="pl-best">
              <div>
                <b>{brl(best.monthly)} por mês a partir de {monthLabel(best.start, true)}</b>
                <span className="muted xsmall">Quita em {monthLabel(best.done, true)} e o guardado nunca fica abaixo de {brl(best.low)}</span>
              </div>
              {same ? <span className="badge ok">em uso</span> : <button className="chip on" onClick={() => set({ mode: "mensal", monthly: best.monthly, start: best.start })}>Usar</button>}
            </div>
          ) : <p className="small pl-none">Hoje não existe parcela mensal que caiba sem zerar o guardado. Ligue as metas ou aumente o corte abaixo.</p>}
          <div className="grid2 form">
            <NumField label="Pagar por mês" value={d.monthly} placeholder="0" onChange={(x) => set({ mode: "mensal", monthly: x, start: d.start || addMonths(cur(), 1) })} />
            <label className="field">A partir de
              <select value={d.start || ""} onChange={(e) => set({ mode: "mensal", start: e.target.value })}>
                <option value="" disabled>escolha</option>
                {months.map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}
              </select>
            </label>
          </div>
        </>
      )}

      <details className="note">
        <summary className="small">Pagamentos ({payments.length})</summary>
        <p className="muted xsmall">Entra aqui o gasto que você marcar no Extrato com a categoria "{LOAN_BACK_CAT}". Outros Pix para a mesma pessoa não contam.</p>
        <ul className="list">
          {payments.map((p, i) => (
            <li key={i}>
              <div><b>{ago(p.date)}</b><span className="muted xsmall">{p.kept ? "guardado pelo app, já saiu do extrato" : p.auto ? "marcado no extrato" : "registrado por você"}</span></div>
              <div className="right"><b>{brl(p.amount)}</b>{p.kept && <button className="link" onClick={() => set({ kept: (d.kept || []).filter((x) => x.id !== p.kept) })}>apagar</button>}{!p.auto && <button className="link" onClick={() => { const k = d.paid.findIndex((x) => x.date === p.date && x.amount === p.amount); set({ paid: d.paid.filter((_, j) => j !== k) }); }}>apagar</button>}</div>
            </li>
          ))}
        </ul>
        <div className="grid2 form">
          <input type="number" inputMode="decimal" placeholder="Valor pago" value={pay} onChange={(e) => setPay(e.target.value)} aria-label="Valor pago" />
          <button className="btn" disabled={!(v > 0)} onClick={() => { const t = new Date(); set({ paid: [...d.paid, { date: `${keyOf(t)}-${String(t.getDate()).padStart(2, "0")}`, amount: v }] }); setPay(""); }}>Registrar</button>
        </div>
        <button className="link danger" onClick={onRemove}>remover do plano</button>
      </details>
    </section>
  );
}

function NewDebt({ onSave, onCancel }: { onSave: (d: Debt) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [total, setTotal] = useState("");
  const t = Number(total);
  return (
    <section className="card">
      <h2>Nova dívida</h2>
      <div className="form">
        <label className="field">Nome<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Empréstimo da família" /></label>
        <label className="field">Quanto falta pagar<input type="number" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="10000" /></label>
        <div className="grid2">
          <button className="btn" onClick={onCancel}>Cancelar</button>
          <button className="btn primary" disabled={!name.trim() || !(t > 0)} onClick={() => onSave({ id: `d${Date.now()}`, name: name.trim(), total: t, paid: [], mode: "grandes" })}>Salvar</button>
        </div>
      </div>
    </section>
  );
}
