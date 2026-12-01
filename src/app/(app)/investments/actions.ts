"use server";

import { revalidatePath } from "next/cache";
import { requireCurrentMember } from "@/lib/auth";
import { requirePermission } from "@/lib/permissions";
import { actionError, type ActionResult } from "@/lib/action-result";
import { parseMoney } from "@/lib/format";
import {
  addMovement,
  createInvestment,
  removeCheckpoint,
  removeInvestment,
  removeMovement,
  saveCheckpoint,
  updateInvestment,
  type InvestmentInput,
} from "@/lib/data/investments";

// Fase 1: renda fixa pós-fixada (RDB, CDB, LCI, LCA) a % do CDI
const KINDS = ["rdb", "cdb", "lci", "lca"] as const;
type Kind = (typeof KINDS)[number];

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function refresh() {
  revalidatePath("/investments");
}

function readDate(value: FormDataEntryValue | null, label: string) {
  const date = String(value ?? "");
  if (!DATE_RE.test(date)) throw new Error(`Informe ${label}.`);
  return date;
}

function readInput(formData: FormData): InvestmentInput {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("Informe o nome da aplicação.");

  const kind = String(formData.get("kind")) as Kind;
  if (!KINDS.includes(kind)) throw new Error("Tipo inválido.");

  const ratePct = parseMoney(String(formData.get("rate") ?? ""));
  if (!Number.isFinite(ratePct) || ratePct <= 0 || ratePct > 400) {
    throw new Error("Informe o percentual do CDI (ex: 100).");
  }

  const liquidity = formData.get("liquidity") === "maturity" ? "maturity" : "daily";
  const maturityRaw = String(formData.get("maturity_date") ?? "");
  const maturityDate = maturityRaw ? readDate(maturityRaw, "o vencimento") : null;

  return {
    name: name.slice(0, 60),
    institution: String(formData.get("institution") ?? "").trim().slice(0, 40) || null,
    kind,
    ratePct,
    liquidity,
    startDate: readDate(formData.get("start_date"), "a data inicial"),
    maturityDate,
    isEmergency: formData.get("is_emergency") === "on",
    // LCI e LCA são isentas de IR para pessoa física
    taxExempt: kind === "lci" || kind === "lca",
  };
}

export async function saveInvestmentAction(
  id: string | null,
  formData: FormData,
): Promise<ActionResult> {
  const { user, member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");
    const input = readInput(formData);
    if (id) {
      await updateInvestment(member.family_id, id, input);
    } else {
      const initial = parseMoney(String(formData.get("initial_amount") ?? ""));
      if (!Number.isFinite(initial) || initial < 0) throw new Error("Informe o saldo de hoje.");

      // "Há quanto tempo está aplicado": só serve para a estimativa de IR/IOF do saldo inicial
      const ageDays = Number(formData.get("age_days") ?? 0);
      if (![0, 90, 270, 540, 800].includes(ageDays)) throw new Error("Tempo de aplicação inválido.");
      const taxDate =
        ageDays > 0
          ? new Date(Date.parse(`${input.startDate}T00:00:00Z`) - ageDays * 86_400_000)
              .toISOString()
              .slice(0, 10)
          : null;
      await createInvestment(member.family_id, user.id, input, initial, taxDate);
    }
  } catch (err) {
    return actionError(err);
  }
  refresh();
  return { ok: true };
}

export async function removeInvestmentAction(id: string): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");
    await removeInvestment(member.family_id, id);
  } catch (err) {
    return actionError(err);
  }
  refresh();
  return { ok: true };
}

export async function addMovementAction(
  investmentId: string,
  formData: FormData,
): Promise<ActionResult> {
  const { user, member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");
    const kind = formData.get("kind");
    if (kind !== "deposit" && kind !== "withdrawal") throw new Error("Escolha aporte ou resgate.");
    const amount = parseMoney(String(formData.get("amount") ?? ""));
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("Informe um valor maior que zero.");
    await addMovement({
      familyId: member.family_id,
      investmentId,
      date: readDate(formData.get("date"), "a data"),
      kind,
      amount,
      note: String(formData.get("note") ?? "").trim().slice(0, 80) || null,
      createdBy: user.id,
    });
  } catch (err) {
    return actionError(err);
  }
  refresh();
  return { ok: true };
}

export async function removeMovementAction(id: string): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");
    await removeMovement(member.family_id, id);
  } catch (err) {
    return actionError(err);
  }
  refresh();
  return { ok: true };
}

/** Saldo bruto real (como aparece no banco) para recalibrar a estimativa. */
export async function saveCheckpointAction(
  investmentId: string,
  formData: FormData,
): Promise<ActionResult> {
  const { user, member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");
    const grossBalance = parseMoney(String(formData.get("balance") ?? ""));
    if (!Number.isFinite(grossBalance) || grossBalance < 0) throw new Error("Informe o saldo real.");
    await saveCheckpoint({
      familyId: member.family_id,
      investmentId,
      date: readDate(formData.get("date"), "a data"),
      grossBalance,
      createdBy: user.id,
    });
  } catch (err) {
    return actionError(err);
  }
  refresh();
  return { ok: true };
}

export async function removeCheckpointAction(id: string): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");
    await removeCheckpoint(member.family_id, id);
  } catch (err) {
    return actionError(err);
  }
  refresh();
  return { ok: true };
}
