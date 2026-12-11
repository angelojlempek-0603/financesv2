"use client";

import { useMemo, useState } from "react";
import type { FinanceData, Transaction } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { accountMap, brl, catPt, isInternal, monthKey, monthLabel } from "@/lib/analytics";
import { addMonths, cardForecast, detectRecurring, keyOf } from "@/lib/forecast";
import { TxRow } from "./ui";

const WEEK = ["D", "S", "T", "Q", "Q", "S", "S"];
const short = (v: number) =>
  v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: v >= 10000 ? 0 : 1 })}k` : Math.round(v).toLocaleString("pt-BR");

interface Scheduled { label: string; value: number; kind: "fatura" | "fixa" | "manual" | "entrada" | "parcela" }

export default function Calendario({ data, settings, onEdit }: { data: FinanceData; settings: Settings; onEdit: (t: Transaction) => void }) {
  const today = new Date();
  const todayKey = keyOf(today);
  const [month, setMonth] = useState(todayKey);
  const [sel, setSel] = useState<string | null>(today.toISOString().slice(0, 10));
  const [showInternal, setShowInternal] = useState(false);
  const accs = accountMap(data.accounts);

  // transações por dia
  const byDay = useMemo(() => {
    const m = new Map<string, Transaction[]>();
    for (const t of data.transactions) {
      const d = localDay(t.date);
      if (!m.has(d)) m.set(d, []);
      m.get(d)!.push(t);
    }
    return m;
  }, [data]);

  // contas previstas (de hoje em diante)
  const scheduled = useMemo(() => {
    const m = new Map<string, Scheduled[]>();
    const push = (d: string, s: Scheduled) => {
      if (d < isoDay(today)) return;
      if (!m.has(d)) m.set(d, []);
      m.get(d)!.push(s);
    };
    const horizon = Array.from({ length: 13 }, (_, i) => addMonths(todayKey, i));
    for (const c of cardForecast(data, settings, 12))
      for (const b of c.bills) if (b.total > 0) push(isoDay(b.dueDate), { label: `Fatura ${c.account.name}`, value: b.total, kind: "fatura" });
    const rec = detectRecurring(data).filter((r) => !settings.ignoredRecurring.includes(r.key) && (r.income || r.source === "bank"));
    for (const r of rec)
      for (const mk of horizon) {
        if (mk === todayKey && r.paidThisMonth) continue;
        push(isoDay(dayOf(mk, r.day)), { label: r.name, value: r.amount, kind: r.income ? "entrada" : "fixa" });
      }
    for (const b of settings.bills) {
      if (b.repeat === "once" && b.date) push(b.date, { label: b.name, value: b.amount, kind: "manual" });
      if (b.repeat === "monthly")
        for (const mk of horizon) if (!b.until || mk <= b.until) push(isoDay(dayOf(mk, b.dueDay ?? 1)), { label: b.name, value: b.amount, kind: "manual" });
    }
    return m;
  }, [data, settings]); // eslint-disable-line

  const [y, mo] = month.split("-").map(Number);
  const first = new Date(y, mo - 1, 1);
  const nDays = new Date(y, mo, 0).getDate();
  const cells: (string | null)[] = [...Array(first.getDay()).fill(null)];
  for (let d = 1; d <= nDays; d++) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);

  const dayStats = (d: string) => {
    const all = (byDay.get(d) || []).filter((t) => showInternal || !isInternal(t));
    // lançamentos com data futura (parcelas que o cartão já mostra) aparecem como previstos
    const isFut = d > isoDay(today);
    const txs = isFut ? [] : all;
    const futTx: Scheduled[] = isFut ? all.filter((t) => t.amount < 0).map((t) => ({ label: t.description, value: -t.amount, kind: "parcela" as const })) : [];
    const out = txs.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0);
    const inn = txs.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
    const sch = [...(scheduled.get(d) || []), ...futTx];
    const schOut = sch.filter((s) => s.kind !== "entrada").reduce((s, x) => s + x.value, 0);
    return { txs, out, inn, sch, schOut };
  };

  const monthDays = cells.filter(Boolean) as string[];
  const stats = monthDays.map((d) => ({ d, ...dayStats(d) }));
  const max = Math.max(1, ...stats.map((s) => s.out));
  const totalOut = stats.reduce((s, x) => s + x.out, 0);
  const totalIn = stats.reduce((s, x) => s + x.inn, 0);
  const daysElapsed = month === todayKey ? today.getDate() : month < todayKey ? nDays : 0;
  const top = stats.reduce((a, b) => (b.out > a.out ? b : a), stats[0]);
  const futureOut = stats.reduce((s, x) => s + x.schOut, 0);

  const selStats = sel ? dayStats(sel) : null;

  return (
    <>
      <section className="card cal">
        <div className="row-between">
          <button className="chip" onClick={() => setMonth(addMonths(month, -1))} aria-label="Mês anterior">‹</button>
          <b className="cal-title">{monthLabel(month, true).replace("/", " 20")}</b>
          <button className="chip" onClick={() => setMonth(addMonths(month, 1))} aria-label="Próximo mês">›</button>
        </div>
        <div className="cal-sum xsmall">
          <span>Gasto <b>{brl(totalOut, true)}</b></span>
          <span>Entrou <b className="pos">{brl(totalIn, true)}</b></span>
          {daysElapsed > 0 && <span>Média/dia <b>{brl(totalOut / daysElapsed, true)}</b></span>}
          {futureOut > 0 && <span>Previsto <b>{brl(futureOut, true)}</b></span>}
        </div>
        <div className="cal-grid">
          {WEEK.map((w, i) => <div key={i} className="cal-wd">{w}</div>)}
          {cells.map((d, i) => {
            if (!d) return <div key={i} className="cal-cell empty" />;
            const s = stats.find((x) => x.d === d)!;
            const isToday = d === isoDay(today);
            const future = d > isoDay(today);
            const alpha = s.out ? 0.12 + 0.55 * (s.out / max) : 0;
            return (
              <button key={d} className={`cal-cell ${sel === d ? "sel" : ""} ${isToday ? "today" : ""} ${future ? "future" : ""}`}
                style={{ background: alpha ? `color-mix(in srgb, var(--heat) ${Math.round(alpha * 100)}%, var(--surface-2))` : undefined }} onClick={() => setSel(d)}>
                <span className="cal-d">{Number(d.slice(8))}</span>
                {s.out > 0 && <span className="cal-v">{short(s.out)}</span>}
                {s.inn > 0 && <span className="cal-in">+{short(s.inn)}</span>}
                {s.sch.length > 0 && <span className="cal-dot" title="conta prevista">{s.schOut > 0 ? short(s.schOut) : "+"}</span>}
              </button>
            );
          })}
        </div>
        <div className="row-between xsmall cal-leg">
          <span><i className="lg lg-blue" /> gasto do dia (quanto mais escuro, maior)</span>
          <span><i className="lg lg-dot" /> previsto</span>
        </div>
        <label className="check xsmall"><input type="checkbox" checked={showInternal} onChange={(e) => setShowInternal(e.target.checked)} /> Incluir transferências internas e pagamento de fatura</label>
        {top && top.out > 0 && <p className="muted xsmall">Dia mais caro do mês: {Number(top.d.slice(8))}/{top.d.slice(5, 7)} ({brl(top.out)})</p>}
      </section>

      {sel && selStats && (
        <section className="card">
          <div className="row-between">
            <h2>{new Date(sel + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" })}</h2>
            <b>{selStats.out > 0 ? `−${brl(selStats.out)}` : ""}</b>
          </div>
          {selStats.inn > 0 && <p className="xsmall pos">Entradas do dia: +{brl(selStats.inn)}</p>}
          {selStats.txs.length === 0 && selStats.sch.length === 0 && <p className="muted small">Nenhuma movimentação neste dia.</p>}
          {selStats.txs.length > 0 && (
            <div className="tx">
              {selStats.txs.sort((a, b) => a.amount - b.amount).map((t) => <TxRow key={t.id} t={t} accName={accs[t.accountId]?.name} onClick={() => onEdit(t)} />)}
              <p className="muted xsmall">Toque numa transação para anotar ou trocar a categoria.</p>
            </div>
          )}
          {selStats.sch.length > 0 && (
            <>
              <h2 className="sub">Previsto para este dia</h2>
              <ul className="list">
                {selStats.sch.map((s, i) => (
                  <li key={i}>
                    <div><b>{s.label}</b><span className="muted xsmall">{{ fatura: "Vencimento de fatura", fixa: "Conta recorrente", manual: "Conta cadastrada", entrada: "Entrada prevista", parcela: "Lançamento futuro no cartão (entra na fatura)" }[s.kind]}</span></div>
                    <b className={s.kind === "entrada" ? "pos" : ""}>{s.kind === "entrada" ? "+" : "−"}{brl(s.value)}</b>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </>
  );
}

function isoDay(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function localDay(iso: string) {
  // datas da Pluggy vêm em UTC; meio-dia evita que vire o dia anterior
  return iso.length >= 10 ? iso.slice(0, 10) : isoDay(new Date(iso));
}
function dayOf(mk: string, day: number) {
  const [y, m] = mk.split("-").map(Number);
  return new Date(y, m - 1, Math.min(day, new Date(y, m, 0).getDate()), 12);
}
