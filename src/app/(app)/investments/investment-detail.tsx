"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { FieldError } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { formatCurrency, formatDate, formatPercent, todayISO } from "@/lib/format";
import { type InvestmentView } from "@/lib/data/investments";
import { removeCheckpointAction, removeInvestmentAction, removeMovementAction } from "./actions";
import { investmentLabel } from "./investment-label";
import { InvestmentForm, MovementForm, BalanceForm } from "./investment-forms";

type Mode = "view" | "move" | "balance" | "edit";

export function DetailPanel({
  item,
  currency,
  canManage,
  onClose,
}: {
  item: InvestmentView;
  currency: string;
  canManage: boolean;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>("view");
  const [error, setError] = useState<string | null>(null);
  const v = item.valuation;

  async function run(fn: () => Promise<{ error?: string }>, after?: () => void) {
    const result = await fn();
    setError(result.error ?? null);
    if (!result.error) after?.();
  }

  if (mode === "edit") {
    return <InvestmentForm item={item} onDone={() => setMode("view")} />;
  }
  if (mode === "move") {
    return <MovementForm item={item} onDone={() => setMode("view")} />;
  }
  if (mode === "balance") {
    return <BalanceForm item={item} currency={currency} onDone={() => setMode("view")} />;
  }

  const rows: Array<[string, string]> = [
    ["Aplicado", formatCurrency(v.principal, currency)],
    ["Saldo bruto estimado", formatCurrency(v.gross, currency)],
    ["Rendimento bruto", `${formatCurrency(v.gain, currency)} (${formatPercent(v.gainPct)})`],
    ["IOF estimado", formatCurrency(v.iof, currency)],
    ["IR estimado", item.taxExempt ? "isento" : formatCurrency(v.ir, currency)],
    ["Saldo líquido estimado", formatCurrency(v.net, currency)],
    ["Contra o CDI", v.pctOfCdi === null ? "—" : `${formatPercent(v.pctOfCdi, 0)} do CDI`],
  ];

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">
        {item.institution ? `${item.institution} · ` : ""}
        {investmentLabel(item)} · liquidez {item.liquidity === "daily" ? "diária" : "no vencimento"}
        {item.maturityDate ? ` · vence ${formatDate(item.maturityDate)}` : ""}
      </p>

      <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {rows.map(([k, val]) => (
          <div key={k} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
            <dt className="text-slate-500">{k}</dt>
            <dd className="font-medium tabular-nums text-slate-900">{val}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-slate-500">
        {v.calibratedAt
          ? `Recalibrado com o saldo real de ${formatDate(v.calibratedAt)}; depois disso é estimativa na curva.`
          : "Estimativa na curva (sem saldo real informado)."}
        {item.indexer === "cdi_pct" &&
          v.extrapolatedDays > 0 &&
          ` ${v.extrapolatedDays === 1 ? "O último dia útil usa" : `Os últimos ${v.extrapolatedDays} dias úteis usam`} a última taxa de CDI conhecida.`}
        {item.indexer === "prefixed" &&
          " Taxa prefixada contratada, aplicada por dia útil (base 252) até o vencimento."}
        {item.indexer === "ipca_plus" &&
          " IPCA do mês distribuído pelos dias úteis, mais a taxa real contratada (base 252)."}
        {item.indexer === "ipca_plus" &&
          v.ipcaEstimatedDays > 0 &&
          ` ${v.ipcaEstimatedDays === 1 ? "1 dia usa" : `${v.ipcaEstimatedDays} dias usam`} o último IPCA conhecido porque o do mês ainda não foi divulgado (estimativa).`}
        {item.maturityDate &&
          item.maturityDate <= todayISO() &&
          " Venceu: o saldo não rende mais na curva."}
      </p>

      {canManage && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode("move")}
            className="rounded-lg bg-[#2a78d6] py-2 text-sm font-semibold text-white hover:bg-[#1c5cab]"
          >
            Aporte / resgate
          </button>
          <button
            type="button"
            onClick={() => setMode("balance")}
            className="rounded-lg border border-slate-300 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Informar saldo real
          </button>
          <button
            type="button"
            onClick={() => setMode("edit")}
            className="col-span-2 rounded-lg border border-slate-200 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Editar aplicação
          </button>
        </div>
      )}

      {item.checkpoint && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <span>
            Saldo real informado: {formatCurrency(item.checkpoint.grossBalance, currency)} em{" "}
            {formatDate(item.checkpoint.date)}
          </span>
          {canManage && (
            <button
              type="button"
              className="shrink-0 font-medium text-red-600"
              onClick={() => run(() => removeCheckpointAction(item.checkpoint!.id))}
            >
              Remover
            </button>
          )}
        </div>
      )}

      <div>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Movimentações
        </h3>
        {item.movements.length === 0 ? (
          <p className="text-xs text-slate-500">Nenhuma movimentação.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {[...item.movements].reverse().map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block text-slate-900">
                    {m.kind === "deposit" ? "Aporte" : "Resgate"}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {formatDate(m.date)}
                    {m.note ? ` · ${m.note}` : ""}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 font-medium tabular-nums",
                    m.kind === "deposit" ? "text-[#1c5cab]" : "text-slate-900",
                  )}
                >
                  {m.kind === "deposit" ? "+" : "−"}
                  {formatCurrency(m.amount, currency)}
                </span>
                {canManage && (
                  <button
                    type="button"
                    aria-label="Excluir movimentação"
                    onClick={() => {
                      if (confirm("Excluir esta movimentação?")) run(() => removeMovementAction(m.id));
                    }}
                    className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <FieldError>{error}</FieldError>

      {canManage && (
        <button
          type="button"
          onClick={() => {
            if (!confirm(`Remover "${item.name}" e todo o histórico dela?`)) return;
            run(() => removeInvestmentAction(item.id), onClose);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium text-red-600 hover:bg-red-50"
        >
          <Trash2 className="h-4 w-4" /> Remover aplicação
        </button>
      )}
    </div>
  );
}
