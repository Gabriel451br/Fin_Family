import { requireCurrentMember } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getCashPosition } from "@/lib/data/cash";
import { PageHeader } from "@/components/page-header";
import { withTimeout } from "@/lib/timeout";
import { CashClient } from "./cash-client";

export default async function CashPage() {
  const { member } = await requireCurrentMember();
  const position = await withTimeout(getCashPosition(member.family_id), 25_000, "caixa");

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        title="Caixa e conciliação"
        description="Confira se o saldo do app bate com o saldo real e ajuste a diferença."
      />
      <CashClient
        position={position}
        currency={member.family.currency}
        canManage={hasPermission(member, "manage_accounts")}
      />
    </div>
  );
}
