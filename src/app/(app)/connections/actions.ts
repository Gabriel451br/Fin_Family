"use server";

import { requireCurrentMember } from "@/lib/auth";
import { requirePermission } from "@/lib/permissions";
import { actionError, type ActionResult } from "@/lib/action-result";
import { refreshApp } from "@/lib/revalidate";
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
