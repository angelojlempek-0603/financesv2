"use client";

import { FitCard } from "./AjusteMetas";
import { useMemo, useState } from "react";
import { Area, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FinanceData } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { allGoals, computeGoal, removeGoal, saveGoal, suggestGoals, type Goal, type GoalResult, type GoalType } from "@/lib/goals";
import { addMonths, keyOf } from "@/lib/forecast";
import { brl, catPt, monthLabel, pct } from "@/lib/analytics";
import { C, ChartTip, Money, axisProps, yFmt } from "./ui";
import Plano from "./Plano";
import Fechamento from "./Fechamento";
import Cenarios from "./Cenarios";

const STATUS: Record<string, { label: string; cls: string }> = {
  ok: { label: "No ritmo", cls: "ok" },
  atencao: { label: "Acima do ritmo", cls: "warn" },
  risco: { label: "Vai estourar", cls: "bad" },
  estourou: { label: "Estourou", cls: "bad" },
  atingida: { label: "Meta batida", cls: "ok" },
  abaixo: { label: "Abaixo da meta", cls: "bad" },
};
const TYPES: { id: GoalType; label: string; hint: string }[] = [
  { id: "gasto_total", label: "Gasto total", hint: "Gastar no máximo um valor no mês, somando contas e cartões." },
  { id: "categoria", label: "Categoria", hint: "Limite para uma categoria, como Restaurantes ou Mercado." },
  { id: "cartao", label: "Cartão", hint: "Limite de compras num cartão no mês (pela data da compra)." },
  { id: "sobrar", label: "Sobrar", hint: "Quanto quer que sobre: entradas nas contas menos gastos." },
];

export type MetasPart = "mes" | "plano" | "cenarios" | "fechamento";
export default function MetasTab({ start = "mes", ...props }: { data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void; start?: MetasPart }) {
  const [part, setPart] = useState<MetasPart>(start);
  return (
    <>
      <div className="seg many" role="group" aria-label="Metas, plano, cenários ou fechamento">
        <button className={part === "mes" ? "on" : ""} onClick={() => setPart("mes")}>Metas</button>
        <button className={part === "plano" ? "on" : ""} onClick={() => setPart("plano")}>Plano</button>
        <button className={part === "cenarios" ? "on" : ""} onClick={() => setPart("cenarios")}>Cenários</button>
        <button className={part === "fechamento" ? "on" : ""} onClick={() => setPart("fechamento")}>Fechamento</button>
      </div>
      {part === "mes" ? <Metas {...props} /> : part === "plano" ? <Plano {...props} /> : part === "cenarios" ? <Cenarios {...props} /> : <Fechamento data={props.data} settings={props.settings} />}
    </>
  );
}

