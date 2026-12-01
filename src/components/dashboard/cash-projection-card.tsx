import { ChevronDown } from "lucide-react";
import { formatBalance, formatCurrency, formatDayMonth } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { CashSnapshot } from "@/lib/data/dashboard";
import type { UpcomingMove } from "@/lib/data/cash";

const MAX_SHOWN = 8;

const HOW: Record<UpcomingMove["how"], string> = {
  income: "receita fixa",
  manual: "a pagar",
  auto: "débito automático",
  card: "no cartão",
};

/**
 * Projeção do mês em dois números: o que sobra hoje (realizado) e o que deve sobrar no fim
 * do mês (projeção). O detalhe (banco, VA/VR, fatura, orçamento e a lista do que ainda vai
 * cair ou sair) fica recolhido. Conforme as datas passam e as contas são pagas, cada item sai
 * da lista e entra no realizado.
 */
export function CashProjectionCard({
  position,
  currency,
}: {
  position: CashSnapshot;
  currency: string;
}) {
  const money = (v: number) => formatBalance(v, currency);
  const p = position.projection;

  const rows: Array<{ label: string; now: string; end: string; strong?: boolean }> = [
    { label: "Banco", now: money(position.bank), end: money(p.bank) },
    { label: "VA/VR", now: money(position.benefit), end: money(p.benefit) },
    { label: "Fatura do cartão", now: money(-position.cardDebt), end: money(-p.cardDebt) },
  ];
  if (p.variableBudget > 0) {
    rows.push({ label: "Gastos variáveis previstos", now: "—", end: money(-p.variableBudget) });
  }
  rows.push({ label: "Saldo livre", now: money(position.free), end: money(p.free), strong: true });

  const shown = position.upcoming.slice(0, MAX_SHOWN);
  const more = position.upcoming.length - shown.length;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-sm font-semibold text-slate-900">Projeção do mês</h2>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-xs font-medium text-slate-500">Realizado</p>
          <p className="mt-1 truncate text-xl font-semibold tabular-nums text-slate-900">
            {money(position.free)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">saldo livre hoje</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-xs font-medium text-slate-500">Projeção</p>
          <p className="mt-1 truncate text-xl font-semibold tabular-nums text-slate-900">
            {money(p.free)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">saldo livre no fim do mês</p>
        </div>
      </div>

      <details className="group mt-3">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-blue-700 [&::-webkit-details-marker]:hidden">
          Ver detalhes
          <ChevronDown
            className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
            aria-hidden
          />
        </summary>

        <p className="mb-3 mt-3 text-xs text-slate-500">
          Saldo livre = banco − fatura do cartão. A projeção soma o que ainda cai, tira o que
          ainda sai e o que o orçamento prevê gastar até o fim do mês.
        </p>

        <div className="grid grid-cols-[1fr_auto_auto] items-baseline gap-x-4 gap-y-1.5 text-sm">
          <span />
          <span className="text-right text-[11px] font-medium uppercase tracking-wide text-slate-500">
            Hoje
          </span>
          <span className="text-right text-[11px] font-medium uppercase tracking-wide text-slate-500">
            Fim do mês
          </span>
          {rows.map((r) => (
            <div key={r.label} className="contents">
              <span className={cn("text-slate-600", r.strong && "font-medium text-slate-900")}>
                {r.label}
              </span>
              <span
                className={cn("text-right tabular-nums text-slate-900", r.strong && "font-semibold")}
              >
                {r.now}
              </span>
              <span
                className={cn("text-right tabular-nums text-slate-900", r.strong && "font-semibold")}
              >
                {r.end}
              </span>
            </div>
          ))}
        </div>

        <h3 className="mb-1.5 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Ainda vai cair ou sair
        </h3>
        {shown.length === 0 ? (
          <p className="text-xs text-slate-500">Nada mais previsto para este mês.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {shown.map((u) => (
              <li key={u.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-14 shrink-0 whitespace-nowrap text-xs tabular-nums text-slate-500">
                  {formatDayMonth(u.date)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-slate-900">{u.name}</span>
                  <span
                    className={cn(
                      "block text-[11px]",
                      u.overdue ? "font-medium text-[#d03b3b]" : "text-slate-500",
                    )}
                  >
                    {u.overdue ? "atrasada · " : ""}
                    {HOW[u.how]}
                    {u.channel === "benefit" ? " · VA/VR" : ""}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 font-medium tabular-nums",
                    u.direction === "in" ? "text-[#1c5cab]" : "text-slate-900",
                  )}
                >
                  {u.direction === "in" ? "+" : "−"}
                  {formatCurrency(u.amount, currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {more > 0 && <p className="mt-1 text-xs text-slate-500">e mais {more} no mês</p>}
      </details>
    </section>
  );
}
