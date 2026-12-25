"use client";

import { useMemo, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FinanceData } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { brl, monthLabel } from "@/lib/analytics";
import { keyOf } from "@/lib/forecast";
import { EMPTY_PLAN, SLACK, monthBudget, nextDues, payoffOf, planBase, simulate, track, type Tip, type Track } from "@/lib/plan";
import { C, ChartTip, axisProps, yFmt } from "./ui";

export const TRACK_LABEL = { ok: "Dentro do plano", atencao: "Um pouco abaixo", fora: "Fora do plano", parado: "Sem dados novos" } as const;
const CLS = { ok: "ok", atencao: "warn", fora: "bad", parado: "warn" } as const;
const near = (v: number) => (Math.abs(v) < 10 ? "igual ao plano" : signed(v));
const signed = (v: number) => `${v >= 0 ? "+" : "−"}${brl(Math.abs(v))}`;

/** Plano salvo × o que está acontecendo, mês a mês. */
export function TrackCard({ tr, savedAt, onSave }: { tr: Track; savedAt: string; onSave: () => void }) {
  const cur = keyOf(new Date());
  const now = tr.rows.find((r) => r.month === cur);
  const ref = tr.rows.find((r) => r.month === tr.ref);
  // 15 meses por vez, sem deixar o mês atual de fora quando o plano passa de um ano
  const from = Math.max(0, tr.rows.findIndex((r) => r.month === cur) - 11);
  const shown = tr.rows.slice(from, from + 15);
  const stopped = tr.status === "parado";
  const chart = shown.map((r) => ({
    label: monthLabel(r.month, r.month.endsWith("-01")), tipLabel: monthLabel(r.month, true),
    plano: Math.round(r.planned),
    real: r.month <= cur && (r.real ?? r.projected) !== undefined ? Math.round((r.real ?? r.projected)!) : null,
    rumo: r.month >= cur && r.projected !== undefined ? Math.round(r.projected) : null,
  }));
  return (
    <section className="card">
      <div className="row-between">
        <h2>Acompanhamento</h2>
        <span className={`badge ${CLS[tr.status]}`}>{TRACK_LABEL[tr.status]}</span>
      </div>
      <div className="tk-now">
        {now && (
          <div>
            <span className="muted xsmall">Fim de {monthLabel(now.month, true)}, contas + guardado</span>
            <b>{brl(now.projected ?? now.real ?? 0)}</b>
            <span className="muted xsmall">o plano pede {brl(now.planned)}</span>
          </div>
        )}
        {stopped ? (
          <div><span className="muted xsmall">Rumo</span><span className="small">Um banco parou de mandar dados. A comparação volta quando ele atualizar.</span></div>
        ) : ref && ref.month !== now?.month && (
          <div>
            <span className="muted xsmall">Rumo para {monthLabel(ref.month, true)}</span>
            <b className={tr.diff < -SLACK ? "neg" : tr.diff > 150 ? "pos" : ""}>{near(tr.diff)}</b>
            <span className="muted xsmall">já com as compras da próxima fatura</span>
          </div>
        )}
      </div>
      <div className="chart">
        <ResponsiveContainer width="100%" height={200}>
          <LineChart data={chart}>
            <CartesianGrid vertical={false} stroke={C.grid} />
            <XAxis dataKey="label" {...axisProps} fontSize={10} interval={1} />
            <YAxis {...axisProps} tickFormatter={yFmt} width={34} domain={["auto", "auto"]} />
            <ReferenceLine y={0} stroke={C.axis} strokeDasharray="3 3" />
            <Tooltip content={<ChartTip />} cursor={{ stroke: C.axis }} />
            <Legend iconType="plainline" iconSize={16} wrapperStyle={{ fontSize: 12 }} />
            <Line animationDuration={500} dataKey="plano" name="Plano" stroke={C.s1} strokeWidth={2} strokeDasharray="5 4" dot={false} />
            <Line animationDuration={500} dataKey="real" name="Aconteceu" stroke={C.s2} strokeWidth={2.5} dot={{ r: 3 }} />
            <Line animationDuration={500} dataKey="rumo" name="No rumo atual" stroke={C.s3} strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="note" open={tr.rows.some((r) => r.real !== undefined)}>
        <summary className="small">Mês a mês: plano e realidade</summary>
        <div className="tk-table">
          <b>Fim de</b><b>Plano</b><b>Real</b><b>Diferença</b>
          {shown.map((r) => {
            const v = r.real ?? r.projected;
            const d = v === undefined ? 0 : v - r.planned;
            return [
              <span key={`${r.month}a`} className="cap">{monthLabel(r.month, true)}</span>,
              <span key={`${r.month}b`}>{brl(r.planned, true)}</span>,
              <span key={`${r.month}c`} className={r.real === undefined ? "muted" : ""}>{v === undefined ? "" : brl(v, true)}</span>,
              <span key={`${r.month}d`} className={r.real === undefined ? "muted" : d < -SLACK ? "neg" : "pos"}>{r.real !== undefined && (d >= -SLACK ? "✓ " : "✕ ")}{Math.abs(d) < 1 ? "0" : signed(Math.round(d)).replace(",00", "")}</span>,
            ];
          })}
        </div>
        <p className="muted xsmall">Em cinza, a previsão do app para os meses que ainda não fecharam.</p>
      </details>
      {tr.changed && (
        <div className="tk-changed">
          <span className="small">Você mudou o plano depois de salvar. Salve de novo para comparar com a versão atual.</span>
          <button className="chip on" onClick={onSave}>Salvar</button>
        </div>
      )}
      <div className="row-between tk-foot">
        <span className="muted xsmall">Plano salvo em {savedAt.split("-").reverse().join("/")}</span>
        <button className="link" onClick={() => { if (confirm("Trocar o plano de referência pelo de agora? Os meses que já passaram continuam no histórico.")) onSave(); }}>salvar de novo</button>
      </div>
    </section>
  );
}

