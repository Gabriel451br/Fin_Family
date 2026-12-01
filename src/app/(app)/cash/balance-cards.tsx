"use client";

import { CreditCard, Scale } from "lucide-react";
import { formatBalance, formatCurrency, formatDelta } from "@/lib/format";
import { WALLET_LABELS, type Wallet } from "@/lib/finance";
import { type CashPosition } from "@/lib/data/cash";

export function WalletCard({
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
        {formatBalance(data.balance, currency)}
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
            {formatDelta(data.adjustments, currency)}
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

export function FreeBalance({ position, currency }: { position: CashPosition; currency: string }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
        Saldo livre (conta − fatura do cartão)
      </p>
      <p className="text-3xl font-semibold tabular-nums text-slate-900">
        {formatBalance(position.free, currency)}
      </p>
      <p className="mt-1 text-xs text-slate-500">
        Em conta {formatCurrency(position.cash.balance, currency)} · fatura em aberto{" "}
        {formatCurrency(position.card.debt, currency)}. É o que sobra de verdade depois de pagar o
        cartão.
      </p>
    </section>
  );
}

export function CardCard({
  card,
  currency,
  canManage,
  onCheck,
  onPay,
}: {
  card: CashPosition["card"];
  currency: string;
  canManage: boolean;
  onCheck: () => void;
  onPay: () => void;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <CreditCard className="h-4 w-4 text-slate-500" aria-hidden /> Cartão de crédito
        </h2>
        {canManage && (
          <button
            type="button"
            onClick={onCheck}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Scale className="h-3.5 w-3.5" aria-hidden /> Conferir fatura
          </button>
        )}
      </div>

      <p className="mt-3 text-xs font-medium uppercase tracking-wide text-slate-500">
        Fatura em aberto (você deve)
      </p>
      <p className="text-3xl font-semibold tabular-nums text-slate-900">
        {formatCurrency(card.debt, currency)}
      </p>

      <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-lg bg-slate-50 p-2">
          <dt className="text-slate-500">Compras</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
            {formatCurrency(card.purchases, currency)}
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-2">
          <dt className="text-slate-500">Faturas pagas</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
            {formatCurrency(card.payments, currency)}
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-2">
          <dt className="text-slate-500">Ajustes</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
            {formatDelta(card.adjustments, currency)}
          </dd>
        </div>
      </dl>

      {canManage && (
        <button
          type="button"
          onClick={onPay}
          className="mt-4 w-full rounded-lg bg-[#2a78d6] py-2.5 text-sm font-semibold text-white hover:bg-[#1c5cab]"
        >
          Pagar fatura
        </button>
      )}
      {!card.hasAdjustments && (
        <p className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
          Para começar, toque em <strong>Conferir fatura</strong> e informe quanto você deve no
          cartão hoje; isso vira o <strong>saldo inicial</strong> do cartão. Depois é só marcar
          &quot;Cartão&quot; ao lançar os gastos.
        </p>
      )}
    </section>
  );
}
