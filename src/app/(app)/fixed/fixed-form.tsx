"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Input, Label, Select, FieldError } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SubmitButton } from "@/components/ui/submit-button";
import { WALLET_LABELS, type FixedFrequency, type FixedItem, type FlowType, type Wallet } from "@/lib/finance";
import { removeFixedAction, saveFixedAction } from "./actions";

export const MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

export function FixedForm({
  item,
  type,
  onDone,
}: {
  item: FixedItem | null;
  type: FlowType;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [frequency, setFrequency] = useState<FixedFrequency>(item?.frequency ?? "monthly");
  const [wallet, setWallet] = useState<Wallet>(item?.wallet ?? "cash");
  const yearly = frequency === "yearly";
  const currentMonth = new Date().getMonth() + 1;

  async function submit(formData: FormData) {
    const result = await saveFixedAction(item?.id ?? null, formData);
    if (result.error) setError(result.error);
    else onDone();
  }

  async function remove() {
    if (!item) return;
    if (!confirm(`Remover "${item.description}"? Os meses anteriores continuam no histórico.`)) {
      return;
    }
    const result = await removeFixedAction(item.id);
    if (result.error) setError(result.error);
    else onDone();
  }

  return (
    <form action={submit} className="space-y-4">
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="frequency" value={frequency} />
      <input type="hidden" name="wallet" value={wallet} />
      <div>
        <Label htmlFor="description">Nome</Label>
        <Input
          id="description"
          name="description"
          required
          maxLength={60}
          defaultValue={item?.description}
          placeholder={type === "income" ? "Ex: Salário" : "Ex: Aluguel, IPVA"}
        />
      </div>

      {!item && (
        <div>
          <Label htmlFor="frequency_select">Quando cobra</Label>
          <Select
            id="frequency_select"
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as FixedFrequency)}
          >
            <option value="monthly">Todo mês</option>
            <option value="yearly">Uma vez por ano (ex: IPVA)</option>
          </Select>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2 sm:col-span-1">
          <Label htmlFor="amount">{yearly ? "Valor da cobrança" : "Valor por mês"}</Label>
          <MoneyInput
            id="amount"
            name="amount"
            required
            defaultValue={item ? item.amount.toFixed(2).replace(".", ",") : ""}
          />
        </div>
        {yearly && (
          <div>
            <Label htmlFor="month_of_year">Mês</Label>
            <Select
              id="month_of_year"
              name="month_of_year"
              defaultValue={item ? Number(item.startDate.slice(5, 7)) : currentMonth}
            >
              {MONTHS.map((name, i) => (
                <option key={name} value={i + 1}>
                  {name}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div>
          <Label htmlFor="day_of_month">Dia do vencimento</Label>
          <Input
            id="day_of_month"
            name="day_of_month"
            type="number"
            inputMode="numeric"
            min={1}
            max={31}
            required
            defaultValue={item?.dayOfMonth ?? 5}
          />
        </div>
      </div>
      {type === "income" && (
        <div>
          <Label>Entra como</Label>
          <SegmentedControl
            label="Dinheiro ou vale"
            value={wallet}
            options={[
              { value: "cash", label: WALLET_LABELS.cash },
              { value: "benefit", label: WALLET_LABELS.benefit },
            ]}
            onChange={setWallet}
          />
          {wallet === "benefit" && (
            <p className="mt-1 text-xs text-slate-500">
              Vale-alimentação/refeição: entra no saldo total e também no saldo de VA/VR.
            </p>
          )}
        </div>
      )}
      {type === "expense" && (
        <div>
          <Label htmlFor="pay_mode">Como você paga</Label>
          <Select
            id="pay_mode"
            name="pay_mode"
            defaultValue={item?.onCard ? "card" : item?.autoDebit ? "debit" : "manual"}
          >
            <option value="manual">Eu pago (Pix, boleto…) — avisa o vencimento</option>
            <option value="debit">Débito automático na conta</option>
            <option value="card">Cartão de crédito (cai na fatura)</option>
          </Select>
          <p className="mt-1 text-xs text-slate-500">
            Débito automático e cartão são automáticos: não ficam como &quot;a pagar&quot; nem geram
            aviso. No cartão, o valor entra na fatura e só sai da conta quando você paga a fatura.
          </p>
        </div>
      )}
      {yearly && !item && (
        <p className="text-xs text-slate-500">
          Se o mês escolhido já passou este ano, a primeira cobrança aparece no ano que vem.
        </p>
      )}
      <FieldError>{error}</FieldError>
      <SubmitButton size="lg" className="w-full">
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