function Metas({ data, settings, setSettings }: {
  data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void;
}) {
  const cur = keyOf(new Date());
  const [month, setMonth] = useState(cur);
  const [editing, setEditing] = useState<Goal | "new" | null>(null);
  const goals = allGoals(settings);
  const method = settings.goalMethod || "grandes";
  const results = useMemo(() => goals.map((g) => computeGoal(g, data, month, method, settings)), [goals, data, month, method, settings]); // eslint-disable-line
  // com plano, quem propõe limites é o ajuste ao plano
  const planned = Boolean(settings.plan && (settings.plan.extraCut || settings.plan.meetGoals));
  const suggestions = useMemo(() => suggestGoals(data, settings).filter((g) => !planned || g.type === "sobrar"), [data, settings, planned]);
  const accs = useMemo(() => Object.fromEntries(data.accounts.map((a) => [a.id, a.name])), [data]);
  const onTrack = results.filter((r) => r.status === "ok" || r.status === "atingida").length;
  const isCur = month === cur;

  return (
    <>
      <section className="card hero metas-hero">
        <div className="row-between">
          <button className="hero-nav" onClick={() => setMonth(addMonths(month, -1))} aria-label="Mês anterior">‹</button>
          <span className="hero-k">Metas de {new Date(`${month}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</span>
          <button className="hero-nav" onClick={() => setMonth(addMonths(month, 1))} disabled={isCur} aria-label="Próximo mês">›</button>
        </div>
        {goals.length ? (
          <>
            <div className="metas-score">
              <span className="ms-n">{onTrack}</span>
              <span className="ms-of">de {goals.length}</span>
            </div>
            <span className="hero-sub">{isCur ? "metas no caminho certo até agora" : "metas batidas neste mês"}</span>
            <div className="ms-dots" aria-hidden="true">
              {results.map((r) => <i key={r.goal.id} className={STATUS[r.status].cls} />)}
            </div>
          </>
        ) : (
          <p className="hero-sub" style={{ margin: "10px 0 2px" }}>Defina limites para o mês e acompanhe aqui, dia a dia, se está no ritmo.</p>
        )}
      </section>

      {isCur && <FitCard data={data} settings={settings} setSettings={setSettings} />}

      {goals.length > 0 && isCur && (
        <>
          <div className="seg" role="group" aria-label="Como prever o fim do mês">
            <button className={method === "grandes" ? "on" : ""} onClick={() => setSettings((s) => ({ ...s, goalMethod: "grandes" }))}>Rotina + compras grandes</button>
            <button className={method === "ritmo" ? "on" : ""} onClick={() => setSettings((s) => ({ ...s, goalMethod: "ritmo" }))}>Ritmo do mês</button>
          </div>
          <p className="muted xsmall mode-note">
            {method === "grandes"
              ? "Separa as compras do dia a dia das compras grandes (como a compra do mês no mercado) e mostra uma faixa: sem e com as compras grandes que você costuma fazer."
              : "Compara com o ritmo dos seus últimos 3 meses: quanto do gasto do mês costuma já ter saído até hoje."}
          </p>
        </>
      )}

      {results.map((r) => <GoalCard key={r.goal.id} r={r} accs={accs} onEdit={() => setEditing(r.goal)} />)}

      {suggestions.length > 0 && (
        <section className="card">
          <h2>{goals.length ? "Mais sugestões" : "Sugestões pelo seu histórico"}</h2>
          <p className="muted xsmall">Calculadas com a média dos últimos 3 meses. Toque para adicionar e ajuste o valor depois.</p>
          <ul className="list">
            {suggestions.map((g) => (
              <li key={g.id}>
                <div>
                  <b>{g.type === "gasto_total" ? "Gastar no máximo" : g.type === "categoria" ? `${g.category}: no máximo` : "Sobrar pelo menos"} {brl(g.target)}</b>
                  <span className="muted xsmall">
                    {g.type === "gasto_total" ? "10% abaixo da sua média" : g.type === "categoria" ? "15% abaixo da média da categoria" : "10% da sua renda média"}
                  </span>
                </div>
                <button className="chip on" onClick={() => setSettings((s) => saveGoal(s, { ...g, id: g.type === "categoria" ? `cat:${g.category}` : `g${Date.now()}` }))}>＋ Adicionar</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <button className="btn primary" onClick={() => setEditing("new")}>＋ Nova meta</button>

      {editing && (
        <GoalSheet
          data={data}
          initial={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSave={(g, prev) => { setSettings((s) => saveGoal(s, g, prev)); setEditing(null); }}
          onRemove={(g) => { setSettings((s) => removeGoal(s, g)); setEditing(null); }}
        />
      )}
    </>
  );
}

function GoalCard({ r, onEdit, accs }: { r: GoalResult; onEdit: () => void; accs: Record<string, string> }) {
  const [open, setOpen] = useState(false);
  const st = r.goal.type === "sobrar" && r.status === "atencao" ? { label: "Abaixo da meta", cls: "warn" } : r.method === "grandes" && r.status === "atencao" ? { label: "Pode estourar", cls: "warn" } : STATUS[r.status];
  const bm = r.big;
  const isSave = r.goal.type === "sobrar";
  const fill = isSave ? Math.max(0, r.value) / r.goal.target : r.value / r.goal.target;
  const tick = isSave ? 1 : r.expectedNow / r.goal.target;
  const days = r.series.length;
  return (
    <section className={`card goal g-${st.cls}`}>
      <div className="row-between">
        <div style={{ minWidth: 0 }}>
          <h2>{r.title}</h2>
          <span className="muted xsmall">{isSave ? `meta: sobrar ${brl(r.goal.target)}` : `limite: ${brl(r.goal.target)}`}</span>
        </div>
        <span className={`gstatus ${st.cls}`}>{st.label}</span>
      </div>

      <button className="goal-num goal-num-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Money v={r.value} className="goal-money" />
        <span className="muted small">{isSave ? (r.isCurrent ? "deve sobrar no fim do mês" : "sobrou no mês") : `gasto (${pct(Math.max(0, fill))})`}</span>
        <span className="goal-see">{open ? "fechar" : isSave ? "ver a conta" : `ver os ${r.txs.length} gastos`}</span>
      </button>
      {open && (
        <div className="goal-txs">
          {r.goal.type === "cartao" && <p className="muted xsmall">Compras feitas neste mês no cartão (pela data da compra, não pela fatura).</p>}
          {isSave && r.cash && (
            <div className="cash-sum">
              <div><span>Entrou nas contas</span><b className="pos">+{brl(r.cash.received)}</b></div>
              <div><span>Saiu das contas (boletos, pix, débitos)</span><b>−{brl(r.cash.bankSpent)}</b></div>
              <div><span>Faturas de cartão pagas</span><b>−{brl(r.cash.cardPaid)}</b></div>
              <div className="cash-tot"><span>Sobrou até agora</span><b>{brl(r.cash.now)}</b></div>
              {r.isCurrent && (
                <>
                  {r.cash.pending.map((d, i) => (
                    <div key={i} className="cash-pend">
                      <span>{d.kind === "entrada" ? "Ainda vai entrar: " : "Ainda vai sair: "}{d.label}{d.sub ? <small className="muted"> · {d.sub}</small> : null}</span>
                      <b className={d.kind === "entrada" ? "pos" : ""}>{d.kind === "entrada" ? "+" : "−"}{brl(d.value)}</b>
                    </div>
                  ))}
                  <div className="cash-tot"><span>Deve sobrar no dia {r.series.length}</span><b>{brl(r.cash.end)}</b></div>
                </>
              )}
              <p className="muted xsmall">Salário que cai nos últimos dias do mês conta para o mês seguinte. As compras no cartão deste mês só contam quando a fatura vence. O que ainda vai entrar e sair segue a aba Previsão. Abaixo, o que já saiu:</p>
            </div>
          )}
          {r.txs.length === 0 && <p className="muted small">Nenhum gasto ainda neste mês.</p>}
          {r.txs.map((t) => (
            <div key={t.id} className="goal-tx">
              <div>
                <b>{t.description}</b>
                <span className="muted xsmall">
                  {new Date(t.date).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} · {catPt(t.category)} · {accs[t.accountId] || ""}
                  {t.totalInstallments && t.totalInstallments > 1 ? ` · ${t.installmentNumber}/${t.totalInstallments}` : ""}
                </span>
              </div>
              <b>{brl(-t.amount)}</b>
            </div>
          ))}
        </div>
      )}

      <div className="gbar" role="meter" aria-valuenow={Math.round(fill * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={r.title}>
        <div className="gbar-fill" style={{ width: `${Math.min(100, Math.max(0, fill) * 100)}%` }} />
        {r.isCurrent && !isSave && bm && (() => {
          const lo = Math.min(1, bm.low / r.goal.target), hi = Math.min(1.02, bm.high / r.goal.target);
          return <i className="gbar-range" style={{ left: `${lo * 100}%`, width: `${Math.max(0.8, (hi - lo) * 100)}%` }} title={`deve fechar entre ${brl(bm.low)} e ${brl(bm.high)}`} />;
        })()}
        {r.isCurrent && !isSave && !bm && tick > 0 && tick < 1 && <i className="gbar-tick" style={{ left: `${tick * 100}%` }} title="onde você deveria estar hoje" />}
      </div>

      <p className="goal-msg small">
        {r.isCurrent
          ? isSave
            ? r.cash
              ? <>Entrou {brl(r.cash.received)}, saiu {brl(r.cash.bankSpent + r.cash.cardPaid)}{r.cash.pendingIn + r.cash.pendingOut > 0 ? <> e ainda {r.cash.pendingIn > 0 ? <>entram {brl(r.cash.pendingIn)} e </> : null}saem {brl(r.cash.pendingOut)}</> : null}.{" "}
                  {r.room >= 0
                    ? <>Sobra <b>{brl(r.room)}</b> acima da meta para gastos extras no débito/pix até o fim do mês.</>
                    : <>Faltam <b>{brl(-r.room)}</b> para a meta.</>}</>
              : r.room >= 0
                ? <>Você ainda pode gastar <b>{brl(r.room)}</b> até o fim do mês ({brl(r.perDay)}/dia) e bater a meta, com a renda que já entrou.</>
                : <>Faltam <b>{brl(-r.room)}</b> para a meta com a renda que já entrou. Se ainda vai entrar dinheiro este mês, isso muda.</>
            : bm && !isSave
              ? <>
                  {bm.high - bm.low < 1
                    ? <>Deve fechar em ~<b>{brl(bm.low)}</b> (sem compra grande prevista).{" "}</>
                    : <>Deve fechar entre <b>{brl(bm.low)}</b> (sem compra grande) e <b>{brl(bm.high)}</b> (com {bm.bigLeft === 1 ? "a compra grande de costume" : `${bm.bigLeft} compras grandes`}).{" "}</>}
                  {r.room >= 0
                    ? <>Para ficar no limite, restam {brl(r.room)}{bm.bigLeft > 0 && r.room > bm.bigLeft * bm.bigAvg ? <>: guardando {brl(bm.bigLeft * bm.bigAvg)} para {bm.bigLeft === 1 ? "a compra grande" : `${bm.bigLeft} compras grandes`}, dá <b>{brl(r.perDay)}/dia</b> no dia a dia.</> : <>: dá <b>{brl(r.perDay)}/dia</b>.</>}</>
                    : <>Já passou {brl(-r.room)} do limite.</>}
                </>
              : r.room >= 0
                ? <>Restam <b>{brl(r.room)}</b>: dá <b>{brl(r.perDay)}/dia</b> pelos próximos {r.daysLeft} dias. No ritmo atual, o mês fecha em ~{brl(r.projected)}.</>
                : <>Passou <b>{brl(-r.room)}</b> do limite. No ritmo atual, o mês fecha em ~{brl(r.projected)}.</>
          : isSave
            ? <>{r.value >= r.goal.target ? "Sobrou" : "Sobrou só"} {brl(r.value)} no mês.</>
            : <>Gastou {brl(r.value)} de {brl(r.goal.target)} no mês.</>}
      </p>

      {bm && !isSave && r.isCurrent && (
        <p className="big-info xsmall">
          Dia a dia: ~{brl(bm.routinePerDay)}/dia · compra grande: acima de {brl(bm.threshold)}, você costuma fazer{" "}
          {bm.bigPerMonth < 0.5 ? "raramente" : `~${bm.bigPerMonth.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por mês`}
          {bm.bigAvg > 0 ? ` de ~${brl(bm.bigAvg)}` : ""} · este mês: {bm.bigDone}
          {bm.fixedLeft > 0 ? ` · contas fixas que ainda vão cair: ${brl(bm.fixedLeft)}` : ""}
        </p>
      )}

      {!isSave && (
        <div className="chart goal-chart">
          <ResponsiveContainer width="100%" height={130}>
            <ComposedChart data={r.series.map((p, i) => ({ ...p, faixa: r.band?.[i]?.range ?? null }))} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
              <XAxis dataKey="day" {...axisProps} ticks={[1, 10, 20, days]} />
              <YAxis {...axisProps} tickFormatter={yFmt} width={34} />
              <Tooltip content={<ChartTip />} cursor={{ stroke: C.axis }} />
              <ReferenceLine y={r.goal.target} stroke={C.axis} strokeDasharray="4 4" />
              {r.band ? (
                <Area dataKey="faixa" name="Faixa prevista" stroke={C.s1} strokeWidth={1.5} strokeDasharray="4 3" fill={C.s1} fillOpacity={0.2} isAnimationActive={false} connectNulls={false} />
              ) : (
                <Line dataKey="ideal" name="Seu ritmo normal" stroke={C.axis} strokeWidth={1.5} strokeDasharray="2 3" dot={false} isAnimationActive={false} />
              )}
              <Area dataKey="real" name="Gasto acumulado" stroke={C.s2} fill={C.s2} fillOpacity={0.14} strokeWidth={2} isAnimationActive={false} connectNulls={false} />
            </ComposedChart>
          </ResponsiveContainer>
          <div className="goal-leg xsmall">
            <span><i className="lg" style={{ background: C.s2 }} /> gasto acumulado</span>
            {r.band ? <span><i className="lg" style={{ background: C.s1, opacity: 0.35 }} /> faixa prevista</span> : <span><i className="lg lg-dash" /> seu ritmo normal</span>}
            <span><i className="lg lg-dash2" /> limite</span>
          </div>
        </div>
      )}

      <div className="row-between goal-foot">
        <div className="ghist" aria-label="Últimos meses">
          {r.history.map((h) => (
            <span key={h.month} className={h.hit ? "hit" : "miss"} title={`${monthLabel(h.month, true)}: ${brl(h.value)}`}>
              <i>{h.hit ? "✓" : "✕"}</i>{monthLabel(h.month)}
            </span>
          ))}
        </div>
        <button className="link" onClick={onEdit}>editar</button>
      </div>
    </section>
  );
}

function GoalSheet({ data, initial, onClose, onSave, onRemove }: {
  data: FinanceData; initial?: Goal; onClose: () => void; onSave: (g: Goal, prev?: Goal) => void; onRemove: (g: Goal) => void;
}) {
  const [type, setType] = useState<GoalType>(initial?.type || "gasto_total");
  const [target, setTarget] = useState(initial ? String(initial.target) : "");
  const [category, setCategory] = useState(initial?.category || "");
  const cards = data.accounts.filter((a) => a.type === "CREDIT" || a.type === "BENEFIT");
  const [accountId, setAccountId] = useState(initial?.accountId || cards[0]?.id || "");
  const cats = useMemo(() => [...new Set(data.transactions.filter((t) => t.amount < 0).map((t) => catPt(t.category)))].sort(), [data]);
  const valid = Number(target) > 0 && (type !== "categoria" || category) && (type !== "cartao" || accountId);
  const save = () => {
    if (!valid) return;
    const id = type === "categoria" ? `cat:${category}` : initial && initial.type === type ? initial.id : `g${Date.now()}`;
    onSave({ id, type, target: Number(target), category: type === "categoria" ? category : undefined, accountId: type === "cartao" ? accountId : undefined }, initial);
  };
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={initial ? "Editar meta" : "Nova meta"}>
        <div className="sheet-grip" />
        <h2>{initial ? "Editar meta" : "Nova meta"}</h2>
        <div className="type-grid">
          {TYPES.map((t) => (
            <button key={t.id} className={`chip ${type === t.id ? "on" : ""}`} onClick={() => setType(t.id)}>{t.label}</button>
          ))}
        </div>
        <p className="muted xsmall">{TYPES.find((t) => t.id === type)!.hint}</p>
        {type === "categoria" && (
          <label className="field">Categoria
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Escolha…</option>
              {cats.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        )}
        {type === "cartao" && (
          <label className="field">Cartão
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {cards.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        )}
        <label className="field">{type === "sobrar" ? "Quanto quer que sobre no mês (R$)" : "Limite no mês (R$)"}
          <input type="number" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Ex.: 1500" autoFocus />
        </label>
        <p className="muted xsmall">A meta vale para todos os meses, e o app guarda o histórico de quando você bateu.</p>
        <div className="grid2">
          {initial ? <button className="btn" onClick={() => onRemove(initial)}>Remover meta</button> : <button className="btn" onClick={onClose}>Cancelar</button>}
          <button className="btn primary" onClick={save} disabled={!valid}>Salvar meta</button>
        </div>
      </div>
    </div>
  );
}
