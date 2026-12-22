import { requireCurrentMember } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getBankInbox } from "@/lib/data/bank-import";
import { listCategories } from "@/lib/data/categories";
import { withTimeout } from "@/lib/timeout";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { ReviewClient } from "./review-client";

export default async function ReviewPage() {
  const { member } = await requireCurrentMember();
  const header = (
    <PageHeader
      title="Revisar extrato"
      description="O que veio do banco, já classificado. Confira e confirme."
    />
  );
  if (!hasPermission(member, "add_transactions")) {
    return (
      <div className="mx-auto max-w-xl space-y-6">
        {header}
        <Card className="text-sm text-slate-500">Seu acesso é só de visualização.</Card>
      </div>
    );
  }
  const [inbox, categories] = await withTimeout(
    Promise.all([getBankInbox(member.family_id), listCategories(member.family_id)]),
    20_000,
    "revisar extrato",
  );
  return (
    <div className="mx-auto max-w-xl space-y-6">
      {header}
      <ReviewClient
        inbox={inbox}
        categories={categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind }))}
        currency={member.family.currency}
      />
    </div>
  );
}
