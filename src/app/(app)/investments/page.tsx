import { requireCurrentMember } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getInvestmentsOverview } from "@/lib/data/investments";
import { getEquitiesOverview } from "@/lib/data/equities";
import { PageHeader } from "@/components/page-header";
import { withTimeout } from "@/lib/timeout";
import { InvestmentsTabs, type InvestmentsTab } from "./investments-tabs";

// buscar cotações e indicadores externos pode levar alguns segundos
export const maxDuration = 30;

export default async function InvestmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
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
        description="Renda fixa, fundos e ações: quanto vale hoje e quanto já rendeu."
      />
      <InvestmentsTabs
        initialTab={(["fixed", "funds", "stocks"] as const).find((t) => t === tab) ?? ("fixed" satisfies InvestmentsTab)}
        fixed={fixed}
        equities={equities}
        currency={member.family.currency}
        canManage={hasPermission(member, "manage_accounts")}
      />
    </div>
  );
}
