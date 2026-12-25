import { requireCurrentMember } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getCashPosition } from "@/lib/data/cash";
import { countFileRows, getBankInbox } from "@/lib/data/bank-import";
import { listConnections, listInvestmentNames } from "@/lib/data/connections";
import { pluggyConfigured } from "@/lib/pluggy";
import { withTimeout } from "@/lib/timeout";
import { PageHeader } from "@/components/page-header";
import { ConnectionsClient } from "./connections-client";

export const maxDuration = 60;

export default async function ConnectionsPage() {
  const { member } = await requireCurrentMember();
  const connections = await withTimeout(listConnections(member.family_id), 15_000, "conexões");
  const connected = connections.length > 0;
  // a comparação de saldos só existe quando há conexão automática
  const [inbox, fileRows, cash, investments] = await withTimeout(
    Promise.all([
      getBankInbox(member.family_id),
      countFileRows(member.family_id),
      connected ? getCashPosition(member.family_id) : null,
      connected ? listInvestmentNames(member.family_id) : [],
    ]),
    20_000,
    "extrato e banco",
  );

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        title="Extrato e banco"
        description="Traga o extrato e a fatura por arquivo ou, se quiser, pela conexão automática."
      />
      <ConnectionsClient
        configured={pluggyConfigured()}
        connections={connections}
        app={cash ? { bank: cash.cash.balance, card: cash.card.debt } : null}
        investments={investments.map((i) => ({ id: i.id, name: i.name }))}
        toReview={inbox.pending.length}
        fileRows={fileRows}
        canReview={hasPermission(member, "add_transactions")}
        currency={member.family.currency}
        canManage={hasPermission(member, "manage_accounts")}
      />
    </div>
  );
}
