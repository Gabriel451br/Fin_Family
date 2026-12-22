import {
  addMonthsISO,
  currentMonthStartISO,
  daysInMonth,
  formatMonthShort,
  monthParam,
  monthsBetween,
  todayISO,
} from "@/lib/format";
import {
  buildBudgetRows,
  buildProjection,
  buildBills,
  buildDueAlerts,
  fixedActiveInMonth,
  fixedTotals,
  listInstallments,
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
import { adjustmentTotals, averageFlow, buildMonthFlows } from "@/lib/data/cashflow";
import { buildTips, type TipsResult } from "@/lib/tips";
import {
  getCategoryTotals,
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
  /** tela que explica esse gasto (lançamentos da categoria, contas ou caixa) */
  href: string | null;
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
  /** gasto no cartão de crédito no mês (vai para a fatura) */
  card: { spent: number };
  /** posição de hoje (só no mês atual): conta, fatura do cartão e o que sobra */
  position: CashSnapshot | null;
  /** ajuste de caixa (conciliação) levado para o saldo deste mês; positivo soma, negativo subtrai */
  cashAdjustment: number;
  /** contas a pagar à mão atrasadas ou que vencem em poucos dias (só no mês atual) */
  alerts: DueAlert[];
  /** perfil de gastos e dicas (só no mês atual) */
  tips: TipsResult | null;
}

const MAX_SLICES = 6;

export async function getDashboardData(
  familyId: string,
  monthStart: string,
  currency = "BRL",
): Promise<DashboardData> {
  const today = todayISO();
  const currentMonth = currentMonthStartISO();
  const seriesStart = addMonthsISO(monthStart, -5);

  const isCurrent = monthStart === currentMonth;
  // no mês atual também olhamos o mês seguinte (contas do dia 1º avisam no fim do mês)
  const paymentsTo = isCurrent ? addMonthsISO(monthStart, 1) : monthStart;

  const [fixedItems, payments, monthlyVariable, byCategory, limits, walletVariable, adjustments, cashPosition, pastCategories] =
    await Promise.all([
    listFixedItems(familyId),
    listPayments(familyId, seriesStart, paymentsTo),
    getMonthlyVariableTotals(familyId, seriesStart, monthStart),
    getExpenseByCategory(familyId, monthStart),
    getBudgetLimits(familyId, monthStart),
    getWalletTotals(familyId, monthStart),
    getDashboardAdjustments(familyId, seriesStart, monthStart),
    isCurrent ? getCashPosition(familyId) : Promise.resolve(null),
    isCurrent
      ? getCategoryTotals(familyId, addMonthsISO(monthStart, -3), monthStart)
      : Promise.resolve([]),
  ]);

  const adj = adjustmentTotals(adjustments, monthStart);
  const series: MonthPoint[] = buildMonthFlows({
    from: seriesStart,
    count: 6,
    today,
    items: fixedItems,
    payments,
    variable: monthlyVariable,
    adjustments,
  }).map((f) => ({ ...f, label: formatMonthShort(f.month) }));

  const fixed = fixedTotals(fixedItems, monthStart, today, payments);
  const variable = monthlyVariable[monthStart] ?? { income: 0, expense: 0 };
  const realizedIncome = variable.income + fixed.incomeRealized + adj.income;
  const realizedExpense = variable.expense + fixed.expenseRealized + adj.expense;
  const m = monthParam(monthStart);

  const slices: ExpenseSlice[] = byCategory.map((c) => ({
    name: c.name,
    amount: c.spent,
    href: `/transactions?m=${m}&c=${c.categoryId ?? "none"}`,
  }));
  const installmentsPaid = fixed.expenseRealizedInstallments;
  if (fixed.expenseRealized - installmentsPaid > 0) {
    slices.push({
      name: "Contas fixas",
      amount: fixed.expenseRealized - installmentsPaid,
      href: `/fixed?m=${m}`,
    });
  }
  if (installmentsPaid > 0) {
    slices.push({ name: "Compras parceladas", amount: installmentsPaid, href: `/fixed?m=${m}` });
  }
  if (adj.expense > 0) {
    slices.push({ name: "Ajuste de caixa", amount: adj.expense, href: "/cash" });
  }
  slices.sort((a, b) => b.amount - a.amount);
  const expenseSlices =
    slices.length > MAX_SLICES
      ? [
          ...slices.slice(0, MAX_SLICES - 1),
          {
            name: "Outras",
            href: null,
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
    variableIncome: variable.income + adj.income,
    variableExpense: variable.expense + adj.expense,
    budgetRows,
  });

  const isPast = monthStart < currentMonth;
  const lastDay = daysInMonth(monthStart);
  const daysLeft = isCurrent
    ? lastDay - Number(today.slice(8, 10))
    : isPast
      ? 0
      : lastDay;

  const bills = buildBills(fixedItems, payments, monthStart, today);
  // gasto no cartão de crédito no mês (já está nas despesas; vai para a fatura)
  const cardSpent =
    walletVariable.credit.expense +
    fixed.expenseRealizedCard +
    (adjustments[monthStart]?.credit.expense ?? 0);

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

  let tips: TipsResult | null = null;
  if (cashPosition) {
    const average = averageFlow(series, monthStart);
    const activeExpenses = fixedItems.filter(
      (i) => i.type === "expense" && fixedActiveInMonth(i, monthStart),
    );
    const sum = (items: typeof activeExpenses) => items.reduce((s, i) => s + i.amount, 0);
    const purchases = listInstallments(fixedItems, payments, monthStart, today);
    // só vale avisar quando a compra termina logo
    const ending = purchases.find((p) => monthsBetween(monthStart, p.lastMonth) <= 6);
    const past = new Map(pastCategories.map((c) => [c.categoryId, c]));
    const now = new Map(byCategory.map((c) => [c.categoryId, c]));
    const limitOf = new Map(budgetRows.map((r) => [r.categoryId as string | null, r]));
    const names = new Map([...pastCategories, ...byCategory].map((c) => [c.categoryId, c.name]));
    tips = buildTips({
      currency,
      income: average?.income ?? projection.incomePlanned,
      expense: average?.expense ?? projection.expensePlanned,
      months: average?.months ?? 0,
      fixedMonthly: sum(activeExpenses.filter((i) => i.frequency === "monthly")),
      installments: {
        monthly: sum(activeExpenses.filter((i) => i.installments)),
        next: ending
          ? {
              name: ending.item.description,
              lastMonth: ending.lastMonth,
              amount: ending.item.amount,
            }
          : null,
      },
      categories: [...names].map(([id, name]) => ({
        id,
        name,
        current: now.get(id)?.spent ?? 0,
        average: average ? (past.get(id)?.total ?? 0) / average.months : 0,
        limit: limitOf.get(id)?.limit ?? 0,
      })),
      daysLeft,
      bank: cashPosition.cash.balance,
      cardDebt: cashPosition.card.debt,
    });
  }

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
    cashAdjustment: adj.income - adj.expense,
    alerts,
    tips,
  };
}
