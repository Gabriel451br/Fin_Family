import { sql } from "@/lib/db/client";
import { addMonthsISO, currentMonthStartISO, todayISO } from "@/lib/format";
import {
  buildBills,
  fixedActiveInMonth,
  fixedDueDay,
  fixedTotals,
  type Wallet,
} from "@/lib/finance";
import { listFixedItems } from "@/lib/data/fixed";
import { listPayments } from "@/lib/data/payments";

export type AdjustmentKind = "opening" | "reconciliation" | "manual";

export interface CashAdjustment {
  id: string;
  wallet: Wallet;
  kind: AdjustmentKind;
  date: string;
  /** variação aplicada ao saldo (positivo soma, negativo subtrai) */
  amount: number;
  expectedBalance: number | null;
  informedBalance: number | null;
  note: string | null;
  /** o ajuste também entra no saldo do mês do Painel */
  inDashboard: boolean;
}

export interface WalletPosition {
  /** receitas realizadas até hoje */
  income: number;
  /** despesas realizadas até hoje */
  expense: number;
  /** soma dos ajustes (saldo inicial, conciliações, manuais) */
  adjustments: number;
  /** saldo esperado hoje = receitas − despesas + ajustes */
  balance: number;
  /** receitas fixas que ainda caem até o fim do mês */
  upcomingIncome: number;
  /** contas fixas que ainda saem até o fim do mês (a pagar + débito automático) */
  upcomingExpense: number;
  /** saldo previsto no fim do mês (sem contar gastos variáveis futuros) */
  forecast: number;
  /** já existe algum ajuste nesta carteira (senão a 1ª conferência vira saldo inicial) */
  hasAdjustments: boolean;
}

