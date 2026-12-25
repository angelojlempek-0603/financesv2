"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { FinanceData, Transaction } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { brl, catPt, isFuture, isInternal, monthLabel } from "@/lib/analytics";
import { addMonths, cleanName, installmentKey, keyOf } from "@/lib/forecast";
import { EMPTY_PLAN, personKey } from "@/lib/debt";
import { pixPeople } from "@/lib/plan";
import { HOUSE, TRAVEL, buyDay, plainCat } from "@/lib/cats";

const iso = (d: Date) => `${keyOf(d)}-${String(d.getDate()).padStart(2, "0")}`;
const nice = (n: string) => n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

/** Marca de uma vez os gastos de uma viagem que alguém vai devolver. */
export default function TripSheet({ data, settings, setSettings, group, onClose }: {
  data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void; group?: string; onClose: () => void;
}) {
  const marks = settings.reimb || {};
  const mine = group ? Object.entries(marks).filter(([, m]) => m.group === group && !m.off) : [];
  const refunders = settings.plan?.refunders || [];
  const people = useMemo(() => pixPeople(data).filter((p) => !refunders.some((r) => personKey(r.who) === p.who)), [data]); // eslint-disable-line
  const today = new Date();
  const mineDates = mine.map(([id]) => data.transactions.find((t) => t.id === id)).filter(Boolean).map((t) => t!.purchaseDate || t!.date.slice(0, 10)).sort();
  const [name, setName] = useState(group || "");
  const [from, setFrom] = useState(mineDates[0] || iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7)));
  const [to, setTo] = useState(mineDates[mineDates.length - 1] || iso(today));
  const [who, setWho] = useState(mine[0]?.[1].who ? personKey(mine[0][1].who!) : refunders[0] ? personKey(refunders[0].who) : "");
  const [month, setMonth] = useState(mine[0]?.[1].month || addMonths(keyOf(today), 1));
  const [picked, setPicked] = useState<Record<string, boolean>>(Object.fromEntries(mine.map(([id]) => [id, true])));

  const fixed = new Set(settings.bills.map((b) => cleanName(b.name).toUpperCase()));
  const type = new Map(data.accounts.map((a) => [a.id, a]));
  const list = useMemo(() => {
    const seen = new Set<string>();
    const inGroup = (t: Transaction) => Boolean(group) && marks[t.id]?.group === group && !marks[t.id]?.off;
    const free = (t: Transaction) => {
      const m = marks[t.id];
      const d = buyDay(t);
      return (!m || m.off) && d >= from && d <= to && !HOUSE.test(plainCat(t)) && type.get(t.accountId)?.type !== "BENEFIT" && !fixed.has(cleanName(t.merchant || t.description).toUpperCase());
    };
    return data.transactions
      .filter((t) => t.amount < 0 && !t.id.includes("#") && !isInternal(t) && !(isFuture(t) && !t.purchaseDate) && (inGroup(t) || free(t)))
      .sort((a, b) => a.date.localeCompare(b.date))
      .filter((t) => { if ((t.totalInstallments || 1) < 2) return true; const k = installmentKey(t); return seen.has(k) ? false : (seen.add(k), true); })
      .sort((a, b) => (a.purchaseDate || a.date).localeCompare(b.purchaseDate || b.date));
  }, [data, from, to, group]); // eslint-disable-line
  const total = (t: Transaction) => Math.abs(t.whole ?? t.amount) * ((t.totalInstallments || 1) > 1 ? t.totalInstallments! : 1);
  const on = (t: Transaction) => picked[t.id] ?? false;
  const chosen = list.filter(on);
  const pickAll = (fn: (t: Transaction) => boolean) => setPicked((p) => ({ ...p, ...Object.fromEntries(list.map((t) => [t.id, fn(t)])) }));

  const save = () => {
    const label = name.trim() || `Viagem de ${from.split("-").reverse().slice(0, 2).join("/")}`;
    setSettings((s) => {
      const reimb = { ...(s.reimb || {}) };
      if (group) for (const [id, m] of Object.entries(reimb)) if (m.group === group) delete reimb[id];
      for (const t of chosen) reimb[t.id] = { ...(who ? { who } : {}), month, group: label, ...(marks[t.id]?.amount ? { amount: marks[t.id].amount } : {}), ...(marks[t.id]?.got ? { got: true } : {}) };
      const known = !who || (s.plan?.refunders || []).some((r) => personKey(r.who) === who);
      const plan = known ? s.plan : { ...(s.plan || EMPTY_PLAN), refunders: [...(s.plan?.refunders || []), { who, name: nice(people.find((p) => p.who === who)?.name || who) }] };
      return { ...s, reimb, plan };
    });
    onClose();
  };

  return createPortal(
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet trip" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Gastos de uma viagem">
        <div className="sheet-grip" />
        <h2>{group ? "Editar viagem" : "Gastos de uma viagem"}</h2>
        <label className="field">Nome<input value={name} maxLength={40} placeholder="Ex.: Barretos, janeiro" onChange={(e) => setName(e.target.value)} /></label>
        <div className="grid2">
          <label className="field">De<input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label className="field">Até<input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
          <label className="field">Quem devolve
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">não sei ainda</option>
              {refunders.map((r) => <option key={r.who} value={personKey(r.who)}>{r.name}</option>)}
              {people.map((p) => <option key={p.who} value={p.who}>{nice(p.name)}</option>)}
            </select>
          </label>
          <label className="field">Recebo em
            <select value={month} onChange={(e) => setMonth(e.target.value)}>{[...new Set([month, ...Array.from({ length: 13 }, (_, i) => addMonths(keyOf(today), i))])].sort().map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select>
          </label>
        </div>
        <div className="row-gap">
          <button className="chip" onClick={() => pickAll((t) => TRAVEL.test(plainCat(t)))}>Típicos de viagem</button>
          <button className="chip" onClick={() => pickAll(() => true)}>Todos</button>
          <button className="chip" onClick={() => pickAll(() => false)}>Nenhum</button>
        </div>
        <ul className="list trip-list">
          {list.map((t) => (
            <li key={t.id}>
              <label className="check">
                <input type="checkbox" checked={on(t)} onChange={(e) => setPicked((p) => ({ ...p, [t.id]: e.target.checked }))} />
                <span><b>{cleanName(t.description)}</b><span className="muted xsmall">{(t.purchaseDate || t.date).slice(8, 10)}/{(t.purchaseDate || t.date).slice(5, 7)}, {catPt(t.category)}{(t.totalInstallments || 1) > 1 ? `, ${t.totalInstallments}x` : ""}</span></span>
              </label>
              <b>{brl(total(t))}</b>
            </li>
          ))}
          {!list.length && <li className="muted small">Nenhum gasto neste período.</li>}
        </ul>
        <div className="trip-foot">
          <div className="row-between"><span className="small">{chosen.length} {chosen.length === 1 ? "gasto" : "gastos"}</span><b>{brl(chosen.reduce((x, t) => x + total(t), 0))}</b></div>
          <div className="grid2">
            <button className="btn" onClick={onClose}>Cancelar</button>
            <button className="btn primary" disabled={!chosen.length && !group} onClick={save}>{group && !chosen.length ? "Desfazer viagem" : "Salvar"}</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
