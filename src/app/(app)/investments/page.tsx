import { requireCurrentMember } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getInvestmentsOverview } from "@/lib/data/investments";
import { getEquitiesOverview } from "@/lib/data/equities";
import { PageHeader } from "@/components/page-header";
import { withTimeout } from "@/lib/timeout";
import { InvestmentsTabs } from "./investments-tabs";

// buscar cotações e indicadores externos pode levar alguns segundos
export const maxDuration = 30;

export default async function InvestmentsPage() {
  const { member } = await requireCurrentMember();
  // se algo travar, mostra a tela de erro em segundos (e não depois de 300 s)
  const [fixed, equities] = await withTimeout(
    Promise.all([
      getInvestmentsOverview(member.family_id),
      getEquitiesOverview(member.family_id),
    ]),
    25_000,
    "tela de investimentos",
  );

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
