import type { TransactionSql } from "postgres";
import { sql, transaction } from "@/lib/db/client";
import { addMonthsISO, currentMonthStartISO, daysBetween, monthStartOf, todayISO } from "@/lib/format";
import { readInstallment, withFileIds, type BankFileRow } from "@/lib/bank-file";
import { lastInstallmentMonth, type FlowType, type PayMethod } from "@/lib/finance";
import {
  buildBankInbox,
  detectHint,
  merchantKey,
  type BankHint,
  type BankInbox,
  type BankRow,
} from "@/lib/bank-import";
import type { BankTransactionInput } from "@/lib/pluggy";
import { listCategories } from "@/lib/data/categories";
import { listFixedItems } from "@/lib/data/fixed";
import { listPayments } from "@/lib/data/payments";

const MAX_DAYS = 90;

const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export interface Cutoffs {
  cash: string | null;
  credit: string | null;
}

/** Última conferência da conta e da fatura: o ajuste feito nela já inclui tudo até aquele dia. */
export async function getCutoffs(familyId: string): Promise<Cutoffs> {
  const rows = await sql<{ wallet: PayMethod; last: string }[]>`
    select wallet, max(adjust_date) as last
    from fin_family.cash_adjustments
    where family_id = ${familyId} and kind in ('opening', 'reconciliation')
    group by wallet
  `;
  const last = (w: PayMethod) => rows.find((r) => r.wallet === w)?.last ?? null;
  return { cash: last("cash"), credit: last("credit") };
}

/** Primeiro dia a importar: depois da última conferência ou, sem ela, o mês em que conectou. */
export function importStart(cutoff: string | null, connectedOn: string, today: string) {
  const start = cutoff ? addDays(cutoff, 1) : monthStartOf(connectedOn);
  const oldest = addDays(today, -MAX_DAYS);
  return start > oldest ? start : oldest;
}

/** Guarda o que veio do banco, sem mexer no que a pessoa já resolveu. */
export async function storeBankTransactions(
  tx: TransactionSql,
  familyId: string,
  connectionId: string,
  fetched: Array<{ source: "account" | "card"; from: string; rows: BankTransactionInput[] }>,
  /** arquivo é só um pedaço do extrato: o que falta nele não foi apagado pelo banco */
  partial = false,
) {
  const all = fetched.flatMap((f) => f.rows);
  const ids = new Set(all.map((r) => r.externalId));
  const stored = await tx<
    { id: string; external_id: string; source: string; direction: string; tx_date: string; description: string; amount: string; state: string; bank_pending: boolean }[]
  >`
    select id, external_id, source, direction, tx_date, description, amount, state, bank_pending
    from fin_family.bank_transactions where connection_id = ${connectionId}
  `;
  const known = new Set(stored.map((s) => s.external_id));
  const fresh = all.filter((r) => !known.has(r.externalId));

  const gone: string[] = [];
  for (const s of partial ? [] : stored) {
    const from = fetched.find((f) => f.source === s.source)?.from;
    if (ids.has(s.external_id) || !from || s.tx_date < from) continue;
    // a compra pendente pode voltar com outro código quando a fatura fecha: continua a mesma
    const twin = s.bank_pending
      ? fresh.findIndex(
          (r) =>
            r.source === s.source && r.direction === s.direction &&
            Math.abs(r.amount - Number(s.amount)) < 0.011 &&
            Math.abs(daysBetween(r.date, s.tx_date)) <= 4 &&
            merchantKey(r.description) === merchantKey(s.description),
        )
      : -1;
    if (twin >= 0) {
      const [r] = fresh.splice(twin, 1);
      await tx`
        update fin_family.bank_transactions
        set external_id = ${r.externalId}, bank_pending = ${r.pending} where id = ${s.id}
      `;
    } else if (s.state === "new") {
      gone.push(s.id);
    }
  }
  // o banco cancelou e ninguém tinha revisado ainda
  if (gone.length > 0) {
    await tx`delete from fin_family.bank_transactions where id = any(${gone}::uuid[]) and state = 'new'`;
  }

  // o mesmo código pode vir repetido entre páginas
  const rows = [...new Map(all.map((r) => [r.externalId, r])).values()].map((r) => ({
    family_id: familyId,
    connection_id: connectionId,
    external_id: r.externalId,
    source: r.source,
    direction: r.direction,
    tx_date: r.date,
    description: r.description,
    bank_category: r.bankCategory,
    amount: r.amount,
    bank_pending: r.pending,
    hint: r.hint,
    installment_number: r.installment?.number ?? null,
    installment_total: r.installment?.total ?? null,
  }));
  for (let i = 0; i < rows.length; i += 500) {
    await tx`
      insert into fin_family.bank_transactions ${tx(rows.slice(i, i + 500))}
      on conflict (connection_id, external_id) do update
        set tx_date = excluded.tx_date, description = excluded.description,
            bank_category = excluded.bank_category, amount = excluded.amount,
            bank_pending = excluded.bank_pending, hint = excluded.hint,
            installment_number = excluded.installment_number,
            installment_total = excluded.installment_total
        where fin_family.bank_transactions.state = 'new'
    `;
  }
}

