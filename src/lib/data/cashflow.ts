import { addMonthsISO, currentMonthStartISO, todayISO } from "@/lib/format";
import {
  fixedActiveInMonth,
  fixedTotals,
  listInstallments,
  type FixedItem,
  type FixedPayment,
  type InstallmentPurchase,
} from "@/lib/finance";
import { listFixedItems } from "@/lib/data/fixed";
import { listPayments } from "@/lib/data/payments";
import { getDashboardAdjustments, type MonthAdjustments } from "@/lib/data/cash";
import { getMonthlyVariableTotals } from "@/lib/data/transactions";

export interface MonthFlow {
  month: string;
  income: number;
  expense: number;
}

const EMPTY = { income: 0, expense: 0 };

/** Soma dos ajustes de caixa levados para o Painel no mês (todas as carteiras). */
export function adjustmentTotals(adjustments: Record<string, MonthAdjustments>, month: string) {
  const a = adjustments[month];
  if (!a) return EMPTY;
  return {
    income: a.cash.income + a.benefit.income + a.credit.income,
    expense: a.cash.expense + a.benefit.expense + a.credit.expense,
  };
}

/** Receitas e despesas realizadas de cada mês: variáveis + fixas + ajustes do Painel. */
export function buildMonthFlows(args: {
  from: string;
  count: number;
  today: string;
  items: FixedItem[];
  payments: FixedPayment[];
  variable: Record<string, { income: number; expense: number }>;
  adjustments: Record<string, MonthAdjustments>;
}): MonthFlow[] {
  return Array.from({ length: args.count }, (_, i) => {
    const month = addMonthsISO(args.from, i);
    const variable = args.variable[month] ?? EMPTY;
    const fixed = fixedTotals(args.items, month, args.today, args.payments);
    const adj = adjustmentTotals(args.adjustments, month);
    return {
      month,
      income: variable.income + fixed.incomeRealized + adj.income,
      expense: variable.expense + fixed.expenseRealized + adj.expense,
    };
  });
}

/** Média dos últimos 3 meses fechados com receita e despesa registradas; null sem histórico. */
export function averageFlow(flows: MonthFlow[], beforeMonth: string) {
  const closed = flows
    .filter((f) => f.month < beforeMonth && f.income > 0 && f.expense > 0)
    .slice(-3);
  if (closed.length === 0) return null;
  const avg = (key: "income" | "expense") =>
    closed.reduce((sum, f) => sum + f[key], 0) / closed.length;
  return { income: avg("income"), expense: avg("expense"), months: closed.length };
}

export interface CashflowProfile {
  income: number;
  expense: number;
  /** quanto sobra por mês (pode ser negativo) */
  surplus: number;
  /** meses fechados na média; 0 = só o que está planejado em Contas */
  months: number;
  /** dia da maior receita fixa do mês: melhor dia para programar o aporte */
  payday: number | null;
  installments: InstallmentPurchase[];
}

/** Resumo de entradas e saídas para o Planejamento (4 consultas leves). */
export async function getCashflowProfile(familyId: string): Promise<CashflowProfile> {
  const today = todayISO();
  const month = currentMonthStartISO();
  const from = addMonthsISO(month, -3);
  const [items, payments, variable, adjustments] = await Promise.all([
    listFixedItems(familyId),
    listPayments(familyId, from, month),
    getMonthlyVariableTotals(familyId, from, month),
    getDashboardAdjustments(familyId, from, month),
  ]);
  const flows = buildMonthFlows({ from, count: 4, today, items, payments, variable, adjustments });
  const average = averageFlow(flows, month);

  const active = items.filter((i) => fixedActiveInMonth(i, month));
  const planned = (type: "income" | "expense") =>
    active.filter((i) => i.type === type).reduce((sum, i) => sum + i.amount, 0) +
    (variable[month]?.[type] ?? 0);
  const income = average?.income ?? planned("income");
  const expense = average?.expense ?? planned("expense");
  const mainIncome = active
    .filter((i) => i.type === "income" && i.wallet === "cash")
    .sort((a, b) => b.amount - a.amount)[0];

  return {
    income,
    expense,
    surplus: income - expense,
    months: average?.months ?? 0,
    payday: mainIncome?.dayOfMonth ?? null,
    installments: listInstallments(items, payments, month, today),
  };
}
