"use client";

import { brl, catPt, isFuture, isInternal } from "@/lib/analytics";
import type { Transaction } from "@/lib/types";

// cores dos gráficos por tema: violeta (entradas), vinho (saídas/gastos), rosé, âmbar.
// Validadas para daltonismo e contraste nos dois modos.
let chartTheme: "light" | "dark" = "dark";
export const setChartTheme = (t: "light" | "dark") => { chartTheme = t; };
const PAL = {
  light: { s1: "#5b4bd6", s2: "#9c2f52", s3: "#e07a93", s4: "#b07a12", grid: "#ece2e3", axis: "#7d6a6e", cursor: "rgba(90,26,43,.06)", ring: "#ffffff" },
  dark: { s1: "#8b7cf0", s2: "#b13c63", s3: "#e07591", s4: "#d28e05", grid: "#33252a", axis: "#a08c91", cursor: "rgba(255,255,255,.05)", ring: "#21151a" },
};
export const C = {
  get s1() { return PAL[chartTheme].s1; },
  get s2() { return PAL[chartTheme].s2; },
  get s3() { return PAL[chartTheme].s3; },
  get s4() { return PAL[chartTheme].s4; },
  get grid() { return PAL[chartTheme].grid; },
  get axis() { return PAL[chartTheme].axis; },
  get cursor() { return PAL[chartTheme].cursor; },
  get ring() { return PAL[chartTheme].ring; },
};

// ---------------- componentes de apoio ----------------
export function Skeleton() {
  return (
    <main>
      {[120, 220, 260].map((h, i) => <div key={i} className="card skel" style={{ height: h }} />)}
    </main>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "pos" | "neg" }) {
  return (
    <div className="stat">
      <span className="muted small">{label}</span>
      <b className={tone}>{value}</b>
      {sub && <span className="muted xsmall">{sub}</span>}
    </div>
  );
}

export function ChartTip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="tip">
      <div className="tip-h">{payload[0]?.payload?.tipLabel || label}</div>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="tip-r">
          <i style={{ background: p.color || p.fill }} />
          <span>{p.name}</span>
          <b>{brl(p.value)}</b>
        </div>
      ))}
    </div>
  );
}

export const axisProps = { get stroke() { return C.axis; }, fontSize: 11, tickLine: false, axisLine: false, fontFamily: "inherit" };
export const yFmt = (v: number) =>
  Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k` : String(Math.round(v));

export function HBars({ rows, max, onClick, selected }: { rows: { label: string; value: number; sub?: string }[]; max?: number; onClick?: (label: string) => void; selected?: string | null }) {
  const m = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className={`hbars ${selected ? "has-sel" : ""}`}>
      {rows.map((r) => (
        <li
          key={r.label}
          onClick={onClick ? () => onClick(r.label) : undefined}
          className={`${onClick ? "click" : ""} ${selected === r.label ? "sel" : ""}`}
          aria-pressed={onClick ? selected === r.label : undefined}
          role={onClick ? "button" : undefined}
          tabIndex={onClick ? 0 : undefined}
          onKeyDown={onClick ? (e) => (e.key === "Enter" || e.key === " ") && onClick(r.label) : undefined}
        >
          <div className="hb-top">
            <span>{selected === r.label && <span className="hb-check">✓</span>}{r.label}</span>
            <b>{brl(r.value)}</b>
          </div>
          <div className="hb-track"><div className="hb-fill" style={{ width: `${(r.value / m) * 100}%` }} /></div>
          {r.sub && <span className="muted xsmall">{r.sub}</span>}
        </li>
      ))}
    </ul>
  );
}


export function TxRow({ t, accName, onClick, picked }: { t: Transaction; accName?: string; onClick: () => void; picked?: boolean }) {
  return (
    <button className={`tx-row ${picked ? "picked" : ""}`} onClick={onClick} aria-pressed={picked}>
      {picked !== undefined && <span className="pick" aria-hidden="true">{picked ? "✓" : ""}</span>}
      <div>
        <b>{t.description}</b>
        <span className="muted xsmall">
          {isInternal(t) && <span className="tag-int">↔ entre contas</span>}
          {isFuture(t) && <span className="tag-int">próxima fatura</span>}
          {t.vac && <span className="tag-int">{t.vac === "extra" ? "1/3 das férias" : "guardado para o próximo salário"}</span>}
          {t.reimb && <span className="tag-int">{t.reimb === "ok" ? "↩ devolvido" : "↩ a receber"}</span>}
          {t.settles && <span className="tag-int">↩ quitou gasto marcado</span>}
          {catPt(t.category)}{t.originalCategory ? " ✎" : ""} · {accName}
          {t.totalInstallments && t.totalInstallments > 1 ? ` · ${t.installmentNumber}/${t.totalInstallments}` : ""}
        </span>
        {t.note && <span className="tx-note">📝 {t.note}</span>}
      </div>
      <b className={t.amount > 0 ? "pos" : ""}>{t.amount > 0 ? "+" : ""}{brl(t.amount)}</b>
    </button>
  );
}

/** Valor em destaque: "R$" pequeno, reais grandes, centavos menores. */
export function Money({ v, className = "" }: { v: number; className?: string }) {
  const neg = v < 0;
  const [int, cents] = Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).split(",");
  return (
    <div className={`money ${className}`} aria-label={brl(v)}>
      {neg && <span className="m-sign">−</span>}
      <span className="m-cur">R$</span>
      <span className="m-int">{int}</span>
      <span className="m-cents">,{cents}</span>
    </div>
  );
}

/** Linha fina do saldo ao longo do tempo, para o topo do Resumo. */
export function Spark({ values, labels }: { values: number[]; labels?: [string, string] }) {
  if (values.length < 2) return null;
  const w = 300, h = 56, pad = 3;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [pad + (i * (w - pad * 2)) / (values.length - 1), pad + (1 - (v - min) / span) * (h - pad * 2)]);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const last = pts[pts.length - 1];
  return (
    <div className="spark">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
        <path d={`${d}L${last[0]},${h}L${pts[0][0]},${h}Z`} className="spark-area" />
        <path d={d} className="spark-line" vectorEffect="non-scaling-stroke" />
      </svg>
      <i className="spark-dot" style={{ left: `${(last[0] / w) * 100}%`, top: `${(last[1] / h) * 100}%` }} />
      {labels && <div className="spark-l"><span>{labels[0]}</span><span>{labels[1]}</span></div>}
    </div>
  );
}
