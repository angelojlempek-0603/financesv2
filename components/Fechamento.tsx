"use client";

import { useMemo, useState } from "react";
import type { FinanceData } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { brl, monthLabel } from "@/lib/analytics";
import { addMonths, cleanName, keyOf } from "@/lib/forecast";
import { closing, closingMonth } from "@/lib/closing";
import { Money, Stat } from "./ui";

const up = (x: string) => x[0].toUpperCase() + x.slice(1);
const long = (m: string) => up(new Date(`${m}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }));
const signed = (v: number) => `${v >= 0 ? "+" : "−"}${brl(Math.abs(v))}`;
const nice = (n: string) => (n === n.toUpperCase() ? n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : n);

export default function Fechamento({ data, settings }: { data: FinanceData; settings: Settings }) {
  const cur = keyOf(new Date());
  const [month, setMonth] = useState(closingMonth());
  const [all, setAll] = useState(false);
  const c = useMemo(() => closing(data, settings, month), [data, settings, month]);
  const hasPrev = useMemo(() => closing(data, settings, addMonths(month, -1)) !== null, [data, settings, month]);
  if (!c) return <section className="card"><p className="muted">Ainda não há dados deste mês.</p></section>;
  const max = Math.max(1, ...c.cats.map((x) => Math.abs(x.diff)));
  const cats = all ? c.cats : c.cats.slice(0, 6);
  return (
    <>
      <section className="card hero metas-hero">
        <div className="row-between">
          <button className="hero-nav" onClick={() => setMonth(addMonths(month, -1))} disabled={!hasPrev} aria-label="Mês anterior">‹</button>
          <span className="hero-k">{long(month)}</span>
          <button className="hero-nav" onClick={() => setMonth(addMonths(month, 1))} disabled={month >= cur} aria-label="Próximo mês">›</button>
        </div>
        <Money v={Math.abs(c.result)} className="hero-n" />
        <span className="hero-sub">{c.result >= 0 ? "sobraram" : "saíram a mais do que entrou"}{c.partial ? `, até o dia ${c.day}` : ""}</span>
        <div className="stats3">
          <Stat label="Entrou" value={brl(c.received, true)} />
          <Stat label="Saiu" value={brl(c.bankSpent + c.cardPaid, true)} sub="contas e faturas" />
          <Stat label={c.partial ? "Tem hoje" : "Ficou com"} value={brl(c.pot, true)} sub={`${signed(Math.round(c.potChange)).replace(",00", "")} no mês`} />
        </div>
      </section>

      <section className="card">
        <h2>{c.partial ? "Como o mês está indo" : "Em poucas palavras"}</h2>
        <ul className="ins">
          {c.notes.map((i) => (
            <li key={i.title} className={i.level}>
              <span className="ins-ic">{{ bad: "⚠", warn: "▲", good: "✓", info: "•" }[i.level]}</span>
              <div><b>{i.title}</b>{i.text && <span className="muted xsmall">{i.text}</span>}</div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>O que mudou em relação à média</h2>
        <p className="muted xsmall">Média dos 3 meses anteriores{c.partial ? `, também até o dia ${c.day}` : ""}. Para a esquerda gastou menos, para a direita gastou mais.</p>
        <div className="cl-cats">
          {cats.map((x) => (
            <div key={x.category} className="cl-cat">
              <div className="row-between">
                <b>{x.category}</b>
                <b className={x.diff > 0 ? "neg" : "pos"}>{signed(x.diff)}</b>
              </div>
              <div className="cl-bar" aria-hidden="true"><i className={x.diff > 0 ? "up" : "down"} style={{ width: `${(Math.abs(x.diff) / max) * 50}%` }} /></div>
              <span className="muted xsmall">{x.total < 0 ? `estorno de ${brl(-x.total)}` : brl(x.total)} no mês, média {brl(x.avg)}</span>
            </div>
          ))}
        </div>
        {c.cats.length > 6 && <button className="link ins-more" onClick={() => setAll((v) => !v)}>{all ? "mostrar menos" : `ver mais ${c.cats.length - 6}`}</button>}
        {c.outliers.length > 0 && (
          <p className="muted xsmall note">Fora da comparação, por ser fora do comum ou já estar no seu plano: {c.outliers.map((t) => `${nice(cleanName(t.description))}, ${brl(-t.amount)} em ${monthLabel(t.date.slice(0, 7))}`).join("; ")}.</p>
        )}
        {c.trips.map((t) => <p key={t.name} className="muted xsmall note">{t.name}: {brl(t.total)}, com orçamento próprio. Fica fora desta comparação e das metas.</p>)}
        {c.back > 0 && <p className="muted xsmall note">O total do mês já desconta {brl(c.back)} de reembolsos que voltaram para você.</p>}
        {c.benefit > 0 && <p className="muted xsmall note">O vale ({brl(c.benefit)}) fica fora desta comparação.</p>}
      </section>

      {c.goals.length > 0 && (
        <section className="card">
          <h2>Metas</h2>
          <ul className="list">
            {c.goals.map((g) => (
              <li key={g.category}>
                <div><b>{g.spent <= g.limit ? "✓" : "✕"} {g.category}</b><span className="muted xsmall">{brl(g.spent)} de {brl(g.limit)}</span></div>
                <b className={g.spent <= g.limit ? "pos" : "neg"}>{g.spent <= g.limit ? `${c.partial ? "restam" : "sobraram"} ${brl(g.limit - g.spent)}` : `+${brl(g.spent - g.limit)}`}</b>
              </li>
            ))}
          </ul>
        </section>
      )}

      {c.installments.length > 0 && (
        <section className="card">
          <div className="row-between"><h2>Parcelas que começaram</h2><b>{brl(c.installments.reduce((x, i) => x + i.value, 0))}/mês</b></div>
          <ul className="list">
            {c.installments.map((i) => <li key={i.id}><div><b>{nice(i.name)}</b><span className="muted xsmall">{i.n}x de {brl(i.value)}</span></div><b>{brl(i.value * i.n)}</b></li>)}
          </ul>
        </section>
      )}

      {c.bills.length > 0 && (
        <section className="card">
          <h2>Contas fixas que mudaram</h2>
          <ul className="list">
            {c.bills.map((b) => (
              <li key={b.name}><div><b>{nice(b.name)}</b><span className="muted xsmall">{brl(b.before)} em {monthLabel(addMonths(month, -1))} → {brl(b.now)}</span></div><b className={b.now > b.before ? "neg" : "pos"}>{signed(b.now - b.before)}</b></li>
            ))}
          </ul>
        </section>
      )}

      {c.biggest.length > 0 && (
        <section className="card">
          <h2>Maiores gastos</h2>
          <p className="muted xsmall">Sem contas fixas e financiamento.</p>
          <ul className="list">
            {c.biggest.map((t) => (
              <li key={t.id}><div><b>{nice(cleanName(t.description))}</b><span className="muted xsmall">{new Date(t.date).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}{(t.totalInstallments || 0) > 1 ? ` · 1ª de ${t.totalInstallments} parcelas` : ""}</span></div><b>{brl(-t.amount)}</b></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Nos primeiros dias do mês, avisa no Resumo que o mês anterior fechou. */
export function ClosingMini({ data, settings, onOpen }: { data: FinanceData; settings: Settings; onOpen: () => void }) {
  const show = new Date().getDate() <= 10;
  const c = useMemo(() => (show ? closing(data, settings, closingMonth()) : null), [data, settings, show]);
  if (!c) return null;
  return (
    <button className="card tk-mini" onClick={onOpen}>
      <b>{up(new Date(`${c.month}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long" }))} fechou</b>
      <span className="muted xsmall">{c.result >= 0 ? `Sobraram ${brl(c.result)}` : `Saíram ${brl(-c.result)} a mais do que entrou`}. {c.notes[0]?.title}. Ver fechamento ›</span>
    </button>
  );
}
