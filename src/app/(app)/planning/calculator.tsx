"use client";

import { useState } from "react";
import { Input, Label } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { addMonthsISO, formatCurrency, formatMonth, parseMoney } from "@/lib/format";
import { formatMonths, futureValue, monthsToReach, requiredMonthly } from "@/lib/planning";

type Mode = "total" | "monthly" | "time";

const read = (v: string) => {
  const n = parseMoney(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Juros compostos em três perguntas: quanto terei, quanto guardar e quanto tempo leva. */
export function Calculator({
  defaultRate,
  surplus,
  currency,
  monthStart,
}: {
  defaultRate: number;
  surplus: number;
  currency: string;
  monthStart: string;
}) {
  const [mode, setMode] = useState<Mode>("total");
  const [initial, setInitial] = useState("");
  const [perMonth, setPerMonth] = useState(surplus > 0 ? String(Math.floor(surplus)) : "500");
  const [target, setTarget] = useState("50000");
  const [years, setYears] = useState("10");
  const [rate, setRate] = useState(String(defaultRate).replace(".", ","));

  const annual = Math.min(30, read(rate));
  const months = Math.min(720, Math.round(read(years) * 12));
  const start = read(initial);
  const contribution = read(perMonth);
  const goal = read(target);

  const needed = requiredMonthly(goal, start, annual, months);
  const time = monthsToReach(goal, start, contribution, annual);
  const total = futureValue(start, contribution, annual, months);

  let title = "";
  let value = "";
  let paidIn = 0;
  let final = 0;
  if (mode === "total") {
    title = `Em ${formatMonths(months)} você terá`;
    value = formatCurrency(total, currency);
    paidIn = start + contribution * months;
    final = total;
  } else if (mode === "monthly") {
    title = `Para chegar em ${formatMonths(months)}, guarde por mês`;
    value = needed === null ? "Informe um prazo" : formatCurrency(needed, currency);
    paidIn = start + (needed ?? 0) * months;
    final = needed === null ? 0 : Math.max(goal, futureValue(start, needed, annual, months));
  } else {
    title = "Você chega lá em";
    value = time === null ? "Mais de 80 anos" : formatMonths(time);
    paidIn = start + contribution * (time ?? 0);
    final = time === null ? 0 : futureValue(start, contribution, annual, time);
  }
  const interest = Math.max(0, final - paidIn);

  return (
    <div className="space-y-4">
      <SegmentedControl
        label="O que calcular"
        variant="outline"
        value={mode}
        options={[
          { value: "total", label: "Quanto terei" },
          { value: "monthly", label: "Quanto guardar" },
          { value: "time", label: "Quanto tempo" },
        ]}
        onChange={setMode}
      />

      <section className="rounded-2xl border border-slate-200 bg-white p-5" aria-live="polite">
        <p className="text-xs text-slate-500">{title}</p>
        <p className="mt-1 text-3xl font-semibold tabular-nums text-slate-900">{value}</p>
        {mode === "time" && time !== null && time > 0 && (
          <p className="text-xs text-slate-500">{formatMonth(addMonthsISO(monthStart, time))}</p>
        )}
        {final > 0 && (
          <>
            <div className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
              <div className="bg-[#1c5cab]" style={{ width: `${(paidIn / final) * 100}%` }} />
              <div className="bg-[#7fb0ee]" style={{ width: `${(interest / final) * 100}%` }} />
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="flex items-center gap-1.5 text-slate-600">
                  <span className="h-2 w-2 rounded-full bg-[#1c5cab]" aria-hidden /> Sai do seu bolso
                </dt>
                <dd className="mt-0.5 font-semibold tabular-nums text-slate-900">
                  {formatCurrency(paidIn, currency)}
                </dd>
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-slate-600">
                  <span className="h-2 w-2 rounded-full bg-[#7fb0ee]" aria-hidden /> Vem dos juros
                </dt>
                <dd className="mt-0.5 font-semibold tabular-nums text-slate-900">
                  {formatCurrency(interest, currency)}
                </dd>
              </div>
            </dl>
          </>
        )}
      </section>

      <section className="grid grid-cols-2 gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        {mode !== "total" && (
          <div className="col-span-2">
            <Label htmlFor="calc-target">Quero juntar</Label>
            <MoneyInput id="calc-target" value={target} onChange={(e) => setTarget(e.target.value)} />
          </div>
        )}
        <div>
          <Label htmlFor="calc-initial">Já tenho</Label>
          <MoneyInput id="calc-initial" value={initial} onChange={(e) => setInitial(e.target.value)} />
        </div>
        {mode !== "monthly" && (
          <div>
            <Label htmlFor="calc-monthly">Guardo por mês</Label>
            <MoneyInput id="calc-monthly" value={perMonth} onChange={(e) => setPerMonth(e.target.value)} />
          </div>
        )}
        {mode !== "time" && (
          <div>
            <Label htmlFor="calc-years">Por quantos anos</Label>
            <Input
              id="calc-years"
              inputMode="decimal"
              value={years}
              onChange={(e) => setYears(e.target.value)}
            />
          </div>
        )}
        <div className={mode === "total" ? "" : "col-span-2"}>
          <Label htmlFor="calc-rate">Juros acima da inflação, % ao ano</Label>
          <Input
            id="calc-rate"
            inputMode="decimal"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
        </div>
      </section>

      <p className="px-1 text-xs text-slate-500">
        Resultado em dinheiro de hoje. A taxa sugerida é a da renda fixa básica no cenário atual, já
        sem imposto; no longo prazo ela pode ser menor.
      </p>
    </div>
  );
}
