import {
  addMonthsISO,
  currentMonthStartISO,
  formatMonthShort,
  todayISO,
} from "@/lib/format";
import {
  buildBudgetRows,
  buildProjection,
  buildBills,
  buildDueAlerts,
  fixedTotals,
  summarizeBills,
  type BillSummary,
  type BudgetRow,
  type DueAlert,
  type Projection,
} from "@/lib/finance";
import { listFixedItems } from "@/lib/data/fixed";
import { listPayments } from "@/lib/data/payments";
import {
  getCashPosition,
  getDashboardAdjustments,
  type UpcomingMove,
} from "@/lib/data/cash";
import { getBudgetLimits } from "@/lib/data/budgets";
import {
  getExpenseByCategory,
  getMonthlyVariableTotals,
  getWalletTotals,
} from "@/lib/data/transactions";

export interface MonthPoint {
  month: string;
  label: string;
  income: number;
  expense: number;
}

export interface ExpenseSlice {
  name: string;
  amount: number;
}

export interface WalletBalance {
  income: number;
  expense: number;
  balance: number;
}

/** Caixa de hoje e projeção até o fim do mês (só no mês atual). */
export interface CashSnapshot {
  /** saldo da conta (banco) hoje */
  bank: number;
  /** saldo de VA/VR hoje */
  benefit: number;
  /** fatura do cartão em aberto */
  cardDebt: number;
  /** o que sobra de verdade: banco − fatura (VA/VR não paga fatura) */
  free: number;
  projection: {
    bank: number;
    benefit: number;
    cardDebt: number;
    /** orçamento variável que ainda deve ser gasto no mês */
    variableBudget: number;
    free: number;
  };
  /** receitas e contas que ainda vão cair/sair até o fim do mês */
  upcoming: UpcomingMove[];
}

export interface DashboardData {
  month: string;
  isCurrent: boolean;
  isPast: boolean;
  realized: { income: number; expense: number; balance: number };
  series: MonthPoint[];
  expenseSlices: ExpenseSlice[];
  budgetRows: BudgetRow[];
  budgetTotals: { limit: number; spent: number };
  projection: Projection;
  daysLeft: number;
  wallets: { cash: WalletBalance; benefit: WalletBalance };
  /** gasto no cartão de crédito no mês (vai para a fatura) */
  card: { spent: number };
  /** posição de hoje (só no mês atual): conta, fatura do cartão e o que sobra */
  position: CashSnapshot | null;
  /** ajuste de caixa (conciliação) levado para o saldo deste mês; positivo soma, negativo subtrai */
  cashAdjustment: number;
  /** contas a pagar à mão atrasadas ou que vencem em poucos dias (só no mês atual) */
  alerts: DueAlert[];
  bills: BillSummary & { nextDue: { name: string; amount: number; dueDate: string } | null };
}

const MAX_SLICES = 6;

