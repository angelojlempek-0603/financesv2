"use client";

import { Fragment, useMemo, useState } from "react";
import type { FinanceData } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { brl, monthLabel } from "@/lib/analytics";
import { focusOf, type GoalRoom, type Place } from "@/lib/focus";

const r0 = (v: number) => brl(Math.round(v)).replace(/,00$/, "");
const often = (n: number) => (n < 0.9 ? "às vezes" : `${Math.round(n)}x por mês`);

/** A primeira resposta do Resumo: quanto dá para gastar por dia, em qual meta, e onde segurar. */
export function FocusCard({ data, settings, onOpen, onGoals }: { data: FinanceData; settings: Settings; onOpen: (category: string) => void; onGoals: () => void }) {
  const f = useMemo(() => focusOf(data, settings), [data, settings]);
  const [open, setOpen] = useState<string | null>(null);
  if (!f) return null;
  const { budget: b, pace: p } = f;
  const total = new Date(Number(f.month.slice(0, 4)), Number(f.month.slice(5)), 0).getDate();
  const live = Boolean(b && !b.starts) || (!b && f.days <= total);
  const passed = live ? (total - f.days + 1) / total : 0;
  const used = b && p && p.total > 0 ? b.spent / p.total : 0;
  const cls = !b || !p ? "ok" : b.left < 0 || p.left < 0 ? "bad" : p.mood === "segure" ? "warn" : "ok";
  const tight = Boolean(b && p && p.total < b.limit - 30);
  const name = new Date(`${f.month}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long" });
  const say = !b || !p || b.starts ? null
    : p.left < 0 ? <><b>Segure.</b> O mês já passou {r0(-p.left)} do que o salário paga{b.left > 0 ? `. O que vier agora sai do guardado: até ${r0(b.left)}, ainda cabe no plano` : ", e também do limite do plano"}.</>
    : p.mood === "segure" ? <><b>Segure um pouco.</b> Você está {r0(-p.ahead)} acima do previsto até hoje. {p.rest < f.days ? `Com ${p.rest} ${p.rest === 1 ? "dia" : "dias"} sem gastar, volta ao ritmo` : `Por isso o valor do dia caiu de ${r0(p.base)} para ${r0(p.perDay)}`}.</>
    : p.mood === "folga" ? <><b>Você está com folga.</b> Gastou {r0(p.ahead)} a menos que o previsto até hoje. O valor do dia subiu de {r0(p.base)} para {r0(p.perDay)}.</>
    : <><b>No ritmo.</b> O gasto até hoje está perto do previsto.</>;
  return (
    <section className="card">
      <div className="row-between">
        <h2>{b?.starts ? `Quanto gastar em ${name}` : "Quanto posso gastar"}</h2>
        {b && p && !b.starts && <span className={`badge ${cls}`}>{cls === "bad" ? "passou" : p.mood === "segure" ? "segure" : p.mood === "folga" ? "com folga" : "no ritmo"}</span>}
      </div>
      {b && p && (
        <>
          <div className="bd-n">
            <b className={p.left < 0 ? "neg" : ""}>{p.left < 0 ? `${r0(-p.left)} a mais` : `${r0(p.perDay)} por dia`}</b>
            <span className="muted small">{p.left < 0 ? "que o mês paga" : `${b.starts ? "são" : "restam"} ${r0(p.left)} para ${f.days} ${f.days === 1 ? "dia" : "dias"}`}</span>
          </div>
          {!b.starts && <div className="bd-track"><div className={cls} style={{ width: `${Math.min(100, Math.max(0, used) * 100)}%` }} /><i style={{ left: `${passed * 100}%` }} /></div>}
          {say && <p className="small fc-say">{say}</p>}
          {!b.starts && <p className="muted xsmall">Hoje: {r0(p.today)}. Média dos últimos 7 dias: {r0(p.week)} por dia. No mês: {r0(b.spent)} de {r0(p.total)}, e o traço marca o dia de hoje.</p>}
          <details className="note">
            <summary className="xsmall muted">De onde vem esse valor</summary>
            <p className="muted xsmall note">
              {tight ? `É o que o salário paga depois do custo fixo e de ${r0(p.parcels)} em parcelas já feitas. ` : `Já fora o custo fixo e ${r0(p.parcels)} em parcelas já feitas. `}
              {tight && b.left > 0 ? `Usando o guardado, o plano aguenta até ${r0(p.top)} por dia. ` : ""}
              {b.starts ? `Sua média é ${r0(b.avg / 30.4)} por dia. ` : ""}Cada gasto sai daqui e também da meta dele. O que você marca como "vão me devolver" não conta.
            </p>
          </details>
        </>
      )}

      {f.rooms.length > 0 && (
        <>
          <h3 className="fc-h">Em cada meta</h3>
          <ul className="fc-list">{f.rooms.map((r) => <Row key={r.category} r={r} passed={passed} open={open === r.category} toggle={() => setOpen(open === r.category ? null : r.category)} onOpen={() => onOpen(r.category)} />)}</ul>
        </>
      )}

      {f.free.length > 0 && (
        <details className="note">
          <summary className="small">Onde mais dá para mexer</summary>
          <p className="muted xsmall note">Gastos sem meta, pela média dos últimos 3 meses. Baixar aqui dá folga nas metas de cima.</p>
          <ul className="fc-list">
            {f.free.map((x) => (
              <li key={x.category}>
                <button className="fc-row" onClick={() => onOpen(x.category)}>
                  <span className="row-between"><b>{x.category}</b><b>{r0(x.avg)}</b></span>
                  <span className="muted xsmall">{x.places.map((p) => `${p.name} ${r0(p.perMonth)}`).join(", ")}</span>
                </button>
              </li>
            ))}
          </ul>
          <button className="link" onClick={onGoals}>Criar meta</button>
        </details>
      )}

      {f.ahead.length > 0 && (
        <details className="note">
          <summary className="small">Por dia nos próximos meses</summary>
          <p className="muted xsmall note">Parcelas é o que as compras já feitas tomam da fatura seguinte. Se paga é o gasto por dia que o salário cobre sem usar o guardado. Limite é o máximo do seu plano.</p>
          <div className="ftable four">
            <b className="ft-m">Mês</b><b>Parcelas</b><b>Se paga</b><b>Limite</b>
            {f.ahead.map((a) => (
              <Fragment key={a.month}><span className="ft-m">{monthLabel(a.month)}</span><span>{r0(a.parcels)}</span><span className={a.self >= a.top ? "pos" : ""}>{r0(a.self)}</span><span>{r0(a.top)}</span></Fragment>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

function Row({ r, passed, open, toggle, onOpen }: { r: GoalRoom; passed: number; open: boolean; toggle: () => void; onOpen: () => void }) {
  const w = (v: number) => `${Math.min(100, Math.max(0, (v / r.limit) * 100))}%`;
  return (
    <li>
      <button className="fc-row" onClick={toggle} aria-expanded={open}>
        <span className="row-between"><b>{r.category}</b><b className={r.left < 0 ? "neg" : ""}>{r.left < 0 ? `${r0(-r.left)} a mais` : `${r0(r.perDay)} por dia`}</b></span>
        <span className="fc-bar"><i className="parc" style={{ width: w(r.parcels) }} /><i className={r.status} style={{ width: w(r.spent) }} />{passed > 0 && <u style={{ left: `${passed * 100}%` }} />}</span>
        <span className="muted xsmall">
          {r.left < 0 ? (r.spent <= 0 ? "As parcelas já tomam a meta inteira: sem compra nova. " : `Gastou ${r0(r.spent)} de ${r0(r.limit)}. `) : `Restam ${r0(r.left)} de ${r0(r.limit)}${r.ticket > 0 ? (r.trips > 0 ? `, cerca de ${r.trips} ${r.trips === 1 ? "compra" : "compras"} de ${r0(r.ticket)}` : `, menos que uma compra de ${r0(r.ticket)}`) : ""}. `}
          {r.parcels > 0.5 ? `${r0(r.parcels)} já são parcelas.` : ""}
        </span>
      </button>
      {open && (
        <div className="fc-open">
          <p className="muted xsmall">Média de {r0(r.avg)} por mês, para uma meta de {r0(r.limit)}{r.avg > r.limit ? `: precisa baixar ${r0(r.avg - r.limit)}` : ""}. Onde mais pesou nos últimos 3 meses:</p>
          <Places list={r.places} />
          <button className="link" onClick={onOpen}>Ver os gastos</button>
        </div>
      )}
    </li>
  );
}

function Places({ list }: { list: Place[] }) {
  return <ul className="fc-places">{list.map((p) => <li key={p.name}><span>{p.name}<small className="muted"> {often(p.times)}</small></span><b>{r0(p.perMonth)}</b></li>)}</ul>;
}
