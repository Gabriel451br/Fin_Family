"use client";

import { useState } from "react";
import { ChevronDown, Pencil, Plus, Target } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/cn";
import { formatBalance, formatCurrency, formatMonth, formatPercent, monthsBetween } from "@/lib/format";
import {
  GOAL_KIND_LABELS,
  RESERVE_GOAL_MONTHS,
  goalSteps,
  planGoal,
  type Goal,
  type GoalPlan,
} from "@/lib/planning";
import type { PlanningData, PlanningTab } from "./planning-client";
import { GoalForm } from "./goal-form";

const STATUS: Record<GoalPlan["status"], { label: string; color: string }> = {
  done: { label: "Alcançada", color: "bg-blue-50 text-[#1c5cab]" },
  on_track: { label: "No ritmo", color: "bg-blue-50 text-[#1c5cab]" },
  behind: { label: "Falta aporte", color: "bg-amber-50 text-amber-800" },
  late: { label: "Prazo vencido", color: "bg-red-50 text-[#b32626]" },
};

export function GoalsSection({
  data,
  realRate,
  onOpen,
}: {
  data: PlanningData;
  realRate: number;
  onOpen: (tab: PlanningTab) => void;
}) {
  const { cashflow, currency, reserve } = data;
  const [editing, setEditing] = useState<{ goal: Goal | null } | null>(null);

  // a reserva não precisa ser digitada: vem das aplicações marcadas como reserva
  const goals = data.goals.map((g) =>
    g.kind === "reserve" && reserve?.hasReserve ? { ...g, saved: reserve.net } : g,
  );
  const plans = goals.map((goal) => ({ goal, plan: planGoal(goal, data.monthStart, realRate) }));
  const committed = plans
    .filter((p) => p.plan.status !== "done")
    .reduce((sum, p) => sum + p.goal.monthly, 0);
  const free = cashflow.surplus - committed;

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <dl className="grid grid-cols-3 gap-3">
          {[
            { label: "Sobra por mês", value: formatBalance(cashflow.surplus, currency) },
            { label: "Já nas metas", value: formatCurrency(committed, currency) },
            { label: "Livre", value: formatBalance(free, currency) },
          ].map((s) => (
            <div key={s.label} className="min-w-0">
              <dt className="text-xs text-slate-500">{s.label}</dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 sm:text-base">
                {s.value}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-slate-500">
          {cashflow.months > 0
            ? `Média de ${cashflow.months} ${cashflow.months === 1 ? "mês fechado" : "meses fechados"} do seu Painel.`
            : "Pelo que está planejado em Contas; fica mais preciso depois do primeiro mês fechado."}
          {free < 0 && committed > 0 ? " As metas pedem mais do que sobra: ajuste os aportes." : ""}
        </p>
      </section>

      {plans.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <Target className="mx-auto h-6 w-6 text-slate-400" aria-hidden />
          <p className="mt-2 text-sm font-semibold text-slate-900">Nenhuma meta ainda</p>
          <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500">
            Diga quanto quer juntar e até quando. O app calcula o valor por mês e mostra os passos.
          </p>
        </section>
      ) : (
        <ul className="space-y-3">
          {plans.map(({ goal, plan }) => {
            const freeing = cashflow.installments.find(
              (i) =>
                i.lastMonth < goal.targetDate && monthsBetween(data.monthStart, i.lastMonth) <= 12,
            );
            const steps = goalSteps(goal, plan, {
              currency,
              monthStart: data.monthStart,
              realRate,
              profile: data.profile?.profile ?? null,
              scenario: data.scenario,
              reserveMonths: reserve?.hasReserve ? reserve.coverageMonths : null,
              // o que sobra para esta meta: a sobra menos os aportes das outras
              available: cashflow.surplus - (committed - (plan.status === "done" ? 0 : goal.monthly)),
              payday: cashflow.payday,
              freeing: freeing
                ? {
                    name: freeing.item.description,
                    lastMonth: freeing.lastMonth,
                    amount: freeing.item.amount,
                  }
                : null,
            });
            return (
              <li key={goal.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900">{goal.name}</p>
                    <p className="text-xs text-slate-500">
                      {GOAL_KIND_LABELS[goal.kind]} · {formatMonth(goal.targetDate)}
                    </p>
                  </div>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", STATUS[plan.status].color)}>
                    {STATUS[plan.status].label}
                  </span>
                  {data.canEdit && (
                    <button
                      type="button"
                      onClick={() => setEditing({ goal })}
                      className="-m-2 shrink-0 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      aria-label={`Editar ${goal.name}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <p className="mt-3 text-sm tabular-nums text-slate-600">
                  <span className="text-xl font-semibold text-slate-900">
                    {formatCurrency(goal.saved, currency)}
                  </span>{" "}
                  de {formatCurrency(goal.target, currency)}
                </p>
                <div
                  className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100"
                  role="progressbar"
                  aria-valuenow={Math.round(plan.progress)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${goal.name}: ${formatPercent(plan.progress, 0)}`}
                >
                  <div className="h-full rounded-full bg-[#2a78d6]" style={{ width: `${plan.progress}%` }} />
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {goal.kind === "reserve" && reserve?.hasReserve && "Valor vem de Investimentos. "}
                  {plan.status !== "done" &&
                    (goal.monthly > 0
                      ? `Com ${formatCurrency(goal.monthly, currency)} por mês, terá ${formatCurrency(plan.projected, currency)} na data.`
                      : "Nenhum aporte por mês definido.")}
                </p>

                <details className="group mt-3 border-t border-slate-100 pt-3">
                  <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-blue-700 [&::-webkit-details-marker]:hidden">
                    Passos para chegar lá
                    <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <ol className="mt-3 space-y-3">
                    {steps.map((s, i) => (
                      <li key={s.title} className="flex gap-3">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
                          {i + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900">{s.title}</p>
                          <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{s.text}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                  {!data.profile && plan.horizon !== "reserve" && plan.horizon !== "short" && (
                    <button
                      type="button"
                      onClick={() => onOpen("profile")}
                      className="mt-3 text-xs font-medium text-blue-700 hover:underline"
                    >
                      Fazer o teste de perfil →
                    </button>
                  )}
                </details>
              </li>
            );
          })}
        </ul>
      )}

      {data.canEdit && (
        <button
          type="button"
          onClick={() => setEditing({ goal: null })}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white py-3 text-sm font-medium text-slate-600 hover:bg-slate-50"
        >
          <Plus className="h-4 w-4" /> Adicionar meta
        </button>
      )}

      <p className="px-1 text-xs text-slate-500">
        Valores em dinheiro de hoje. A projeção usa só o rendimento básico de renda fixa,{" "}
        {formatPercent(realRate, 1)} ao ano acima da inflação e já sem imposto. É uma estimativa, não
        uma garantia.
      </p>

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing?.goal ? "Editar meta" : "Nova meta"}
      >
        {editing && (
          <GoalForm
            key={editing.goal?.id ?? "new"}
            goal={editing.goal}
            monthStart={data.monthStart}
            realRate={realRate}
            currency={currency}
            suggestedReserve={
              reserve && reserve.monthlyExpense > 0
                ? Math.ceil((reserve.monthlyExpense * RESERVE_GOAL_MONTHS) / 100) * 100
                : null
            }
            reserveSaved={reserve?.hasReserve ? reserve.net : null}
            onDone={() => setEditing(null)}
          />
        )}
      </Modal>
    </div>
  );
}
