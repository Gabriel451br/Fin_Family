import { sql, transaction } from "@/lib/db/client";
import { addMonthsISO, currentMonthStartISO, monthStartOf } from "@/lib/format";
import {
  installmentProgress,
  lastInstallmentMonth,
  type FixedFrequency,
  type FixedItem,
  type FlowType,
  type Wallet,
} from "@/lib/finance";

interface FixedRow {
  id: string;
  description: string;
  amount: string;
  type: FlowType;
  frequency: FixedFrequency;
  day_of_month: number | null;
  start_date: string;
  end_date: string | null;
  wallet: Wallet;
  auto_debit: boolean;
  on_card: boolean;
  installment_total: number | null;
  installment_first: number | null;
}

function toItem(row: FixedRow): FixedItem {
  return {
    id: row.id,
    description: row.description,
    amount: Number(row.amount),
    type: row.type,
    frequency: row.frequency,
    dayOfMonth: row.day_of_month ?? 1,
    startDate: row.start_date,
    endDate: row.end_date,
    wallet: row.wallet,
    autoDebit: row.auto_debit,
    onCard: row.on_card,
    installments:
      row.installment_total !== null && row.installment_first !== null
        ? { total: row.installment_total, first: row.installment_first }
        : null,
  };
}

const COLUMNS = sql`
  id, description, amount, type::text as type, frequency::text as frequency, day_of_month,
  start_date, end_date, wallet, auto_debit, on_card, installment_total, installment_first
`;

/** Todos os itens fixos da família (inclusive os já encerrados, para o histórico dos gráficos). */
export async function listFixedItems(familyId: string): Promise<FixedItem[]> {
  const rows = await sql<FixedRow[]>`
    select ${COLUMNS}
    from fin_family.recurring_rules
    where family_id = ${familyId} and is_active = true and type in ('income', 'expense')
      and frequency in ('monthly', 'yearly')
    order by day_of_month asc nulls last, description asc
  `;
  return rows.map(toItem);
}

/**
 * Mês (AAAA-MM-01) em que uma conta anual começa a valer: neste ano, se o mês
 * de vencimento ainda não passou; senão, no ano que vem (evita cobrar de cara
 * uma conta de um mês que já ficou para trás).
 */
function firstYearlyMonth(monthOfYear: number) {
  const current = currentMonthStartISO();
  const year = Number(current.slice(0, 4));
  const currentMonth = Number(current.slice(5, 7));
  const y = monthOfYear >= currentMonth ? year : year + 1;
  return `${y}-${String(monthOfYear).padStart(2, "0")}-01`;
}

export interface FixedItemInput {
  description: string;
  amount: number;
  /** 1-12; só vale para contas anuais */
  monthOfYear: number;
  dayOfMonth: number;
  wallet: Wallet;
  autoDebit: boolean;
  onCard: boolean;
}

/** Compra parcelada: a parcela `first` cai em `startMonth` (AAAA-MM-01). */
export interface InstallmentPlan {
  startMonth: string;
  first: number;
  total: number;
}

export async function createFixedItem(
  data: FixedItemInput & {
    familyId: string;
    type: FlowType;
    frequency: FixedFrequency;
    installments: InstallmentPlan | null;
    createdBy: string;
  },
) {
  const plan = data.installments;
  const startDate = plan
    ? plan.startMonth
    : data.frequency === "yearly"
      ? firstYearlyMonth(data.monthOfYear)
      : currentMonthStartISO();
  const endDate = plan ? lastInstallmentMonth(plan.startMonth, plan.first, plan.total) : null;
  await sql`
    insert into fin_family.recurring_rules
      (family_id, description, amount, type, frequency, interval_count, day_of_month, start_date,
       end_date, wallet, auto_debit, on_card, installment_total, installment_first, created_by)
    values (
      ${data.familyId}, ${data.description}, ${data.amount}, ${data.type},
      ${data.frequency}, 1, ${data.dayOfMonth}, ${startDate}, ${endDate},
      ${data.wallet}, ${data.autoDebit}, ${data.onCard},
      ${plan?.total ?? null}, ${plan?.first ?? null}, ${data.createdBy}
    )
  `;
}

/**
 * Edita um item fixo. Mudanças que mexem com dinheiro (valor, conta/vale, débito automático,
 * cartão) valem deste mês em diante: se o item já existia antes, ele é encerrado no mês passado
 * e continua em um item novo. Sem isso, um aumento de salário reescreveria os meses passados e
 * mudaria o saldo do banco.
 */
