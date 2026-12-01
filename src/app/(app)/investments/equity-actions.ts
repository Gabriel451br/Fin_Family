"use server";

import { requireCurrentMember } from "@/lib/auth";
import { requirePermission } from "@/lib/permissions";
import { actionError, type ActionResult } from "@/lib/action-result";
import { parseMoney } from "@/lib/format";
import { refreshApp } from "@/lib/revalidate";
import { readDate, readNote } from "@/lib/validation";
import { normalizeTicker, validateTrades, type AssetClass } from "@/lib/equities";
import { addTrade, listTrades, removeTrade } from "@/lib/data/equities";
import { IBOV, refreshQuotes } from "@/lib/data/quotes";

const CLASSES: AssetClass[] = ["acao", "fii", "etf", "bdr", "outro"];

/** Registra uma compra ou venda. Confere se o código existe na B3 e se a venda é coerente. */
export async function addTradeAction(formData: FormData): Promise<ActionResult> {
  const { user, member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");

    const ticker = normalizeTicker(String(formData.get("ticker") ?? ""));
    if (!/^[A-Z0-9]{4,12}$/.test(ticker)) {
      throw new Error("Informe o código do ativo (ex: PETR4, HGLG11, IVVB11).");
    }
    const assetClass = String(formData.get("asset_class")) as AssetClass;
    if (!CLASSES.includes(assetClass)) throw new Error("Escolha o tipo do ativo.");
    const side = formData.get("side");
    if (side !== "buy" && side !== "sell") throw new Error("Escolha compra ou venda.");

    const quantity = parseMoney(String(formData.get("quantity") ?? ""));
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new Error("A quantidade deve ser um número inteiro maior que zero.");
    }
    const price = parseMoney(String(formData.get("price") ?? ""));
    if (!Number.isFinite(price) || price <= 0) throw new Error("Informe o preço por unidade.");
    const feesRaw = String(formData.get("fees") ?? "").trim();
    const fees = feesRaw ? parseMoney(feesRaw) : 0;
    if (!Number.isFinite(fees) || fees < 0) throw new Error("Taxas inválidas.");

    const trade = {
      ticker,
      assetClass,
      date: readDate(formData.get("date")),
      side,
      quantity,
      price,
      fees,
      note: readNote(formData.get("note"), 80),
    } as const;

    // venda não pode passar do que se tinha na data
    const existing = await listTrades(member.family_id);
    const problem = validateTrades([...existing, { ...trade, id: "novo" }]);
    if (problem) throw new Error(problem);

    // ativo novo: confirma que o código existe (se a fonte estiver fora do ar, segue sem validar)
    if (!existing.some((t) => t.ticker === ticker)) {
      const status = (await refreshQuotes([ticker]))[ticker];
      if (status === "notfound") {
        throw new Error(`Não encontrei "${ticker}" na B3. Confira o código (ex: PETR4, HGLG11).`);
      }
    }

    await addTrade(member.family_id, user.id, trade);
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}

export async function removeTradeAction(id: string): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    requirePermission(member, "manage_accounts");
    const all = await listTrades(member.family_id);
    const remaining = all.filter((t) => t.id !== id);
    // apagar uma compra não pode deixar vendas posteriores sem saldo
    const problem = validateTrades(remaining);
    if (problem) {
      throw new Error("Essa compra é necessária para vendas feitas depois dela. Apague as vendas primeiro.");
    }
    await removeTrade(member.family_id, id);
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}

/** Força a busca de cotações novas (botão "Atualizar cotações"). */
export async function refreshQuotesAction(): Promise<ActionResult> {
  const { member } = await requireCurrentMember();
  try {
    const trades = await listTrades(member.family_id);
    const symbols = [...new Set(trades.map((t) => t.ticker)), IBOV];
    const status = await refreshQuotes(symbols);
    if (Object.values(status).every((s) => s !== "ok")) {
      throw new Error("Não consegui buscar as cotações agora. Tente de novo em instantes.");
    }
  } catch (err) {
    return actionError(err);
  }
  refreshApp();
  return { ok: true };
}
