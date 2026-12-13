"use client";

import { useState } from "react";
import type { Settings } from "@/lib/settings";
import { brl } from "@/lib/analytics";
import { ICart, ICash, IMeal } from "./icons";

type SetSettings = (fn: (s: Settings) => Settings) => void;
const KIND_LABEL = { refeicao: "Refeição", alimentacao: "Alimentação", dinheiro: "Dinheiro", outro: "Outro" } as const;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Em ⚙: cria/remove cartões de benefício e mostra os últimos lançamentos. */
export function BenefitManager({ settings, setSettings, onAdd }: { settings: Settings; setSettings: SetSettings; onAdd: () => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"refeicao" | "alimentacao" | "dinheiro" | "outro">("refeicao");
  const cards = settings.benefitCards || [];
  const txs = (settings.benefitTx || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  const add = () => {
    if (!name.trim()) return;
    setSettings((s) => ({ ...s, benefitCards: [...(s.benefitCards || []), { id: `ben-${Date.now()}`, name: name.trim(), kind }] }));
    setName("");
  };
  return (
    <section className="card">
      <h2>Vale e dinheiro</h2>
      <p className="muted xsmall">
        Alelo, VR, Ticket e dinheiro recebido por fora não chegam pela Pluggy. Lance os gastos pelo botão ＋ na aba Gastos: entram em Gastos, Metas e no
        Calendário, mas não no saldo das contas nem na previsão de caixa. O valor que cai todo mês no vale fica em "Renda e benefícios".
      </p>
      <ul className="list">
        {cards.map((c) => {
          const bal = (settings.benefitTx || []).filter((t) => t.cardId === c.id).reduce((x, t) => x + t.amount, 0);
          return (
            <li key={c.id}>
              <div><b>{c.name}</b><span className="muted xsmall">{KIND_LABEL[c.kind]} · saldo pelos lançamentos {brl(bal)}</span></div>
              <button className="link" onClick={() => {
                if (!confirm(`Remover ${c.name} e todos os lançamentos dele?`)) return;
                setSettings((s) => ({ ...s, benefitCards: s.benefitCards.filter((x) => x.id !== c.id), benefitTx: s.benefitTx.filter((t) => t.cardId !== c.id) }));
              }}>remover</button>
            </li>
          );
        })}
      </ul>
      <div className="form">
        <div className="grid2">
          <input placeholder="Nome (ex.: Alelo Refeição)" value={name} onChange={(e) => setName(e.target.value)} />
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="refeicao">Refeição</option>
            <option value="alimentacao">Alimentação</option>
            <option value="dinheiro">Dinheiro</option>
            <option value="outro">Outro</option>
          </select>
        </div>
        <button className="btn" onClick={add} disabled={!name.trim()}>＋ Adicionar cartão</button>
        {cards.length > 0 && <button className="btn primary" onClick={onAdd}>＋ Lançar gasto ou recarga</button>}
      </div>
      {txs.length > 0 && (
        <details className="note">
          <summary className="small">Últimos lançamentos ({txs.length})</summary>
          <ul className="list">
            {txs.slice(0, 30).map((t) => (
              <li key={t.id}>
                <div>
                  <b>{t.description}</b>
                  <span className="muted xsmall">{t.date.split("-").reverse().join("/")} · {cards.find((c) => c.id === t.cardId)?.name}</span>
                </div>
                <div className="right">
                  <b className={t.amount > 0 ? "pos" : ""}>{t.amount > 0 ? "+" : ""}{brl(t.amount)}</b>
                  <button className="link" onClick={() => setSettings((s) => ({ ...s, benefitTx: s.benefitTx.filter((x) => x.id !== t.id) }))}>apagar</button>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

type Kind = "refeicao" | "alimentacao" | "dinheiro" | "outro";
const DEFAULT_CAT: Record<Kind, string> = { refeicao: "Restaurantes", alimentacao: "Mercado", dinheiro: "Outros", outro: "Outros" };
const QUICK: Record<Kind, string[]> = {
  refeicao: ["Restaurantes", "Delivery", "Padaria", "Lanches"],
  alimentacao: ["Mercado", "Padaria", "Hortifruti", "Açougue"],
  dinheiro: ["Outros", "Restaurantes", "Transporte", "Feira"],
  outro: ["Outros", "Restaurantes", "Mercado"],
};
const BASE_CATS = ["Restaurantes", "Delivery", "Mercado", "Padaria", "Lanches", "Hortifruti", "Açougue", "Feira", "Transporte", "Farmácia", "Combustível", "Outros"];
/** Onde o gasto pode ter sido feito: os cartões já cadastrados + os padrões (criados no primeiro uso). */
const DEFAULT_PLACES: { name: string; kind: Kind }[] = [
  { name: "Alelo Alimentação", kind: "alimentacao" },
  { name: "Alelo Refeição", kind: "refeicao" },
  { name: "Dinheiro", kind: "dinheiro" },
];

/** Folha do botão ＋ da aba Gastos: lança um gasto (ou recarga) no vale ou em dinheiro. */
export function BenefitEntrySheet({ settings, setSettings, onClose, categories = [] }: {
  settings: Settings; setSettings: SetSettings; onClose: () => void; categories?: string[];
}) {
  const cards = settings.benefitCards || [];
  const places = [
    ...cards.map((c) => ({ key: c.id, name: c.name, kind: c.kind as Kind, id: c.id as string | undefined })),
    ...DEFAULT_PLACES.filter((p) => !cards.some((c) => c.name.toLowerCase() === p.name.toLowerCase() || (p.kind === "dinheiro" && c.kind === "dinheiro")))
      .map((p) => ({ key: `new:${p.name}`, name: p.name, kind: p.kind, id: undefined as string | undefined })),
  ].sort((a, b) => {
    // ordem fixa: Alelo Alimentação, Alelo Refeição, Dinheiro, depois os outros
    const rank = (x: { kind: Kind }) => ({ alimentacao: 0, refeicao: 1, dinheiro: 2, outro: 3 })[x.kind];
    return rank(a) - rank(b);
  });
  const [placeKey, setPlaceKey] = useState(places[0].key);
  const place = places.find((p) => p.key === placeKey) || places[0];
  const [kind, setKind] = useState<"gasto" | "recarga">("gasto");
  const [value, setValue] = useState("");
  const [date, setDate] = useState(today());
  const [desc, setDesc] = useState("");
  const [cat, setCat] = useState<string>(DEFAULT_CAT[place.kind]);
  const [again, setAgain] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const cats = [...new Set([...BASE_CATS, ...categories])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const num = Number(String(value).replace(",", "."));
  const valid = num > 0 && date;
  const isCash = place.kind === "dinheiro";

  const pick = (key: string) => {
    const p = places.find((x) => x.key === key)!;
    setPlaceKey(key);
    setCat(DEFAULT_CAT[p.kind]);
    setKind("gasto");
  };
  const save = () => {
    if (!valid) return;
    const v = Math.abs(num);
    const cardId = place.id || `ben-${Date.now()}`;
    setSettings((s) => ({
      ...s,
      benefitCards: place.id ? s.benefitCards : [...(s.benefitCards || []), { id: cardId, name: place.name, kind: place.kind }],
      benefitTx: [...(s.benefitTx || []), {
        id: `bt-${Date.now()}`, cardId, date,
        description: desc.trim() || (kind === "recarga" ? "Recebido em dinheiro" : cat),
        amount: kind === "recarga" ? v : -v,
        category: kind === "recarga" ? "Renda extra" : cat,
      }],
    }));
    if (!place.id) setPlaceKey(cardId);
    if (again) {
      setSaved(`${kind === "recarga" ? "Entrada" : cat} de ${brl(v)} em ${place.name}`);
      setValue("");
      setDesc("");
    } else onClose();
  };

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Lançar gasto">
        <div className="sheet-grip" />
        <h2>Lançar gasto</h2>

        <div className="field">
          Onde foi
          <div className="place-grid">
            {places.map((p) => (
              <button key={p.key} type="button" className={`place ${placeKey === p.key ? "on" : ""}`} onClick={() => pick(p.key)}>
                <span className="place-ic" aria-hidden="true">{p.kind === "dinheiro" ? <ICash /> : p.kind === "alimentacao" ? <ICart /> : <IMeal />}</span>
                {p.name}
              </button>
            ))}
          </div>
        </div>

        {isCash && (
          <div className="seg">
            <button className={kind === "gasto" ? "on" : ""} onClick={() => setKind("gasto")}>Gastei</button>
            <button className={kind === "recarga" ? "on" : ""} onClick={() => setKind("recarga")}>Recebi</button>
          </div>
        )}

        <label className="field">Valor (R$)
          <input className="big-input" type="number" inputMode="decimal" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0,00" autoFocus />
        </label>

        {kind === "gasto" && (
          <div className="field">
            Categoria
            <div className="chips wrap">
              {QUICK[place.kind].map((c) => (
                <button key={c} type="button" className={`chip ${cat === c ? "on" : ""}`} onClick={() => setCat(c)}>{c}</button>
              ))}
            </div>
            <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Outra categoria">
              {cats.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        )}

        <div className="grid2">
          <label className="field">Data<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="field">Descrição (opcional)<input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={kind === "recarga" ? "Ex.: serviço extra" : "Ex.: almoço"} /></label>
        </div>
        <label className="check small"><input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} /> Lançar outro em seguida</label>
        {saved && <p className="small pos" role="status">✓ {saved}</p>}

        <div className="grid2">
          <button className="btn" onClick={onClose}>Fechar</button>
          <button className="btn primary" onClick={save} disabled={!valid}>Salvar</button>
        </div>
      </div>
    </div>
  );
}
