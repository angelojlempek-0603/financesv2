"use client";

import { useMemo, useState } from "react";
import type { FinanceData } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { brl, monthLabel } from "@/lib/analytics";
import { addMonths, keyOf } from "@/lib/forecast";
import { activeIn, personKey, vacationsOf, type Vacation } from "@/lib/debt";
import type { Receivable } from "@/lib/types";
import { lastVacation, vacationEvents, vacationValues } from "@/lib/plan";
import TripSheet from "./Viagem";
import { carEvents, condoOf, maxRent, steadyPayers, type Monthly, type NewHome, fgtsWithdraw, ipvaDay, ipvaYear, licMonth, settled, taxPaid, thirteenth, type CarTaxes, type Plan, type PlanEvent } from "@/lib/plan";

type SetPlan = (fn: (p: Plan) => Plan) => void;
const cur = () => keyOf(new Date());
const nextMonths = (n: number) => Array.from({ length: n }, (_, i) => addMonths(cur(), i));
const nextOf = (mm: string) => { const y = Number(cur().slice(0, 4)); return `${y}-${mm}` > cur() ? `${y}-${mm}` : `${y + 1}-${mm}`; };

/** IPVA e licenciamento: você põe o valor quando souber, o app cuida das datas. */
export function CarCard({ data, plan, setPlan }: { data: FinanceData; plan: Plan; setPlan: SetPlan }) {
  const c = plan.car || {};
  const year = ipvaYear();
  const day = ipvaDay(c.plate, year);
  const mode = c.ipvaMode || "vista";
  const set = (patch: Partial<CarTaxes>) =>
    setPlan((p) => {
      const car = { ...(p.car || {}), ...patch };
      return { ...p, car, events: [...p.events.filter((e) => !e.id.startsWith("car-")), ...carEvents(car, p.events)] };
    });
  const num = (v: string) => (v === "" ? undefined : Math.max(0, Number(v)));
  const lic = licMonth(c.plate);
  // já pagou uma parcela com valor diferente do estimado: oferece acertar o resto
  const paid = plan.events.filter((e) => e.id.startsWith("car-ipva") && e.month <= cur()).map((e) => ({ e, t: taxPaid(data, e.month, e.amount, 0.3) })).find((x) => x.t && Math.abs(-x.t.amount - x.e.amount) > 1);
  const real = paid ? Math.round(-paid.t!.amount * (mode === "parcelado" ? 5 : mode === "vista" ? 1 / 0.97 : 1) * 100) / 100 : 0;
  return (
    <section className="card">
      <div className="row-between">
        <h2>Carro</h2>
        {(!c.ipva || !c.lic) && <span className="badge warn">falta {[!c.ipva && "IPVA", !c.lic && "licenciamento"].filter(Boolean).join(" e ")}</span>}
      </div>
      <p className="muted xsmall">Preencha quando souber o valor. Entra na Previsão e no Plano nos meses certos. As datas são as de São Paulo.</p>
      <div className="form">
        <label className="field">Final da placa
          <select value={c.plate ?? ""} onChange={(e) => set({ plate: e.target.value || undefined })}>
            <option value="">não sei ainda</option>
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
          <label className="field">IPVA {year}, valor cheio{c.ipvaEst ? " (estimado)" : ""}
            <input type="number" inputMode="decimal" min={0} placeholder="0,00" value={c.ipva ?? ""} onChange={(e) => set({ ipva: num(e.target.value), ipvaEst: undefined })} />
          </label>
          <label className="field">Como vai pagar
            <select value={mode} onChange={(e) => set({ ipvaMode: e.target.value as CarTaxes["ipvaMode"] })}>
              <option value="vista">À vista em janeiro (−3%)</option>
              <option value="fevereiro">À vista em fevereiro</option>
              <option value="parcelado">5x, de janeiro a maio</option>
            </select>
          </label>
        {(c.ipva || day) && (
          <p className="small car-when">
            {c.ipva
              ? mode === "vista" ? `${brl(c.ipva * 0.97)} em janeiro` : mode === "fevereiro" ? `${brl(c.ipva)} em fevereiro` : `5 parcelas de ${brl(c.ipva / 5)}, de janeiro a maio`
              : "IPVA"}
            {day ? (c.ipva && mode === "parcelado" ? `, sempre no dia ${day}` : `, vence dia ${day}`) : ", o dia depende do final da placa"}.{c.ipva && mode === "parcelado" ? " Pague a primeira em dia e no valor certo, senão o parcelamento não vale." : ""}{!c.ipva ? " Carro de passeio paga 4% do valor venal." : c.ipvaEst ? " Troque pelo valor do site da Fazenda quando consultar." : ""}
          </p>
        )}
        {real > 0 && (
          <p className="small">O IPVA pago veio {brl(-paid!.t!.amount)}, não {brl(paid!.e.amount)}. <button className="chip on" onClick={() => set({ ipva: real, ipvaEst: undefined })}>Usar o valor pago</button></p>
        )}
        <label className="field">Licenciamento
          <input type="number" inputMode="decimal" min={0} placeholder="174,08 foi o valor de 2026" value={c.lic ?? ""} onChange={(e) => set({ lic: num(e.target.value) })} />
        </label>
        <p className="small car-when">
          {c.plate ? `Pelo calendário de 2026, placa final ${c.plate} vence no fim de ${new Date(2026, lic - 1, 1).toLocaleDateString("pt-BR", { month: "long" })}.` : "Vence entre julho e dezembro, conforme o final da placa. Sem ela, fica em dezembro."}
        </p>
      </div>
    </section>
  );
}

