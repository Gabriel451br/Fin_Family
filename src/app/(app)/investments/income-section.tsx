"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { FieldError, Input, Label, Select } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { SubmitButton } from "@/components/ui/submit-button";
import { addMonthsISO, formatCurrency, formatDate, formatNumber, todayISO } from "@/lib/format";
import { suggestAssetClass, type EquityGroup } from "@/lib/equities";
import { INCOME_KIND_LABELS, type IncomeKind, type IncomeLine } from "@/lib/income";
import type { EquityPositionView } from "@/lib/data/equities";
import { addIncomeAction, removeIncomeAction } from "./equity-actions";

const RECENT = 4;

/** Rendimentos (fundos) ou dividendos (ações): resumo, últimos e registro do que caiu na conta. */
export function IncomeSection({
  group,
  lines,
  positions,
  cashCheckedOn,
  currency,
  canManage,
}: {
  group: EquityGroup;
  lines: IncomeLine[];
  positions: EquityPositionView[];
  cashCheckedOn: string | null;
  currency: string;
  canManage: boolean;
}) {
  const [adding, setAdding] = useState<IncomeLine | "new" | null>(null);
  const [showAll, setShowAll] = useState(false);
  const today = todayISO();
  const since = addMonthsISO(today, -12);
  const last12 = lines.filter((l) => l.date > since).reduce((s, l) => s + l.amount, 0);
  const month = lines.filter((l) => l.date.slice(0, 7) === today.slice(0, 7)).reduce((s, l) => s + l.amount, 0);
  // o que as cotas de hoje renderiam por mês, repetindo os últimos 12 meses
  const monthly = positions.reduce((s, p) => s + (p.income?.perShare12 ?? 0) * p.quantity, 0) / 12;
  const name = group === "funds" ? "Rendimentos" : "Dividendos";
  const list = { lines, currency, canManage, onConfirm: setAdding };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-sm font-semibold text-slate-900">{name}</h2>
      <dl className="mt-3 grid grid-cols-3 gap-2">
        {[
          ["Este mês", month],
          ["Em 12 meses", last12],
          ["Por mês*", monthly],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-xl bg-slate-50 p-3">
            <dt className="text-[11px] text-slate-500">{label}</dt>
            <dd className="mt-0.5 truncate text-sm font-semibold tabular-nums text-slate-900">
              {formatCurrency(value as number, currency)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[11px] text-slate-500">
        * Média, se os últimos 12 meses se repetirem com o que você tem hoje.
      </p>

      {lines.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">
          Nada ainda. Recebe quem já tinha a cota antes da data-ex de cada pagamento.
        </p>
      ) : (
        <>
          <IncomeList {...list} lines={lines.slice(0, RECENT)} />
          <p className="mt-1 text-[11px] text-slate-500">
            Com data-ex: valor bruto calculado, para quem já tinha o ativo antes desse dia. O dinheiro
            cai depois; toque em Recebi quando cair.
          </p>
          {lines.length > RECENT && (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="mt-2 text-xs font-medium text-blue-700 hover:underline"
            >
              Ver todos ({lines.length}) →
            </button>
          )}
        </>
      )}
      {canManage && (
        <button
          type="button"
          onClick={() => setAdding("new")}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <Plus className="h-4 w-4" aria-hidden /> Registrar outro recebimento
        </button>
      )}

      <Modal open={showAll} onClose={() => setShowAll(false)} title={name}>
        <IncomeList
          {...list}
          onConfirm={(l) => {
            setShowAll(false);
            setAdding(l);
          }}
        />
      </Modal>
      <Modal
        open={adding !== null}
        onClose={() => setAdding(null)}
        title={adding && adding !== "new" ? `Recebi de ${adding.ticker}` : "Registrar recebimento"}
      >
        {adding && (
          <IncomeForm
            line={adding === "new" ? null : adding}
            tickers={positions.map((p) => p.ticker)}
            group={group}
            cashCheckedOn={cashCheckedOn}
            onDone={() => setAdding(null)}
          />
        )}
      </Modal>
    </section>
  );
}

function IncomeList({
  lines,
  currency,
  canManage,
  onConfirm,
}: {
  lines: IncomeLine[];
  currency: string;
  canManage: boolean;
  onConfirm: (line: IncomeLine) => void;
}) {
  const [error, setError] = useState<string | null>(null);

  async function remove(line: IncomeLine) {
    const record = line.record;
    if (!record) return;
    const extra = record.inCash ? " A receita lançada na conta também sai." : "";
    if (!confirm(`Excluir o recebimento de ${line.ticker}?${extra}`)) return;
    setError((await removeIncomeAction(record.id)).error ?? null);
  }

  return (
    <>
      <ul className="mt-3 divide-y divide-slate-100">
        {lines.map((l) => (
          <li key={l.key} className="flex items-center gap-3 py-2.5 text-sm">
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-3">
                <span className="font-medium text-slate-900">{l.ticker}</span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {formatCurrency(l.amount, currency)}
                </span>
              </span>
              <span className="block text-xs text-slate-500">
                {l.record
                  ? `Recebido em ${formatDate(l.record.payDate)}${l.record.inCash ? ", na conta" : ""}`
                  : `Data-ex ${formatDate(l.date)}, ${formatNumber(l.quantity ?? 0)} × R$ ${formatNumber(l.perShare ?? 0, 4)}`}
              </span>
            </span>
            {canManage &&
              (l.record ? (
                <button
                  type="button"
                  aria-label={`Excluir recebimento de ${l.ticker}`}
                  onClick={() => remove(l)}
                  className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onConfirm(l)}
                  className="shrink-0 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Recebi
                </button>
              ))}
          </li>
        ))}
      </ul>
      <FieldError>{error}</FieldError>
    </>
  );
}