/** Guarda para revisão o que veio de um arquivo. Devolve quantos entraram e quantos são antigos. */
export async function importBankFile(data: {
  familyId: string;
  userId: string;
  institution: string;
  source: "account" | "card";
  rows: BankFileRow[];
}) {
  const { familyId, userId, institution, source } = data;
  const today = todayISO();
  const cutoff = (await getCutoffs(familyId))[source === "card" ? "credit" : "cash"];
  // sem conferência, vale tudo o que cabe no limite de dias
  const from = importStart(cutoff, addDays(today, -MAX_DAYS), today);
  const recent = withFileIds(data.rows, source).filter((r) => r.date >= from && r.date <= today);
  const rows = recent.map((r): BankTransactionInput => ({
    externalId: r.externalId,
    source,
    direction: r.direction,
    date: r.date,
    description: r.description,
    bankCategory: null,
    amount: r.amount,
    pending: false,
    hint: detectHint({ ...r, source, bankCategory: null, operationType: null, samePerson: false }),
    installment: source === "card" && r.direction === "out" ? readInstallment(r.description) : null,
  }));
  const added = await transaction(async (tx) => {
    // uma origem por banco e por pessoa, para o lançamento sair em nome de quem enviou
    await tx`select pg_advisory_xact_lock(hashtext(${familyId + userId}))`;
    const [found] = await tx<{ id: string }[]>`
      select id from fin_family.bank_connections
      where family_id = ${familyId} and manual and created_by = ${userId}
        and lower(institution) = lower(${institution})
    `;
    const [connection] = found
      ? [found]
      : await tx<{ id: string }[]>`
          insert into fin_family.bank_connections (family_id, item_id, institution, manual, created_by)
          values (${familyId}, gen_random_uuid(), ${institution}, true, ${userId}) returning id
        `;
    const count = async () =>
      (
        await tx<{ n: number }[]>`
          select count(*)::int as n from fin_family.bank_transactions where connection_id = ${connection.id}
        `
      )[0].n;
    const before = await count();
    await storeBankTransactions(tx, familyId, connection.id, [{ source, from, rows }], true);
    await tx`update fin_family.bank_connections set synced_at = now() where id = ${connection.id}`;
    return (await count()) - before;
  });
  return { added, repeated: rows.length - added, old: data.rows.length - rows.length, from };
}

/** Linhas de arquivo que ainda não viraram lançamento nem foram dispensadas. */
export async function countFileRows(familyId: string) {
  const [row] = await sql<{ n: number }[]>`
    select count(*)::int as n
    from fin_family.bank_transactions b
    join fin_family.bank_connections c on c.id = b.connection_id
    where b.family_id = ${familyId} and c.manual and b.state = 'new'
  `;
  return row.n;
}

/** Descarta o que veio de arquivo e ainda não foi revisado (arquivo errado, por exemplo). */
export async function discardFileRows(familyId: string) {
  await sql`
    delete from fin_family.bank_transactions b
    using fin_family.bank_connections c
    where c.id = b.connection_id and c.manual and b.family_id = ${familyId} and b.state = 'new'
  `;
}

const EMPTY: BankInbox = { pending: [], matched: [], covered: 0 };