/** Aluguel depois da mudança: quanto cabe e o que muda. */
export function HomeCard({ data, settings, plan, setPlan, onSimulate }: { data: FinanceData; settings: Settings; plan: Plan; setPlan: SetPlan; onSimulate: () => void }) {
  const h = plan.home || {};
  const move = plan.events.find((e) => /mudan[cç]a/i.test(e.name));
  const from = h.from || (move ? addMonths(move.month, 1) : undefined);
  const condo = condoOf(settings.bills);
  const caps = useMemo(() => {
    if (!from) return null;
    const s = { ...settings, plan: { ...plan, home: { ...h, from } } };
    return { withDebt: maxRent(data, s, true) ?? 0, noDebt: maxRent(data, s, false) ?? 0 };
  }, [data, settings, plan, from]); // eslint-disable-line
  if (!move && !h.from) return null;
  const num = (v: string) => (v === "" ? undefined : Math.max(0, Number(v)));
  const set = (patch: Partial<NewHome>) =>
    setPlan((p) => {
      const home = { from, ...(p.home || {}), ...patch };
      const dep = home.deposit && home.from ? [{ id: "home-dep", name: "Caução do aluguel", amount: home.deposit, month: home.from, kind: "gasto" as const, done: p.events.find((e) => e.id === "home-dep")?.done }] : [];
      return { ...p, home, events: [...p.events.filter((e) => e.id !== "home-dep"), ...dep] };
    });
  const debt = plan.debts.length > 0;
  const over = h.rent && caps ? h.rent > caps.withDebt : false;
  return (
    <section className="card">
      <div className="row-between"><h2>Casa nova</h2>{(!h.rent || !h.other) && <span className="badge warn">falta {[!h.rent && "aluguel", !h.other && "condomínio"].filter(Boolean).join(" e ")}</span>}</div>
      {caps && (
        <div className="pl-best">
          <div>
            <b>{caps.withDebt > 0 ? h.other ? `Cabe até ${brl(caps.withDebt)} de aluguel` : `Cabe até ${brl(caps.withDebt)}, somando aluguel e condomínio` : "Não cabe no plano de hoje"}</b>
            <span className="muted xsmall">
              {h.other ? `além de ${brl(h.other)} de condomínio, ` : ""}{debt ? "pagando o empréstimo como planejado" : "sem o guardado cair abaixo da reserva"}
              {debt && caps.noDebt > caps.withDebt ? `. Sem pagar o empréstimo no primeiro ano, caberia até ${brl(caps.noDebt)}` : ""}.
            </span>
          </div>
        </div>
      )}
      <div className="form">
        <div className="grid2">
          <label className="field">Primeiro aluguel
            <select value={from || ""} onChange={(e) => set({ from: e.target.value })}>{nextMonths(25).map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select>
          </label>
          <label className="field">Aluguel por mês
            <input type="number" inputMode="decimal" min={0} placeholder="0,00" value={h.rent ?? ""} onChange={(e) => set({ rent: num(e.target.value) })} />
          </label>
          <label className="field">Condomínio novo por mês
            <input type="number" inputMode="decimal" min={0} placeholder="0,00" value={h.other ?? ""} onChange={(e) => set({ other: num(e.target.value) })} />
          </label>
          <label className="field">Caução, uma vez
            <input type="number" inputMode="decimal" min={0} placeholder="0,00" value={h.deposit ?? ""} onChange={(e) => set({ deposit: num(e.target.value) })} />
          </label>
        </div>
        {condo > 0 && (
          <label className="check">
            <input type="checkbox" checked={!h.keepCondo} onChange={(e) => set({ keepCondo: !e.target.checked || undefined })} />
            <span>Paro de pagar o condomínio atual ({brl(condo)}) quando mudar</span>
          </label>
        )}
        {over && <p className="small pl-none">Com {brl(h.rent!)} o guardado cai abaixo da reserva. Em Cenários dá para ver o que fazer para caber.</p>}
        <button className="btn" onClick={onSimulate}>Simular aluguéis e gastos da mudança</button>
      </div>
    </section>
  );
}

/** Férias: quanto entra antes e quanto o salário seguinte cai, em um ou mais períodos. */
export function VacationCard({ data, settings, plan, setPlan }: { data: FinanceData; settings: Settings; plan: Plan; setPlan: SetPlan }) {
  const last = useMemo(() => lastVacation(data), [data]);
  const salary = settings.incomeOverride || 0;
  const list = vacationsOf(plan);
  const [open, setOpen] = useState<number | null>(null);
  const put = (x: Vacation[]) => setPlan((p) => {
    const sorted = [...x].sort((a, b) => a.month.localeCompare(b.month)).map((v) => ({ ...v, est: vacationValues({ ...v, pay: undefined }, salary, last).pay }));
    return { ...p, vacation: undefined, vacations: sorted.length ? sorted : undefined, events: [...p.events.filter((e) => !e.id.startsWith("vac-")), ...vacationEvents(sorted, salary, last)] };
  });
  const add = () => {
    const from = list.length ? addMonths(list[list.length - 1].month, 3) : addMonths(cur(), 6);
    put([...list, { month: from, days: list.length ? 10 : last?.days || 15 }]);
    setOpen(list.length);
  };
  const num = (s: string) => (s === "" ? undefined : Math.max(0, Number(s)));
  const total = list.reduce((x, v) => { const y = vacationValues(v, salary, last); return x + y.extra; }, 0);
  return (
    <section className="card">
      <div className="row-between"><h2>Férias</h2>{salary > 0 && list.length < 4 && <button className="chip" onClick={add}>{list.length ? "＋ Outro período" : "＋ Planejar"}</button>}</div>
      <p className="muted xsmall">
        O plano conta o seu salário normal todo mês e só o terço das férias como dinheiro a mais. O resto do adiantamento fica guardado para completar o salário seguinte, que vem menor.
        {last ? ` Nas de ${monthLabel(last.month, true)} entraram ${brl(last.pay)} a mais e o salário seguinte caiu ${brl(last.less)}.` : ""}
        {!salary ? " Informe o salário em \"Todo mês\" para calcular." : ""}
      </p>
      {list.map((v, i) => {
        const x = vacationValues(v, salary, last);
        // mudar o mês pode mudar a ordem: o período aberto continua sendo o mesmo
        const set = (p: Partial<Vacation>) => {
          const next = { ...v, ...p };
          setOpen(list.filter((y, k) => k !== i && (y.month < next.month || (y.month === next.month && k < i))).length);
          put(list.map((y, k) => (k === i ? next : y)));
        };
        return (
          <details key={i} className="note" open={open === i}>
            <summary className="small" onClick={(e) => { e.preventDefault(); setOpen(open === i ? null : i); }}>
              <b>{monthLabel(v.month, true)}</b>, {v.days} dias: +{brl(x.extra)}
            </summary>
            <div className="form">
              <div className="grid2">
                <label className="field">Adiantamento cai em<select value={v.month} onChange={(e) => set({ month: e.target.value })}>{[...new Set([v.month, ...nextMonths(25)])].sort().map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select></label>
                <label className="field">Dias de férias<select value={v.days} onChange={(e) => set({ days: Number(e.target.value), pay: undefined })}>{[...new Set([5, 10, 14, 15, 20, 30, v.days])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} dias</option>)}</select></label>
                <label className="field">Valor do adiantamento<input type="number" inputMode="decimal" min={0} placeholder={String(x.pay)} value={v.pay ?? ""} onChange={(e) => set({ pay: num(e.target.value) })} /></label>
              </div>
              <label className="check"><input type="checkbox" checked={Boolean(v.sell)} onChange={(e) => set({ sell: e.target.checked ? 10 : undefined, pay: undefined })} /><span>Vender 10 dias</span></label>
              <p className="small">Do adiantamento de {brl(x.pay)}, guarde {brl(x.pay - x.extra)} para o salário de {monthLabel(addMonths(v.month, 1), true)}.</p>
              <p className="muted xsmall">Estimativa. Quando vier o aviso de férias, troque pelo valor dele. A viagem entra em "Fora da rotina".</p>
              <button className="link" onClick={() => { setOpen(null); put(list.filter((_, k) => k !== i)); }}>Remover este período</button>
            </div>
          </details>
        );
      })}
      {list.length > 0 && <p className="small car-when note">No total, {brl(total)} a mais no plano.</p>}
    </section>
  );
}

/** Gastos que você adiantou e ainda vão voltar. */
export function ReceivableCard({ data, settings, setSettings, mini }: { data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void; mini?: boolean }) {
  const all = data.receivables || [];
  const open = all.filter((r) => r.left > 0.5);
  const back = all.filter((r) => r.left <= 0.5).slice(-5).reverse();
  const [trip, setTrip] = useState<null | { group?: string }>(null);
  if (mini && !open.length) return null;
  const nameOf = (w?: string) => (w ? settings.plan?.refunders?.find((r) => personKey(r.who) === w)?.name || w : "");
  const patch = (ids: string[], p: { got?: boolean; month?: string }) => setSettings((s) => ({ ...s, reimb: { ...(s.reimb || {}), ...Object.fromEntries(ids.map((id) => [id, { ...(s.reimb?.[id] || {}), ...p }])) } }));
  const due = (r: Receivable) => r.month || addMonths(r.date.slice(0, 7), 1);
  // viagens viram uma linha só
  const pack = (l: Receivable[]) => {
    const out = new Map<string, Receivable[]>();
    for (const r of l) { const k = r.group ? `g:${r.group}` : r.id; out.set(k, [...(out.get(k) || []), r]); }
    return [...out.values()].sort((a, b) => due(a[0]).localeCompare(due(b[0])));
  };
  const sum = (l: Receivable[]) => l.reduce((x, r) => x + r.left, 0);
  const packs = pack(open);
  const monthsOpen = [...new Set(open.map(due))].sort();
  const day = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
  return (
    <section className="card">
      <div className="row-between"><h2>A receber</h2>{open.length > 0 ? <b>{brl(sum(open))}</b> : !mini && <button className="chip" onClick={() => setTrip({})}>＋ Viagem</button>}</div>
      <p className="muted xsmall">{open.length ? "Gastos que você adiantou. A baixa é automática quando o Pix de reembolso cai." : "Quando adiantar um gasto da empresa ou de alguém, toque nele em Gastos ou no Extrato e marque \"Vão me devolver\". Para uma viagem inteira, use o botão Viagem."}</p>
      {monthsOpen.length > 1 && <p className="small rc-months">{monthsOpen.map((m) => `${monthLabel(m, true)}: ${brl(sum(open.filter((r) => due(r) === m)))}`).join("  ")}</p>}
      {open.length > 0 && (
        <ul className="list">
          {(mini ? packs.slice(0, 4) : packs).map((l) => {
            const r = l[0];
            const ids = l.map((x) => x.id);
            const want = l.reduce((x, y) => x + y.want, 0);
            const m = due(r);
            return (
              <li key={r.group ? `g:${r.group}` : r.id}>
                <div>
                  <b>{r.group || r.name}</b>
                  <span className="muted xsmall">{r.group ? `${all.filter((x) => x.group === r.group).length} gastos` : day(r.date)}{r.who ? `, ${nameOf(r.who)}` : ""}{sum(l) < want - 0.5 ? `, já voltou ${brl(want - sum(l))}` : ""}</span>
                  {mini ? <span className="muted xsmall">{m < cur() ? `atrasado, era ${monthLabel(m, true)}` : `recebo em ${monthLabel(m, true)}`}</span> : (
                    <span className="rc-when">
                      <select aria-label={`Mês em que recebo ${r.group || r.name}`} value={m} onChange={(e) => patch(ids, { month: e.target.value })}>{[...new Set([m, ...nextMonths(13)])].sort().map((x) => <option key={x} value={x}>recebo em {monthLabel(x, true)}</option>)}</select>
                      {m < cur() && <span className="badge bad">atrasado</span>}
                      {r.group && <button className="link" onClick={() => setTrip({ group: r.group })}>editar</button>}
                    </span>
                  )}
                </div>
                <div className="right"><b>{brl(sum(l))}</b><button className="link" onClick={() => patch(ids, { got: true })}>já recebi</button></div>
              </li>
            );
          })}
        </ul>
      )}
      {mini && packs.length > 4 && <p className="muted xsmall">e mais {packs.length - 4}, em Previsão.</p>}
      {!mini && open.length > 0 && <button className="btn full" style={{ marginTop: 12 }} onClick={() => setTrip({})}>＋ Marcar gastos de uma viagem</button>}
      {trip && <TripSheet data={data} settings={settings} setSettings={setSettings} group={trip.group} onClose={() => setTrip(null)} />}
      {!mini && back.length > 0 && (
        <details className="note"><summary className="small">Já voltaram</summary>
          <ul className="list">{back.map((r) => <li key={r.id}><div><b>{r.name}</b><span className="muted xsmall">{day(r.date)}{r.group ? `, ${r.group}` : ""}{r.manual ? ", marcado por você" : ", pelo Pix"}</span></div><div className="right"><b className="pos">{brl(r.want)}</b>{r.manual && <button className="link" onClick={() => patch([r.id], { got: undefined })}>desfazer</button>}</div></li>)}</ul>
        </details>
      )}
    </section>
  );
}

/** O que entra ou sai todo mês além do salário. Só isto conta como certo na Previsão e no Plano. */
export function MonthlyCard({ data, settings, setSettings, plan, setPlan }: { data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void; plan: Plan; setPlan: SetPlan }) {
  const [edit, setEdit] = useState<Monthly | null>(null);
  const list = plan.monthly || [];
  const seen = useMemo(() => steadyPayers(data, plan), [data, plan]);
  const sure = list.filter((x) => x.kind === "entrada" && activeIn(x, addMonths(cur(), 1))).reduce((x, m) => x + m.amount, 0);
  const save = (x: Monthly) => { setPlan((p) => ({ ...p, monthly: [...(p.monthly || []).filter((y) => y.id !== x.id), x] })); setEdit(null); };
  const fresh = (p: Partial<Monthly> = {}): Monthly => ({ id: `m${Date.now()}`, name: "", amount: 0, kind: "entrada", ...p });
  const nice = (n: string) => n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return (
    <section className="card">
      <div className="row-between"><h2>Todo mês</h2>{!edit && <button className="chip" onClick={() => setEdit(fresh())}>＋ Adicionar</button>}</div>
      <p className="muted xsmall">Quanto você ganha de certo, mais ou menos. A Previsão e o Plano contam só com isto.</p>
      <div className="mo-total">
        <label className="field">Salário, na conta
          <input type="number" inputMode="decimal" min={0} placeholder="usa a média" value={settings.incomeOverride ?? ""} onChange={(e) => setSettings((s) => ({ ...s, incomeOverride: e.target.value ? Number(e.target.value) : undefined }))} />
        </label>
        <div><span className="muted xsmall">Total certo por mês</span><b>{settings.incomeOverride ? brl(settings.incomeOverride + sure) : "informe o salário"}</b></div>
      </div>
      {list.length > 0 && (
        <ul className="list">
          {list.map((x) => (
            <li key={x.id}>
              <div>
                <b>{x.name}</b>
                <span className="muted xsmall">{[x.day && x.kind === "entrada" ? `perto do dia ${x.day}` : "", x.from ? `a partir de ${monthLabel(x.from, true)}` : "", x.until ? `até ${monthLabel(x.until, true)}` : ""].filter(Boolean).join(", ") || "todo mês"}</span>
              </div>
              <div className="right">
                <b className={x.kind === "entrada" ? "pos" : ""}>{x.kind === "entrada" ? "+" : "−"}{brl(x.amount)}</b>
                <span className="ev-act"><button className="link" onClick={() => setEdit(x)}>editar</button><button className="link" onClick={() => setPlan((p) => ({ ...p, monthly: (p.monthly || []).filter((y) => y.id !== x.id) }))}>remover</button></span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!edit && seen.length > 0 && (
        <div className="mo-seen">
          <span className="muted xsmall">Costumam cair na sua conta e ainda não contam. É renda certa ou só devolvem o que você adiantou?</span>
          {seen.map((p) => (
            <div key={p.who} className="row-between">
              <span className="small"><b>{nice(p.name)}</b>, uns {brl(p.amount)} em {p.months} dos últimos 4 meses</span>
              <span className="mo-acts">
                <button className="chip" onClick={() => setEdit(fresh({ name: nice(p.name), amount: p.amount, day: p.day, who: p.who }))}>É renda</button>
                <button className="chip" onClick={() => setPlan((x) => ({ ...x, refunders: [...(x.refunders || []), { who: p.who, name: nice(p.name) }] }))}>É reembolso</button>
              </span>
            </div>
          ))}
        </div>
      )}
      {!edit && (plan.refunders || []).length > 0 && (
        <p className="muted xsmall note">
          Reembolsos, descontados dos seus gastos: {plan.refunders!.map((r, i) => (
            <span key={r.who}>{i ? ", " : ""}{r.name} <button className="link" onClick={() => setPlan((x) => ({ ...x, refunders: (x.refunders || []).filter((y) => y.who !== r.who) }))} aria-label={`Desfazer reembolso de ${r.name}`}>desfazer</button></span>
          ))}
        </p>
      )}
      {edit && <MonthlyForm key={edit.id} x={edit} onSave={save} onCancel={() => setEdit(null)} />}
    </section>
  );
}

function MonthlyForm({ x, onSave, onCancel }: { x: Monthly; onSave: (x: Monthly) => void; onCancel: () => void }) {
  const [v, setV] = useState(x);
  const set = (p: Partial<Monthly>) => setV((y) => ({ ...y, ...p }));
  const opts = (sel?: string) => { const l = nextMonths(37); return sel && !l.includes(sel) ? [sel, ...l] : l; };
  return (
    <div className="form">
      <div className="seg">
        <button className={v.kind === "entrada" ? "on" : ""} onClick={() => set({ kind: "entrada" })}>Recebo</button>
        <button className={v.kind === "gasto" ? "on" : ""} onClick={() => set({ kind: "gasto" })}>Pago</button>
      </div>
      <label className="field">Nome<input value={v.name} maxLength={60} placeholder={v.kind === "entrada" ? "Ex.: Ajuda nas contas" : "Ex.: Refeições sem o vale"} onChange={(e) => set({ name: e.target.value })} /></label>
      <div className="grid2">
        <label className="field">Valor por mês<input type="number" inputMode="decimal" min={0} value={v.amount || ""} placeholder="1000" onChange={(e) => set({ amount: Math.max(0, Number(e.target.value)) })} /></label>
        <label className="field">Dia<input type="number" inputMode="numeric" min={1} max={31} value={v.day ?? ""} placeholder="5" onChange={(e) => set({ day: e.target.value ? Math.min(31, Math.max(1, Number(e.target.value))) : undefined })} /></label>
        <label className="field">A partir de<select value={v.from || ""} onChange={(e) => set({ from: e.target.value || undefined })}><option value="">já vale</option>{opts(v.from).map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select></label>
        <label className="field">Até<select value={v.until || ""} onChange={(e) => set({ until: e.target.value || undefined })}><option value="">sem fim</option>{opts(v.until).map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select></label>
      </div>
      {v.kind === "entrada" && v.who && <span className="muted xsmall">O app reconhece o Pix desta pessoa e não conta duas vezes no mês.</span>}
      <div className="grid2">
        <button className="btn" onClick={onCancel}>Cancelar</button>
        <button className="btn primary" disabled={!v.name.trim() || !(v.amount > 0)} onClick={() => onSave({ ...v, name: v.name.trim() })}>Salvar</button>
      </div>
    </div>
  );
}

/** Gastos e entradas que não são de todo mês. */
export function EventsCard({ data, settings, plan, setPlan }: { data: FinanceData; settings: Settings; plan: Plan; setPlan: SetPlan }) {
  const [adding, setAdding] = useState(false);
  const thirteenMissing = thirteenth(data).filter((t) => !plan.events.some((e) => e.kind === "entrada" && e.month.endsWith(`-${t.month}`) && (e.month >= cur() || e.yearly)));
  const auto = (e: PlanEvent) => e.month <= addMonths(cur(), 1) && settled(e, e.month, data, settings.incomeOverride, plan.events);
  const fgts = fgtsWithdraw(data);
  const fgtsMissing = fgts && !plan.events.some((e) => /fgts/i.test(e.name)) ? fgts : null;
  return (
    <section className="card">
      <div className="row-between"><h2>Fora da rotina</h2>{!adding && <button className="chip" onClick={() => setAdding(true)}>＋ Adicionar</button>}</div>
      <p className="muted xsmall">Viagem, mudança, presente, 13º, férias. Vale para a Previsão e para o Plano.</p>
      {plan.events.length > 0 && (
        <ul className="list">
          {[...plan.events].sort((a, b) => a.month.localeCompare(b.month)).map((e) => (
            <li key={e.id}>
              <div><b className={e.done ? "muted" : ""}>{e.name}</b><span className="muted xsmall">{e.day ? `${String(e.day).padStart(2, "0")} de ` : ""}{monthLabel(e.month, true)}{e.yearly ? " · todo ano" : ""}{e.toDebt && plan.debts.some((d) => d.mode !== "grandes") ? " · vai para a dívida" : ""}{e.done ? " · feito" : auto(e) ? " · feito, pelo extrato" : ""}</span></div>
              <div className="right">
                <b className={e.kind === "entrada" ? "pos" : ""}>{e.kind === "entrada" ? "+" : "−"}{brl(e.amount)}</b>
                <span className="ev-act">
                  {e.month <= cur() && !auto(e) && <button className="link" onClick={() => setPlan((p) => ({ ...p, events: p.events.map((x) => (x.id === e.id ? { ...x, done: !x.done } : x)) }))}>{e.done ? "desfazer" : "já foi"}</button>}
                  {!/^(car|home|vac)-/.test(e.id) && <button className="link" onClick={() => setPlan((p) => ({ ...p, events: p.events.filter((x) => x.id !== e.id) }))}>remover</button>}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {thirteenMissing.length > 0 && (
        <button className="chip pl-13" onClick={() => setPlan((p) => ({
          ...p,
          events: [...p.events, ...thirteenMissing.map((t, i): PlanEvent => ({ id: `e${Date.now()}${i}`, name: t.month === "11" ? "13º, 1ª parcela" : "13º, 2ª parcela", amount: Math.round(t.amount), month: nextOf(t.month), kind: "entrada", yearly: true }))],
        }))}>＋ 13º do próximo ano ({brl(thirteenMissing.reduce((x, t) => x + t.amount, 0))}, igual ao deste ano)</button>
      )}
      {fgtsMissing && (
        <button className="chip pl-13" onClick={() => setPlan((p) => ({ ...p, events: [...p.events, { id: `e${Date.now()}`, name: "Saque-aniversário do FGTS", amount: Math.round(fgtsMissing.amount), month: nextOf(fgtsMissing.month), kind: "entrada", yearly: true }] }))}>
          ＋ Saque-aniversário do FGTS ({brl(fgtsMissing.amount)}, igual ao último)
        </button>
      )}
      {adding && <NewEvent hasDebt={plan.debts.some((d) => d.mode === "mensal")} onCancel={() => setAdding(false)} onSave={(e) => { setPlan((p) => ({ ...p, events: [...p.events, e] })); setAdding(false); }} />}
    </section>
  );
}

function NewEvent({ onSave, onCancel, hasDebt }: { onSave: (e: PlanEvent) => void; onCancel: () => void; hasDebt: boolean }) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [month, setMonth] = useState(addMonths(cur(), 1));
  const [kind, setKind] = useState<PlanEvent["kind"]>("gasto");
  const [toDebt, setToDebt] = useState(false);
  const [yearly, setYearly] = useState(false);
  const v = Number(amount);
  return (
    <div className="form">
      <div className="seg">
        <button className={kind === "gasto" ? "on" : ""} onClick={() => setKind("gasto")}>Vou gastar</button>
        <button className={kind === "entrada" ? "on" : ""} onClick={() => setKind("entrada")}>Vou receber</button>
      </div>
      <label className="field">Nome<input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "gasto" ? "Ex.: Viagem" : "Ex.: Férias"} /></label>
      <div className="grid2">
        <label className="field">Valor<input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="2000" /></label>
        <label className="field">Mês em que sai ou entra
          <select value={month} onChange={(e) => setMonth(e.target.value)}>{nextMonths(25).map((m) => <option key={m} value={m}>{monthLabel(m, true)}</option>)}</select>
        </label>
      </div>
      <label className="check"><input type="checkbox" checked={yearly} onChange={(e) => setYearly(e.target.checked)} /><span>Repete todo ano neste mês</span></label>
      {kind === "entrada" && hasDebt && <label className="check"><input type="checkbox" checked={toDebt} onChange={(e) => setToDebt(e.target.checked)} /><span>Usar tudo para pagar a dívida</span></label>}
      <div className="grid2">
        <button className="btn" onClick={onCancel}>Cancelar</button>
        <button className="btn primary" disabled={!name.trim() || !(v > 0)} onClick={() => onSave({ id: `e${Date.now()}`, name: name.trim(), amount: v, month, kind, yearly: yearly || undefined, toDebt: (kind === "entrada" && toDebt) || undefined })}>Salvar</button>
      </div>
    </div>
  );
}
