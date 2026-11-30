"use server";

import { revalidatePath } from "next/cache";
import { requireCurrentMember } from "@/lib/auth";
import { requirePermission } from "@/lib/permissions";
import { actionError, type ActionResult } from "@/lib/action-result";
import { parseMoney } from "@/lib/format";
import {
  addManualAdjustment,
  reconcileWallet,
  removeAdjustment,
  setAdjustmentInDashboard,
} from "@/lib/data/cash";
import type { Wallet } from "@/lib/finance";

function refresh() {
  revalidatePath("/cash");
  revalidatePath("/dashboard");
}

function readWallet(value: FormDataEntryValue | null): Wallet {
  if (value !== "cash" && value !== "benefit") throw new Error("Carteira inválida.");
  return value;
}

function readNote(value: FormDataEntryValue | null) {
  const note = String(value ?? "").trim().slice(0, 120);
  return note || null;
}

/** Confere o saldo real com o do app e registra a diferença (ou o saldo inicial). */
export async function reconcileAction(formData: FormData): Promise<ActionResult> {
  const { user, member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");
    const wallet = readWallet(formData.get("wallet"));
    const informed = parseMoney(String(formData.get("informed") ?? ""));
    if (!Number.isFinite(informed)) throw new Error("Informe o saldo real.");
    await reconcileWallet({
      familyId: member.family_id,
      wallet,
      informed,
      note: readNote(formData.get("note")),
      inDashboard: formData.get("in_dashboard") === "on",
      createdBy: user.id,
    });
  } catch (err) {
    return actionError(err);
  }
  refresh();
  return { ok: true };
}

/** Ajuste avulso: soma ou subtrai um valor do saldo, com uma anotação. */
export async function manualAdjustAction(formData: FormData): Promise<ActionResult> {
  const { user, member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");
    const wallet = readWallet(formData.get("wallet"));
    const value = parseMoney(String(formData.get("amount") ?? ""));
    if (!Number.isFinite(value) || value === 0) throw new Error("Informe um valor diferente de zero.");

    const direction = formData.get("direction");
    if (direction !== "in" && direction !== "out") throw new Error("Escolha entrada ou saída.");
    const amount = direction === "out" ? -Math.abs(value) : Math.abs(value);

    const note = readNote(formData.get("note"));
    if (!note) throw new Error("Explique o motivo do ajuste.");

    await addManualAdjustment({
      familyId: member.family_id,
      wallet,
      amount,
      note,
      inDashboard: formData.get("in_dashboard") === "on",
      createdBy: user.id,
    });
  } catch (err) {
    return actionError(err);
  }
  refresh();
  return { ok: true };
}

export async function removeAdjustmentAction(id: string): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");
    await removeAdjustment(member.family_id, id);
  } catch (err) {
    return actionError(err);
  }
  refresh();
  return { ok: true };
}

/** Botão "Levar para o Painel": a diferença passa a contar no saldo do mês (ou deixa de contar). */
export async function setAdjustmentInDashboardAction(
  id: string,
  value: boolean,
): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");
    await setAdjustmentInDashboard(member.family_id, id, value);
  } catch (err) {
    return actionError(err);
  }
  refresh();
  return { ok: true };
}
