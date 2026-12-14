"use client";

import { useState } from "react";
import type { Transaction } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { brl, catPt, isInternal } from "@/lib/analytics";
import { descKey } from "@/lib/forecast";

const TRANSFER = "Transf. entre contas próprias";

/** Folha inferior para anotar uma transação e trocar a categoria. */
export default function TxEditor({ tx, accountName, categories, setSettings, onClose }: {
  tx: Transaction; accountName?: string; categories: string[];
  setSettings: (fn: (s: Settings) => Settings) => void; onClose: () => void;
}) {
  const [note, setNote] = useState(tx.note || "");
  const [cat, setCat] = useState(catPt(tx.category));
  const [newCat, setNewCat] = useState("");
  const key = descKey(tx.merchant || tx.description);
  const [applyAll, setApplyAll] = useState(false);
  const original = catPt(tx.originalCategory || tx.category);

  const save = () => {
    const finalCat = cat === "__new" ? newCat.trim() : cat;
    setSettings((s) => {
      const notes = { ...s.notes };
      const catOverride = { ...s.catOverride };
      if (note.trim()) notes[tx.id] = note.trim();
      else delete notes[tx.id];
      if (finalCat && finalCat !== original) catOverride[tx.id] = finalCat;
      else delete catOverride[tx.id];
      let rules = (s.rules || []).filter((r) => r.key !== key);
      if (applyAll && key && finalCat) rules = [...rules, { key, category: finalCat }];
      return { ...s, notes, catOverride, rules };
    });
    onClose();
  };

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Editar transação">
        <div className="sheet-grip" />
        <div className="row-between">
          <div style={{ minWidth: 0 }}>
            <b>{tx.description}</b>
            <div className="muted xsmall">{new Date(tx.date).toLocaleDateString("pt-BR")} · {accountName}</div>
          </div>
          <b className={tx.amount > 0 ? "pos big" : "big"}>{brl(tx.amount)}</b>
        </div>

        <label className="field">Observação
          <textarea rows={3} placeholder="Ex.: presente da Ana, reembolsável pela empresa, dividido com João…" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        {tx.internal && !tx.originalCategory && (
          <p className="xsmall pos">↔ Reconhecida como transferência entre suas contas (não conta como gasto nem renda).</p>
        )}
        <div className="grid2">
          <button type="button" className={`chip ${cat === TRANSFER ? "on" : ""}`} onClick={() => setCat(TRANSFER)}>↔ Entre minhas contas</button>
          <button type="button" className={`chip ${cat === "Investimentos" ? "on" : ""}`} onClick={() => setCat("Investimentos")}>↗ Aplicação/resgate</button>
        </div>

        <label className="field">Categoria
          <select value={cat} onChange={(e) => setCat(e.target.value)}>
            {[...new Set([original, TRANSFER, "Investimentos", ...categories])].sort().map((c) => <option key={c} value={c}>{c}{c === original ? " (original)" : ""}</option>)}
            <option value="__new">＋ Nova categoria…</option>
          </select>
        </label>
        {cat === "__new" && <input className="inp" placeholder="Nome da nova categoria" value={newCat} onChange={(e) => setNewCat(e.target.value)} autoFocus />}
        {key && (
          <label className="check xsmall">
            <input type="checkbox" checked={applyAll} onChange={(e) => setApplyAll(e.target.checked)} />
            Aplicar a todas as transações parecidas ("{key}"), inclusive as futuras
          </label>
        )}
        <p className="muted xsmall">"Entre minhas contas" e "Aplicação/resgate" tiram a transação dos gastos, da renda e da previsão.</p>

        <div className="grid2">
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn primary" onClick={save} disabled={cat === "__new" && !newCat.trim()}>Salvar</button>
        </div>
      </div>
    </div>
  );
}