export async function getDashboardData(
  familyId: string,
  monthStart: string,
): Promise<DashboardData> {
  const today = todayISO();
  const currentMonth = currentMonthStartISO();
  const seriesStart = addMonthsISO(monthStart, -5);

  const isCurrent = monthStart === currentMonth;
  // no mês atual também olhamos o mês seguinte (contas do dia 1º avisam no fim do mês)
  const paymentsTo = isCurrent ? addMonthsISO(monthStart, 1) : monthStart;

  const [fixedItems, payments, monthlyVariable, byCategory, limits, walletVariable, adjustments, cashPosition] =
    await Promise.all([
    listFixedItems(familyId),
    listPayments(familyId, seriesStart, paymentsTo),
    getMonthlyVariableTotals(familyId, seriesStart, monthStart),
    getExpenseByCategory(familyId, monthStart),
    getBudgetLimits(familyId, monthStart),
    getWalletTotals(familyId, monthStart),
    getDashboardAdjustments(familyId, seriesStart, monthStart),
    isCurrent ? getCashPosition(familyId) : Promise.resolve(null),
  ]);

  const adjIn = (month: string) =>
    (adjustments[month]?.cash.income ?? 0) +
    (adjustments[month]?.benefit.income ?? 0) +
    (adjustments[month]?.credit.income ?? 0);
  const adjOut = (month: string) =>
    (adjustments[month]?.cash.expense ?? 0) +
    (adjustments[month]?.benefit.expense ?? 0) +
    (adjustments[month]?.credit.expense ?? 0);

  const series: MonthPoint[] = [];
  for (let i = 0; i < 6; i++) {
    const month = addMonthsISO(seriesStart, i);
    const variable = monthlyVariable[month] ?? { income: 0, expense: 0 };
    const fixed = fixedTotals(fixedItems, month, today, payments);
    series.push({
      month,
      label: formatMonthShort(month),
      income: variable.income + fixed.incomeRealized + adjIn(month),
      expense: variable.expense + fixed.expenseRealized + adjOut(month),
    });
  }

  const fixed = fixedTotals(fixedItems, monthStart, today, payments);
  const variable = monthlyVariable[monthStart] ?? { income: 0, expense: 0 };
  const realizedIncome = variable.income + fixed.incomeRealized + adjIn(monthStart);
  const realizedExpense = variable.expense + fixed.expenseRealized + adjOut(monthStart);

  const slices: ExpenseSlice[] = byCategory.map((c) => ({
    name: c.name,
    amount: c.spent,
  }));
  if (fixed.expenseRealized > 0) {
    slices.push({ name: "Despesas fixas", amount: fixed.expenseRealized });
  }
  if (adjOut(monthStart) > 0) {
    slices.push({ name: "Ajuste de caixa", amount: adjOut(monthStart) });
  }
  slices.sort((a, b) => b.amount - a.amount);
  const expenseSlices =
    slices.length > MAX_SLICES
      ? [
          ...slices.slice(0, MAX_SLICES - 1),
          {
            name: "Outras",
            amount: slices
              .slice(MAX_SLICES - 1)
              .reduce((sum, s) => sum + s.amount, 0),
          },
        ]
      : slices;

  const budgetRows = buildBudgetRows(limits, byCategory);
  const projection = buildProjection({
    monthStart,
    today,
    fixed,
    variableIncome: variable.income + adjIn(monthStart),
    variableExpense: variable.expense + adjOut(monthStart),
    budgetRows,
  });

  const isPast = monthStart < currentMonth;
  const lastDay = new Date(
    Date.UTC(Number(monthStart.slice(0, 4)), Number(monthStart.slice(5, 7)), 0),
  ).getUTCDate();
  const daysLeft = isCurrent
    ? lastDay - Number(today.slice(8, 10))
    : isPast
      ? 0
      : lastDay;

  const bills = buildBills(fixedItems, payments, monthStart, today);
  const nextBill =
    bills.find((b) => ["overdue", "today", "upcoming"].includes(b.status)) ?? null;

  // Dinheiro x VA/VR: variáveis por carteira + receitas fixas de vale; despesas fixas são em dinheiro
  const fixedBenefitIncome = fixed.incomeRealizedBenefit;
  const adjMonth = adjustments[monthStart];
  const cashIncome =
    walletVariable.cash.income + (fixed.incomeRealized - fixedBenefitIncome) + (adjMonth?.cash.income ?? 0);
  // despesas fixas no cartão vão para a fatura, não para a conta
  const cashExpense =
    walletVariable.cash.expense +
    (fixed.expenseRealized - fixed.expenseRealizedCard) +
    (adjMonth?.cash.expense ?? 0);
  const cardSpent =
    walletVariable.credit.expense + fixed.expenseRealizedCard + (adjMonth?.credit.expense ?? 0);
  const benefitIncome = walletVariable.benefit.income + fixedBenefitIncome + (adjMonth?.benefit.income ?? 0);
  const benefitExpense = walletVariable.benefit.expense + (adjMonth?.benefit.expense ?? 0);

  const alerts = isCurrent
    ? buildDueAlerts(
        [
          ...buildBills(fixedItems, payments, addMonthsISO(monthStart, -1), today),
          ...bills,
          ...buildBills(fixedItems, payments, addMonthsISO(monthStart, 1), today),
        ],
        today,
      )
    : [];

  return {
    month: monthStart,
    isCurrent,
    isPast,
    realized: {
      income: realizedIncome,
      expense: realizedExpense,
      balance: realizedIncome - realizedExpense,
    },
    series,
    expenseSlices,
    budgetRows,
    budgetTotals: {
      limit: budgetRows.reduce((sum, r) => sum + r.limit, 0),
      spent: budgetRows.reduce((sum, r) => sum + r.spent, 0),
    },
    projection,
    daysLeft,
    wallets: {
      cash: { income: cashIncome, expense: cashExpense, balance: cashIncome - cashExpense },
      benefit: {
        income: benefitIncome,
        expense: benefitExpense,
        balance: benefitIncome - benefitExpense,
      },
    },
    card: { spent: cardSpent },
    position: cashPosition
      ? (() => {
          const variableBudget = budgetRows.reduce((sum, r) => sum + Math.max(0, r.remaining), 0);
          const projBank = cashPosition.cash.forecast;
          const projCard = cashPosition.card.debt + cashPosition.card.upcoming;
          return {
            bank: cashPosition.cash.balance,
            benefit: cashPosition.benefit.balance,
            cardDebt: cashPosition.card.debt,
            free: cashPosition.free,
            projection: {
              bank: projBank,
              benefit: cashPosition.benefit.forecast,
              cardDebt: projCard,
              variableBudget,
              free: projBank - projCard - variableBudget,
            },
            upcoming: cashPosition.upcoming,
          };
        })()
      : null,
    cashAdjustment: adjIn(monthStart) - adjOut(monthStart),
    alerts,
    bills: {
      ...summarizeBills(bills),
      nextDue: nextBill
        ? {
            name: nextBill.item.description,
            amount: nextBill.item.amount,
            dueDate: nextBill.dueDate,
          }
        : null,
    },
  };
}
