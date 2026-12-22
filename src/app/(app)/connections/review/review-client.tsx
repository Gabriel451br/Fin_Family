"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Select } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { formatCurrency, formatDayMonth } from "@/lib/format";
import type { BankInbox, BankRow, CategoryOption, InboxItem } from "@/lib/bank-import";
import type { Choice } from "@/lib/data/bank-import";
import { confirmBankAction, rejectMatchAction } from "./actions";

/** Valor do seletor: "cat:<id>", "cat:" (sem categoria), "bill" ou o nome da opção; "" = depois. */
function initialValue({ suggestion: s }: InboxItem) {
  if (s.kind === "entry" || s.kind === "installment") return s.categoryId ? `cat:${s.categoryId}` : "";
  return s.kind;
}

function toChoice(item: InboxItem, value: string, wholePlan: boolean): Choice {
  const { row, suggestion } = item;
  if (value.startsWith("cat:")) {
    return {
      id: row.id,
      kind: row.installment && wholePlan ? "installment" : "entry",
      categoryId: value.slice(4) || null,
    };
  }
  if (value === "bill" && suggestion.kind === "bill") {
    return { id: row.id, kind: "bill", ruleId: suggestion.ruleId, month: suggestion.month };
  }
  return { id: row.id, kind: value as "card_payment" | "transfer" | "refund" | "ignore" };
}

export function ReviewClient({
  inbox,
  categories,
  currency,
}: {
  inbox: BankInbox;
  categories: CategoryOption[];
  currency: string;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [single, setSingle] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [pending, start] = useTransition();

  const valueOf = (item: InboxItem) => values[item.row.id] ?? initialValue(item);
  const ready = inbox.pending.filter((i) => valueOf(i) !== "");
  const waiting = inbox.pending.length - ready.length;

  function confirm() {
    start(async () => {
      const result = await confirmBankAction(
        ready.map((i) => toChoice(i, valueOf(i), !single[i.row.id])),
      );
      setError(result.error ?? null);
      setSaved(result.error ? null : (result.saved ?? 0));
    });
  }

  return (
    <div className="space-y-6">
      {saved !== null && (
        <p className="flex items-center gap-2 rounded-xl bg-blue-50 px-4 py-3 text-sm text-[#1c5cab]" role="status">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          {saved === 1 ? "1 item confirmado." : `${saved} itens confirmados.`} O app lembra suas
          categorias na próxima vez.
        </p>
      )}

      {inbox.pending.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-medium text-slate-900">Nada para revisar</p>
          <p className="mt-1 text-sm text-slate-500">
            Compras e Pix novos aparecem aqui quando o banco envia, normalmente em até 1 dia.
          </p>
          <Link href="/connections" className="mt-3 inline-block text-xs font-medium text-blue-700 hover:underline">
            Ver conexão com o banco →
          </Link>
        </section>
      ) : (
        <>
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
            {inbox.pending.map((item) => (
              <ReviewRow
                key={item.row.id}
                item={item}
                value={valueOf(item)}
                wholePlan={!single[item.row.id]}
                categories={categories}
                currency={currency}
                onChange={(v) => setValues({ ...values, [item.row.id]: v })}
                onPlan={(whole) => setSingle({ ...single, [item.row.id]: !whole })}
              />
            ))}
          </ul>
          <div className="sticky bottom-24 z-10 rounded-2xl border border-slate-200 bg-white p-3 shadow-lg md:bottom-4">
            <Button size="lg" className="w-full" disabled={pending || ready.length === 0} onClick={confirm}>
              {pending ? "Salvando..." : `Confirmar ${ready.length} ${ready.length === 1 ? "item" : "itens"}`}
            </Button>
            {waiting > 0 && (
              <p className="mt-2 text-center text-xs text-slate-500">
                {waiting === 1 ? "1 item sem categoria fica" : `${waiting} itens sem categoria ficam`} para depois.
              </p>
            )}
            <FieldError>{error}</FieldError>
          </div>
        </>
      )}

      {inbox.matched.length > 0 && <Matched rows={inbox.matched} currency={currency} />}
      {inbox.covered > 0 && (
        <p className="px-1 text-xs text-slate-500">
          {inbox.covered === 1 ? "1 lançamento é anterior" : `${inbox.covered} lançamentos são anteriores`} à
          última conferência do Caixa. O saldo já conta com {inbox.covered === 1 ? "ele" : "eles"}, por
          isso não entram de novo.
        </p>
      )}
    </div>
  );
}

