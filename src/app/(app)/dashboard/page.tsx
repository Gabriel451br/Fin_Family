import { requireCurrentMember } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getDashboardData } from "@/lib/data/dashboard";
import { parseMonthParam } from "@/lib/format";
import { PageHeader } from "@/components/page-header";
import { BankInboxNotice } from "@/components/bank-inbox-notice";
import { withTimeout } from "@/lib/timeout";
import { DashboardView } from "@/components/dashboard/dashboard-view";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const { user, member } = await requireCurrentMember();
  const { m } = await searchParams;
  // se algo travar, mostra a tela de erro em segundos (e não depois de 300 s)
  const data = await withTimeout(
    getDashboardData(member.family_id, parseMonthParam(m), member.family.currency),
    25_000,
    "painel",
  );

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title={`Olá, ${member.display_name.split(" ")[0]}`}
        description={`Painel da família ${member.family.name}`}
      />
      {hasPermission(member, "add_transactions") && (
        <BankInboxNotice familyId={member.family_id} userId={user.id} />
      )}
      <DashboardView
        data={data}
        currency={member.family.currency}
        canEditBudget={hasPermission(member, "manage_budgets_goals")}
      />
    </div>
  );
}
