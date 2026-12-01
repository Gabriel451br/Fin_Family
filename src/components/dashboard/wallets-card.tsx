import Link from "next/link";
import { CreditCard } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { WALLET_LABELS } from "@/lib/finance";
import type { DashboardData } from "@/lib/data/dashboard";

/**
 * Onde está o dinheiro: posição de hoje (conta, fatura do cartão e o que sobra)
 * e o movimento do mês separado entre conta e vale. O saldo do mês (acima)
 * continua somando tudo, inclusive o que foi no cartão.
 */
export function WalletsCard({
  wallets,
  card,
  position,
  currency,
}: {
  wallets: DashboardData["wallets"];
  card: DashboardData["card"];
  position: DashboardData["position"];
  currency: string;
}) {
  const items = [
    { key: "cash" as const, data: wallets.cash },
    { key: "benefit" as const, data: wallets.benefit },
  ];
  const money = (v: number) => `${v < 0 ? "−" : ""}${formatCurrency(Math.abs(v), currency)}`;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-sm font-semibold text-slate-900">Conta, cartão e vale</h2>

      {position && (
        <div className="mt-3 rounded-xl bg-slate-50 p-3">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Hoje</p>
          <dl className="mt-2 space-y-1.5 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-slate-600">Em conta (estimado)</dt>
              <dd className="font-medium tabular-nums text-slate-900">{money(position.cash)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-slate-600">Fatura do cartão em aberto</dt>
              <dd className="font-medium tabular-nums text-slate-900">
                −{formatCurrency(position.cardDebt, currency)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-slate-200 pt-1.5">
              <dt className="font-medium text-slate-900">Saldo livre</dt>
              <dd className="text-base font-semibold tabular-nums text-slate-900">
                {money(position.free)}
              </dd>
            </div>
          </dl>
        </div>
      )}

      <p className="mb-2 mt-4 text-xs font-medium uppercase tracking-wide text-slate-500">
        Movimento do mês
      </p>
      <div className="grid grid-cols-2 gap-3">
        {items.map(({ key, data }) => (
          <div key={key} className="rounded-xl bg-slate-50 p-3">
            <p className="text-xs font-medium text-slate-500">{WALLET_LABELS[key]}</p>
            <p className="mt-1 truncate text-lg font-semibold tabular-nums text-slate-900">
              {money(data.balance)}
            </p>
            <p className="mt-1 text-[11px] leading-snug text-slate-500">
              entrou {formatCurrency(data.income, currency)}
              <br />
              saiu {formatCurrency(data.expense, currency)}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-3 flex items-start gap-2 text-xs text-slate-600">
        <CreditCard className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>
          No cartão este mês:{" "}
          <span className="font-medium text-slate-900">{formatCurrency(card.spent, currency)}</span>{" "}
          (já está nas despesas; só sai da conta quando você paga a fatura)
        </span>
      </p>
      <Link
        href="/cash"
        className="mt-3 inline-block text-xs font-medium text-blue-700 hover:underline"
      >
        Conferir saldos, pagar fatura e ajustar o caixa →
      </Link>
      {wallets.benefit.income === 0 && wallets.benefit.expense === 0 && (
        <p className="mt-3 text-xs text-slate-500">
          Para separar o vale, marque a receita como <strong>VA/VR</strong> em Contas (receitas
          fixas) ou ao lançar, e escolha &quot;VA/VR&quot; nos gastos pagos com o vale.
        </p>
      )}
    </section>
  );
}