/** O que veio do banco e espera revisão, já comparado com o que está no app. */
export async function getBankInbox(familyId: string): Promise<BankInbox> {
  const raw = await sql<
    {
      id: string; source: BankRow["source"]; direction: BankRow["direction"]; tx_date: string;
      description: string; bank_category: string | null; amount: string; hint: BankHint | null;
      installment_number: number | null; installment_total: number | null;
      state: BankRow["state"]; no_match: boolean; connection_id: string; institution: string;
    }[]
  >`
    select b.id, b.source, b.direction, b.tx_date, b.description, b.bank_category, b.amount, b.hint,
           b.installment_number, b.installment_total, b.state, b.no_match, b.connection_id,
           lower(c.institution) as institution
    from fin_family.bank_transactions b
    join fin_family.bank_connections c on c.id = b.connection_id
    where b.family_id = ${familyId} and b.tx_date > current_date - 130
    order by b.tx_date asc
  `;
  if (!raw.some((r) => r.state === "new")) return EMPTY;
  const since = addDays(raw[0].tx_date, -10);
  const firstMonth = addMonthsISO(monthStartOf(raw[0].tx_date), -1);

  const [entries, fixed, payments, cardPayments, adjustments, categories, learned, cutoff] = await Promise.all([
    sql<
      {
        id: string; type: FlowType; wallet: PayMethod; date: string; amount: string; description: string;
        connection_id: string | null; institution: string | null;
      }[]
    >`
      select t.id, t.type::text as type, t.wallet, t.date, t.amount, t.description,
             b.connection_id, lower(c.institution) as institution
      from fin_family.transactions t
      left join fin_family.bank_transactions b on b.transaction_id = t.id
      left join fin_family.bank_connections c on c.id = b.connection_id
      where t.family_id = ${familyId} and t.type in ('income', 'expense')
        and t.status = 'confirmed' and t.date >= ${since}::date
    `,
    listFixedItems(familyId),
    listPayments(familyId, firstMonth, addMonthsISO(currentMonthStartISO(), 1)),
    sql<{ id: string; date: string; amount: string }[]>`
      select id, pay_date as date, amount from fin_family.card_payments
      where family_id = ${familyId} and pay_date >= ${since}::date
    `,
    sql<{ id: string; wallet: string; date: string; amount: string; note: string | null }[]>`
      select id, wallet, adjust_date as date, amount, note from fin_family.cash_adjustments
      where family_id = ${familyId} and kind = 'manual' and adjust_date >= ${since}::date
    `,
    listCategories(familyId),
    sql<{ text: string; categoryId: string; type: FlowType }[]>`
      select coalesce(b.description, t.description) as text, t.category_id as "categoryId",
             t.type::text as type
      from fin_family.transactions t
      left join fin_family.bank_transactions b on b.transaction_id = t.id
      where t.family_id = ${familyId} and t.category_id is not null
        and t.type in ('income', 'expense') and t.date > current_date - 365
      order by t.updated_at desc
      limit 800
    `,
    getCutoffs(familyId),
  ]);

  return buildBankInbox({
    rows: raw.map((r) => ({
      id: r.id,
      origin: { connection: r.connection_id, institution: r.institution },
      source: r.source,
      direction: r.direction,
      date: r.tx_date,
      description: r.description,
      bankCategory: r.bank_category,
      amount: Number(r.amount),
      hint: r.hint,
      installment:
        r.installment_number !== null && r.installment_total !== null
          ? { number: r.installment_number, total: r.installment_total }
          : null,
      state: r.state,
      noMatch: r.no_match,
    })),
    entries: entries.map((e) => ({
      ...e,
      amount: Number(e.amount),
      origin: e.connection_id ? { connection: e.connection_id, institution: e.institution ?? "" } : null,
    })),
    fixed,
    payments,
    cardPayments: cardPayments.map((p) => ({ ...p, amount: Number(p.amount) })),
    adjustments: adjustments.map((a) => ({ ...a, amount: Number(a.amount) })),
    categories: categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
    learned: [...learned],
    cutoff,
  });
}

/** Decisão da pessoa para uma linha do banco. */
export type Choice =
  | { id: string; kind: "entry" | "installment"; categoryId: string | null }
  | { id: string; kind: "bill"; ruleId: string; month: string }
  | { id: string; kind: "card_payment" | "transfer" | "refund" | "ignore" };