export function TipsCard({ tips }: { tips: Tip[] }) {
  if (!tips.length) return null;
  return (
    <section className="card">
      <h2>O que fazer agora</h2>
      <ul className="ins">
        {tips.map((i) => (
          <li key={i.title} className={i.level}>
            <span className="ins-ic">{{ bad: "⚠", warn: "▲", good: "✓", info: "•" }[i.level]}</span>
            <div><b>{i.title}</b><span className="muted xsmall">{i.text}</span></div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Quanto ainda cabe no mês sem sair do plano. */
export function BudgetCard({ data, settings }: { data: FinanceData; settings: Settings }) {
  const b = useMemo(() => monthBudget(data, settings), [data, settings]);
  if (!b) return null;
  if (b.starts)
    return (
      <section className="card">
        <h2>Seu limite a partir do mês que vem</h2>
        <div className="bd-n"><b>{brl(b.limit)}</b><span className="muted small">uns {brl(b.perDay)} por dia</span></div>
        <p className="muted xsmall">Mercado, restaurante, combustível, compras e Pix do dia a dia{b.extra > 0 ? `, já com ${brl(b.extra)} do que você planejou` : ""}. Sua média tem sido {brl(b.avg)}. Contas fixas, parcelas e vale ficam fora.</p>
      </section>
    );
  const used = b.limit > 0 ? b.spent / b.limit : 1;
  const n = new Date();
  const passed = n.getDate() / new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate();
  const cls = b.left < 0 ? "bad" : used > passed + 0.1 ? "warn" : "ok";
  return (
    <section className="card">
      <div className="row-between"><h2>Quanto ainda cabe este mês</h2><span className={`badge ${cls}`}>{b.left < 0 ? "passou" : cls === "warn" ? "acelerado" : "no ritmo"}</span></div>
      <div className="bd-n">
        <b className={b.left < 0 ? "neg" : ""}>{b.left < 0 ? `${brl(-b.left)} a mais` : `${brl(b.perDay)} por dia`}</b>
        <span className="muted small">{b.left < 0 ? "que o limite do plano" : `restam ${brl(b.left)} para ${b.days} ${b.days === 1 ? "dia" : "dias"}`}</span>
      </div>
      <div className="bd-track"><div className={cls} style={{ width: `${Math.min(100, used * 100)}%` }} /><i style={{ left: `${passed * 100}%` }} /></div>
      <p className="muted xsmall">Gastou {brl(b.spent)} de {brl(b.limit)}{b.extra > 0 ? ` (com ${brl(b.extra)} do que você planejou)` : ""}. O traço marca o dia de hoje. Contas fixas, parcelas e vale ficam fora.</p>
    </section>
  );
}

/** Próximos vencimentos, em ordem. */
export function DuesCard({ data, settings }: { data: FinanceData; settings: Settings }) {
  const [all, setAll] = useState(false);
  const dues = useMemo(() => nextDues(data, settings), [data, settings]);
  if (!dues.length) return null;
  const list = all ? dues : dues.slice(0, 5);
  return (
    <section className="card">
      <div className="row-between"><h2>Próximos vencimentos</h2><b>{brl(dues.reduce((x, d) => x + d.value, 0))}</b></div>
      <p className="muted xsmall">Nos próximos 45 dias. As faturas mostram o que já está lançado.</p>
      <ul className="dues">
        {list.map((d, i) => (
          <li key={i}>
            <span className="due-d"><b>{d.date.slice(8)}</b>{new Date(`${d.date}T12:00:00`).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "")}</span>
            <span className="due-n">{d.label}</span>
            <b>{brl(d.value)}</b>
          </li>
        ))}
      </ul>
      {dues.length > 5 && <button className="link ins-more" onClick={() => setAll((v) => !v)}>{all ? "mostrar menos" : `ver mais ${dues.length - 5}`}</button>}
    </section>
  );
}

/** Resumo do acompanhamento para a primeira tela. */
export function PlanMini({ data, settings, onOpen }: { data: FinanceData; settings: Settings; onOpen: () => void }) {
  const plan = settings.plan || EMPTY_PLAN;
  const tr = useMemo(() => {
    if (!plan.baseline) return null;
    const cur = keyOf(new Date());
    const base = planBase(data, settings, plan.meetGoals ?? false);
    return track(data, plan, simulate(base, plan.debts.map((d) => payoffOf(d, data, cur))).rows);
  }, [data, settings, plan]);
  if (!tr) return null;
  const now = tr.rows.find((r) => r.month === keyOf(new Date()));
  return (
    <button className="card tk-mini" onClick={onOpen}>
      <span className="row-between"><b>Seu plano</b><span className={`badge ${CLS[tr.status]}`}>{TRACK_LABEL[tr.status]}</span></span>
      <span className="muted xsmall">
        {now && tr.status !== "parado" ? `Fim de ${monthLabel(now.month, true)}: ${brl(now.projected ?? now.real ?? 0)} (o plano pede ${brl(now.planned)}). ` : ""}
        {tr.status === "parado" ? "Um banco parou de mandar dados, então não dá para comparar." : `Rumo para ${monthLabel(tr.ref, true)}: ${near(tr.diff)}.`} Ver ›
      </span>
    </button>
  );
}
