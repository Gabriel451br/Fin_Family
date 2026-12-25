/**
 * Lê o extrato de Negociação da Área do Investidor da B3 (planilha Excel, CSV ou linhas coladas).
 * As colunas são achadas pelo nome no cabeçalho, em qualquer ordem, porque a B3 pode mudar o
 * formato. O que não for compra ou venda de ação, FII, ETF ou BDR à vista é listado como ignorado.
 * Também lê os rendimentos dos extratos de Movimentação e de Proventos.
 */

import { suggestAssetClass, type AssetClass, type Trade } from "@/lib/equities";
import type { IncomeKind, IncomeRecord } from "@/lib/income";
import { parseMoney } from "@/lib/format";

export type ImportedTrade = Omit<Trade, "id">;

export interface ImportResult {
  trades: ImportedTrade[];
  skipped: Array<{ line: number; reason: string }>;
}

export const MAX_IMPORT_ROWS = 3000;

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const COLUMNS = {
  date: /^data/,
  side: /movimentacao|compra|c\/v|operacao/,
  ticker: /codigo|ticker|ativo/,
  quantity: /quantidade|qtd/,
  price: /^preco/,
} as const;
type Column = keyof typeof COLUMNS;

/** Texto colado ou CSV → linhas e colunas (tab, ponto e vírgula ou vírgula; aceita aspas). */
export function splitTable(text: string): string[][] {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const separator = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  return text.split(/\r?\n/).map((line) => {
    const cells: string[] = [];
    let cell = "";
    let quoted = false;
    for (const ch of line) {
      if (ch === '"') quoted = !quoted;
      else if (ch === separator && !quoted) {
        cells.push(cell);
        cell = "";
      } else cell += ch;
    }
    cells.push(cell);
    return cells.map((c) => c.trim());
  });
}

/** dd/mm/aaaa, aaaa-mm-dd ou número de série do Excel → AAAA-MM-DD; null se inválida. */
export function readSheetDate(value: string): string | null {
  let iso: string | null = null;
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(value);
  if (br) iso = `${br[3]}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}`;
  else if (/^\d{4}-\d{2}-\d{2}/.test(value)) iso = value.slice(0, 10);
  else if (/^\d{5}(\.\d+)?$/.test(value)) {
    iso = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(value)) * 86_400_000)
      .toISOString()
      .slice(0, 10);
  }
  if (!iso) return null;
  const parsed = new Date(`${iso}T00:00:00Z`);
  // recusa datas que não existem (31/02)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : null;
}

/**
 * Lê as linhas da tabela. `classes` corrige o tipo sugerido de um código (final 11 pode ser FII
 * ou ETF). Lança erro se não achar o cabeçalho.
 */
export function parseB3Trades(
  rows: string[][],
  today: string,
  classes: Record<string, AssetClass> = {},
): ImportResult {
  let header = -1;
  let index = {} as Record<Column, number>;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const names = rows[i].map(plain);
    const found = Object.fromEntries(
      (Object.keys(COLUMNS) as Column[]).map((c) => [c, names.findIndex((n) => COLUMNS[c].test(n))]),
    ) as Record<Column, number>;
    if (Object.values(found).every((v) => v >= 0)) {
      header = i;
      index = found;
      break;
    }
  }
  if (header < 0) {
    throw new Error(
      "Não achei as colunas de data, compra/venda, código, quantidade e preço. Use o extrato de Negociação da B3, com o cabeçalho.",
    );
  }

  const trades: ImportedTrade[] = [];
  const skipped: ImportResult["skipped"] = [];
  const body = rows.slice(header + 1);
  if (body.length > MAX_IMPORT_ROWS) throw new Error(`São linhas demais: envie até ${MAX_IMPORT_ROWS} por vez.`);
  body.forEach((row, i) => {
    if (row.every((c) => !c)) return;
    const skip = (reason: string) => skipped.push({ line: header + i + 2, reason });
    const cell = (c: Column) => row[index[c]] ?? "";

    const date = readSheetDate(cell("date"));
    if (!date) return skip("data não reconhecida");
    if (date > today) return skip("data futura");
    const sideText = plain(cell("side"));
    const side = /^c/.test(sideText) ? "buy" : /^v/.test(sideText) ? "sell" : null;
    if (!side) return skip("não é compra nem venda");
    // no mercado fracionário o código termina em F (PETR4F): é o mesmo ativo
    const ticker = cell("ticker").toUpperCase().replace(/\s/g, "").replace(/(\d)F$/, "$1");
    if (!/^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(ticker)) return skip(`${ticker || "sem código"}: não é ativo à vista`);
    const quantity = parseMoney(cell("quantity"));
    const price = parseMoney(cell("price"));
    if (!Number.isInteger(quantity) || quantity <= 0) return skip(`${ticker}: quantidade inválida`);
    if (!Number.isFinite(price) || price <= 0) return skip(`${ticker}: preço inválido`);
    trades.push({
      ticker,
      assetClass: classes[ticker] ?? suggestAssetClass(ticker),
      date,
      side,
      quantity,
      price,
      fees: 0,
      note: "Importado da B3",
    });
  });
  return { trades, skipped };
}

