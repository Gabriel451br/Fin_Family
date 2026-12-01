"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { FieldError } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/cn";
import { formatCurrency, formatDayMonth, formatDelta } from "@/lib/format";
import { PAY_METHOD_LABELS, WALLET_LABELS, type PayMethod } from "@/lib/finance";
import { type AdjustmentKind, type CardPayment, type CashAdjustment, type CashPosition } from "@/lib/data/cash";
import { removeAdjustmentAction, removeCardPaymentAction, setAdjustmentInDashboardAction } from "./actions";
import { WalletCard, FreeBalance, CardCard } from "./balance-cards";
import { AdjustForm, PayCardForm } from "./cash-forms";

const KIND_LABELS: Record<AdjustmentKind, string> = {
  opening: "Saldo inicial",
  reconciliation: "Conferência",
  manual: "Ajuste manual",
};

export function CashClient({
  position,
  currency,
  canManage,
}: {
  position: CashPosition;
  currency: string;
  canManage: boolean;
}) {
  const [wallet, setWallet] = useState<PayMethod | null>(null);
  const [payingCard, setPayingCard] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggleDashboard(a: CashAdjustment) {
    const result = await setAdjustmentInDashboardAction(a.id, !a.inDashboard);
    setError(result.error ?? null);
  }

  async function removeInvoice(p: CardPayment) {
    if (!confirm("Desfazer este pagamento de fatura? O dinheiro volta para a conta no app.")) return;
    const result = await removeCardPaymentAction(p.id);
    setError(result.error ?? null);
  }

  async function remove(a: CashAdjustment) {
    if (!confirm("Desfazer este ajuste? O saldo do app volta ao valor anterior.")) return;
    const result = await removeAdjustmentAction(a.id);
    setError(result.error ?? null);
  }

  return (
    <div className="space-y-6">
      <FreeBalance position={position} currency={currency} />

      {(["cash"] as const).map((key) => (
        <WalletCard
          key={key}
          wallet={key}
          data={position[key]}
          currency={currency}
          canManage={canManage}
          onOpen={() => setWallet(key)}
        />
      ))}

      <CardCard
        card={position.card}
        currency={currency}
        canManage={canManage}
        onCheck={() => setWallet("credit")}
        onPay={() => setPayingCard(true)}
      />

      <WalletCard
        wallet="benefit"
        data={position.benefit}
        currency={currency}
        canManage={canManage}
        onOpen={() => setWallet("benefit")}
      />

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
                      {PAY_METHOD_LABELS[a.wallet]}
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
                  {formatDelta(a.amount, currency)}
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

      {position.cardPayments.length > 0 && (
        <section>
          <h2 className="mb-2 px-1 text-sm font-semibold text-slate-900">Faturas pagas</h2>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {position.cardPayments.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-900">Pagamento da fatura</p>
                  <p className="text-xs text-slate-500">
                    {formatDayMonth(p.date)}
                    {p.note ? ` · ${p.note}` : ""}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">
                  −{formatCurrency(p.amount, currency)}
                </span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => removeInvoice(p)}
                    className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    aria-label="Desfazer pagamento da fatura"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal
        open={wallet !== null}
        onClose={() => setWallet(null)}
        title={
          wallet === "credit"
            ? "Conferir fatura do cartão"
            : wallet
              ? `Conferir saldo — ${WALLET_LABELS[wallet]}`
              : ""
        }
      >
        {wallet && (
          <AdjustForm
            key={wallet}
            wallet={wallet}
            data={
              wallet === "credit"
                ? { balance: position.card.debt, hasAdjustments: position.card.hasAdjustments }
                : position[wallet]
            }
            currency={currency}
            onDone={() => setWallet(null)}
          />
        )}
      </Modal>

      <Modal open={payingCard} onClose={() => setPayingCard(false)} title="Pagar fatura do cartão">
        {payingCard && (
          <PayCardForm
            debt={position.card.debt}
            today={position.today}
            currency={currency}
            onDone={() => setPayingCard(false)}
          />
        )}
      </Modal>
    </div>
  );
}
