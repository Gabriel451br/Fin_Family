"use client";

import { useState } from "react";
import { CheckCircle2, Scale, Trash2 } from "lucide-react";
import { Input, Label, FieldError } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Modal } from "@/components/ui/modal";
import { SubmitButton } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { formatCurrency, formatDayMonth, parseMoney } from "@/lib/format";
import { WALLET_LABELS, type Wallet } from "@/lib/finance";
import type { AdjustmentKind, CashAdjustment, CashPosition } from "@/lib/data/cash";
import {
  manualAdjustAction,
  reconcileAction,
  removeAdjustmentAction,
  setAdjustmentInDashboardAction,
} from "./actions";

const KIND_LABELS: Record<AdjustmentKind, string> = {
  opening: "Saldo inicial",
  reconciliation: "Conferência",
  manual: "Ajuste manual",
};

function signed(value: number, currency: string) {
  const text = formatCurrency(Math.abs(value), currency);
  return value < 0 ? `−${text}` : value > 0 ? `+${text}` : text;
}

export function CashClient({
  position,
  currency,
  canManage,
}: {
  position: CashPosition;
  currency: string;
  canManage: boolean;
}) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggleDashboard(a: CashAdjustment) {
    const result = await setAdjustmentInDashboardAction(a.id, !a.inDashboard);
    setError(result.error ?? null);
  }

  async function remove(a: CashAdjustment) {
    if (!confirm("Desfazer este ajuste? O saldo do app volta ao valor anterior.")) return;
    const result = await removeAdjustmentAction(a.id);
    setError(result.error ?? null);
  }

  return (
    <div className="space-y-6">
      {(["cash", "benefit"] as const).map((key) => (
        <WalletCard
          key={key}
          wallet={key}
          data={position[key]}
          currency={currency}
          canManage={canManage}
          onOpen={() => setWallet(key)}
        />
      ))}

      <p className="px-1 text-xs text-slate-500">
        O saldo do app soma tudo que já aconteceu: lançamentos, receitas fixas já vencidas,
        contas pagas (ou em débito automático) e os ajustes abaixo. Contas ainda não pagas não
        saem do saldo. Confira de vez em quando com o saldo real do banco, da carteira ou do
        cartão de vale.
      </p>

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold text-slate-900">Histórico de ajustes</h2>
        {position.history.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
            Nenhum ajuste ainda. Comece conferindo o saldo real: a diferença vira o saldo inicial.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {position.history.map((a) => (
              <li key={a.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-900">
                    {KIND_LABELS[a.kind]}{" "}
                    <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {WALLET_LABELS[a.wallet]}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatDayMonth(a.date)}
                    {a.expectedBalance !== null && a.informedBalance !== null
                      ? ` · app ${formatCurrency(a.expectedBalance, currency)} → real ${formatCurrency(a.informedBalance, currency)}`
                      : ""}
                  </p>
                  {a.note && <p className="mt-0.5 text-xs text-slate-600">{a.note}</p>}
                  {a.kind !== "opening" && a.amount !== 0 && (
                    <div className="mt-1.5 flex items-center gap-2">
                      {a.inDashboard && (
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-[#1c5cab]">
                          No saldo do mês
                        </span>
                      )}
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => toggleDashboard(a)}
                          className="text-xs font-medium text-blue-700 hover:underline"
                        >
                          {a.inDashboard ? "Tirar do Painel" : "Levar para o Painel"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <span
                  className={cn(
                    "shrink-0 text-sm font-semibold tabular-nums",
                    a.amount < 0 ? "text-[#d03b3b]" : a.amount > 0 ? "text-[#1c5cab]" : "text-slate-500",
                  )}
                >
                  {signed(a.amount, currency)}
                </span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => remove(a)}
                    className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    aria-label="Desfazer ajuste"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <FieldError>{error}</FieldError>
      </section>

      <Modal
        open={wallet !== null}
        onClose={() => setWallet(null)}
        title={wallet ? `Conferir saldo — ${WALLET_LABELS[wallet]}` : ""}
      >
        {wallet && (
          <AdjustForm
            key={wallet}
            wallet={wallet}
            data={position[wallet]}
            currency={currency}
            onDone={() => setWallet(null)}
          />
        )}
      </Modal>
    </div>
  );
}

function WalletCard({
  wallet,
  data,
  currency,
  canManage,
  onOpen,
}: {
  wallet: Wallet;
  data: CashPosition["cash"];
  currency: string;
  canManage: boolean;
  onOpen: () => void;
}) {
  const negative = data.balance < 0;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-900">{WALLET_LABELS[wallet]}</h2>
        {canManage && (
          <button
            type="button"
            onClick={onOpen}
            className="flex items-center gap-1.5 rounded-lg bg-[#2a78d6] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1c5cab]"
          >
            <Scale className="h-3.5 w-3.5" aria-hidden /> Conferir saldo
          </button>
        )}
      </div>

      <p className="mt-3 text-xs font-medium uppercase tracking-wide text-slate-500">
        Saldo no app hoje
      </p>
      <p className="text-3xl font-semibold tabular-nums text-slate-900">
        {negative ? "−" : ""}
        {formatCurrency(Math.abs(data.balance), currency)}
      </p>

      <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-lg bg-slate-50 p-2">
          <dt className="text-slate-500">Entradas</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
            {formatCurrency(data.income, currency)}
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-2">
          <dt className="text-slate-500">Saídas</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
            {formatCurrency(data.expense, currency)}
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-2">
          <dt className="text-slate-500">Ajustes</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
            {signed(data.adjustments, currency)}
          </dd>
        </div>
      </dl>

      {(data.upcomingIncome > 0 || data.upcomingExpense > 0) && (
        <p className="mt-3 text-xs text-slate-600">
          Previsto no fim do mês:{" "}
          <span className="font-semibold text-slate-900">
            {formatCurrency(data.forecast, currency)}
          </span>{" "}
          ({data.upcomingIncome > 0 ? `+${formatCurrency(data.upcomingIncome, currency)} a receber` : ""}
          {data.upcomingIncome > 0 && data.upcomingExpense > 0 ? ", " : ""}
          {data.upcomingExpense > 0 ? `−${formatCurrency(data.upcomingExpense, currency)} em contas` : ""}
          ; sem contar gastos variáveis)
        </p>
      )}
      {!data.hasAdjustments && (
        <p className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
          Ainda sem saldo inicial. Na primeira conferência, a diferença entre o saldo real e o do
          app vira o <strong>saldo inicial</strong>.
        </p>
      )}
    </section>
  );
}

function AdjustForm({
  wallet,
  data,
  currency,
  onDone,
}: {
  wallet: Wallet;
  data: CashPosition["cash"];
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

      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Tipo de ajuste">
        {(
          [
            ["check", "Conferir saldo"],
            ["manual", "Ajuste manual"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => {
              setMode(value);
              setError(null);
            }}
            aria-pressed={mode === value}
            className={cn(
              "rounded-lg border py-2 text-sm font-medium transition-colors",
              mode === value
                ? "border-slate-900 bg-slate-900 text-white"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "check" ? (
        <>
          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            <p className="text-xs text-slate-500">Saldo no app hoje</p>
            <p className="font-semibold tabular-nums text-slate-900">
              {formatCurrency(data.balance, currency)}
            </p>
          </div>
          <div>
            <Label htmlFor="informed">Saldo real agora</Label>
            <MoneyInput
              id="informed"
              name="informed"
              size="lg"
              required
              value={informed}
              onChange={(e) => setInformed(e.target.value)}
            />
            <p className="mt-1 text-xs text-slate-500">
              Olhe o saldo no app do banco, na carteira ou no cartão de vale.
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
                  Diferença de <strong>{signed(diff, currency)}</strong>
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
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Entrada ou saída">
            {(
              [
                ["in", "Entrada (+)"],
                ["out", "Saída (−)"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setDirection(value)}
                aria-pressed={direction === value}
                className={cn(
                  "rounded-lg border py-2 text-sm font-medium transition-colors",
                  direction === value
                    ? "border-slate-900 bg-white text-slate-900 ring-1 ring-slate-900"
                    : "border-slate-200 bg-slate-50 text-slate-500 hover:bg-white",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div>
            <Label htmlFor="amount">Valor</Label>
            <MoneyInput id="amount" name="amount" size="lg" required />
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
