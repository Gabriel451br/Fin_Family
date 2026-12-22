"use client";

import { AlertTriangle, CalendarClock, CheckCircle2, Clock, RefreshCw } from "lucide-react";
import { daysBetween, formatCurrency, formatDayMonth } from "@/lib/format";
import {
  DUE_SOON_DAYS,
  installmentProgress,
  type Bill,
  type BillStatus,
  type FixedItem,
} from "@/lib/finance";

const STATUS_STYLE: Record<BillStatus, string> = {
  paid: "text-[#1c5cab]",
  overdue: "text-[#d03b3b]",
  today: "text-amber-700",
  upcoming: "text-slate-500",
  auto_done: "text-[#1c5cab]",
  auto_scheduled: "text-slate-500",
};

function dueText(bill: Bill) {
  return `dia ${Number(bill.dueDate.slice(8, 10))}`;
}

function StatusLine({ bill, today }: { bill: Bill; today: string }) {
  const cls = `flex items-center gap-1 text-xs font-medium ${STATUS_STYLE[bill.status]}`;
  if (bill.status === "auto_done") {
    return (
      <span className={cls}>
        <RefreshCw className="h-3.5 w-3.5" aria-hidden />{" "}
        {bill.item.onCard ? "Lançada no cartão em" : "Debitada automaticamente em"}{" "}
        {formatDayMonth(bill.dueDate)}
      </span>
    );
  }
  if (bill.status === "auto_scheduled") {
    return (
      <span className={cls}>
        <RefreshCw className="h-3.5 w-3.5" aria-hidden />{" "}
        {bill.item.onCard ? "Cartão de crédito" : "Débito automático"} {dueText(bill)}
      </span>
    );
  }
  if (bill.status === "paid") {
    return (
      <span className={cls}>
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Paga em{" "}
        {formatDayMonth(bill.paidDate ?? bill.dueDate)}
      </span>
    );
  }
  if (bill.status === "overdue") {
    return (
      <span className={cls}>
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> Atrasada · venceu{" "}
        {formatDayMonth(bill.dueDate)}
      </span>
    );
  }
  if (bill.status === "today") {
    return (
      <span className={cls}>
        <Clock className="h-3.5 w-3.5" aria-hidden /> Vence hoje
      </span>
    );
  }
  const days = daysBetween(today, bill.dueDate);
  if (days <= DUE_SOON_DAYS) {
    return (
      <span className={`flex items-center gap-1 text-xs font-medium ${STATUS_STYLE.today}`}>
        <Clock className="h-3.5 w-3.5" aria-hidden /> Vence em {days} {days === 1 ? "dia" : "dias"}
      </span>
    );
  }
  return (
    <span className={cls}>
      <CalendarClock className="h-3.5 w-3.5" aria-hidden /> Vence {dueText(bill)}
    </span>
  );
}

export function DayChip({ day }: { day: number }) {
  return (
    <span className="flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-lg bg-slate-100 text-slate-700">
      <span className="text-[9px] uppercase leading-none text-slate-500">dia</span>
      <span className="text-sm font-semibold leading-tight">{day}</span>
    </span>
  );
}

export function BillList({
  bills,
  currency,
  canManage,
  canPay,
  today,
  onEdit,
  onPay,
}: {
  bills: Bill[];
  currency: string;
  canManage: boolean;
  canPay: boolean;
  today: string;
  onEdit: (item: FixedItem) => void;
  onPay: (bill: Bill) => void;
}) {
  return (
    <ul className="divide-y divide-slate-100">
      {bills.map((bill) => {
        const paid = bill.status === "paid" || bill.status === "auto_done";
        const scheduled = bill.status === "auto_scheduled";
        const installment = installmentProgress(bill.item, bill.month);
        const amount = paid ? (bill.paidAmount ?? bill.item.amount) : bill.item.amount;
        return (
          <li key={`${bill.item.id}-${bill.month}`} className="flex items-center gap-2 pr-3">
            <button
              type="button"
              disabled={!canManage}
              onClick={() => onEdit(bill.item)}
              className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left enabled:hover:bg-slate-50"
            >
              <DayChip day={Number(bill.dueDate.slice(8, 10))} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-slate-900">
                  {bill.item.description}
                  {bill.item.frequency === "yearly" && (
                    <span className="ml-2 text-xs font-normal text-slate-500">anual</span>
                  )}
                  {installment && (
                    <span className="ml-2 text-xs font-normal tabular-nums text-slate-500">
                      {installment.number}/{installment.total}
                    </span>
                  )}
                </span>
                <StatusLine bill={bill} today={today} />
              </span>
              <span
                className={`shrink-0 text-sm font-semibold tabular-nums ${paid ? "text-slate-500" : "text-slate-900"}`}
              >
                {formatCurrency(amount, currency)}
              </span>
            </button>
            {canPay && !scheduled && (
              <button
                type="button"
                onClick={() => onPay(bill)}
                className={
                  paid
                    ? "shrink-0 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    : "shrink-0 rounded-lg bg-[#2a78d6] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1c5cab]"
                }
              >
                {paid ? "Editar" : "Pagar"}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
