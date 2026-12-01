import { requireCurrentMember } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getInvestmentsOverview } from "@/lib/data/investments";
import { getEquitiesOverview } from "@/lib/data/equities";
import { PageHeader } from "@/components/page-header";
import { InvestmentsTabs } from "./investments-tabs";

// buscar cotações e indicadores externos pode levar alguns segundos
export const maxDuration = 30;

export default async function InvestmentsPage() {
  const { member } = await requireCurrentMember();
  const [fixed, equities] = await Promise.all([
    getInvestmentsOverview(member.family_id),
    getEquitiesOverview(member.family_id),
  ]);

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        title="Investimentos"
        description="Reserva e aplicações: quanto rendeu, quanto vale hoje e como está."
      />
      <InvestmentsTabs
        fixed={fixed}
        equities={equities}
        currency={member.family.currency}
        canManage={hasPermission(member, "manage_accounts")}
      />
    </div>
  );
}
