"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Input, Label, FieldError } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { SubmitButton } from "@/components/ui/submit-button";
import { formatCurrency, formatDayMonth } from "@/lib/format";
import { type Bill } from "@/lib/finance";
import { markPaidAction, undoPaidAction } from "./actions";

export function PayForm({
  bill,
  today,
  currency,
  onDone,
}: {
  bill: Bill;
  today: string;
  currency: string;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  // só há pagamento registrado (para desfazer) quando foi marcado à mão
  const paid = bill.status === "paid";
  const auto = bill.status === "auto_done";
  const amount = paid || auto ? (bill.paidAmount ?? bill.item.amount) : bill.item.amount;

  async function submit(formData: FormData) {
    const result = await markPaidAction(bill.item.id, bill.month, formData);
    if (result.error) setError(result.error);
    else onDone();
  }

  async function undo() {
    if (!confirm("Desfazer o pagamento? A conta volta para \"falta pagar\".")) return;
    const result = await undoPaidAction(bill.item.id, bill.month);
    if (result.error) setError(result.error);
    else onDone();
  }

  return (
    <form action={submit} className="space-y-4">
      <div>
        <p className="text-sm font-semibold text-slate-900">{bill.item.description}</p>
        <p className="text-xs text-slate-500">
          Vencimento: {formatDayMonth(bill.dueDate)} · cadastrada por{" "}
          {formatCurrency(bill.item.amount, currency)}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="paid_date">Pago em</Label>
          <Input
            id="paid_date"
            name="paid_date"
            type="date"
            required
            defaultValue={bill.paidDate ?? today}
          />
        </div>
        <div>
          <Label htmlFor="pay_amount">Valor pago</Label>
          <MoneyInput
            id="pay_amount"
            name="amount"
            required
            defaultValue={amount.toFixed(2).replace(".", ",")}
          />
        </div>
      </div>
      <FieldError>{error}</FieldError>
      <SubmitButton size="lg" className="w-full">
        {paid || auto ? "Salvar alterações" : "Marcar como paga"}
      </SubmitButton>
      {paid && (
        <button
          type="button"
          onClick={undo}
          className="flex w-full items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium text-red-600 hover:bg-red-50"
        >
          <Trash2 className="h-4 w-4" /> Desfazer pagamento
        </button>
      )}
    </form>
  );
}
