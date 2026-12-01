import { formatPercent } from "@/lib/format";
import { type InvestmentView } from "@/lib/data/investments";

const KIND_LABELS: Record<string, string> = {
  rdb: "RDB",
  cdb: "CDB",
  lci: "LCI",
  lca: "LCA",
};

export function investmentLabel(item: InvestmentView) {
  return `${KIND_LABELS[item.kind] ?? item.kind.toUpperCase()} ${formatPercent(item.ratePct, item.ratePct % 1 === 0 ? 0 : 1)} do CDI`;
}
