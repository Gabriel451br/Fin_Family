import { requireCurrentMember } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getInvestmentsOverview } from "@/lib/data/investments";
import { PageHeader } from "@/components/page-header";
import { InvestmentsClient } from "./investments-client";

export default async function InvestmentsPage() {
  const { member } = await requireCurrentMember();
  const overview = await getInvestmentsOverview(member.family_id);

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        title="Investimentos"
        description="Reserva e aplicações: quanto rendeu, quanto vale hoje e como está contra o CDI."
      />
      <InvestmentsClient
        overview={overview}
        currency={member.family.currency}
        canManage={hasPermission(member, "manage_accounts")}
      />
    </div>
  );
}
