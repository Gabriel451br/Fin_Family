import type { EquitiesOverview } from "@/lib/data/equities";
import type { InvestmentsOverview } from "@/lib/data/investments";
import type { AssetClass } from "@/lib/equities";
import type { AssetBucket, HoldingSummary } from "@/lib/planning";

const EQUITY_BUCKET: Record<AssetClass, AssetBucket> = {
  acao: "acoes",
  etf: "acoes",
  outro: "acoes",
  fii: "fii",
  bdr: "exterior",
};

/** Junta renda fixa e variável em uma lista só, cada item na sua classe macro. */
export function toHoldings(
  fixed: InvestmentsOverview | null,
  equities: EquitiesOverview | null,
): HoldingSummary[] {
  const fixedItems: HoldingSummary[] = (fixed?.items ?? []).map((i) => ({
    name: i.name,
    bucket: i.indexer === "prefixed" ? "pre" : i.indexer === "ipca_plus" ? "inflacao" : "pos",
    value: i.valuation.net,
    institution: i.institution,
    isEmergency: i.isEmergency,
    locked: i.liquidity === "maturity",
    maturityDate: i.maturityDate,
    // isento de IR rende como um tributado maior (alíquota mínima de 15%)
    cdiEquivalent: i.indexer === "cdi_pct" ? (i.taxExempt ? i.rate / 0.85 : i.rate) : null,
    fgc: ["rdb", "cdb", "lci", "lca"].includes(i.kind),
  }));
  const equityItems: HoldingSummary[] = (equities?.positions ?? []).map((p) => ({
    name: p.ticker,
    bucket: EQUITY_BUCKET[p.assetClass],
    value: p.valueForTotals,
    institution: null,
    isEmergency: false,
    locked: false,
    maturityDate: null,
    cdiEquivalent: null,
    fgc: false,
  }));
  return [...fixedItems, ...equityItems];
}
