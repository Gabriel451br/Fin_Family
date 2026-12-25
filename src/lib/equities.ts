/**
 * Renda variável (ações, FIIs, ETFs, BDRs): posição, preço médio e resultado a partir das
 * operações de compra e venda. Preço médio = custo total (com taxas) ÷ quantidade; a venda
 * baixa o custo pelo preço médio e realiza o lucro ou prejuízo.
 *
 * Arquivo sem dependências para poder ser testado isoladamente.
 */

export type AssetClass = "acao" | "fii" | "etf" | "bdr" | "outro";

export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  acao: "Ação",
  fii: "FII",
  etf: "ETF",
  bdr: "BDR",
  outro: "Outro",
};

/** As duas abas de renda variável. */
export type EquityGroup = "funds" | "stocks";

export const groupOf = (c: AssetClass): EquityGroup => (c === "fii" ? "funds" : "stocks");

export interface Trade {
  id: string;
  ticker: string;
  assetClass: AssetClass;
  date: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  fees: number;
  note: string | null;
}

export interface Position {
  ticker: string;
  assetClass: AssetClass;
  quantity: number;
  /** custo total da posição aberta (com taxas) */
  cost: number;
  /** preço médio da posição aberta */
  avgPrice: number;
  /** lucro/prejuízo já realizado com vendas deste ativo */
  realized: number;
  trades: Trade[];
}

export interface Quote {
  price: number;
  prevClose: number | null;
}

export interface PositionValue extends Position {
  /** valor de mercado (null se ainda não há cotação) */
  marketValue: number | null;
  /** valor usado nos totais: mercado ou, sem cotação, o custo */
  valueForTotals: number;
  unrealized: number | null;
  unrealizedPct: number | null;
  /** variação do dia em R$ (preço − fechamento anterior) × quantidade */
  dayChange: number | null;
  dayChangePct: number | null;
  price: number | null;
}

/** ETFs mais negociados: também terminam em 11, como os FIIs. */
const COMMON_ETFS = new Set(
  "BOVA11 BOVV11 BRAX11 SMAL11 SMAC11 IVVB11 SPXI11 NASD11 GOLD11 HASH11 BITH11 ETHE11 DIVO11 NDIV11 ACWI11 WRLD11 XINA11 EURP11 TECK11 AUVP11 FIXA11 IMAB11 B5P211 LFTS11 IRFM11 PIBB11 ECOO11 FIND11 MATB11 ISUS11".split(" "),
);

/** O nome oficial na bolsa diz que é ETF ("fundo de índice", "classe de índice")? */
export const isEtfName = (name: string | null) => name !== null && /(fundo|classe) de [ií]ndice|\betf\b/i.test(name);

/** Sugere a classe pelo código: final 34/35/39 costuma ser BDR, 11 é FII ou ETF, o resto ação. */
export function suggestAssetClass(ticker: string): AssetClass {
  const t = ticker.toUpperCase();
  if (/(34|35|39)$/.test(t)) return "bdr";
  if (COMMON_ETFS.has(t)) return "etf";
  if (/11$/.test(t)) return "fii";
  return "acao";
}

/** Padroniza o código digitado: maiúsculas, sem espaços e sem o sufixo ".SA". */
export function normalizeTicker(input: string): string {
  return input.trim().toUpperCase().replace(/\.SA$/, "").replace(/\s+/g, "");
}

const byDate = (a: Trade, b: Trade) =>
  a.date.localeCompare(b.date) || (a.side === b.side ? 0 : a.side === "buy" ? -1 : 1);

/**
 * Mensagem de erro se alguma venda passa do que se tinha na data (posição negativa);
 * null se as operações são coerentes.
 */
export function validateTrades(trades: Trade[]): string | null {
  const held = new Map<string, number>();
  for (const t of [...trades].sort(byDate)) {
    const q = (held.get(t.ticker) ?? 0) + (t.side === "buy" ? t.quantity : -t.quantity);
    if (q < -1e-9) {
      return `Você não tinha ${t.quantity} de ${t.ticker} em ${t.date.split("-").reverse().join("/")} para vender.`;
    }
    held.set(t.ticker, q);
  }
  return null;
}

/** Posições abertas (por código) e o resultado já realizado em todas as vendas. */
export function buildPositions(trades: Trade[]): { open: Position[]; realizedTotal: number } {
  const acc = new Map<
    string,
    { assetClass: AssetClass; quantity: number; cost: number; realized: number; trades: Trade[] }
  >();
  for (const t of [...trades].sort(byDate)) {
    const p = acc.get(t.ticker) ?? {
      assetClass: t.assetClass,
      quantity: 0,
      cost: 0,
      realized: 0,
      trades: [],
    };
    p.assetClass = t.assetClass;
    p.trades.push(t);
    if (t.side === "buy") {
      p.cost += t.quantity * t.price + t.fees;
      p.quantity += t.quantity;
    } else {
      const sold = Math.min(t.quantity, p.quantity);
      const avg = p.quantity > 0 ? p.cost / p.quantity : 0;
      p.realized += sold * t.price - t.fees - avg * sold;
      p.cost -= avg * sold;
      p.quantity -= sold;
      if (p.quantity <= 1e-9) {
        p.quantity = 0;
        p.cost = 0;
      }
    }
    acc.set(t.ticker, p);
  }
  const open: Position[] = [];
  let realizedTotal = 0;
  for (const [ticker, p] of acc) {
    realizedTotal += p.realized;
    if (p.quantity > 0) {
      open.push({
        ticker,
        assetClass: p.assetClass,
        quantity: p.quantity,
        cost: p.cost,
        avgPrice: p.cost / p.quantity,
        realized: p.realized,
        trades: p.trades,
      });
    }
  }
  open.sort((a, b) => b.cost - a.cost);
  return { open, realizedTotal };
}

export function valuePosition(pos: Position, quote: Quote | null): PositionValue {
  if (!quote) {
    return {
      ...pos,
      price: null,
      marketValue: null,
      valueForTotals: pos.cost,
      unrealized: null,
      unrealizedPct: null,
      dayChange: null,
      dayChangePct: null,
    };
  }
  const marketValue = pos.quantity * quote.price;
  const unrealized = marketValue - pos.cost;
  const hasPrev = quote.prevClose !== null && quote.prevClose > 0;
  return {
    ...pos,
    price: quote.price,
    marketValue,
    valueForTotals: marketValue,
    unrealized,
    unrealizedPct: pos.cost > 0 ? (unrealized / pos.cost) * 100 : null,
    dayChange: hasPrev ? pos.quantity * (quote.price - (quote.prevClose as number)) : null,
    dayChangePct: hasPrev ? (quote.price / (quote.prevClose as number) - 1) * 100 : null,
  };
}

export interface EquityTotals {
  cost: number;
  marketValue: number;
  unrealized: number;
  unrealizedPct: number;
  dayChange: number;
  realized: number;
  /** posições sem cotação (entram nos totais pelo custo) */
  missingQuotes: number;
}

export function totalsOf(values: PositionValue[], realizedTotal: number): EquityTotals {
  const cost = values.reduce((s, v) => s + v.cost, 0);
  const marketValue = values.reduce((s, v) => s + v.valueForTotals, 0);
  return {
    cost,
    marketValue,
    unrealized: marketValue - cost,
    unrealizedPct: cost > 0 ? ((marketValue - cost) / cost) * 100 : 0,
    dayChange: values.reduce((s, v) => s + (v.dayChange ?? 0), 0),
    realized: realizedTotal,
    missingQuotes: values.filter((v) => v.marketValue === null).length,
  };
}
