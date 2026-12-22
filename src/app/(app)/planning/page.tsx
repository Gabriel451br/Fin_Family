import { requireCurrentMember } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getCashflowProfile } from "@/lib/data/cashflow";
import { getEquitiesOverview } from "@/lib/data/equities";
import { toHoldings } from "@/lib/data/holdings";
import { getInvestmentsOverview } from "@/lib/data/investments";
import { getFocus, getInvestorProfile, listGoals } from "@/lib/data/planning";
import { currentMonthStartISO, todayISO } from "@/lib/format";
import { withTimeout } from "@/lib/timeout";
import { PageHeader } from "@/components/page-header";
import { PlanningClient, type PlanningTab } from "./planning-client";

export const maxDuration = 30;

const TABS: PlanningTab[] = ["goals", "profile", "allocation", "calculator"];

export default async function PlanningPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { member } = await requireCurrentMember();
  const { tab } = await searchParams;
  const familyId = member.family_id;

  const [goals, profile, cashflow, focus, fixed, equities] = await withTimeout(
    Promise.all([
      listGoals(familyId),
      getInvestorProfile(member.id),
      getCashflowProfile(familyId),
      getFocus(),
      // sem a carteira a tela ainda abre: metas e perfil não dependem dela
      getInvestmentsOverview(familyId).catch(() => null),
      getEquitiesOverview(familyId).catch(() => null),
    ]),
    25_000,
    "planejamento",
  );

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        title="Planejamento"
        description="Suas metas, quanto guardar por mês e como dividir os investimentos."
      />
      <PlanningClient
        key={tab ?? "goals"}
        initialTab={TABS.find((t) => t === tab) ?? "goals"}
        monthStart={currentMonthStartISO()}
        today={todayISO()}
        goals={goals}
        profile={profile}
        cashflow={cashflow}
        scenario={{
          selicNow: fixed?.indicators.selic ?? null,
          ipca12m: fixed?.indicators.ipca12m ?? null,
          ...focus,
        }}
        reserve={fixed?.reserve ?? null}
        holdings={toHoldings(fixed, equities)}
        currency={member.family.currency}
        canEdit={hasPermission(member, "manage_budgets_goals")}
      />
    </div>
  );
}
