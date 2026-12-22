"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { FieldError, Input, Label, Select } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { SubmitButton } from "@/components/ui/submit-button";
import { addMonthsISO, formatCurrency, monthsBetween, parseMoney } from "@/lib/format";
import { GOAL_KIND_LABELS, requiredMonthly, type Goal, type GoalKind } from "@/lib/planning";
import { removeGoalAction, saveGoalAction } from "./actions";

const MONTH_NAMES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const text = (v: number) => (v > 0 ? v.toFixed(2).replace(".", ",") : "");
const read = (v: string) => {
  const n = parseMoney(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export function GoalForm({
  goal,
  monthStart,
  realRate,
  currency,
  suggestedReserve,
  reserveSaved,
  onDone,
}: {
  goal: Goal | null;
  monthStart: string;
  realRate: number;
  currency: string;
  /** 6 meses da despesa média, para sugerir o valor da reserva */
  suggestedReserve: number | null;
  reserveSaved: number | null;
  onDone: () => void;
}) {
  const initialDate = goal?.targetDate ?? addMonthsISO(monthStart, 24);
  const thisYear = Number(monthStart.slice(0, 4));
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<GoalKind>(goal?.kind ?? "travel");
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? text(goal.target) : "");
  const [saved, setSaved] = useState(goal ? text(goal.saved) : "");
  const [perMonth, setPerMonth] = useState(goal ? text(goal.monthly) : "");
  const [month, setMonth] = useState(initialDate.slice(5, 7));
  const [year, setYear] = useState(Number(initialDate.slice(0, 4)));

  const autoSaved = kind === "reserve" && reserveSaved !== null;
  const targetDate = `${year}-${month}-01`;
  const months = monthsBetween(monthStart, targetDate);
  const needed =
    read(target) > 0
      ? requiredMonthly(read(target), autoSaved ? reserveSaved : read(saved), realRate, months)
      : null;

  function chooseKind(next: GoalKind) {
    setKind(next);
    if (next === "reserve" && !target && suggestedReserve) setTarget(text(suggestedReserve));
  }

  async function submit(formData: FormData) {
    const result = await saveGoalAction(goal?.id ?? null, formData);
    if (result.error) setError(result.error);
    else onDone();
  }

  async function remove() {
    if (!goal || !confirm(`Remover a meta "${goal.name}"?`)) return;
    const result = await removeGoalAction(goal.id);
    if (result.error) setError(result.error);
    else onDone();
  }

  return (
    <form action={submit} className="space-y-4">
      <input type="hidden" name="target_date" value={targetDate} />
      <div>
        <Label htmlFor="goal-kind">Para quê</Label>
        <Select id="goal-kind" name="kind" value={kind} onChange={(e) => chooseKind(e.target.value as GoalKind)}>
          {(Object.keys(GOAL_KIND_LABELS) as GoalKind[]).map((k) => (
            <option key={k} value={k}>
              {GOAL_KIND_LABELS[k]}
            </option>
          ))}
        </Select>
      </div>
      <div>
        <Label htmlFor="goal-name">Nome</Label>
        <Input
          id="goal-name"
          name="name"
          required
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex: Viagem de férias"
        />
      </div>
      <div>
        <Label htmlFor="goal-target">Quanto custa hoje</Label>
        <MoneyInput
          id="goal-target"
          name="target"
          required
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
        {kind === "reserve" && suggestedReserve && (
          <p className="mt-1 text-xs text-slate-500">
            6 meses das suas despesas são cerca de {formatCurrency(suggestedReserve, currency)}.
          </p>
        )}
      </div>
      <div>
        <Label htmlFor="goal-month">Até quando</Label>
        <div className="grid grid-cols-2 gap-3">
          <Select id="goal-month" value={month} onChange={(e) => setMonth(e.target.value)}>
            {MONTH_NAMES.map((m, i) => (
              <option key={m} value={String(i + 1).padStart(2, "0")}>
                {m}
              </option>
            ))}
          </Select>
          <Select aria-label="Ano" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {Array.from({ length: 46 }, (_, i) => thisYear + i)
              .concat(year < thisYear ? [year] : [])
              .map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="goal-saved">Já guardado</Label>
          {autoSaved ? (
            <>
              <input type="hidden" name="saved" value={text(goal?.saved ?? 0)} />
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-base tabular-nums text-slate-900">
                {formatCurrency(reserveSaved, currency)}
              </p>
            </>
          ) : (
            <MoneyInput id="goal-saved" name="saved" value={saved} onChange={(e) => setSaved(e.target.value)} />
          )}
        </div>
        <div>
          <Label htmlFor="goal-monthly">Vou guardar por mês</Label>
          <MoneyInput
            id="goal-monthly"
            name="monthly"
            value={perMonth}
            onChange={(e) => setPerMonth(e.target.value)}
          />
        </div>
      </div>
      {needed !== null && months > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
          <span>
            {needed > 0 ? (
              <>
                Precisa de <strong>{formatCurrency(needed, currency)}</strong> por mês
              </>
            ) : (
              "O que você já tem deve bastar até lá."
            )}
          </span>
          {needed > 0 && (
            <button
              type="button"
              onClick={() => setPerMonth(text(Math.ceil(needed)))}
              className="shrink-0 text-xs font-medium text-blue-700 hover:underline"
            >
              Usar este valor
            </button>
          )}
        </div>
      )}
      <FieldError>{error}</FieldError>
      <SubmitButton size="lg" className="w-full">
        Salvar
      </SubmitButton>
      {goal && (
        <button
          type="button"
          onClick={remove}
          className="flex w-full items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium text-red-600 hover:bg-red-50"
        >
          <Trash2 className="h-4 w-4" /> Remover meta
        </button>
      )}
    </form>
  );
}
