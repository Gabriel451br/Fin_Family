"use server";

import { refreshApp } from "@/lib/revalidate";
import { requireCurrentMember } from "@/lib/auth";
import { requirePermission } from "@/lib/permissions";
import { actionError, type ActionResult } from "@/lib/action-result";
import { parseMoney, todayISO } from "@/lib/format";
import { readDate, readNote } from "@/lib/validation";
import type { Indexer } from "@/lib/investments";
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

// Renda fixa por marcação na curva: pós-fixada (% do CDI), prefixada (% a.a.) e híbrida (IPCA + % a.a.)
const KINDS = ["rdb", "cdb", "lci", "lca", "tesouro_pre", "tesouro_ipca"] as const;
type Kind = (typeof KINDS)[number];
const INDEXERS: readonly Indexer[] = ["cdi_pct", "prefixed", "ipca_plus"];

/** Limites razoáveis para pegar erro de digitação (ex: 1200 em vez de 12,00). */
const RATE_RULES: Record<Indexer, { min: number; max: number; message: string }> = {
  cdi_pct: { min: 0.01, max: 400, message: "Informe o percentual do CDI (ex: 100)." },
  prefixed: { min: 0.01, max: 60, message: "Informe a taxa prefixada ao ano (ex: 12,5)." },
  ipca_plus: { min: 0, max: 30, message: "Informe a taxa que soma ao IPCA, ao ano (ex: 6,2)." },
};

function readInput(formData: FormData): InvestmentInput {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("Informe o nome da aplicação.");

  const kind = String(formData.get("kind")) as Kind;
  if (!KINDS.includes(kind)) throw new Error("Tipo inválido.");

  // Tesouro Prefixado e Tesouro IPCA+ já definem o indexador; nos demais o usuário escolhe
  const chosen = String(formData.get("indexer") ?? "cdi_pct") as Indexer;
  if (!INDEXERS.includes(chosen)) throw new Error("Indexador inválido.");
  const indexer: Indexer =
    kind === "tesouro_pre" ? "prefixed" : kind === "tesouro_ipca" ? "ipca_plus" : chosen;

  const rate = parseMoney(String(formData.get("rate") ?? ""));
  const rule = RATE_RULES[indexer];
  if (!Number.isFinite(rate) || rate < rule.min || rate > rule.max) throw new Error(rule.message);

  const liquidity = formData.get("liquidity") === "maturity" ? "maturity" : "daily";
  const maturityRaw = String(formData.get("maturity_date") ?? "");
  const maturityDate = maturityRaw ? readDate(maturityRaw, "o vencimento") : null;
  // prefixado e IPCA+ têm prazo: sem vencimento a marcação na curva não sabe quando parar
  if (indexer !== "cdi_pct" && !maturityDate) {
    throw new Error("Informe o vencimento: ele define até quando a aplicação rende na taxa contratada.");
  }

  return {
    name: name.slice(0, 60),
    institution: String(formData.get("institution") ?? "").trim().slice(0, 40) || null,
    kind,
    indexer,
    rate,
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

      const today = todayISO();
      if (input.startDate > today) throw new Error("A data da aplicação não pode ser futura.");

      // "Há quanto tempo está aplicado": só serve para a estimativa de IR/IOF do saldo inicial
      // e só vale quando a data é hoje (com data passada, a idade vem da própria data)
      const ageDays = Number(formData.get("age_days") ?? 0);
      if (![0, 90, 270, 540, 800].includes(ageDays)) throw new Error("Tempo de aplicação inválido.");
      const taxDate =
        ageDays > 0 && input.startDate === today
          ? new Date(Date.parse(`${input.startDate}T00:00:00Z`) - ageDays * 86_400_000)
              .toISOString()
              .slice(0, 10)
          : null;
      await createInvestment(member.family_id, user.id, input, initial, taxDate);
    }
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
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
  refreshApp();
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
      note: readNote(formData.get("note"), 80),
      createdBy: user.id,
    });
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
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
  refreshApp();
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
  refreshApp();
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
  refreshApp();
  return { ok: true };
}
