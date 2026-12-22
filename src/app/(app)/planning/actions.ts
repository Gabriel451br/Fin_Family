"use server";

import { requireCurrentMember } from "@/lib/auth";
import { requirePermission } from "@/lib/permissions";
import { actionError, type ActionResult } from "@/lib/action-result";
import { currentMonthStartISO, parseMoney } from "@/lib/format";
import { MONTH_RE } from "@/lib/validation";
import { refreshApp } from "@/lib/revalidate";
import {
  GOAL_KIND_LABELS,
  PROFILE_QUESTIONS,
  scoreProfile,
  type GoalKind,
  type ProfileAnswers,
} from "@/lib/planning";
import { removeGoal, saveGoal, saveInvestorProfile } from "@/lib/data/planning";

function readAmount(formData: FormData, key: string, message: string, min: number) {
  const raw = String(formData.get(key) ?? "").trim();
  if (!raw && min === 0) return 0;
  const value = parseMoney(raw);
  if (!Number.isFinite(value) || value < min) throw new Error(message);
  return value;
}

export async function saveGoalAction(id: string | null, formData: FormData): Promise<ActionResult> {
  const { user, member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_budgets_goals");
    const name = String(formData.get("name") ?? "").trim().slice(0, 60);
    if (!name) throw new Error("Dê um nome para a meta.");
    const kind = String(formData.get("kind")) as GoalKind;
    if (!(kind in GOAL_KIND_LABELS)) throw new Error("Escolha o tipo da meta.");
    const targetDate = String(formData.get("target_date") ?? "");
    if (!MONTH_RE.test(targetDate)) throw new Error("Escolha o mês da meta.");
    if (!id && targetDate <= currentMonthStartISO()) throw new Error("A data precisa ser futura.");
    await saveGoal(member.family_id, id, user.id, {
      name,
      kind,
      targetDate,
      target: readAmount(formData, "target", "Informe o valor da meta.", 0.01),
      saved: readAmount(formData, "saved", "Valor já guardado inválido.", 0),
      monthly: readAmount(formData, "monthly", "Aporte por mês inválido.", 0),
    });
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}

export async function removeGoalAction(id: string): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_budgets_goals");
    await removeGoal(member.family_id, id);
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}

/** Salva o teste de perfil da própria pessoa (cada membro tem o seu). */
export async function saveProfileAction(input: ProfileAnswers): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    const answers: ProfileAnswers = {};
    for (const q of PROFILE_QUESTIONS) answers[q.id] = Number(input?.[q.id]);
    const result = scoreProfile(answers);
    if (!result) throw new Error("Responda todas as perguntas.");
    await saveInvestorProfile({
      familyId: member.family_id,
      memberId: member.id,
      answers,
      score: result.score,
      profile: result.profile,
    });
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}
