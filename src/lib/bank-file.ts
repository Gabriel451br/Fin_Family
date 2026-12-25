/**
 * Lê o extrato da conta ou a fatura do cartão exportados pelo banco (OFX, CSV ou Excel) e devolve
 * linhas no mesmo formato que viria do Open Finance. Só cálculo: roda no navegador e no servidor.
 */

import { splitTable, readSheetDate } from "@/lib/b3-import";
import { normalizeText } from "@/lib/bank-import";
import { parseMoney } from "@/lib/format";

export interface BankFileRow {
  date: string;
  description: string;
  /** sempre positivo; o sentido está em `direction` */
  amount: number;
  direction: "in" | "out";
}

export interface BankFile {
  /** o que o arquivo parece ser; a pessoa confirma na tela */
  source: "account" | "card";
  rows: BankFileRow[];
  skipped: number;
}

export const MAX_FILE_ROWS = 2000;

const DOCUMENT = /^[•*\d./\s-]{11,}$/;

/**
 * Tira do texto o CPF ou CNPJ e os dados bancários da outra pessoa ("Transferência enviada pelo
 * Pix - Ana - •••.123.456-•• - NU PAGAMENTOS Agência: 1 Conta: 2" → "... - Ana").
 */
export function cleanDescription(text: string) {
  const parts = text.replace(/\s+/g, " ").trim().split(" - ");
  const cut = parts.findIndex((p, i) => i > 0 && DOCUMENT.test(p.trim()) && /[•*\d]/.test(p));
  return (cut > 0 ? parts.slice(0, cut) : parts).join(" - ").slice(0, 140).trim() || "Sem descrição";
}

/** "Loja - Parcela 2/6", "Loja (2/6)" ou "Loja 2/6" no fim do texto → parcela 2 de 6. */
export function readInstallment(description: string): { number: number; total: number } | null {
  const m =
    /parcela\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,3})/i.exec(description) ??
    /(?:^|[\s(])(\d{1,2})\s?\/\s?(\d{1,2})\)?$/.exec(description.trim());
  if (!m) return null;
  const number = Number(m[1]);
  const total = Number(m[2]);
  return number >= 1 && total >= 2 && total <= 99 && number <= total ? { number, total } : null;
}

/** Bytes → texto: UTF-8 ou, se não for, Windows-1252 (comum em OFX de banco). */
export function decodeBankText(bytes: ArrayBuffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescape = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e]);

function parseOfx(text: string): BankFile {
  const rows: BankFileRow[] = [];
  let skipped = 0;
  for (const block of text.split(/<STMTTRN>/i).slice(1)) {
    // no OFX antigo as tags não fecham: o valor vai até a próxima tag ou o fim da linha
    const tag = (name: string) =>
      unescape(new RegExp(`<${name}>([^<\\r\\n]*)`, "i").exec(block)?.[1] ?? "").trim();
    const day = /^(\d{4})(\d{2})(\d{2})/.exec(tag("DTPOSTED"));
    const date = day ? readSheetDate(`${day[1]}-${day[2]}-${day[3]}`) : null;
    const value = Number(tag("TRNAMT").replace(",", "."));
    if (!date || !Number.isFinite(value) || value === 0) {
      skipped++;
      continue;
    }
    rows.push({
      date,
      description: cleanDescription(tag("MEMO") || tag("NAME")),
      amount: Math.round(Math.abs(value) * 100) / 100,
      direction: value < 0 || /^debit$/i.test(tag("TRNTYPE")) ? "out" : "in",
    });
  }
  return { source: /<CREDITCARDMSGSRS|<CCSTMTRS/i.test(text) ? "card" : "account", rows, skipped };
}

const COLUMNS = {
  date: /^(data|date|dt)\b/,
  description: /^(descri|title|titulo|estabelecimento|lancamento|historico|detalhe|memo)/,
  amount: /^(valor|amount|value|quantia)/,
} as const;

function parseTable(table: string[][], forced?: BankFile["source"]): BankFile {
  type Column = keyof typeof COLUMNS;
  let at = -1;
  let index = {} as Record<Column, number>;
  for (let i = 0; i < Math.min(table.length, 30) && at < 0; i++) {
    const names = table[i].map(normalizeText);
    const found = Object.fromEntries(
      (Object.keys(COLUMNS) as Column[]).map((c) => [c, names.findIndex((n) => COLUMNS[c].test(n))]),
    ) as Record<Column, number>;
    if (Object.values(found).every((v) => v >= 0)) {
      at = i;
      index = found;
    }
  }
  if (at < 0) {
    throw new Error("Não achei as colunas de data, descrição e valor. Use o OFX ou o CSV que o banco exporta.");
  }
  const header = table[at].map(normalizeText);
  const installmentAt = header.findIndex((h) => /^parcela/.test(h));
  const signed: Array<{ date: string; description: string; value: number }> = [];
  let skipped = 0;
  for (const row of table.slice(at + 1)) {
    if (row.every((c) => !c)) continue;
    const date = readSheetDate(row[index.date] ?? "");
    const value = parseMoney(row[index.amount] ?? "");
    if (!date || !Number.isFinite(value) || value === 0) {
      skipped++;
      continue;
    }
    const part = installmentAt >= 0 ? (row[installmentAt] ?? "") : "";
    const text = row[index.description] ?? "";
    signed.push({ date, value, description: cleanDescription(readInstallment(part) ? `${text} ${part}` : text) });
  }
  // no Nubank a fatura vem em inglês (date, title, amount) e o extrato em português
  const source =
    forced ??
    (header.some((h) => /^(title|estabelecimento|parcela)/.test(h)) && !header.includes("identificador")
      ? "card"
      : "account");
  return { source, skipped, rows: toRows(signed, source) };
}

/** No extrato, gasto é negativo. Na fatura, compra costuma ser positiva e o pagamento, negativo. */
function toRows(signed: Array<{ date: string; description: string; value: number }>, source: "account" | "card") {
  const negatives = signed.filter((s) => s.value < 0).length;
  const purchaseIsPositive = source === "card" && negatives <= signed.length / 2;
  return signed.map(({ value, ...rest }): BankFileRow => ({
    ...rest,
    amount: Math.round(Math.abs(value) * 100) / 100,
    direction: value > 0 === purchaseIsPositive ? "out" : "in",
  }));
}

/**
 * Texto do arquivo (OFX ou CSV) ou linhas de uma planilha. Lança erro se não reconhecer.
 * `source` é a escolha da pessoa, quando o palpite do app estava errado.
 */
export function parseBankFile(content: string | string[][], source?: BankFile["source"]): BankFile {
  const file =
    typeof content !== "string"
      ? parseTable(content, source)
      : /<OFX>|<STMTTRN>/i.test(content)
        ? { ...parseOfx(content), ...(source ? { source } : {}) }
        : parseTable(splitTable(content.replace(/^\uFEFF/, "")), source);
  if (file.rows.length === 0) throw new Error("Não achei nenhum lançamento neste arquivo.");
  if (file.rows.length > MAX_FILE_ROWS) {
    throw new Error(`São lançamentos demais: envie até ${MAX_FILE_ROWS} por vez.`);
  }
  return file;
}

/**
 * Identifica cada linha do arquivo por dia, sentido, valor e ordem de repetição, para o mesmo
 * período poder ser enviado de novo (até em outro formato) sem duplicar.
 */
export function withFileIds<T extends BankFileRow>(rows: T[], source: "account" | "card") {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const key = `arquivo:${source}:${r.date}:${r.direction}:${r.amount.toFixed(2)}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return { ...r, externalId: `${key}:${n}` };
  });
}
