"use server";

import { requireCurrentMember } from "@/lib/auth";
import { requirePermission } from "@/lib/permissions";
import { actionError, type ActionResult } from "@/lib/action-result";
import { refreshApp } from "@/lib/revalidate";
import { MAX_FILE_ROWS, cleanDescription, type BankFileRow } from "@/lib/bank-file";
import { discardFileRows, importBankFile } from "@/lib/data/bank-import";
import { DATE_RE } from "@/lib/validation";
import { formatDate } from "@/lib/format";
import { pluggyConfigured } from "@/lib/pluggy";
import {
  applyToInvestment,
  removeConnection,
  resyncConnection,
  syncConnection,
} from "@/lib/data/connections";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Roda a ação com a permissão de contas e devolve o erro em português para a tela. */
async function run(fn: (familyId: string, userId: string) => Promise<void>): Promise<ActionResult> {
  const { user, member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");
    await fn(member.family_id, user.id);
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}

export async function addConnectionAction(formData: FormData): Promise<ActionResult> {
  return run(async (familyId, userId) => {
    if (!pluggyConfigured()) throw new Error("Falta configurar as credenciais da Pluggy na Vercel.");
    const itemId = String(formData.get("item_id") ?? "").trim().toLowerCase();
    if (!UUID.test(itemId)) throw new Error("O Item ID tem o formato 00000000-0000-0000-0000-000000000000.");
    await syncConnection(familyId, userId, itemId);
  });
}

export async function resyncConnectionAction(id: string): Promise<ActionResult> {
  return run((familyId, userId) => resyncConnection(familyId, userId, id));
}

export async function removeConnectionAction(id: string): Promise<ActionResult> {
  return run((familyId) => removeConnection(familyId, id));
}

export async function applyBalanceAction(positionId: string, investmentId: string): Promise<ActionResult> {
  return run(async (familyId, userId) => {
    if (!UUID.test(positionId)) throw new Error("Saldo não encontrado. Atualize a conexão.");
    if (!UUID.test(investmentId)) throw new Error("Escolha a aplicação do app.");
    await applyToInvestment({ familyId, userId, positionId, investmentId });
  });
}

/** O navegador manda qualquer coisa: só passa linha com data, valor e sentido válidos. */
function readFileRow(raw: unknown): BankFileRow {
  const r = (raw ?? {}) as Record<string, unknown>;
  const amount = Math.round(Number(r.amount) * 100) / 100;
  if (
    typeof r.date !== "string" || !DATE_RE.test(r.date) ||
    !(amount > 0 && amount < 1e11) || (r.direction !== "in" && r.direction !== "out")
  ) {
    throw new Error("O arquivo tem uma linha inválida. Escolha o arquivo de novo.");
  }
  return { date: r.date, amount, direction: r.direction, description: cleanDescription(String(r.description ?? "")) };
}

/** Manda o extrato ou a fatura de um arquivo para a revisão. Nada vira lançamento aqui. */
export async function importFileAction(data: {
  source: "account" | "card";
  institution: string;
  rows: BankFileRow[];
}): Promise<ActionResult & { message?: string }> {
  const { user, member } = await requireCurrentMember();
  let message: string;
  try {
    requirePermission(member, "add_transactions");
    if (data?.source !== "account" && data?.source !== "card") throw new Error("Escolha conta ou cartão.");
    if (!Array.isArray(data.rows) || data.rows.length === 0 || data.rows.length > MAX_FILE_ROWS) {
      throw new Error("Escolha o arquivo de novo.");
    }
    const institution = String(data.institution ?? "").replace(/\s+/g, " ").trim().slice(0, 40) || "Nubank";
    const r = await importBankFile({
      familyId: member.family_id,
      userId: user.id,
      institution,
      source: data.source,
      rows: data.rows.map(readFileRow),
    });
    message = [
      r.added === 0
        ? "Nenhum lançamento novo neste arquivo."
        : `${r.added} ${r.added === 1 ? "lançamento foi" : "lançamentos foram"} para a revisão.`,
      r.repeated > 0 ? `${r.repeated} já ${r.repeated === 1 ? "tinha vindo" : "tinham vindo"} antes.` : "",
      r.old > 0
        ? `${r.old} ${r.old === 1 ? "ficou" : "ficaram"} de fora: o app só importa a partir de ${formatDate(r.from)}, porque a última conferência do Caixa já conta com o que é anterior (limite de 90 dias).`
        : "",
    ]
      .filter(Boolean)
      .join(" ");
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true, message };
}

export async function discardFileRowsAction(): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    requirePermission(member, "add_transactions");
    await discardFileRows(member.family_id);
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}
