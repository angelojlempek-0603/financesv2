"use client";

import { useState } from "react";
import type { FinanceData, Transaction } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { brl, catPt, isSalary, monthLabel } from "@/lib/analytics";
import { EMPTY_PLAN, LOAN_BACK_CAT, personKey, personOf } from "@/lib/debt";
import { allMyCats, plainCat, setCat as putOver, type MyCat } from "@/lib/cats";
import { CatForm, newCat } from "./Categorias";
import { addMonths, descKey, keyOf } from "@/lib/forecast";

const nice = (n: string) => n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const TRANSFER = "Transf. entre contas próprias";
const EXTRA = "Renda extra";

/** Folha inferior para anotar uma transação e trocar a categoria. */
export default function TxEditor({ tx, data, accountName, isBank, categories, people, settings, setSettings, onClose }: {
  data: FinanceData;
  tx: Transaction; accountName?: string; isBank: boolean; categories: string[];
  /** quem já te mandou Pix, para escolher quem devolve */
  people: { who: string; name: string }[]; settings: Settings;
  setSettings: (fn: (s: Settings) => Settings) => void; onClose: () => void;
}) {
  const id = tx.id.split("#")[0]; // parte de um gasto dividido aponta para o gasto inteiro
  const key = descKey(tx.merchant || tx.description);
  const rule = (settings.reimbRules || []).find((r) => r.key === key && tx.date.slice(0, 10) >= r.since);
  const own = settings.reimb?.[id];
  const mark = own?.off ? undefined : own || rule ? { ...(rule ? { who: rule.who, amount: rule.part < 0.995 ? Math.round(Math.abs(tx.whole ?? tx.amount) * rule.part * 100) / 100 : undefined } : {}), ...own } : undefined;
  const refunders = settings.plan?.refunders || [];
  const parts = (tx.totalInstallments || 1) > 1 ? tx.totalInstallments! : 1;
  const whole = Math.round(Math.abs(tx.whole ?? tx.amount) * parts * 100) / 100;
  const [draft, setDraft] = useState<MyCat | null>(null);
  const mine = allMyCats(data, settings);
  const canOwe = tx.amount < 0 && (!tx.internal || Boolean(tx.originalCategory));
  const [owed, setOwed] = useState(Boolean(mark));
  const [who, setWho] = useState(mark?.who || "");
  const nowKey = keyOf(new Date());
  const usual = addMonths((tx.purchaseDate || tx.date).slice(0, 7), 1);
  const [when, setWhen] = useState(mark?.month || (usual < nowKey ? nowKey : usual));
  const [noSettle, setNoSettle] = useState((settings.reimbSkip || []).includes(id));
  const [back, setBack] = useState(mark?.amount !== undefined ? String(mark.amount) : "");
  const sender = personOf(tx);
  const canRefund = tx.amount > 0 && isBank && !isSalary(tx) && (!tx.internal || Boolean(tx.originalCategory));
  const sends = refunders.find((r) => personKey(r.who) === sender); // já é alguém que devolve
  const [refunds, setRefunds] = useState(Boolean(sends) && (Boolean(tx.refund) || !tx.originalCategory));
  // empréstimos que já existiam no dia deste gasto
  const debts = (settings.plan?.debts || []).filter((d) => !d.since || tx.date.slice(0, 10) >= d.since);
  const toLender = debts.some((d) => d.who && personKey(d.who) === sender);
  const [note, setNote] = useState(tx.note || "");
  const [cat, setCat] = useState(catPt(tx.category));
  const [always, setAlways] = useState(Boolean(rule));
  const [applyAll, setApplyAll] = useState(false);
  const original = plainCat(tx);

  const save = () => {
    const made = cat === "__new" && draft ? { ...draft, name: draft.name.trim() } : null;
    const finalCat = made ? made.name : cat;
    setSettings((s) => {
      const notes = { ...s.notes };
      let catOverride = s.catOverride;
      if (note.trim()) notes[id] = note.trim();
      else delete notes[id];
      if (tx.autoCat && finalCat === catPt(tx.category)) { /* já veio de outra parcela da mesma compra */ }
      else catOverride = putOver(catOverride, data, id, finalCat && finalCat !== original ? finalCat : undefined);
      let rules = (s.rules || []).filter((r) => r.key !== key);
      if (applyAll && key && finalCat && finalCat !== LOAN_BACK_CAT) rules = [...rules, { key, category: finalCat }];
      const reimb = { ...(s.reimb || {}) };
      let plan = s.plan;
      let reimbRules = s.reimbRules;
      const known = (w: string) => (plan?.refunders || []).some((r) => personKey(r.who) === personKey(w));
      const add = (w: string, name: string) => { plan = { ...(plan || EMPTY_PLAN), refunders: [...(plan?.refunders || []), { who: w, name }] }; };
      if (canOwe) {
        const v = Number(back);
        const amount = back !== "" && v > 0 && v < whole ? v : undefined;
        const others = (s.reimbRules || []).filter((r) => r.key !== key);
        const repeat = owed && always && parts === 1;
        // desmarcar um gasto isolado mantém a regra para os próximos
        reimbRules = repeat ? [...others, { key, ...(who ? { who } : {}), part: amount ? amount / whole : 1, since: rule && rule.since < tx.date ? rule.since : tx.date.slice(0, 10) }] : owed ? others : s.reimbRules || [];
        if (!owed && rule) reimb[id] = { off: true };
        else if (repeat && !own?.got) delete reimb[id];
        else if (owed) reimb[id] = { month: when, ...(own?.group ? { group: own.group } : {}), ...(who ? { who } : {}), ...(amount ? { amount } : {}), ...(mark?.got ? { got: true } : {}) };
        else delete reimb[id];
        if (owed && who && !known(who)) add(who, people.find((p) => p.who === who)?.name || who);
      }
      if (canRefund) {
        if (refunds && !known(sender)) add(sender, nice(tx.description.split("|").pop() || tx.description));
      }
      const reimbSkip = [...(s.reimbSkip || []).filter((x) => x !== id), ...(canRefund && refunds && noSettle ? [id] : [])];
      const myCats = made ? [...(s.myCats || []).filter((c) => c.name !== made.name), made] : s.myCats;
      return { ...s, myCats, reimbSkip, notes, catOverride, rules, reimb, reimbRules, plan };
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
          <b className={tx.amount > 0 ? "pos big" : "big"} style={{ whiteSpace: "nowrap", flexShrink: 0 }}>{brl(tx.amount)}</b>
        </div>

        <label className="field">Categoria
          <select value={cat} onChange={(e) => { setCat(e.target.value); setDraft(e.target.value === "__new" ? newCat() : null); }}>
            <option value="__new">＋ Nova categoria…</option>
            {mine.length > 0 && <optgroup label="Suas">{mine.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}</optgroup>}
            <optgroup label="Todas">{[...new Set([original, TRANSFER, "Investimentos", ...(debts.length ? [LOAN_BACK_CAT] : []), ...(cat && cat !== "__new" ? [cat] : []), ...categories])].filter((c) => !mine.some((m) => m.name === c)).sort().map((c) => <option key={c} value={c}>{c}{c === original ? " (original)" : ""}</option>)}</optgroup>
          </select>
        </label>
        {draft && <div className="owe on"><CatForm cat={draft} set={(p) => setDraft((c) => ({ ...c!, ...p }))} settings={settings} /></div>}
        {key && !draft && cat !== LOAN_BACK_CAT && !(sends && cat === EXTRA) && (
          <label className="check xsmall">
            <input type="checkbox" checked={applyAll} onChange={(e) => setApplyAll(e.target.checked)} />
            <span>Usar esta categoria sempre que aparecer "{key}"</span>
          </label>
        )}

        {canOwe && (
          <div className={`owe ${owed ? "on" : ""}`}>
            <div className="seg" role="group" aria-label="Quem paga este gasto">
              <button type="button" className={owed ? "" : "on"} onClick={() => setOwed(false)}>Eu pago</button>
              <button type="button" className={owed ? "on" : ""} onClick={() => setOwed(true)}>Vão me devolver</button>
            </div>
            {owed && (
              <div className="grid2">
                <label className="field">Quem devolve
                  <select value={who} onChange={(e) => setWho(e.target.value)}>
                    <option value="">{refunders.length ? "qualquer reembolso" : "não sei ainda"}</option>
                    {refunders.map((r) => <option key={r.who} value={personKey(r.who)}>{r.name}</option>)}
                    {people.filter((p) => !refunders.some((r) => personKey(r.who) === p.who)).map((p) => <option key={p.who} value={p.who}>{nice(p.name)}</option>)}
                  </select>
                </label>
                <label className="field">Quanto volta
                  <input type="number" inputMode="decimal" min={0} max={whole} placeholder={`tudo, ${brl(whole)}`} value={back} onChange={(e) => setBack(e.target.value)} />
                </label>
              </div>
            )}
            {owed && !always && (
              <label className="field">Recebo em
                <select value={when} onChange={(e) => setWhen(e.target.value)}>{[...new Set([when, ...Array.from({ length: 13 }, (_, i) => addMonths(nowKey, i))])].sort().map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select>
              </label>
            )}
            {owed && own?.group && <span className="muted xsmall">Faz parte da viagem "{own.group}".</span>}
            {owed && <div className="row-gap"><button type="button" className={`chip ${back === "" ? "on" : ""}`} onClick={() => setBack("")}>Tudo</button><button type="button" className="chip" onClick={() => setBack(String(Math.round(whole * 50) / 100))}>Metade</button></div>}
            {owed && parts === 1 && key && (
              <label className="check xsmall"><input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} /><span>Sempre que aparecer esta loja, daqui para frente</span></label>
            )}
            {owed && parts > 1 && <span className="muted xsmall">Vale para a compra inteira, de {parts} parcelas.</span>}
          </div>
        )}
        {canOwe && debts.length > 0 && (toLender || cat === LOAN_BACK_CAT) && !owed && (
          <label className={`check owe ${cat === LOAN_BACK_CAT ? "on" : ""}`}>
            <input type="checkbox" checked={cat === LOAN_BACK_CAT} onChange={(e) => { setDraft(null); setCat(e.target.checked ? LOAN_BACK_CAT : original); }} />
            <span><b>É pagamento do empréstimo</b><span className="muted xsmall"> abate do que falta e fica fora das suas metas. Sem marcar, é um gasto comum</span></span>
          </label>
        )}
        {canRefund && (
          <div className={`owe ${refunds ? "on" : ""}`}>
            {sends ? (
              <>
                <div className="seg" role="group" aria-label="O que é este Pix">
                  <button type="button" className={refunds ? "on" : ""} onClick={() => { setRefunds(true); setCat(original); }}>É reembolso</button>
                  <button type="button" className={refunds ? "" : "on"} onClick={() => { setRefunds(false); if (cat === original) setCat(EXTRA); }}>É renda minha</button>
                </div>
                <span className="muted xsmall">{refunds ? "Abate dos seus gastos." : `Só este Pix conta como renda, como um bônus. Os próximos de ${sends.name} continuam como reembolso.`}</span>
              </>
            ) : (
              <label className="check">
                <input type="checkbox" checked={refunds} onChange={(e) => setRefunds(e.target.checked)} />
                <span><b>É reembolso</b><span className="muted xsmall"> os Pix desta pessoa devolvem o que você adiantou e não contam como renda</span></span>
              </label>
            )}
            {refunds && (Object.keys(settings.reimb || {}).length > 0 || (settings.reimbRules || []).length > 0) && (
              <label className="check xsmall"><input type="checkbox" checked={noSettle} onChange={(e) => setNoSettle(e.target.checked)} /><span>Este Pix é de algo antigo: não dar baixa nos gastos que marquei</span></label>
            )}
          </div>
        )}
        <label className="field">Observação
          <textarea rows={2} placeholder="Ex.: presente de aniversário, hotel da viagem…" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        {tx.internal && !tx.originalCategory && (
          <p className="xsmall pos">↔ Reconhecida como transferência entre suas contas (não conta como gasto nem renda).</p>
        )}
        <div className="grid2">
          <button type="button" className={`chip ${cat === TRANSFER ? "on" : ""}`} onClick={() => setCat(TRANSFER)}>↔ Entre minhas contas</button>
          <button type="button" className={`chip ${cat === "Investimentos" ? "on" : ""}`} onClick={() => setCat("Investimentos")}>↗ Aplicação/resgate</button>
        </div>

        <p className="muted xsmall">"Entre minhas contas" e "Aplicação/resgate" tiram a transação dos gastos, da renda e da previsão.</p>

        <div className="grid2">
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn primary" onClick={save} disabled={Boolean(draft && !draft.name.trim())}>Salvar</button>
        </div>
      </div>
    </div>
  );
}
