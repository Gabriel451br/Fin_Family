import { requireCurrentMember } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getCashPosition } from "@/lib/data/cash";
import { getBankInbox } from "@/lib/data/bank-import";
import { listConnections, listInvestmentNames } from "@/lib/data/connections";
import { pluggyConfigured } from "@/lib/pluggy";
import { withTimeout } from "@/lib/timeout";
import { PageHeader } from "@/components/page-header";
import { ConnectionsClient } from "./connections-client";

export const maxDuration = 60;

export default async function ConnectionsPage() {
  const { member } = await requireCurrentMember();
  const connections = await withTimeout(listConnections(member.family_id), 15_000, "conexões");
  // só busca o que serve para comparar quando já existe conexão
  const [cash, investments, inbox] =
    connections.length > 0
      ? await withTimeout(
          Promise.all([
            getCashPosition(member.family_id),
            listInvestmentNames(member.family_id),
            getBankInbox(member.family_id),
          ]),
          20_000,
          "conexões: comparação",
        )
      : [null, [], null];

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        title="Conexão com o banco"
        description="Extrato, fatura e saldos do Nubank e de outros bancos pelo Open Finance."
      />
      <ConnectionsClient
        configured={pluggyConfigured()}
        connections={connections}
        app={cash ? { bank: cash.cash.balance, card: cash.card.debt } : null}
        investments={investments.map((i) => ({ id: i.id, name: i.name }))}
        toReview={inbox?.pending.length ?? 0}
        canReview={hasPermission(member, "add_transactions")}
        currency={member.family.currency}
        canManage={hasPermission(member, "manage_accounts")}
      />
    </div>
  );
}
