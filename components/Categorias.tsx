"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { FinanceData, Transaction } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { brl, catPt, isFuture, isInternal, monthKey, monthLabel } from "@/lib/analytics";
import { addMonths, cleanName, installmentKey, keyOf } from "@/lib/forecast";
import { EMPTY_PLAN, LOAN_BACK_CAT, personKey } from "@/lib/debt";
import { pixPeople } from "@/lib/plan";
import { HOUSE, TRAVEL, allMyCats, baseId, buyDay, catBudget, catItems, dropCat, plainCat, renameCat, setCat as putOver, type MyCat } from "@/lib/cats";

type SetSettings = (fn: (s: Settings) => Settings) => void;
const iso = (d: Date) => `${keyOf(d)}-${String(d.getDate()).padStart(2, "0")}`;
const plus = (n: number) => { const d = new Date(); return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
export const nice = (n: string) => n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const day = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const newCat = (): MyCat => ({ id: `c${Date.now()}`, name: "" });
const nextMonths = (sel?: string) => [...new Set([...(sel ? [sel] : []), ...Array.from({ length: 13 }, (_, i) => addMonths(keyOf(new Date()), i))])].sort();

/** Quem devolve precisa estar entre os reembolsos para o app reconhecer o Pix. */
export function withRefunder(s: Settings, who: string | undefined, name?: string): Settings["plan"] {
  if (!who || (s.plan?.refunders || []).some((r) => personKey(r.who) === personKey(who))) return s.plan;
  return { ...(s.plan || EMPTY_PLAN), refunders: [...(s.plan?.refunders || []), { who, name: name || who }] };
}

/** Nome e, se for viagem ou algo com orçamento próprio, de onde vem o orçamento. */
export function CatForm({ cat, set, settings }: { cat: MyCat; set: (p: Partial<MyCat>) => void; settings: Settings }) {
  const events = (settings.plan?.events || []).filter((e) => e.kind === "gasto" && !/^(car|home|vac)-/.test(e.id) && (e.month >= addMonths(keyOf(new Date()), -1) || e.name === cat.event));
  return (
    <>
      <label className="field">Nome da categoria<input value={cat.name} maxLength={40} placeholder="Ex.: Férias de janeiro" onChange={(e) => set({ name: e.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={Boolean(cat.apart)} onChange={(e) => set({ apart: e.target.checked || undefined, ...(e.target.checked ? { event: cat.event ?? events.find((x) => /viage/i.test(x.name))?.name } : { event: undefined, budget: undefined, end: undefined }) })} />
        <span>Tem orçamento próprio, como uma viagem<span className="muted xsmall"> (não pesa nas suas metas nem na média usada para prever)</span></span>
      </label>
      {cat.apart && (
        <div className={cat.budget !== undefined && !cat.event ? "grid2" : undefined}>
          <label className="field">Orçamento
            <select value={cat.event || (cat.budget !== undefined ? "__v" : "")} onChange={(e) => set(e.target.value === "__v" ? { event: undefined, budget: cat.budget ?? 0 } : e.target.value ? { event: e.target.value, budget: undefined } : { event: undefined, budget: undefined })}>
              <option value="">sem valor definido</option>
              {events.map((e) => <option key={e.id} value={e.name}>{e.name} do plano, {brl(e.amount)}</option>)}
              <option value="__v">outro valor</option>
            </select>
          </label>
          {cat.budget !== undefined && !cat.event && <label className="field">Valor<input type="number" inputMode="decimal" min={0} value={cat.budget || ""} placeholder="2000" onChange={(e) => set({ budget: Math.max(0, Number(e.target.value)) })} /></label>}
        </div>
      )}
      {cat.apart && (
        <label className="field">Último dia (opcional)<input type="date" value={cat.end || ""} onChange={(e) => set({ end: e.target.value || undefined })} />
          <span className="muted xsmall" style={{ fontWeight: 400 }}>Até lá o resto do orçamento fica reservado no plano, mesmo que o mês vire. Depois, o que não foi gasto volta para você.</span>
        </label>
      )}
    </>
  );
}

/** Cria ou edita uma categoria e escolhe os gastos dela. Nada entra sozinho: só o que você marcar. */
export function CatSheet({ data, settings, setSettings, cat: initial, onClose }: { data: FinanceData; settings: Settings; setSettings: SetSettings; cat?: MyCat; onClose: () => void }) {
  const [cat, setCat] = useState<MyCat>(() => initial || newCat());
  const set = (p: Partial<MyCat>) => setCat((c) => ({ ...c, ...p }));
  const was = initial?.name;
  const items = useMemo(() => (was ? catItems(data, was) : []), [data, was]);
  const [from, setFrom] = useState(items.length ? buyDay(items[items.length - 1].t) : plus(-7));
  const [to, setTo] = useState(plus(0));
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const inCat = (t: Transaction) => Boolean(was) && catPt(t.category) === was;
  const list = useMemo(() => {
    const seen = new Set<string>();
    return [...data.transactions].sort((a, b) => a.date.localeCompare(b.date))
      .filter((t) => t.amount < 0 && !t.id.includes("#") && !isInternal(t) && !(isFuture(t) && !t.purchaseDate))
      .filter((t) => inCat(t) || (buyDay(t) >= from && buyDay(t) <= to && !HOUSE.test(plainCat(t))))
      .filter((t) => { if ((t.totalInstallments || 1) < 2) return true; const k = installmentKey(t); return seen.has(k) ? false : (seen.add(k), true); })
      .sort((a, b) => buyDay(a).localeCompare(buyDay(b)));
  }, [data, from, to]); // eslint-disable-line
  const value = (t: Transaction) => Math.abs(t.whole ?? t.amount) * ((t.totalInstallments || 1) > 1 ? t.totalInstallments! : 1);
  const on = (t: Transaction) => picked[t.id] ?? inCat(t);
  const chosen = list.filter(on);
  const mine = chosen.filter((t) => !t.reimb);
  const total = mine.reduce((x, t) => x + value(t), 0);
  const pickAll = (fn: (t: Transaction) => boolean) => setPicked((p) => ({ ...p, ...Object.fromEntries(list.map((t) => [t.id, fn(t)])) }));
  const budget = catBudget(cat, settings);
  const split = Object.entries(mine.reduce<Record<string, number>>((o, t) => { const c = plainCat(t); o[c] = (o[c] || 0) + value(t); return o; }, {})).sort((a, b) => b[1] - a[1]);

  const save = () => {
    const done: MyCat = { id: cat.id.startsWith("c:") ? `c${Date.now()}` : cat.id, name: cat.name.trim(), apart: cat.apart, event: cat.event, budget: cat.budget, end: cat.apart ? cat.end : undefined };
    setSettings((s0) => {
      const s = was ? renameCat(s0, was, done.name) : s0;
      let catOverride = { ...s.catOverride };
      for (const t of list) {
        if (on(t)) catOverride = putOver(catOverride, data, t.id, done.name);
        else if (inCat(t)) catOverride = putOver(catOverride, data, t.id);
      }
      return { ...s, catOverride, myCats: [...(s.myCats || []).filter((c) => c.id !== done.id && c.name !== done.name), done] };
    });
    onClose();
  };
  const remove = () => {
    if (!confirm(`Apagar a categoria ${was}? Os gastos continuam no extrato e voltam para a categoria de antes.`)) return;
    setSettings((s) => dropCat(s, initial!));
    onClose();
  };

  return createPortal(
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet trip" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={was ? "Editar categoria" : "Nova categoria"}>
        <div className="sheet-grip" />
        <div className="row-between"><h2>{was ? "Editar categoria" : "Nova categoria"}</h2>{was && <button className="link" onClick={remove}>apagar</button>}</div>
        <CatForm cat={cat} set={set} settings={settings} />
        <div className="grid2">
          <label className="field">Mostrar gastos de<input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label className="field">até<input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        </div>
        <p className="muted xsmall">Marque os gastos desta categoria. Nada entra sozinho.</p>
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
                <span><b>{cleanName(t.description)}</b><span className="muted xsmall">{day(buyDay(t))}, {plainCat(t)}{(t.totalInstallments || 1) > 1 ? `, ${t.totalInstallments}x` : ""}{t.reimb ? ", vão te devolver" : ""}{t.originalCategory && !inCat(t) ? `, hoje em ${catPt(t.category)}` : ""}</span></span>
              </label>
              <b>{brl(value(t))}</b>
            </li>
          ))}
          {!list.length && <li className="muted small">Nenhum gasto nestas datas.</li>}
        </ul>
        {split.length > 1 && <p className="muted xsmall">{split.slice(0, 5).map(([c, v]) => `${c} ${brl(v)}`).join(", ")}</p>}
        <div className="trip-foot">
          <div className="row-between"><span className="small">{chosen.length} {chosen.length === 1 ? "gasto" : "gastos"}{budget ? `, de ${brl(budget)}` : ""}</span><b className={budget && total > budget ? "neg" : ""}>{brl(total)}</b></div>
          <div className="grid2">
            <button className="btn" onClick={onClose}>Cancelar</button>
            <button className="btn primary" disabled={!cat.name.trim()} onClick={save}>Salvar</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function CatLine({ cat, data, settings }: { cat: MyCat; data: FinanceData; settings: Settings }) {
  const items = catItems(data, cat.name);
  const cur = keyOf(new Date());
  const total = cat.apart ? items.reduce((x, y) => x + y.value, 0) : -data.transactions.filter((t) => catPt(t.category) === cat.name && !t.reimb && !isInternal(t) && !isFuture(t) && monthKey(t.date) === cur).reduce((x, t) => x + t.amount, 0);
  const budget = catBudget(cat, settings);
  return (
    <>
      <span className="row-between"><b>{cat.name}</b><b>{brl(Math.max(0, total))}</b></span>
      {budget ? <span className="meter" aria-hidden="true"><span className={total > budget ? "over" : ""} style={{ width: `${Math.min(100, (total / budget) * 100)}%` }} /></span> : null}
      <span className="muted xsmall">
        {cat.apart ? `${items.length} ${items.length === 1 ? "gasto" : "gastos"}, orçamento próprio` : "neste mês"}
        {budget ? total > budget ? `, passou ${brl(total - budget)}` : `, restam ${brl(budget - total)} de ${brl(budget)}` : ""}
        {cat.apart && cat.end ? `, até ${day(cat.end)}` : ""}
      </span>
    </>
  );
}

/** O lugar das suas categorias, na aba Gastos. */
export function CatsCard({ data, settings, setSettings }: { data: FinanceData; settings: Settings; setSettings: SetSettings }) {
  const [open, setOpen] = useState<MyCat | "new" | null>(null);
  const cats = useMemo(() => allMyCats(data, settings).reverse(), [data, settings]);
  return (
    <section className="card">
      <div className="row-between"><h2>Suas categorias</h2><button className="chip" onClick={() => setOpen("new")}>＋ Nova</button></div>
      <p className="muted xsmall">Crie as que quiser, inclusive uma para cada viagem. Para trocar a categoria de vários gastos, vá em Extrato, Lista, e toque em "Selecionar".</p>
      {cats.length > 0 && <div className="tag-list">{cats.map((c) => <button key={c.id} className="tag-line" onClick={() => setOpen(c)}><CatLine cat={c} data={data} settings={settings} /></button>)}</div>}
      {open && <CatSheet data={data} settings={settings} setSettings={setSettings} cat={open === "new" ? undefined : open} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** No Resumo, enquanto a viagem acontece: quanto já foi do orçamento. */
export function TripMini({ data, settings, setSettings }: { data: FinanceData; settings: Settings; setSettings: SetSettings }) {
  const [open, setOpen] = useState<MyCat | null>(null);
  const live = (settings.myCats || []).filter((c) => {
    if (!c.apart || !catBudget(c, settings) || (c.end && plus(-7) > c.end)) return false;
    const month = settings.plan?.events.find((e) => e.name === c.event && e.kind === "gasto")?.month;
    const last = catItems(data, c.name)[0];
    return month === keyOf(new Date()) || Boolean(last && buyDay(last.t) >= plus(-10));
  });
  if (!live.length) return null;
  return (
    <>
      {live.map((c) => <button key={c.id} className="card tag-line" onClick={() => setOpen(c)}><CatLine cat={c} data={data} settings={settings} /></button>)}
      {open && <CatSheet data={data} settings={settings} setSettings={setSettings} cat={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Seleção de vários gastos numa lista: troca a categoria ou marca como reembolsável. */
export function useBulk(data: FinanceData, settings: Settings, setSettings: SetSettings) {
  const [sel, setSel] = useState<Record<string, Transaction> | null>(null);
  const [sheet, setSheet] = useState<"cat" | "back" | null>(null);
  const [draft, setDraft] = useState<MyCat | null>(null);
  const [who, setWho] = useState("");
  const [month, setMonth] = useState(addMonths(keyOf(new Date()), 1));
  const [group, setGroup] = useState("");
  const mine = useMemo(() => allMyCats(data, settings), [data, settings]);
  const cats = useMemo(() => [...new Set([...(settings.plan?.debts.length ? [LOAN_BACK_CAT] : []), ...data.transactions.map((t) => catPt(t.category))])].filter((c) => !mine.some((m) => m.name === c)).sort(), [data, mine]);
  const refunders = settings.plan?.refunders || [];
  const people = useMemo(() => pixPeople(data).filter((p) => !refunders.some((r) => personKey(r.who) === p.who)), [data, settings.plan]); // eslint-disable-line
  const picked = Object.values(sel || {});
  const ids = picked.map((t) => baseId(t.id));
  const done = () => { setSheet(null); setDraft(null); setSel(null); setGroup(""); };
  const toggle = (t: Transaction) => setSel((s) => { const n = { ...(s || {}) }; if (n[t.id]) delete n[t.id]; else n[t.id] = t; return n; });
  const putCat = (name: string, made?: MyCat) => {
    setSettings((s) => ({ ...s, catOverride: ids.reduce((o, x) => putOver(o, data, x, name), s.catOverride), ...(made ? { myCats: [...(s.myCats || []).filter((c) => c.name !== made.name), made] } : {}) }));
    done();
  };
  const putBack = (yes: boolean) => {
    setSettings((s) => {
      const reimb = { ...(s.reimb || {}) };
      for (const x of ids) if (yes) reimb[x] = { ...(who ? { who } : {}), month, ...(group.trim() ? { group: group.trim() } : {}) }; else delete reimb[x];
      return { ...s, reimb, plan: yes ? withRefunder(s, who || undefined, nice(people.find((p) => p.who === who)?.name || who)) : s.plan };
    });
    done();
  };

  const button = <button className={`chip ${sel ? "on" : ""}`} onClick={() => setSel(sel ? null : {})}>{sel ? "Cancelar" : "Selecionar"}</button>;
  const n = `${picked.length} ${picked.length === 1 ? "gasto" : "gastos"}`;
  const bar = sel && typeof document !== "undefined" ? createPortal(
    <>
      <div className="bulk" role="toolbar" aria-label="Gastos selecionados">
        <span className="small"><b>{n}</b>{picked.length ? <><br />{brl(Math.abs(picked.reduce((x, t) => x + t.amount, 0)))}</> : ""}</span>
        <span className="row-gap" style={{ marginTop: 0 }}>
          <button className="chip on" disabled={!picked.length} onClick={() => setSheet("cat")}>Categoria</button>
          <button className="chip" disabled={!picked.length} onClick={() => { setWho(refunders[0] ? personKey(refunders[0].who) : ""); setSheet("back"); }}>Vão me devolver</button>
        </span>
      </div>
      {sheet && (
        <div className="sheet-bg" onClick={() => setSheet(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={sheet === "cat" ? "Trocar categoria" : "Marcar como reembolsável"}>
            <div className="sheet-grip" />
            <h2>{sheet === "cat" ? `Categoria de ${n}` : `Vão me devolver ${n}`}</h2>
            {sheet === "cat" && !draft && (
              <>
                <div className="tag-pick">
                  {mine.map((c) => <button key={c.id} className="chip" onClick={() => putCat(c.name)}>{c.name}</button>)}
                  <button className="chip on" onClick={() => setDraft(newCat())}>＋ Nova categoria</button>
                </div>
                <label className="field">Ou uma das outras
                  <select value="" onChange={(e) => e.target.value && putCat(e.target.value)}><option value="">escolha</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</select>
                </label>
              </>
            )}
            {sheet === "cat" && draft && (
              <>
                <CatForm cat={draft} set={(p) => setDraft((c) => ({ ...c!, ...p }))} settings={settings} />
                <div className="grid2"><button className="btn" onClick={() => setDraft(null)}>Voltar</button><button className="btn primary" disabled={!draft.name.trim()} onClick={() => putCat(draft.name.trim(), { ...draft, name: draft.name.trim() })}>Criar e usar</button></div>
              </>
            )}
            {sheet === "back" && (
              <>
                <div className="grid2">
                  <label className="field">Quem devolve
                    <select value={who} onChange={(e) => setWho(e.target.value)}>
                      <option value="">não sei ainda</option>
                      {refunders.map((r) => <option key={r.who} value={personKey(r.who)}>{r.name}</option>)}
                      {people.map((p) => <option key={p.who} value={p.who}>{nice(p.name)}</option>)}
                    </select>
                  </label>
                  <label className="field">Recebo em<select value={month} onChange={(e) => setMonth(e.target.value)}>{nextMonths(month).map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select></label>
                </div>
                <label className="field">Juntar com um nome (opcional)<input value={group} maxLength={40} placeholder="Ex.: Barretos, janeiro" onChange={(e) => setGroup(e.target.value)} /></label>
                {picked.some((t) => t.reimb) && <button className="link" onClick={() => putBack(false)}>desmarcar: eu mesmo pago</button>}
                <div className="grid2"><button className="btn" onClick={() => setSheet(null)}>Cancelar</button><button className="btn primary" onClick={() => putBack(true)}>Marcar</button></div>
              </>
            )}
          </div>
        </div>
      )}
    </>,
    document.body,
  ) : null;
  return { selecting: Boolean(sel), has: (t: Transaction) => (sel ? Boolean(sel[t.id]) : undefined), toggle, button, bar };
}
