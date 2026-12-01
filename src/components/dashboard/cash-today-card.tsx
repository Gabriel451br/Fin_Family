import Link from "next/link";
import { CreditCard } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import type { CashSnapshot } from "@/lib/data/dashboard";

/**
 * O que está em caixa hoje: banco e VA/VR lado a lado (sem misturar), a fatura do
 * cartão e o que sobra de verdade. É a posição real, não zera na virada do mês.
 */
export function CashTodayCard({
  position,
  currency,
}: {
  position: CashSnapshot;
  currency: string;
}) {
  const money = (v: number) => `${v < 0 ? "−" : ""}${formatCurrency(Math.abs(v), currency)}`;
  const tiles = [
    { label: "Banco (conta)", value: position.bank },
    { label: "VA/VR", value: position.benefit },
  ];

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-xs font-medium uppercase tracking-wide text-slate-500">Em caixa hoje</h2>

      <div className="mt-3 grid grid-cols-2 gap-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl bg-slate-50 p-3">
            <p className="text-xs font-medium text-slate-500">{t.label}</p>
            <p className="mt-1 truncate text-xl font-semibold tabular-nums text-slate-900">
              {money(t.value)}
            </p>
          </div>
        ))}
      </div>

      <dl className="mt-4 space-y-1.5 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="flex items-center gap-1.5 text-slate-600">
            <CreditCard className="h-3.5 w-3.5" aria-hidden /> Fatura do cartão em aberto
          </dt>
          <dd className="font-medium tabular-nums text-slate-900">
            −{formatCurrency(position.cardDebt, currency)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 border-t border-slate-100 pt-1.5">
          <dt className="font-medium text-slate-900">Saldo livre (banco − fatura)</dt>
          <dd className="text-lg font-semibold tabular-nums text-slate-900">
            {money(position.free)}
          </dd>
        </div>
      </dl>

      <Link
        href="/cash"
        className="mt-3 inline-block text-xs font-medium text-blue-700 hover:underline"
      >
        Conferir saldos, pagar fatura e ajustar o caixa →
      </Link>
    </section>
  );
}
