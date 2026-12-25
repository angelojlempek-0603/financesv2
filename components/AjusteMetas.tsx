"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { FinanceData } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { brl } from "@/lib/analytics";
import { applyGoalFit, goalFit } from "@/lib/plan";

type SetSettings = (fn: (s: Settings) => Settings) => void;

/** Diz se cumprir as metas basta para o plano e oferece o ajuste. */
export function FitCard({ data, settings, setSettings }: { data: FinanceData; settings: Settings; setSettings: SetSettings }) {
  const [open, setOpen] = useState(false);
  const fit = useMemo(() => goalFit(data, settings), [data, settings]);
  if (!fit) return null;
  const sheet = open && <FitSheet data={data} settings={settings} setSettings={setSettings} onClose={() => setOpen(false)} />;
  if (fit.gap < 10)
    return (
      <section className="card alert good">
        <b>Suas metas cabem no plano</b>
        <p className="small">Cumprindo todas, você economiza os {brl(fit.need)} por mês que ele pede. <button className="link" onClick={() => setOpen(true)}>rever limites</button></p>
        {sheet}
      </section>
    );
  return (
    <section className="card">
      <h2>Suas metas ainda não cobrem o plano</h2>
      <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((fit.have / fit.need) * 100)} aria-label="Quanto da economia do plano já está nas metas">
        <div style={{ width: `${Math.min(100, (fit.have / fit.need) * 100)}%` }} />
      </div>
      <p className="small">Cumprindo todas, você economiza {brl(fit.have)} por mês. O plano pede {brl(fit.need)}: faltam <b>{brl(fit.gap)}</b> sem dizer de onde.</p>
      <button className="btn primary" onClick={() => setOpen(true)}>Ajustar metas ao plano</button>
      {sheet}
    </section>
  );
}

function FitSheet({ data, settings, setSettings, onClose }: { data: FinanceData; settings: Settings; setSettings: SetSettings; onClose: () => void }) {
  const [fit] = useState(() => goalFit(data, settings)!); // a proposta não muda enquanto você edita
  const [val, setVal] = useState<Record<string, string>>(() => Object.fromEntries(fit.rows.map((r) => [r.category, String(r.limit)])));
  const num = (c: string) => (val[c] === "" ? undefined : Math.max(0, Number(val[c])));
  const save = fit.rows.reduce((x, r) => x + Math.max(0, r.avg - (num(r.category) ?? r.avg)), 0);
  const left = fit.need - save;
  const apply = () => {
    const limits = Object.fromEntries(fit.rows.map((r) => [r.category, num(r.category)] as const).filter((x): x is [string, number] => (x[1] ?? 0) > 0));
    setSettings((s) => applyGoalFit(data, s, limits, fit.need));
    onClose();
  };
  return createPortal(
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet trip" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Ajustar metas ao plano">
        <div className="sheet-grip" />
        <h2>Metas que cabem no plano</h2>
        <p className="muted xsmall">Uma proposta a partir das suas metas e da sua média de 3 meses. Mexe menos em mercado, saúde e transporte. Mude o que quiser; o total embaixo acompanha.</p>
        <ul className="list trip-list">
          {fit.rows.map((r) => (
            <li key={r.category}>
              <div><b>{r.category}</b><span className="muted xsmall">média {brl(r.avg, true)}{r.now !== undefined ? `, meta hoje ${brl(r.now, true)}` : ", sem meta hoje"}</span></div>
              <input className="inp fit-in" type="number" inputMode="decimal" min={0} value={val[r.category]} placeholder="sem meta" aria-label={`Limite de ${r.category}`} onChange={(e) => setVal((v) => ({ ...v, [r.category]: e.target.value }))} />
            </li>
          ))}
        </ul>
        <div className="trip-foot">
          <div className="row-between"><span className="small">Economia, de {brl(fit.need)}</span><b className={left > 10 ? "neg" : "pos"}>{brl(save)}</b></div>
          {left > 10 && <p className="muted xsmall">{fit.short > 10 ? "Nem cortando metade do que você controla chega lá. Vale rever o plano: adiar a mudança ou esticar o empréstimo. " : ""}Os {brl(left)} que faltam continuam como corte extra, sem categoria.</p>}
          <div className="grid2">
            <button className="btn" onClick={onClose}>Cancelar</button>
            <button className="btn primary" onClick={apply}>Usar estas metas</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
