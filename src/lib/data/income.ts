import { sql, transaction } from "@/lib/db/client";
import { normalizeText } from "@/lib/bank-import";
import { INCOME_KIND_LABELS, type IncomeKind, type IncomeRecord } from "@/lib/income";

export async function listIncome(familyId: string): Promise<IncomeRecord[]> {
  const rows = await sql<
    { id: string; ticker: string; kind: IncomeKind; ex_date: string | null; pay_date: string; amount: string; transaction_id: string | null }[]
  >`
    select id, ticker, kind, ex_date, pay_date, amount, transaction_id
    from fin_family.equity_income where family_id = ${familyId}
    order by pay_date asc
  `;
  return rows.map((r) => ({
    id: r.id,
    ticker: r.ticker,
    kind: r.kind,
    exDate: r.ex_date,
    payDate: r.pay_date,
    amount: Number(r.amount),
    inCash: r.transaction_id !== null,
  }));
}

/** Registra um provento recebido e, se pedido, lança a receita na conta. */
export async function addIncome(data: {
  familyId: string;
  userId: string;
  memberId: string;
  ticker: string;
  kind: IncomeKind;
  exDate: string | null;
  payDate: string;
  amount: number;
  toCash: boolean;
}) {
  await transaction(async (tx) => {
    const [income] = await tx<{ id: string }[]>`
      insert into fin_family.equity_income (family_id, ticker, kind, ex_date, pay_date, amount, created_by)
      values (${data.familyId}, ${data.ticker}, ${data.kind}, ${data.exDate}, ${data.payDate}, ${data.amount}, ${data.userId})
      on conflict do nothing
      returning id
    `;
    if (!income) throw new Error("Esse rendimento já foi registrado.");
    if (!data.toCash) return;
    const categories = await tx<{ id: string; name: string }[]>`
      select id, name from fin_family.categories
      where family_id = ${data.familyId} and kind = 'income' and is_archived = false
    `;
    const category = categories.find((c) => /^(rendimento|dividendo|provento)/.test(normalizeText(c.name)));
    const [entry] = await tx<{ id: string }[]>`
      insert into fin_family.transactions
        (family_id, category_id, member_id, type, source, description, amount, date, wallet, created_by)
      values (${data.familyId}, ${category?.id ?? null}, ${data.memberId}, 'income', 'manual',
              ${`${INCOME_KIND_LABELS[data.kind]} ${data.ticker}`}, ${data.amount}, ${data.payDate}, 'cash', ${data.userId})
      returning id
    `;
    await tx`update fin_family.equity_income set transaction_id = ${entry.id} where id = ${income.id}`;
  });
}

/** Grava os proventos importados da B3 (só o histórico, sem mexer no caixa). */
export async function addIncomes(
  familyId: string,
  userId: string,
  items: Array<Pick<IncomeRecord, "ticker" | "kind" | "payDate" | "amount">>,
) {
  if (items.length === 0) return;
  const rows = items.map((i) => ({
    family_id: familyId,
    ticker: i.ticker,
    kind: i.kind,
    pay_date: i.payDate,
    amount: i.amount,
    note: "Importado da B3",
    created_by: userId,
  }));
  await transaction(async (tx) => {
    for (let i = 0; i < rows.length; i += 500) {
      await tx`insert into fin_family.equity_income ${tx(rows.slice(i, i + 500))}`;
    }
  });
}

/** Apaga o registro e a receita que ele criou na conta. */
export async function removeIncome(familyId: string, id: string) {
  await transaction(async (tx) => {
    const [row] = await tx<{ transaction_id: string | null }[]>`
      delete from fin_family.equity_income where id = ${id} and family_id = ${familyId}
      returning transaction_id
    `;
    if (row?.transaction_id) {
      await tx`delete from fin_family.transactions where id = ${row.transaction_id} and family_id = ${familyId}`;
    }
  });
}
