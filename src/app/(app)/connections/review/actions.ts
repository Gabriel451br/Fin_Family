"use server";

import { requireCurrentMember } from "@/lib/auth";
import { requirePermission } from "@/lib/permissions";
import { actionError, type ActionResult } from "@/lib/action-result";
import { refreshApp } from "@/lib/revalidate";
import { applyChoices, rejectMatch, type Choice } from "@/lib/data/bank-import";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const SIMPLE = ["card_payment", "transfer", "refund", "ignore"] as const;

/** O navegador manda qualquer coisa: só passa o que tem o formato esperado. */
function readChoice(raw: unknown): Choice {
  const c = (raw ?? {}) as Record<string, unknown>;
  if (isId(c.id)) {
    const id = c.id;
    if ((c.kind === "entry" || c.kind === "installment") && (c.categoryId === null || isId(c.categoryId))) {
      return { id, kind: c.kind, categoryId: c.categoryId };
    }
    if (c.kind === "bill" && isId(c.ruleId) && /^\d{4}-\d{2}-01$/.test(String(c.month))) {
      return { id, kind: "bill", ruleId: c.ruleId, month: String(c.month) };
    }
    const simple = SIMPLE.find((k) => k === c.kind);
    if (simple) return { id, kind: simple };
  }
  throw new Error("Não entendi uma das escolhas. Atualize a página e tente de novo.");
}

export async function confirmBankAction(
  choices: Choice[],
): Promise<ActionResult & { saved?: number }> {
  const { user, member } = await requireCurrentMember();
  let saved = 0;
  try {
    requirePermission(member, "add_transactions");
    if (!Array.isArray(choices) || choices.length === 0) throw new Error("Escolha ao menos um lançamento.");
    if (choices.length > 500) throw new Error("Confirme até 500 lançamentos por vez.");
    saved = await applyChoices({
      familyId: member.family_id,
      userId: user.id,
      memberId: member.id,
      choices: choices.map(readChoice),
    });
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true, saved };
}

export async function rejectMatchAction(id: string): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    requirePermission(member, "add_transactions");
    if (!isId(id)) throw new Error("Lançamento não encontrado.");
    await rejectMatch(member.family_id, id);
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}
