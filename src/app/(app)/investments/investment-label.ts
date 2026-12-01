import { formatPercent } from "@/lib/format";
import { type InvestmentView } from "@/lib/data/investments";

const KIND_LABELS: Record<string, string> = {
  rdb: "RDB",
  cdb: "CDB",
  lci: "LCI",
  lca: "LCA",
  tesouro_pre: "Tesouro Prefixado",
  tesouro_ipca: "Tesouro IPCA+",
};

/** Texto da taxa contratada: "100% do CDI", "12,5% a.a." ou "IPCA + 6,2% a.a.". */
export function rateLabel(item: Pick<InvestmentView, "indexer" | "rate">) {
  const pct = formatPercent(item.rate, item.rate % 1 === 0 ? 0 : 2);
  if (item.indexer === "prefixed") return `${pct} a.a.`;
  if (item.indexer === "ipca_plus") return `IPCA + ${pct} a.a.`;
  return `${pct} do CDI`;
}

export function investmentLabel(item: InvestmentView) {
  const base = KIND_LABELS[item.kind] ?? item.kind.toUpperCase();
  // o nome do Tesouro já diz o indexador; nos bancários, "CDB prefixado 12,5% a.a."
  const kindText =
    item.indexer === "prefixed" && item.kind !== "tesouro_pre"
      ? `${base} prefixado`
      : item.indexer === "ipca_plus" && item.kind !== "tesouro_ipca"
        ? `${base} híbrido`
        : base;
  const rate = item.indexer === "ipca_plus" && item.kind === "tesouro_ipca" ? rateLabel(item).replace("IPCA + ", "") : rateLabel(item);
  return `${kindText} ${rate}`;
}
