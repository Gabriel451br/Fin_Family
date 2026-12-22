import { requireCurrentMember } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getCashPosition } from "@/lib/data/cash";
import { PageHeader } from "@/components/page-header";
import { BankInboxNotice } from "@/components/bank-inbox-notice";
import { withTimeout } from "@/lib/timeout";
import { CashClient } from "./cash-client";

export default async function CashPage() {
  const { user, member } = await requireCurrentMember();
  const position = await withTimeout(getCashPosition(member.family_id), 25_000, "caixa");

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        title="Caixa e conciliação"
        description="Confira se o saldo do app bate com o saldo real e ajuste a diferença."
      />
      {hasPermission(member, "add_transactions") && (
        <BankInboxNotice
          familyId={member.family_id}
          userId={user.id}
          hint="Revise antes de conferir o saldo, para os gastos não virarem ajuste."
        />
      )}
      <CashClient
        position={position}
        currency={member.family.currency}
        canManage={hasPermission(member, "manage_accounts")}
      />
    </div>
  );
}