export async function updateFixedItem(
  familyId: string,
  id: string,
  data: FixedItemInput & {
    /** só para compras parceladas: novo total de parcelas */
    installmentTotal: number | null;
  },
) {
  const thisMonth = currentMonthStartISO();
  await transaction(async (tx) => {
    const [row] = await tx<FixedRow[]>`
      select ${COLUMNS} from fin_family.recurring_rules
      where family_id = ${familyId} and id = ${id}
      for update
    `;
    if (!row) throw new Error("Item não encontrado.");
    const item = toItem(row);

    const total = item.installments ? (data.installmentTotal ?? item.installments.total) : null;
    const current = installmentProgress(item, thisMonth);
    if (item.installments && total !== null && total < Math.max(current?.number ?? 1, 2)) {
      throw new Error(`O total de parcelas não pode ser menor que ${Math.max(current?.number ?? 1, 2)}.`);
    }

    const moneyChanged =
      data.amount !== item.amount ||
      data.wallet !== item.wallet ||
      data.autoDebit !== item.autoDebit ||
      data.onCard !== item.onCard;
    const startedBefore = monthStartOf(item.startDate) < thisMonth;
    const ended = item.endDate !== null && monthStartOf(item.endDate) < thisMonth;

    if (moneyChanged && startedBefore && !ended) {
      const startDate = item.frequency === "yearly" ? firstYearlyMonth(data.monthOfYear) : thisMonth;
      const first = item.installments && current ? current.number : null;
      const endDate =
        first !== null && total !== null
          ? lastInstallmentMonth(startDate, first, total)
          : item.endDate;
      const [created] = await tx<{ id: string }[]>`
        insert into fin_family.recurring_rules
          (family_id, category_id, description, amount, type, frequency, interval_count,
           day_of_month, start_date, end_date, wallet, auto_debit, on_card, installment_total,
           installment_first, created_by)
        select family_id, category_id, ${data.description}, ${data.amount}, type, frequency,
               interval_count, ${data.dayOfMonth}, ${startDate}::date, ${endDate}::date,
               ${data.wallet}, ${data.autoDebit}, ${data.onCard}, ${total}::int, ${first}::int,
               created_by
        from fin_family.recurring_rules where family_id = ${familyId} and id = ${id}
        returning id
      `;
      // o que já foi pago deste mês em diante acompanha o item novo
      await tx`
        update fin_family.fixed_payments set rule_id = ${created.id}
        where family_id = ${familyId} and rule_id = ${id} and period_month >= ${thisMonth}::date
      `;
      await tx`
        update fin_family.recurring_rules set end_date = ${addMonthsISO(thisMonth, -1)}
        where family_id = ${familyId} and id = ${id}
      `;
      return;
    }

    const startDate =
      item.frequency === "yearly"
        ? `${item.startDate.slice(0, 4)}-${String(data.monthOfYear).padStart(2, "0")}-01`
        : item.startDate;
    const endDate =
      item.installments && total !== null && !ended
        ? lastInstallmentMonth(item.startDate, item.installments.first, total)
        : item.endDate;
    await tx`
      update fin_family.recurring_rules
      set description = ${data.description}, amount = ${data.amount},
          day_of_month = ${data.dayOfMonth}, start_date = ${startDate}, end_date = ${endDate},
          wallet = ${data.wallet}, auto_debit = ${data.autoDebit}, on_card = ${data.onCard},
          installment_total = ${total}
      where family_id = ${familyId} and id = ${id}
    `;
  });
}

/**
 * Remove um item fixo. Se ele só existe desde este mês, apaga de vez; se já
 * vinha de meses anteriores, encerra no mês passado para preservar o histórico.
 */
export async function removeFixedItem(familyId: string, id: string) {
  const thisMonth = currentMonthStartISO();
  const [row] = await sql<{ start_date: string }[]>`
    select start_date from fin_family.recurring_rules
    where family_id = ${familyId} and id = ${id}
  `;
  if (!row) return;

  if (monthStartOf(row.start_date) >= thisMonth) {
    await sql`
      delete from fin_family.recurring_rules
      where family_id = ${familyId} and id = ${id}
    `;
    return;
  }
  const lastMonth = addMonthsISO(thisMonth, -1);
  await sql`
    update fin_family.recurring_rules
    set end_date = least(coalesce(end_date, ${lastMonth}::date), ${lastMonth}::date)
    where family_id = ${familyId} and id = ${id}
  `;
}
