import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import type { ExpenseSlice } from "@/lib/data/dashboard";

export function ExpenseBreakdown({
  slices,
  currency,
}: {
  slices: ExpenseSlice[];
  currency: string;
}) {
  const total = slices.reduce((sum, s) => sum + s.amount, 0);
  if (total <= 0) {
    return (
      <p className="rounded-lg bg-slate-50 py-8 text-center text-sm text-slate-500">
        Nenhuma despesa registrada neste mês ainda.
      </p>
    );
  }
  const max = Math.max(...slices.map((s) => s.amount));

  return (
    <ul className="space-y-1.5">
      {slices.map((s) => {
        const body = (
          <>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-0.5 text-slate-800">
              <span className="truncate">{s.name}</span>
              {s.href && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" aria-hidden />}
            </span>
            <span className="shrink-0 tabular-nums text-slate-900">
              <span className="font-semibold">{formatCurrency(s.amount, currency)}</span>
              <span className="ml-2 text-xs text-slate-500">
                {Math.round((s.amount / total) * 100)}%
              </span>
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-[#eb6834]"
              style={{ width: `${Math.max(2, (s.amount / max) * 100)}%` }}
            />
          </div>
          </>
        );
        return (
          <li key={s.name}>
            {s.href ? (
              <Link href={s.href} className="-mx-2 block rounded-lg px-2 py-1 hover:bg-slate-50">
                {body}
              </Link>
            ) : (
              <div className="py-1">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
