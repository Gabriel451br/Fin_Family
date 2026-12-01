"use client";

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Input, Label, FieldError } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SubmitButton } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { formatCurrency, formatDelta, parseMoney } from "@/lib/format";
import { type PayMethod } from "@/lib/finance";
import { manualAdjustAction, payCardAction, reconcileAction } from "./actions";

export function AdjustForm({
  wallet,
  data,
  currency,
  onDone,
}: {
  wallet: PayMethod;
  data: { balance: number; hasAdjustments: boolean };
  currency: string;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<"check" | "manual">("check");
  const [informed, setInformed] = useState("");
  const [direction, setDirection] = useState<"in" | "out">("out");
  const [error, setError] = useState<string | null>(null);

  const informedValue = informed.trim() === "" ? NaN : parseMoney(informed);
  const diff = Number.isFinite(informedValue)
    ? Math.round((informedValue - data.balance) * 100) / 100
    : null;

  async function submit(formData: FormData) {
    const result =
      mode === "check" ? await reconcileAction(formData) : await manualAdjustAction(formData);
    if (result.error) setError(result.error);
    else onDone();
  }

  return (
    <form action={submit} className="space-y-4">
      <input type="hidden" name="wallet" value={wallet} />
      <input type="hidden" name="direction" value={direction} />

      <SegmentedControl
        label="Tipo de ajuste"
        value={mode}
        options={[
          { value: "check", label: wallet === "credit" ? "Conferir fatura" : "Conferir saldo" },
          { value: "manual", label: "Ajuste manual" },
        ]}
        onChange={(value) => {
          setMode(value);
          setError(null);
        }}
      />

      {mode === "check" ? (
        <>
          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            <p className="text-xs text-slate-500">
              {wallet === "credit" ? "Fatura no app hoje (o que você deve no cartão)" : "Saldo no app hoje"}
            </p>
            <p className="font-semibold tabular-nums text-slate-900">
              {formatCurrency(data.balance, currency)}
            </p>
          </div>
          <div>
            <Label htmlFor="informed">
              {wallet === "credit" ? "Total devido no cartão agora" : "Saldo real agora"}
            </Label>
            <MoneyInput
              key="informed"
              id="informed"
              name="informed"
              size="lg"
              required
              value={informed}
              onChange={(e) => setInformed(e.target.value)}
            />
            <p className="mt-1 text-xs text-slate-500">
              {wallet === "credit"
                ? "Some a fatura aberta com o que já foi comprado e ainda não fechou (veja no app do cartão)."
                : "Olhe o saldo no app do banco, na carteira ou no cartão de vale."}
            </p>
          </div>
          {diff !== null && (
            <p
              className={cn(
                "flex items-center gap-1.5 rounded-lg p-3 text-sm",
                diff === 0 ? "bg-blue-50 text-[#1c5cab]" : "bg-amber-50 text-amber-900",
              )}
            >
              {diff === 0 ? (
                <>
                  <CheckCircle2 className="h-4 w-4" aria-hidden /> O saldo confere!
                </>
              ) : (
                <span>
                  Diferença de <strong>{formatDelta(diff, currency)}</strong>
                  {data.hasAdjustments
                    ? " — será registrada como ajuste."
                    : " — será registrada como saldo inicial."}
                </span>
              )}
            </p>
          )}
        </>
      ) : (
        <>
          <SegmentedControl
            label="Entrada ou saída"
            variant="outline"
            value={direction}
            options={[
              { value: "in", label: wallet === "credit" ? "Aumenta a fatura (+)" : "Entrada (+)" },
              { value: "out", label: wallet === "credit" ? "Reduz a fatura (−)" : "Saída (−)" },
            ]}
            onChange={setDirection}
          />
          <div>
            <Label htmlFor="amount">Valor</Label>
            <MoneyInput key="amount" id="amount" name="amount" size="lg" required />
          </div>
        </>
      )}

      {(mode === "manual" || data.hasAdjustments) && (
        <label className="flex items-start gap-3 rounded-lg border border-slate-200 p-3">
          <input
            type="checkbox"
            name="in_dashboard"
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
          />
          <span>
            <span className="block text-sm font-medium text-slate-900">
              Levar para o saldo do mês no Painel
            </span>
            <span className="block text-xs text-slate-500">
              A diferença entra no Painel como ajuste de caixa (receita se positiva, despesa se
              negativa). Dá para mudar depois no histórico.
            </span>
          </span>
        </label>
      )}

      <div>
        <Label htmlFor="note">{mode === "manual" ? "Motivo" : "Observação (opcional)"}</Label>
        <Input
          id="note"
          name="note"
          maxLength={120}
          required={mode === "manual"}
          placeholder={mode === "manual" ? "Ex: troco que sobrou, saque não lançado" : "Ex: conferido com o extrato"}
        />
      </div>

      <FieldError>{error}</FieldError>
      <SubmitButton size="lg" className="w-full">
        {mode === "check" ? "Registrar conferência" : "Registrar ajuste"}
      </SubmitButton>
    </form>
  );
}

export function PayCardForm({
  debt,
  today,
  currency,
  onDone,
}: {
  debt: number;
  today: string;
  currency: string;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);

  async function submit(formData: FormData) {
    const result = await payCardAction(formData);
    if (result.error) setError(result.error);
    else onDone();
  }

  return (
    <form action={submit} className="space-y-4">
      <div className="rounded-lg bg-slate-50 p-3 text-sm">
        <p className="text-xs text-slate-500">Fatura em aberto no app</p>
        <p className="font-semibold tabular-nums text-slate-900">{formatCurrency(debt, currency)}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="pay-amount">Valor pago</Label>
          <MoneyInput
            id="pay-amount"
            name="amount"
            required
            defaultValue={debt > 0 ? debt.toFixed(2).replace(".", ",") : ""}
          />
        </div>
        <div>
          <Label htmlFor="pay-date">Data</Label>
          <Input id="pay-date" name="date" type="date" required defaultValue={today} />
        </div>
      </div>
      <div>
        <Label htmlFor="pay-note">Observação (opcional)</Label>
        <Input id="pay-note" name="note" maxLength={120} placeholder="Ex: fatura de dezembro" />
      </div>
      <p className="text-xs text-slate-500">
        O valor sai do saldo da conta e abate o que você deve no cartão. Não conta como nova despesa
        no Painel: os gastos já foram contados quando você lançou as compras.
      </p>
      <FieldError>{error}</FieldError>
      <SubmitButton size="lg" className="w-full">
        Registrar pagamento
      </SubmitButton>
    </form>
  );
}