export interface CashPosition {
  today: string;
  cash: WalletPosition;
  benefit: WalletPosition;
  history: CashAdjustment[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

interface AdjustmentRow {
  id: string;
  wallet: Wallet;
  kind: AdjustmentKind;
  adjust_date: string;
  amount: string;
  expected_balance: string | null;
  informed_balance: string | null;
  note: string | null;
  in_dashboard: boolean;
}

function toAdjustment(r: AdjustmentRow): CashAdjustment {
  return {
    id: r.id,
    wallet: r.wallet,
    kind: r.kind,
    date: r.adjust_date,
    amount: Number(r.amount),
    expectedBalance: r.expected_balance === null ? null : Number(r.expected_balance),
    informedBalance: r.informed_balance === null ? null : Number(r.informed_balance),
    note: r.note,
    inDashboard: r.in_dashboard,
  };
}

/**
 * Saldo esperado de cada carteira (dinheiro e VA/VR) com tudo que já
 * aconteceu até hoje: lançamentos variáveis, receitas fixas já vencidas,
 * despesas fixas pagas (ou em débito automático) e os ajustes de caixa.
 */
export async function getCashPosition(familyId: string): Promise<CashPosition> {
  const today = todayISO();
  const currentMonth = currentMonthStartISO();
  const nextMonth = addMonthsISO(currentMonth, 1);

  const [items, adjustmentRows, variableRows] = await Promise.all([
    listFixedItems(familyId),
    sql<AdjustmentRow[]>`
      select id, wallet, kind, adjust_date, amount, expected_balance, informed_balance, note,
             in_dashboard
      from fin_family.cash_adjustments
      where family_id = ${familyId}
      order by adjust_date desc, created_at desc
    `,
    sql<{ wallet: Wallet; type: "income" | "expense"; total: number }[]>`
      select wallet, type::text as type, sum(amount)::float8 as total
      from fin_family.transactions
      where family_id = ${familyId}
        and status = 'confirmed'
        and type in ('income', 'expense')
        and date <= ${today}::date
      group by 1, 2
    `,
  ]);

  const firstMonth = items.reduce(
    (min, i) => (i.startDate.slice(0, 7) + "-01" < min ? i.startDate.slice(0, 7) + "-01" : min),
    currentMonth,
  );
  const payments = await listPayments(familyId, firstMonth, nextMonth);

  const flow = {
    cash: { income: 0, expense: 0 },
    benefit: { income: 0, expense: 0 },
  };
  for (const row of variableRows) flow[row.wallet][row.type] += Number(row.total);

  // fixos: soma mês a mês desde o primeiro cadastro (pagamentos adiantados do mês seguinte entram)
  for (let m = firstMonth; m <= nextMonth; m = addMonthsISO(m, 1)) {
    const t = fixedTotals(items, m, today, payments);
    flow.cash.income += t.incomeRealized - t.incomeRealizedBenefit;
    flow.benefit.income += t.incomeRealizedBenefit;
    flow.cash.expense += t.expenseRealized;
  }

  // o que ainda vai cair/sair até o fim do mês
  const todayDay = Number(today.slice(8, 10));
  const upcomingIncome = { cash: 0, benefit: 0 };
  for (const item of items) {
    if (item.type !== "income" || !fixedActiveInMonth(item, currentMonth)) continue;
    if (fixedDueDay(item, currentMonth) > todayDay) upcomingIncome[item.wallet] += item.amount;
  }
  const upcomingExpenseCash = buildBills(items, payments, currentMonth, today)
    .filter((b) => b.status !== "paid" && b.status !== "auto_done")
    .reduce((sum, b) => sum + b.item.amount, 0);

  const history = adjustmentRows.map(toAdjustment);

  const position = (wallet: Wallet, upcomingExpense: number): WalletPosition => {
    const own = history.filter((a) => a.wallet === wallet);
    const adjustments = own.reduce((sum, a) => sum + a.amount, 0);
    const balance = round2(flow[wallet].income - flow[wallet].expense + adjustments);
    return {
      income: round2(flow[wallet].income),
      expense: round2(flow[wallet].expense),
      adjustments: round2(adjustments),
      balance,
      upcomingIncome: round2(upcomingIncome[wallet]),
      upcomingExpense: round2(upcomingExpense),
      forecast: round2(balance + upcomingIncome[wallet] - upcomingExpense),
      hasAdjustments: own.length > 0,
    };
  };

  return {
    today,
    cash: position("cash", upcomingExpenseCash),
    benefit: position("benefit", 0),
    history: history.slice(0, 40),
  };
}

/** Compara o saldo real informado com o do app e registra a diferença como ajuste. */
export async function reconcileWallet(data: {
  familyId: string;
  wallet: Wallet;
  informed: number;
  note: string | null;
  inDashboard: boolean;
  createdBy: string;
}) {
  const position = await getCashPosition(data.familyId);
  const current = position[data.wallet];
  const informed = round2(data.informed);
  const delta = round2(informed - current.balance);
  const kind: AdjustmentKind = current.hasAdjustments ? "reconciliation" : "opening";

  await sql`
    insert into fin_family.cash_adjustments
      (family_id, wallet, kind, adjust_date, amount, expected_balance, informed_balance, note,
       in_dashboard, created_by)
    values (
      ${data.familyId}, ${data.wallet}, ${kind}, ${position.today}, ${delta},
      ${current.balance}, ${informed}, ${data.note},
      ${data.inDashboard && kind !== "opening"}, ${data.createdBy}
    )
  `;
  return { delta, kind };
}

export async function addManualAdjustment(data: {
  familyId: string;
  wallet: Wallet;
  amount: number;
  note: string;
  inDashboard: boolean;
  createdBy: string;
}) {
  await sql`
    insert into fin_family.cash_adjustments
      (family_id, wallet, kind, adjust_date, amount, note, in_dashboard, created_by)
    values (
      ${data.familyId}, ${data.wallet}, 'manual', ${todayISO()}, ${round2(data.amount)},
      ${data.note}, ${data.inDashboard}, ${data.createdBy}
    )
  `;
}

export async function removeAdjustment(familyId: string, id: string) {
  await sql`
    delete from fin_family.cash_adjustments
    where family_id = ${familyId} and id = ${id}
  `;
}

/**
 * Leva (ou tira) um ajuste do saldo do mês no Painel. O saldo do Caixa não muda:
 * ele já conta todos os ajustes. O saldo inicial nunca vai para o Painel, porque
 * não é receita nem despesa do mês.
 */
export async function setAdjustmentInDashboard(familyId: string, id: string, value: boolean) {
  await sql`
    update fin_family.cash_adjustments
    set in_dashboard = ${value}
    where family_id = ${familyId} and id = ${id} and kind <> 'opening'
  `;
}

export interface MonthAdjustments {
  cash: { income: number; expense: number };
  benefit: { income: number; expense: number };
}

/**
 * Ajustes de caixa marcados para o Painel, por mês (AAAA-MM-01) e carteira:
 * positivo conta como receita do mês, negativo como despesa.
 */
export async function getDashboardAdjustments(
  familyId: string,
  fromMonth: string,
  toMonth: string,
): Promise<Record<string, MonthAdjustments>> {
  const rows = await sql<{ ym: string; wallet: Wallet; income: number; expense: number }[]>`
    select to_char(adjust_date, 'YYYY-MM') as ym, wallet,
           coalesce(sum(amount) filter (where amount > 0), 0)::float8 as income,
           coalesce(-sum(amount) filter (where amount < 0), 0)::float8 as expense
    from fin_family.cash_adjustments
    where family_id = ${familyId}
      and in_dashboard = true
      and adjust_date >= ${fromMonth}::date
      and adjust_date < (${toMonth}::date + interval '1 month')
    group by 1, 2
  `;
  const result: Record<string, MonthAdjustments> = {};
  for (const r of rows) {
    const month = (result[`${r.ym}-01`] ??= {
      cash: { income: 0, expense: 0 },
      benefit: { income: 0, expense: 0 },
    });
    month[r.wallet].income += Number(r.income);
    month[r.wallet].expense += Number(r.expense);
  }
  return result;
}