/** Grava as decisões de uma vez (tudo ou nada). Linha já resolvida por outra pessoa é pulada. */
export async function applyChoices(data: {
  familyId: string;
  userId: string;
  memberId: string;
  choices: Choice[];
}): Promise<number> {
  const { familyId, userId } = data;
  const byId = new Map(data.choices.map((c) => [c.id, c]));
  return transaction(async (tx) => {
    const rows = await tx<
      {
        id: string; source: "account" | "card"; direction: "in" | "out"; tx_date: string;
        description: string; amount: string; installment_number: number | null;
        installment_total: number | null; member_id: string | null;
      }[]
    >`
      select b.id, b.source, b.direction, b.tx_date, b.description, b.amount,
             b.installment_number, b.installment_total,
             (select m.id from fin_family.family_members m
              where m.family_id = b.family_id and m.user_id = c.created_by and m.status = 'active') as member_id
      from fin_family.bank_transactions b
      join fin_family.bank_connections c on c.id = b.connection_id
      where b.family_id = ${familyId} and b.id = any(${[...byId.keys()]}::uuid[]) and b.state = 'new'
      order by b.tx_date asc
      for update of b
    `;
    const cats = await tx<{ id: string; kind: string }[]>`
      select id, kind::text as kind from fin_family.categories
      where family_id = ${familyId} and is_archived = false
    `;

    for (const r of rows) {
      const choice = byId.get(r.id)!;
      const amount = Number(r.amount);
      const type: FlowType = r.direction === "in" ? "income" : "expense";
      const invalid = () => new Error(`Escolha inválida para "${r.description}".`);
      const category = "categoryId" in choice ? choice.categoryId : null;
      if (category && !cats.some((c) => c.id === category && c.kind === type)) throw invalid();
      let transactionId: string | null = null;

      if (choice.kind === "entry") {
        // estorno no cartão não é receita na conta
        if (r.source === "card" && type === "income") throw invalid();
        const [created] = await tx<{ id: string }[]>`
          insert into fin_family.transactions
            (family_id, category_id, member_id, type, source, description, amount, date, wallet, created_by)
          values (${familyId}, ${category}, ${r.member_id ?? data.memberId}, ${type}, 'open_finance',
                  ${r.description}, ${amount}, ${r.tx_date}, ${r.source === "card" ? "credit" : "cash"}, ${userId})
          returning id
        `;
        transactionId = created.id;
      } else if (choice.kind === "installment") {
        if (r.installment_number === null || r.installment_total === null || type !== "expense") throw invalid();
        const startMonth = monthStartOf(r.tx_date);
        const onCard = r.source === "card";
        const name = r.description.replace(/\s*[-(]?\s*(parcela\s*)?\b\d{1,2}\s?\/\s?\d{1,3}\b\)?/gi, "").trim();
        await tx`
          insert into fin_family.recurring_rules
            (family_id, category_id, description, amount, type, frequency, interval_count, day_of_month,
             start_date, end_date, wallet, auto_debit, on_card, installment_total, installment_first, created_by)
          values (${familyId}, ${category}, ${(name || r.description).slice(0, 80)}, ${amount}, 'expense',
                  'monthly', 1, ${Number(r.tx_date.slice(8, 10))}, ${startMonth},
                  ${lastInstallmentMonth(startMonth, r.installment_number, r.installment_total)},
                  'cash', true, ${onCard}, ${r.installment_total}, ${r.installment_number}, ${userId})
        `;
      } else if (choice.kind === "bill") {
        const [rule] = await tx<{ id: string }[]>`
          select id from fin_family.recurring_rules
          where id = ${choice.ruleId} and family_id = ${familyId} and type = 'expense'
        `;
        if (!rule || type !== "expense") throw invalid();
        await tx`
          insert into fin_family.fixed_payments (family_id, rule_id, period_month, paid_date, amount, paid_by)
          values (${familyId}, ${rule.id}, ${choice.month}, ${r.tx_date}, ${amount}, ${userId})
          on conflict (rule_id, period_month) do nothing
        `;
      } else if (choice.kind === "card_payment") {
        if ((r.source === "account") !== (type === "expense")) throw invalid();
        await tx`
          insert into fin_family.card_payments (family_id, pay_date, amount, note, created_by)
          values (${familyId}, ${r.tx_date}, ${amount}, 'Importado do banco', ${userId})
        `;
      } else if (choice.kind === "transfer" || choice.kind === "refund") {
        const refund = choice.kind === "refund";
        if (refund !== (r.source === "card" && type === "income")) throw invalid();
        if (!refund && r.source === "card") throw invalid();
        // transferência muda o saldo sem ser gasto; estorno diminui a fatura e o gasto do mês
        await tx`
          insert into fin_family.cash_adjustments
            (family_id, wallet, kind, adjust_date, amount, note, in_dashboard, created_by)
          values (${familyId}, ${refund ? "credit" : "cash"}, 'manual', ${r.tx_date},
                  ${refund || type === "expense" ? -amount : amount}, ${r.description}, ${refund}, ${userId})
        `;
      }

      await tx`
        update fin_family.bank_transactions
        set state = ${choice.kind === "ignore" ? "ignored" : "imported"}, transaction_id = ${transactionId},
            resolved_by = ${userId}, resolved_at = now()
        where id = ${r.id}
      `;
    }
    return rows.length;
  });
}

/** "Não é o mesmo": a linha volta para revisão. */
export async function rejectMatch(familyId: string, id: string) {
  await sql`
    update fin_family.bank_transactions set no_match = true
    where id = ${id} and family_id = ${familyId} and state = 'new'
  `;
}
