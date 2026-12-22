import Link from "next/link";
import { after } from "next/server";
import { Suspense } from "react";
import { ChevronRight, Landmark } from "lucide-react";
import { getBankInbox } from "@/lib/data/bank-import";
import { syncStaleConnections } from "@/lib/data/connections";
import { withTimeout } from "@/lib/timeout";

interface Props {
  familyId: string;
  userId: string;
  /** explicação curta embaixo do título */
  hint?: string;
}

/** Aviso de lançamentos do banco para revisar. Carrega à parte: nunca atrasa nem derruba a tela. */
export function BankInboxNotice(props: Props) {
  return (
    <Suspense fallback={null}>
      <Notice {...props} />
    </Suspense>
  );
}

async function Notice({ familyId, userId, hint }: Props) {
  // aproveita a visita para buscar o que há de novo no banco, sem fazer a pessoa esperar
  after(() => syncStaleConnections(familyId, userId).catch((err) => console.error("Falha ao buscar o banco:", err)));
  const count = await withTimeout(getBankInbox(familyId), 10_000, "aviso do extrato")
    .then((inbox) => inbox.pending.length)
    .catch((err) => {
      console.error("Falha ao ler o extrato:", err);
      return 0;
    });
  if (count === 0) return null;
  return (
    <Link
      href="/connections/review"
      className="mb-6 flex items-center gap-3 rounded-xl bg-blue-50 px-4 py-3 text-[#1c5cab] hover:bg-blue-100"
    >
      <Landmark className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 text-sm font-medium">
        {count === 1 ? "1 lançamento do banco" : `${count} lançamentos do banco`} para revisar
        {hint && <span className="block text-xs font-normal">{hint}</span>}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
    </Link>
  );
}
