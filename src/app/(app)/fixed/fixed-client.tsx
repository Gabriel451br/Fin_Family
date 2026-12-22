"use client";

import { useState } from "react";
import { AlertTriangle, CalendarClock, Layers, Plus, RefreshCw } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { formatCurrency, formatMonth, formatMonthShort } from "@/lib/format";
import {
  WALLET_LABELS,
  type Bill,
  type BillSummary,
  type FixedItem,
  type FlowType,
  type InstallmentPurchase,
} from "@/lib/finance";
import { DayChip, BillList } from "./bill-list";
import { PayForm } from "./pay-form";
import { MONTHS, FixedForm } from "./fixed-form";
import { InstallmentForm } from "./installment-form";

type Editing = { item: FixedItem | null; type: FlowType; installment?: boolean } | null;

export function FixedClient({
  month,
  today,
  bills,
  overdueBefore,
  summary,
  incomes,
  yearly,
  installments,
  currency,
  canManage,
  canPay,
}: {
  month: string;
  today: string;
  bills: Bill[];
  overdueBefore: Bill[];
  summary: BillSummary;
  incomes: FixedItem[];
  yearly: FixedItem[];
  installments: InstallmentPurchase[];
  currency: string;
  canManage: boolean;
  canPay: boolean;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const [paying, setPaying] = useState<Bill | null>(null);

  const isInstallment = editing?.installment || Boolean(editing?.item?.installments);
  const owed = installments.reduce((sum, i) => sum + i.leftAmount, 0);
  const total = summary.paidTotal + summary.pendingTotal + summary.autoTotal;
  const pct = total > 0 ? Math.round((summary.paidTotal / total) * 100) : 0;
  const count = summary.paidCount + summary.pendingCount + summary.autoCount;

  return (
    <div className="space-y-6">
      {/* Resumo do mês */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Já pago</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
              {formatCurrency(summary.paidTotal, currency)}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Falta pagar
            </p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
              {formatCurrency(summary.pendingTotal, currency)}
            </p>
          </div>
        </div>
        <div
          className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-100"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Contas pagas no mês"
        >
          <div className="h-full rounded-full bg-[#2a78d6]" style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-2 space-y-1 text-xs text-slate-500">
          {summary.autoCount > 0 && (
            <p className="flex items-center gap-1 text-slate-600">
              <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {formatCurrency(summary.autoTotal, currency)} ainda cai em débito automático — sem
              ação sua
            </p>
          )}
          <p>{count === 0
            ? "Nenhuma conta neste mês."
            : `${summary.paidCount} de ${count} contas pagas` +
              (summary.overdueCount > 0
                ? ` · ${summary.overdueCount} em atraso`
                : summary.pendingCount === 0
                  ? " · tudo em dia!"
                  : "")}</p>
        </div>
      </section>

      {/* Atrasadas do mês anterior */}
      {overdueBefore.length > 0 && (
        <section className="rounded-xl border border-red-200 bg-red-50/60">
          <header className="flex items-center gap-2 border-b border-red-100 px-4 py-3">
            <AlertTriangle className="h-4 w-4 text-[#d03b3b]" aria-hidden />
            <h2 className="text-sm font-semibold text-slate-900">
              Sem pagar do mês passado
            </h2>
          </header>
          <BillList
            bills={overdueBefore}
            currency={currency}
            canManage={canManage}
            canPay={canPay}
            today={today}
            onEdit={(item) => setEditing({ item, type: item.type })}
            onPay={setPaying}
          />
        </section>
      )}

      {/* Despesas do mês */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <header className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-[#eb6834]" />
          <h2 className="text-sm font-semibold text-slate-900">Contas de {formatMonth(month)}</h2>
        </header>
        {bills.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">
            Nenhuma conta neste mês. Ex: aluguel, condomínio, internet, escola, IPVA.
          </p>
        ) : (
          <BillList
            bills={bills}
            currency={currency}
            canManage={canManage}
            canPay={canPay}
            today={today}
            onEdit={(item) => setEditing({ item, type: item.type })}
            onPay={setPaying}
          />
        )}
        {canManage && (
          <div className="border-t border-slate-100 p-3">
            <AddButton onClick={() => setEditing({ item: null, type: "expense" })}>
              Adicionar conta (despesa fixa)
            </AddButton>
          </div>
        )}
      </section>

      {/* Compras parceladas */}
      {(installments.length > 0 || canManage) && (
        <section className="rounded-xl border border-slate-200 bg-white">
          <header className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
            <Layers className="h-4 w-4 text-slate-500" aria-hidden />
            <h2 className="text-sm font-semibold text-slate-900">Compras parceladas</h2>
            {owed > 0 && (
              <span className="ml-auto text-xs tabular-nums text-slate-500">
                faltam <span className="font-semibold text-slate-900">{formatCurrency(owed, currency)}</span>
              </span>
            )}
          </header>
          {installments.length === 0 ? (
            <p className="px-4 py-5 text-center text-sm text-slate-500">
              Parcelou algo? Cadastre com a data da última parcela e ela sai das contas sozinha
              quando acabar.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {installments.map(({ item, left, leftAmount, total: count, lastMonth }) => (
                <li key={item.id}>
                  <button
                    type="button"
                    disabled={!canManage}
                    onClick={() => setEditing({ item, type: "expense" })}
                    className="block w-full px-4 py-3 text-left enabled:hover:bg-slate-50"
                  >
                    <span className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate font-medium text-slate-900">
                        {item.description}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                        {formatCurrency(item.amount, currency)}
                        <span className="text-xs font-normal text-slate-500">/mês</span>
                      </span>
                    </span>
                    <span className="my-2 block h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <span
                        className="block h-full rounded-full bg-[#2a78d6]"
                        style={{ width: `${((count - left) / count) * 100}%` }}
                      />
                    </span>
                    <span className="flex justify-between gap-3 text-xs text-slate-500">
                      <span>
                        {left === 1 ? "falta 1" : `faltam ${left}`} de {count} · até{" "}
                        {formatMonthShort(lastMonth)}/{lastMonth.slice(2, 4)}
                      </span>
                      <span className="tabular-nums">{formatCurrency(leftAmount, currency)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {canManage && (
            <div className="border-t border-slate-100 p-3">
              <AddButton onClick={() => setEditing({ item: null, type: "expense", installment: true })}>
                Adicionar compra parcelada
              </AddButton>
            </div>
          )}
        </section>
      )}

      {/* Receitas fixas */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <header className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-[#2a78d6]" />
          <h2 className="text-sm font-semibold text-slate-900">Receitas fixas</h2>
        </header>
        {incomes.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">
            Nada neste mês. Ex: salário, aluguel recebido, pensão.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {incomes.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={!canManage}
                  onClick={() => setEditing({ item, type: "income" })}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left enabled:hover:bg-slate-50"
                >
                  <DayChip day={item.dayOfMonth} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">
                    {item.description}
                    {item.frequency === "yearly" && (
                      <span className="ml-2 text-xs font-normal text-slate-500">anual</span>
                    )}
                    {item.wallet === "benefit" && (
                      <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        {WALLET_LABELS.benefit}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">
                    {formatCurrency(item.amount, currency)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <div className="border-t border-slate-100 p-3">
            <AddButton onClick={() => setEditing({ item: null, type: "income" })}>
              Adicionar receita fixa
            </AddButton>
          </div>
        )}
      </section>

      {/* Contas anuais */}
      {yearly.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white">
          <header className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
            <CalendarClock className="h-4 w-4 text-slate-500" aria-hidden />
            <h2 className="text-sm font-semibold text-slate-900">Cobradas uma vez por ano</h2>
          </header>
          <ul className="divide-y divide-slate-100">
            {yearly.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={!canManage}
                  onClick={() => setEditing({ item, type: item.type })}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left enabled:hover:bg-slate-50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">
                      {item.description}
                    </span>
                    <span className="block text-xs text-slate-500">
                      Todo ano, dia {item.dayOfMonth} de{" "}
                      {MONTHS[Number(item.startDate.slice(5, 7)) - 1].toLowerCase()}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">
                    {formatCurrency(item.amount, currency)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="px-1 text-xs text-slate-500">
        Ao mudar um valor, o novo vale deste mês em diante. O Painel conta como despesa só o que já
        foi pago.
      </p>

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={
          isInstallment
            ? editing?.item
              ? "Editar compra parcelada"
              : "Nova compra parcelada"
            : editing?.item
            ? "Editar item fixo"
            : editing?.type === "income"
              ? "Nova receita fixa"
              : "Nova conta fixa"
        }
      >
        {editing && isInstallment && (
          <InstallmentForm
            key={editing.item?.id ?? "new-installment"}
            item={editing.item}
            currency={currency}
            onDone={() => setEditing(null)}
          />
        )}
        {editing && !isInstallment && (
          <FixedForm
            key={editing.item?.id ?? `new-${editing.type}`}
            item={editing.item}
            type={editing.type}
            onDone={() => setEditing(null)}
          />
        )}
      </Modal>

      <Modal
        open={paying !== null}
        onClose={() => setPaying(null)}
        title={
          paying?.status === "paid"
            ? "Pagamento"
            : paying?.status === "auto_done"
              ? "Ajustar débito automático"
              : "Marcar como paga"
        }
      >
        {paying && (
          <PayForm
            key={`${paying.item.id}-${paying.month}`}
            bill={paying}
            today={today}
            currency={currency}
            onDone={() => setPaying(null)}
          />
        )}
      </Modal>
    </div>
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
    >
      <Plus className="h-4 w-4" />
      {children}
    </button>
  );
}