function RowHead({ row, currency }: { row: BankRow; currency: string }) {
  return (
    <>
      <div className="flex items-start justify-between gap-3 text-sm">
        <span className="min-w-0 break-words font-medium text-slate-900">{row.description}</span>
        <span className={cn("shrink-0 font-semibold tabular-nums", row.direction === "in" ? "text-[#1c5cab]" : "text-slate-900")}>
          {row.direction === "in" ? "+" : ""}
          {formatCurrency(row.amount, currency)}
        </span>
      </div>
      <p className="text-xs text-slate-500">
        {formatDayMonth(row.date)}, {row.source === "card" ? "cartão" : "conta"}
        {row.installment ? `, parcela ${row.installment.number}/${row.installment.total}` : ""}
      </p>
    </>
  );
}

function ReviewRow({
  item,
  value,
  wholePlan,
  categories,
  currency,
  onChange,
  onPlan,
}: {
  item: InboxItem;
  value: string;
  wholePlan: boolean;
  categories: CategoryOption[];
  currency: string;
  onChange: (value: string) => void;
  onPlan: (whole: boolean) => void;
}) {
  const { row, suggestion } = item;
  const cardCredit = row.source === "card" && row.direction === "in";
  const kind = row.direction === "in" ? "income" : "expense";
  return (
    <li className="space-y-2 p-4">
      <RowHead row={row} currency={currency} />
      <Select
        aria-label={`O que é ${row.description}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn("text-sm", value === "" && "border-amber-400! bg-amber-50!")}
      >
        <option value="">Escolher categoria</option>
        {suggestion.kind === "bill" && <option value="bill">Conta fixa: {suggestion.name}</option>}
        {!cardCredit && (
          <optgroup label={kind === "income" ? "Receita" : "Gasto"}>
            {categories
              .filter((c) => c.kind === kind)
              .map((c) => (
                <option key={c.id} value={`cat:${c.id}`}>
                  {c.name}
                </option>
              ))}
            <option value="cat:">Sem categoria</option>
          </optgroup>
        )}
        <optgroup label={kind === "income" ? "Não é receita" : "Não é gasto"}>
          {cardCredit && <option value="refund">Estorno na fatura</option>}
          {(cardCredit || (row.source === "account" && kind === "expense")) && (
            <option value="card_payment">Pagamento da fatura</option>
          )}
          {row.source === "account" && <option value="transfer">Entre minhas contas ou caixinha</option>}
          <option value="ignore">Não lançar</option>
        </optgroup>
      </Select>
      {row.installment && value.startsWith("cat:") && (
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={wholePlan}
            onChange={(e) => onPlan(e.target.checked)}
            className="h-4 w-4 accent-[#2a78d6]"
          />
          Cadastrar as {row.installment.total} parcelas em Contas
        </label>
      )}
    </li>
  );
}

function Matched({ rows, currency }: { rows: BankInbox["matched"]; currency: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <details className="rounded-2xl border border-slate-200 bg-white p-4">
      <summary className="cursor-pointer text-sm font-medium text-slate-900">
        Já estavam no app ({rows.length})
      </summary>
      <FieldError>{error}</FieldError>
      <ul className="mt-2 divide-y divide-slate-100">
        {rows.map(({ row, reason }) => (
          <li key={row.id} className="py-3">
            <RowHead row={row} currency={currency} />
            <p className="mt-1 text-xs text-slate-700">
              Igual a: <strong>{reason}</strong>
            </p>
            <button
              type="button"
              disabled={pending}
              onClick={() => start(async () => setError((await rejectMatchAction(row.id)).error ?? null))}
              className="mt-1 text-xs font-medium text-blue-700 hover:underline disabled:opacity-50"
            >
              Não é o mesmo
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
