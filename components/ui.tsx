"use client";

import { brl, catPt } from "@/lib/analytics";
import type { Transaction } from "@/lib/types";

export const C = {
  s1: "#338ced", // entradas / série 1
  s2: "#e76624", // saídas / série 2
  grid: "#2c2c2c",
  axis: "#9c9c9c",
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

export const axisProps = { stroke: C.axis, fontSize: 11, tickLine: false, axisLine: false } as const;
export const yFmt = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)));

export function HBars({ rows, max, onClick }: { rows: { label: string; value: number; sub?: string }[]; max?: number; onClick?: (label: string) => void }) {
  const m = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="hbars">
      {rows.map((r) => (
        <li key={r.label} onClick={onClick ? () => onClick(r.label) : undefined} className={onClick ? "click" : ""}>
          <div className="hb-top">
            <span>{r.label}</span>
            <b>{brl(r.value)}</b>
          </div>
          <div className="hb-track"><div className="hb-fill" style={{ width: `${(r.value / m) * 100}%` }} /></div>
          {r.sub && <span className="muted xsmall">{r.sub}</span>}
        </li>
      ))}
    </ul>
  );
}


export function TxRow({ t, accName, onClick }: { t: Transaction; accName?: string; onClick: () => void }) {
  return (
    <button className="tx-row" onClick={onClick}>
      <div>
        <b>{t.description}</b>
        <span className="muted xsmall">
          {catPt(t.category)}{t.originalCategory ? " ✎" : ""} · {accName}
          {t.totalInstallments && t.totalInstallments > 1 ? ` · ${t.installmentNumber}/${t.totalInstallments}` : ""}
        </span>
        {t.note && <span className="tx-note">📝 {t.note}</span>}
      </div>
      <b className={t.amount > 0 ? "pos" : ""}>{t.amount > 0 ? "+" : ""}{brl(t.amount)}</b>
    </button>
  );
}