const tradeKey = (t: Pick<Trade, "ticker" | "date" | "side" | "quantity" | "price">) =>
  [t.ticker, t.date, t.side, t.quantity, t.price.toFixed(4)].join("|");

/** Tira o que já está no app, para poder importar o mesmo extrato mais de uma vez. */
export function withoutDuplicates(incoming: ImportedTrade[], existing: Trade[]) {
  const have = new Map<string, number>();
  for (const t of existing) have.set(tradeKey(t), (have.get(tradeKey(t)) ?? 0) + 1);
  const fresh = incoming.filter((t) => {
    const left = have.get(tradeKey(t)) ?? 0;
    if (left > 0) have.set(tradeKey(t), left - 1);
    return left === 0;
  });
  return { fresh, duplicates: incoming.length - fresh.length };
}

export type ImportedIncome = Pick<IncomeRecord, "ticker" | "kind" | "payDate" | "amount">;

const INCOME_COLUMNS = {
  date: /^(data|pagamento)/,
  kind: /^(movimentacao|tipo de evento|evento)/,
  product: /^(produto|codigo|ativo)/,
  amount: /^valor (da operacao|liquido)/,
} as const;

const INCOME_KINDS: Array<[RegExp, IncomeKind]> = [
  [/^rendimento$/, "rendimento"],
  [/^dividendos?$/, "dividendo"],
  [/^juros sobre capital proprio$/, "jcp"],
];

/**
 * Rendimentos do extrato de Movimentação ou de Proventos da B3; null se a tabela não é nenhum
 * deles. "Transferido" e outros eventos de custódia não são dinheiro recebido e ficam de fora.
 */
export function parseB3Income(rows: string[][], today: string): ImportedIncome[] | null {
  type Column = keyof typeof INCOME_COLUMNS;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const names = rows[i].map(plain);
    const index = Object.fromEntries(
      (Object.keys(INCOME_COLUMNS) as Column[]).map((c) => [c, names.findIndex((n) => INCOME_COLUMNS[c].test(n))]),
    ) as Record<Column, number>;
    if (Object.values(index).some((v) => v < 0)) continue;
    const way = names.findIndex((n) => /^entrada/.test(n));
    const body = rows.slice(i + 1);
    if (body.length > MAX_IMPORT_ROWS) throw new Error(`São linhas demais: envie até ${MAX_IMPORT_ROWS} por vez.`);
    return body.flatMap((row) => {
      const kind = INCOME_KINDS.find(([re]) => re.test(plain(row[index.kind] ?? "")))?.[1];
      const payDate = readSheetDate(row[index.date] ?? "");
      const ticker = (row[index.product] ?? "").split(" - ")[0].trim().toUpperCase();
      const amount = parseMoney(row[index.amount] ?? "");
      if (!kind || !payDate || payDate > today || !/^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(ticker)) return [];
      if (!(amount > 0) || (way >= 0 && /^debito/.test(plain(row[way] ?? "")))) return [];
      return [{ ticker, kind, payDate, amount: Math.round(amount * 100) / 100 }];
    });
  }
  return null;
}

/** Tira os rendimentos que já estão no app (mesmo código e valor, pagos em até 5 dias). */
export function withoutKnownIncome(incoming: ImportedIncome[], existing: IncomeRecord[]) {
  const left = [...existing];
  return incoming.filter((i) => {
    const at = left.findIndex(
      (e) =>
        e.ticker === i.ticker && Math.abs(e.amount - i.amount) < 0.011 &&
        Math.abs(Date.parse(e.payDate) - Date.parse(i.payDate)) <= 5 * 86_400_000,
    );
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}
