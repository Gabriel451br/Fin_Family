"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Input, Label, Select, FieldError } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  addMonthsISO,
  currentMonthStartISO,
  formatCurrency,
  formatMonth,
  monthsBetween,
  parseMoney,
} from "@/lib/format";
import { installmentProgress, lastInstallmentMonth, type FixedItem } from "@/lib/finance";
import { removeFixedAction, saveFixedAction } from "./actions";

type EndMode = "count" | "date";

/** Compra parcelada: valor da parcela e quando termina (por nº de parcelas ou por data). */
export function InstallmentForm({
  item,
  currency,
  onDone,
}: {
  item: FixedItem | null;
  currency: string;
  onDone: () => void;
}) {
  const thisMonth = currentMonthStartISO();
  const current = item ? installmentProgress(item, thisMonth) : null;

  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<EndMode>("count");
  const [amount, setAmount] = useState(item ? item.amount.toFixed(2).replace(".", ",") : "");
  const [firstText, setFirstText] = useState(String(item?.installments?.first ?? 1));
  const [totalText, setTotalText] = useState(String(item?.installments?.total ?? 10));
  const [startMonth, setStartMonth] = useState(item ? item.startDate : thisMonth);
  const [endMonth, setEndMonth] = useState(
    current ? current.lastMonth : addMonthsISO(thisMonth, 9),
  );

  const first = Math.max(1, Math.trunc(Number(firstText)) || 1);
  const end = endMonth < startMonth ? startMonth : endMonth;
  const total =
    mode === "count" ? Math.trunc(Number(totalText)) || 0 : first + monthsBetween(startMonth, end);
  const valid = total >= 2 && first <= total;
  const lastMonth = valid ? lastInstallmentMonth(startMonth, first, total) : null;
  // ao editar, mostra o que falta a partir de hoje; ao criar, a partir da próxima parcela
  const left = item && current ? total - current.number + 1 : total - first + 1;
  const value = parseMoney(amount);

  const months = (from: string, count: number) =>
    Array.from({ length: count }, (_, i) => addMonthsISO(from, i));
  const endOptions = months(startMonth, 120);
  if (!endOptions.includes(end)) endOptions.push(end);

  async function submit(formData: FormData) {
    const result = await saveFixedAction(item?.id ?? null, formData);
    if (result.error) setError(result.error);
    else onDone();
  }

  async function remove() {
    if (!item) return;
    if (!confirm(`Remover "${item.description}"? As parcelas dos meses anteriores continuam no histórico.`)) {
      return;
    }
    const result = await removeFixedAction(item.id);
    if (result.error) setError(result.error);
    else onDone();
  }

  return (
    <form action={submit} className="space-y-4">
      <input type="hidden" name="type" value="expense" />
      <input type="hidden" name="installment" value="1" />
      <input type="hidden" name="installment_total" value={total} />
      <input type="hidden" name="installment_first" value={first} />
      <input type="hidden" name="start_month" value={startMonth} />

      <div>
        <Label htmlFor="inst-name">O que você comprou</Label>
        <Input
          id="inst-name"
          name="description"
          required
          maxLength={60}
          defaultValue={item?.description}
          placeholder="Ex: Geladeira"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="inst-amount">Valor da parcela</Label>
          <MoneyInput
            id="inst-amount"
            name="amount"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="inst-day">Dia do vencimento</Label>
          <Input
            id="inst-day"
            name="day_of_month"
            type="number"
            inputMode="numeric"
            min={1}
            max={31}
            required
            defaultValue={item?.dayOfMonth ?? 10}
          />
        </div>
      </div>

      {!item && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="inst-start">Próxima parcela em</Label>
            <Select id="inst-start" value={startMonth} onChange={(e) => setStartMonth(e.target.value)}>
              {months(thisMonth, 13).map((m) => (
                <option key={m} value={m}>
                  {formatMonth(m)}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="inst-first">Qual parcela é essa</Label>
            <Input
              id="inst-first"
              type="number"
              inputMode="numeric"
              min={1}
              max={480}
              required
              value={firstText}
              onChange={(e) => setFirstText(e.target.value)}
            />
          </div>
        </div>
      )}

      <div className="space-y-2">
        <Label className="mb-0">Termina</Label>
        <SegmentedControl
          label="Como informar o fim"
          value={mode}
          options={[
            { value: "count", label: "Nº de parcelas" },
            { value: "date", label: "Até uma data" },
          ]}
          onChange={setMode}
        />
        {mode === "count" ? (
          <Input
            aria-label="Total de parcelas"
            type="number"
            inputMode="numeric"
            min={2}
            max={480}
            required
            value={totalText}
            onChange={(e) => setTotalText(e.target.value)}
          />
        ) : (
          <Select aria-label="Mês da última parcela" value={end} onChange={(e) => setEndMonth(e.target.value)}>
            {endOptions.map((m) => (
              <option key={m} value={m}>
                {formatMonth(m)}
              </option>
            ))}
          </Select>
        )}
      </div>

      <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700" aria-live="polite">
        {lastMonth ? (
          <>
            Última parcela ({total}/{total}) em <strong>{formatMonth(lastMonth)}</strong>.
            {Number.isFinite(value) && value > 0 && left > 0 && (
              <> Faltam {left} de {formatCurrency(value, currency)} = <strong>{formatCurrency(value * left, currency)}</strong>.</>
            )}
          </>
        ) : (
          "Informe pelo menos 2 parcelas, e uma próxima parcela que não passe do total."
        )}
      </div>

      <div>
        <Label htmlFor="inst-pay">Como você paga</Label>
        <Select
          id="inst-pay"
          name="pay_mode"
          defaultValue={item ? (item.onCard ? "card" : item.autoDebit ? "debit" : "manual") : "card"}
        >
          <option value="card">Cartão de crédito (cai na fatura)</option>
          <option value="manual">Eu pago (carnê, boleto, Pix)</option>
          <option value="debit">Débito automático na conta</option>
        </Select>
        {!item && (
          <p className="mt-1 text-xs text-slate-500">
            Se a parcela deste mês já está na fatura que você conferiu no Caixa, comece pela do mês
            que vem para não contar duas vezes.
          </p>
        )}
      </div>

      <FieldError>{error}</FieldError>
      <SubmitButton size="lg" className="w-full" disabled={!valid}>
        Salvar
      </SubmitButton>
      {item && (
        <button
          type="button"
          onClick={remove}
          className="flex w-full items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium text-red-600 hover:bg-red-50"
        >
          <Trash2 className="h-4 w-4" /> Remover
        </button>
      )}
    </form>
  );
}
