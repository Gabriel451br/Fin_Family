"use server";

import { refreshApp } from "@/lib/revalidate";
import { requireCurrentMember } from "@/lib/auth";
import { requirePermission } from "@/lib/permissions";
import { actionError, type ActionResult } from "@/lib/action-result";
import { currentMonthStartISO, parseMoney } from "@/lib/format";
import { MONTH_RE, readDate } from "@/lib/validation";
import {
  createFixedItem,
  removeFixedItem,
  updateFixedItem,
  type InstallmentPlan,
} from "@/lib/data/fixed";
import { markPaid, undoPaid } from "@/lib/data/payments";
import type { FixedFrequency, FlowType, Wallet } from "@/lib/finance";

const MAX_INSTALLMENTS = 480;

function readTotal(formData: FormData) {
  const total = Number(formData.get("installment_total"));
  if (!Number.isInteger(total) || total < 2 || total > MAX_INSTALLMENTS) {
    throw new Error("O total de parcelas deve ser um número a partir de 2.");
  }
  return total;
}

function readPlan(formData: FormData): InstallmentPlan {
  const startMonth = String(formData.get("start_month") ?? "");
  if (!MONTH_RE.test(startMonth)) throw new Error("Escolha o mês da próxima parcela.");
  // parcelas de meses passados já saíram do saldo: começamos sempre deste mês em diante
  if (startMonth < currentMonthStartISO()) {
    throw new Error("Comece pela próxima parcela (deste mês em diante).");
  }
  const total = readTotal(formData);
  const first = Number(formData.get("installment_first"));
  if (!Number.isInteger(first) || first < 1 || first > total) {
    throw new Error("A próxima parcela deve estar entre 1 e o total de parcelas.");
  }
  return { startMonth, first, total };
}

export async function saveFixedAction(
  id: string | null,
  formData: FormData,
): Promise<ActionResult> {
  const { user, member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_budgets_goals");

    const type = String(formData.get("type")) as FlowType;
    if (type !== "income" && type !== "expense") throw new Error("Tipo inválido.");

    const description = String(formData.get("description") ?? "").trim();
    if (!description) throw new Error("Informe o nome.");

    const amount = parseMoney(String(formData.get("amount") ?? ""));
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("Informe um valor maior que zero.");

    // dinheiro/vale só faz sentido para receitas; débito automático só para despesas
    const wallet: Wallet =
      type === "income" && formData.get("wallet") === "benefit" ? "benefit" : "cash";
    // despesa: "manual" (eu pago), "debit" (débito automático na conta) ou "card" (cartão de crédito)
    const payMode = type === "expense" ? String(formData.get("pay_mode") ?? "manual") : "manual";
    if (!["manual", "debit", "card"].includes(payMode)) throw new Error("Forma de pagamento inválida.");
    const autoDebit = payMode !== "manual";
    const onCard = payMode === "card";

    const frequency = String(formData.get("frequency") ?? "monthly") as FixedFrequency;
    if (frequency !== "monthly" && frequency !== "yearly") throw new Error("Frequência inválida.");

    const monthOfYear = Number(formData.get("month_of_year") ?? 1);
    if (frequency === "yearly" && (!Number.isInteger(monthOfYear) || monthOfYear < 1 || monthOfYear > 12)) {
      throw new Error("Escolha o mês do vencimento.");
    }

    const dayOfMonth = Number(formData.get("day_of_month"));
    if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
      throw new Error("O dia deve ser entre 1 e 31.");
    }

    const isInstallment = type === "expense" && formData.get("installment") === "1";
    const input = { description, amount, dayOfMonth, monthOfYear, wallet, autoDebit, onCard };
    if (id) {
      await updateFixedItem(member.family_id, id, {
        ...input,
        installmentTotal: isInstallment ? readTotal(formData) : null,
      });
    } else {
      await createFixedItem({
        ...input,
        familyId: member.family_id,
        type,
        frequency: isInstallment ? "monthly" : frequency,
        installments: isInstallment ? readPlan(formData) : null,
        createdBy: user.id,
      });
    }
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}

export async function removeFixedAction(id: string): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_budgets_goals");
    await removeFixedItem(member.family_id, id);
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}

/** Marca a conta do mês como paga (ou corrige a data/valor de um pagamento). */
export async function markPaidAction(
  ruleId: string,
  month: string,
  formData: FormData,
): Promise<ActionResult> {
  const { user, member } = await requireCurrentMember();
  try {
    requirePermission(member, "add_transactions");
    if (!MONTH_RE.test(month)) throw new Error("Mês inválido.");

    const paidDate = readDate(formData.get("paid_date"), "a data do pagamento");

    const amount = parseMoney(String(formData.get("amount") ?? ""));
    if (!Number.isFinite(amount) || amount < 0) throw new Error("Informe o valor pago.");

    await markPaid({
      familyId: member.family_id,
      ruleId,
      month,
      paidDate,
      amount,
      paidBy: user.id,
    });
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}

export async function undoPaidAction(
  ruleId: string,
  month: string,
): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    requirePermission(member, "add_transactions");
    if (!MONTH_RE.test(month)) throw new Error("Mês inválido.");
    await undoPaid(member.family_id, ruleId, month);
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}
