"use client";

import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FinanceData } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { cashForecast } from "@/lib/forecast";
import { brl, catPt, monthLabel } from "@/lib/analytics";
import { C, ChartTip, Stat, axisProps, yFmt } from "./ui";

const fmtD = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
const KIND: Record<string, string> = { entrada: "Entrada", fixa: "Conta fixa", cartao: "Fatura", manual: "Conta cadastrada", variavel: "Estimativa" };

export default function Previsao({ data, settings, setSettings, openConfig }: {
  data: FinanceData; settings: Settings; setSettings: (fn: (s: Settings) => Settings) => void; openConfig: () => void;
}) {
  const f = useMemo(() => cashForecast(data, settings), [data, settings]);
  const rows = f.rows.map((r) => ({ ...r, label: monthLabel(r.month), tipLabel: monthLabel(r.month, true) }));
  const last = rows[rows.length - 1];
  const negMonth = rows.find((r) => r.saldoFinal < 0);
  const deficit = rows.slice(1).filter((r) => r.resultado < 0);
  const ignored = new Set(settings.ignoredRecurring);
  const toggleRec = (key: string) =>
    setSettings((s) => ({
      ...s,
      ignoredRecurring: s.ignoredRecurring.includes(key) ? s.ignoredRecurring.filter((k) => k !== key) : [...s.ignoredRecurring, key],
    }));

  return (
    <>
      {negMonth ? (
        <div className="card alert bad">
          <b>⚠ Saldo pode ficar negativo em {monthLabel(negMonth.month, true)}</b>
          <p className="small">Previsão de {brl(negMonth.saldoFinal)} no fim do mês. Veja abaixo o que pesa mais.</p>
        </div>
      ) : deficit.length > 0 ? (
        <div className="card alert warn2">
          <b>Atenção: {deficit.length} {deficit.length === 1 ? "mês fecha" : "meses fecham"} com mais saídas que entradas</b>
          <p className="small">{deficit.map((r) => `${monthLabel(r.month)} (${brl(r.resultado, true)})`).join(" · ")}</p>
        </div>
      ) : (
        <div className="card alert good">
          <b>✓ Todos os meses previstos fecham no azul</b>
        </div>
      )}

      <section className="card hero">
        <span className="muted small">Saldo previsto nas contas · fim de {monthLabel(last.month, true)}</span>
        <div className={`hero-n ${last.saldoFinal < 0 ? "neg" : ""}`}>{brl(last.saldoFinal)}</div>
        <div className="stats3">
          <Stat label="Saldo hoje" value={brl(f.startBalance, true)} />
          <Stat label="Entra / mês" value={brl(rows.slice(1).reduce((s, r) => s + r.entradas, 0) / Math.max(1, rows.length - 1), true)} />
          <Stat label="Sai / mês" value={brl(rows.slice(1).reduce((s, r) => s + r.saidas, 0) / Math.max(1, rows.length - 1), true)} />
        </div>
      </section>

      <section className="card">
        <h2>Entradas e saídas previstas</h2>
        <p className="muted xsmall">O mês atual ({rows[0].label}) conta só o que ainda falta acontecer.</p>
        <div className="chart">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={rows} barGap={2} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} tickFormatter={yFmt} width={34} />
              <Tooltip content={<ChartTip />} cursor={{ fill: "rgba(255,255,255,.05)", stroke: "none" }} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
              <Bar animationDuration={500} dataKey="entradas" name="Entradas" fill={C.s1} radius={[4, 4, 0, 0]} />
              <Bar animationDuration={500} dataKey="saidas" name="Saídas" fill={C.s2} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="card">
        <h2>Saldo previsto no fim de cada mês</h2>
        <div className="chart">
          <ResponsiveContainer width="100%" height={170}>
            <LineChart data={rows}>
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} tickFormatter={yFmt} width={34} domain={["auto", "auto"]} />
              <ReferenceLine y={0} stroke="#666" strokeDasharray="3 3" />
              <Tooltip content={<ChartTip />} cursor={{ stroke: "#555" }} />
              <Line animationDuration={500} dataKey="saldoFinal" name="Saldo" stroke={C.s1} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5, stroke: "#191919", strokeWidth: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="card">
        <h2>Mês a mês</h2>
        <p className="muted xsmall">Toque num mês para ver cada item.</p>
        {rows.map((r) => (
          <details key={r.month} className="fmonth">
            <summary>
              <span className="fm-name">{monthLabel(r.month, true)}{r === rows[0] ? " (restante do mês)" : ""}</span>
              <span className={`fm-res ${r.resultado >= 0 ? "pos" : "neg"}`}>{r.resultado >= 0 ? "+" : ""}{brl(r.resultado, true)}</span>
              <span className="muted xsmall fm-bal">saldo {brl(r.saldoFinal, true)}</span>
            </summary>
            <div className="fm-grid xsmall">
              <span>Entradas</span><b>{brl(r.entradas)}</b>
              <span>Faturas de cartão</span><b>{brl(r.cartoes)}</b>
              <span>Contas fixas</span><b>{brl(r.fixas)}</b>
              <span>Contas cadastradas</span><b>{brl(r.manuais)}</b>
              <span>Outros gastos (média)</span><b>{brl(r.variaveis)}</b>
            </div>
            <ul className="list">
              {r.detail.sort((a, b) => b.value - a.value).map((d, i) => (
                <li key={i}>
                  <div><b>{d.label}</b><span className="muted xsmall">{KIND[d.kind]}</span></div>
                  <b className={d.kind === "entrada" ? "pos" : ""}>{d.kind === "entrada" ? "+" : "−"}{brl(d.value)}</b>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </section>

      <section className="card">
        <h2>Próximas faturas</h2>
        {f.cards.map((c) => (
          <div key={c.account.id} className="fcard">
            <div className="row-between">
              <b>{c.account.name}</b>
              <span className="muted xsmall">fecha dia {c.cycle.closeDay} · vence dia {c.cycle.dueDay} ({c.cycle.source})</span>
            </div>
            <ul className="list">
              {c.bills.slice(0, settings.forecastMonths).map((b) => (
                <li key={b.dueKey}>
                  <div>
                    <b>Vence {fmtD(b.dueDate)} <span className={`badge ${b.status === "aberta" ? "" : b.status === "fechada" ? "ok" : "muted"}`}>{b.status}</span></b>
                    <span className="muted xsmall">
                      lançado {brl(b.posted, true)}
                      {b.installments > 0 && ` · parcelas ${brl(b.installments, true)}`}
                      {b.estimated > 0 && ` · estimado ${brl(b.estimated, true)}`}
                    </span>
                  </div>
                  <b>{brl(b.total)}</b>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <button className="btn full" onClick={openConfig}>Ajustar datas de fechamento e vencimento</button>
      </section>

      <section className="card">
        <h2>Contas recorrentes detectadas</h2>
        <p className="muted xsmall">Encontradas em pelo menos 3 dos últimos 4 meses, com valor parecido. Desmarque o que não deve entrar na previsão. As do cartão já estão dentro da média da fatura.</p>
        <ul className="list">
          {f.recurring.map((r) => (
            <li key={r.key}>
              <label className="check grow">
                <input type="checkbox" checked={!ignored.has(r.key)} onChange={() => toggleRec(r.key)} />
                <div>
                  <b>{r.name}</b>
                  <span className="muted xsmall">{r.income ? "Entrada" : catPt(r.category)} · dia ~{r.day} · {r.source === "card" ? "no cartão" : "na conta"} · {r.months}/4 meses{r.paidThisMonth ? " · já caiu este mês" : ""}</span>
                </div>
              </label>
              <b className={r.income ? "pos" : ""}>{r.income ? "+" : ""}{brl(r.amount)}</b>
            </li>
          ))}
          {f.recurring.length === 0 && <li className="muted small">Nenhuma recorrência encontrada ainda.</li>}
        </ul>
        <button className="btn full" onClick={openConfig}>Cadastrar contas a pagar / renda esperada</button>
      </section>

      <p className="muted xsmall note">
        Como a previsão é feita: saldo atual das contas + renda recorrente − faturas (o que já foi lançado + parcelas futuras + média dos seus gastos no cartão
        nas últimas 3 faturas) − contas fixas − contas cadastradas − média de outros gastos da conta ({brl(f.varAvg)}/mês). É uma estimativa, não uma certeza.
      </p>
    </>
  );
}