function IncomeForm({
  line,
  tickers,
  group,
  cashCheckedOn,
  onDone,
}: {
  line: IncomeLine | null;
  tickers: string[];
  group: EquityGroup;
  cashCheckedOn: string | null;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [payDate, setPayDate] = useState(todayISO());
  const [toCash, setToCash] = useState<boolean | null>(null);
  // até a última conferência, o saldo da conta já conta com o dinheiro
  const covered = cashCheckedOn !== null && payDate <= cashCheckedOn;

  async function submit(formData: FormData) {
    const result = await addIncomeAction(formData);
    if (result.error) setError(result.error);
    else onDone();
  }

  const kind: IncomeKind = group === "funds" || suggestAssetClass(line?.ticker ?? "") === "fii" ? "rendimento" : "dividendo";
  return (
    <form action={submit} className="space-y-4">
      {line?.exDate && <input type="hidden" name="ex_date" value={line.exDate} />}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="inc-ticker">Código</Label>
          <Input
            id="inc-ticker"
            name="ticker"
            required
            list="inc-tickers"
            maxLength={12}
            autoCapitalize="characters"
            autoComplete="off"
            defaultValue={line?.ticker ?? ""}
            readOnly={line !== null}
            placeholder={group === "funds" ? "Ex: HGLG11" : "Ex: PETR4"}
          />
          <datalist id="inc-tickers">
            {tickers.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>
        <div>
          <Label htmlFor="inc-kind">Tipo</Label>
          <Select id="inc-kind" name="kind" defaultValue={kind}>
            {(Object.keys(INCOME_KIND_LABELS) as IncomeKind[]).map((k) => (
              <option key={k} value={k}>
                {INCOME_KIND_LABELS[k]}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="inc-amount">Valor recebido</Label>
          <MoneyInput
            id="inc-amount"
            name="amount"
            required
            defaultValue={line ? line.amount.toFixed(2).replace(".", ",") : undefined}
          />
        </div>
        <div>
          <Label htmlFor="inc-date">Caiu na conta em</Label>
          <Input
            id="inc-date"
            name="pay_date"
            type="date"
            required
            max={todayISO()}
            value={payDate}
            onChange={(e) => setPayDate(e.target.value)}
          />
        </div>
      </div>
      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          name="to_cash"
          checked={toCash ?? !covered}
          onChange={(e) => setToCash(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-[#2a78d6]"
        />
        <span>
          Lançar como receita na conta
          <span className="block text-xs text-slate-500">
            {covered
              ? `A última conferência do Caixa foi em ${formatDate(cashCheckedOn)} e o saldo já conta com este valor.`
              : "Soma no saldo da conta e nas receitas do mês."}
          </span>
        </span>
      </label>
      <FieldError>{error}</FieldError>
      <SubmitButton size="lg" className="w-full">
        Salvar
      </SubmitButton>
    </form>
  );
}
