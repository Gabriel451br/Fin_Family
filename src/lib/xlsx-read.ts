/**
 * Lê a primeira planilha de um arquivo .xlsx no navegador, sem biblioteca: um xlsx é um zip com
 * XML dentro. Só o necessário para extratos simples (texto e números). A leitura do zip também
 * serve no servidor.
 */

const MAX_SHEET_BYTES = 40_000_000;

async function inflate(data: Uint8Array, encoding: string): Promise<string> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const decoder = new TextDecoder(encoding);
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_SHEET_BYTES) throw new Error("Planilha grande demais.");
    text += decoder.decode(value, { stream: true });
  }
}

/** Arquivos do zip por nome, lidos do diretório central. */
export function zipEntries(bytes: Uint8Array, encoding = "utf-8") {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("Este arquivo não é uma planilha .xlsx.");
  const entries = new Map<string, () => Promise<string>>();
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, async () => {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      return method === 0 ? new TextDecoder(encoding).decode(data) : inflate(data, encoding);
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

const columnIndex = (ref: string) =>
  [...ref.replace(/\d/g, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export async function readFirstSheet(file: Blob): Promise<string[][]> {
  const entries = zipEntries(new Uint8Array(await file.arrayBuffer()));
  const parse = (xml: string) => new DOMParser().parseFromString(xml, "application/xml");
  // vários <t> na mesma célula são pedaços do mesmo texto
  const textOf = (el: Element) =>
    [...el.getElementsByTagName("t")].map((t) => t.textContent ?? "").join("");

  const sheetName = [...entries.keys()].filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort()[0];
  if (!sheetName) throw new Error("Não achei nenhuma planilha no arquivo.");
  const sharedXml = await entries.get("xl/sharedStrings.xml")?.();
  const shared = sharedXml ? [...parse(sharedXml).getElementsByTagName("si")].map(textOf) : [];
  const sheet = parse(await entries.get(sheetName)!());

  return [...sheet.getElementsByTagName("row")].map((row) => {
    const cells: string[] = [];
    [...row.getElementsByTagName("c")].forEach((c, i) => {
      const ref = c.getAttribute("r");
      const type = c.getAttribute("t");
      const raw = c.getElementsByTagName("v")[0]?.textContent ?? "";
      const value =
        type === "s"
          ? (shared[Number(raw)] ?? "")
          : type === "inlineStr"
            ? textOf(c)
            : // número do Excel usa ponto decimal: troca por vírgula para não virar milhar
              type === null || type === "n"
              ? raw.replace(".", ",")
              : raw;
      cells[ref ? columnIndex(ref) : i] = value.trim();
    });
    return Array.from(cells, (v) => v ?? "");
  });
}
