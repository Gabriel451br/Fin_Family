import Link from "next/link";
import { X } from "lucide-react";
import { requireCurrentMember } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { listMonthTransactions } from "@/lib/data/transactions";
import { listCategories } from "@/lib/data/categories";
import { listMembers } from "@/lib/data/members";
import { monthParam, parseMonthParam, formatCurrency } from "@/lib/format";
import { PageHeader } from "@/components/page-header";
import { BankInboxNotice } from "@/components/bank-inbox-notice";
import { MonthNav } from "@/components/month-nav";
import { Card } from "@/components/ui/card";
import { EntryForm } from "./entry-form";
import { TransactionList } from "./transaction-list";

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string; c?: string }>;
}) {
  const { user, member } = await requireCurrentMember();
  const { m, c: categoryFilter } = await searchParams;
  const month = parseMonthParam(m);

  const [transactions, allCategories, members] = await Promise.all([
    listMonthTransactions(member.family_id, month),
    listCategories(member.family_id),
    listMembers(member.family_id),
  ]);

  const categories = allCategories
    .filter((c) => c.kind === "expense" || c.kind === "income")
    .map((c) => ({ id: c.id, name: c.name, color: c.color, kind: c.kind }));
  const memberOptions = members
    .filter((x) => x.status === "active")
    .map((x) => ({ id: x.id, display_name: x.display_name }));
  const canAdd = hasPermission(member, "add_transactions");
  const canManageCategories = hasPermission(member, "manage_categories");

  // vindo do Painel: mostra só os gastos de uma categoria
  const filterName =
    categoryFilter === "none"
      ? "Sem categoria"
      : allCategories.find((x) => x.id === categoryFilter)?.name;
  const visible = filterName
    ? transactions.filter((t) =>
        categoryFilter === "none"
          ? t.category_id === null && t.type === "expense"
          : t.category_id === categoryFilter,
      )
    : transactions;

  const income = visible
    .filter((t) => t.type === "income")
    .reduce((sum, t) => sum + Number(t.amount), 0);
  const expense = visible
    .filter((t) => t.type === "expense")
    .reduce((sum, t) => sum + Number(t.amount), 0);

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        title="Lançar"
        description="Receitas e despesas do dia a dia (as contas fixas ficam em “Contas”)."
      />

      {canAdd && !filterName && <BankInboxNotice familyId={member.family_id} userId={user.id} />}

      {filterName ? (
        <Link
          href={`/transactions?m=${monthParam(month)}`}
          className="flex items-center justify-between gap-3 rounded-xl bg-blue-50 px-4 py-3 text-sm text-[#1c5cab]"
        >
          <span className="min-w-0 truncate">
            Mostrando só <strong>{filterName}</strong>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs font-medium">
            <X className="h-3.5 w-3.5" aria-hidden /> Ver tudo
          </span>
        </Link>
      ) : canAdd ? (
        <Card>
          <EntryForm
            categories={categories}
            members={memberOptions}
            currentMemberId={member.id}
            canManageCategories={canManageCategories}
          />
        </Card>
      ) : (
        <Card className="text-sm text-slate-500">
          Seu acesso é só de visualização — você não pode fazer lançamentos.
        </Card>
      )}

      <div className="space-y-3">
        <MonthNav
          month={month}
          basePath="/transactions"
          query={filterName ? `&c=${categoryFilter}` : ""}
        />
        <p className="text-center text-xs text-slate-500">
          Variáveis do mês: receitas{" "}
          <span className="font-medium text-slate-700">
            {formatCurrency(income, member.family.currency)}
          </span>{" "}
          · despesas{" "}
          <span className="font-medium text-slate-700">
            {formatCurrency(expense, member.family.currency)}
          </span>
        </p>
        <TransactionList
          transactions={visible.map((t) => ({
            id: t.id,
            type: t.type as "income" | "expense",
            amount: t.amount,
            date: t.date,
            description: t.description,
            category_id: t.category_id,
            member_id: t.member_id,
            wallet: t.wallet,
            category_name: t.category_name,
            category_color: t.category_color,
            member_name: t.member_name,
          }))}
          categories={categories}
          members={memberOptions}
          currency={member.family.currency}
          currentMemberId={member.id}
          canEditAll={hasPermission(member, "edit_all_transactions")}
          canEditOwn={hasPermission(member, "edit_own_transactions")}
          canManageCategories={canManageCategories}
        />
      </div>
    </div>
  );
}
