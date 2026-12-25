import { sql, transaction } from "@/lib/db/client";
import {
  buildPositions,
  groupOf,
  suggestAssetClass,
  totalsOf,
  valuePosition,
  type AssetClass,
  type EquityGroup,
  type EquityTotals,
  type PositionValue,
  type Trade,
} from "@/lib/equities";
import { IBOV, getQuotes } from "@/lib/data/quotes";
import { getMarketFacts, type FundFacts } from "@/lib/data/fund-facts";
import { getCutoffs } from "@/lib/data/bank-import";
import { listIncome } from "@/lib/data/income";
import { buildIncome, type IncomeLine, type TickerIncome } from "@/lib/income";
import { todayISO } from "@/lib/format";
import { timed } from "@/lib/timeout";
import type { MarketQuote } from "@/lib/data/quotes";

interface TradeRow {
  id: string;
  ticker: string;
  asset_class: AssetClass;
  trade_date: string;
  side: "buy" | "sell";
  quantity: string;
  price: string;
  fees: string;
  note: string | null;
}

export async function listTrades(familyId: string): Promise<Trade[]> {
  const rows = await sql<TradeRow[]>`
    select id, ticker, asset_class, trade_date, side, quantity, price, fees, note
    from fin_family.equity_trades
    where family_id = ${familyId}
    order by trade_date asc, created_at asc
  `;
  return rows.map((r) => ({
    id: r.id,
    ticker: r.ticker,
    assetClass: r.asset_class,
    date: r.trade_date,
    side: r.side,
    quantity: Number(r.quantity),
    price: Number(r.price),
    fees: Number(r.fees),
    note: r.note,
  }));
}

export interface EquityPositionView extends PositionValue {
  name: string | null;
  /** quando a cotação foi buscada (ex: 02/12 15:42); null se não há cotação */
  quoteLabel: string | null;
  income: TickerIncome | null;
  /** rendimento dos últimos 12 meses sobre a cotação, em % (null sem histórico) */
  yield12: number | null;
  /** o mesmo sobre o preço médio pago */
  yieldOnCost: number | null;
  facts: FundFacts | null;
  /** cotação ÷ valor patrimonial da cota */
  priceToNav: number | null;
}

export interface EquitiesOverview {
  positions: EquityPositionView[];
  totals: EquityTotals;
  /** valor de mercado por classe de ativo */
  byClass: Array<{ assetClass: AssetClass; value: number }>;
  ibov: { price: number; dayPct: number | null } | null;
  updatedLabel: string | null;
  /** lucro já realizado em vendas, por aba */
  realized: Record<EquityGroup, number>;
  /** rendimentos e dividendos, do mais novo para o mais antigo */
  income: Array<IncomeLine & { group: EquityGroup }>;
  /** última conferência da conta: o que caiu até ali já está no saldo */
  cashCheckedOn: string | null;
}

export async function getEquitiesOverview(familyId: string): Promise<EquitiesOverview> {
  const trades = await timed("renda variável: operações", 15_000, () => listTrades(familyId));
  const { open, realizedTotal } = buildPositions(trades);

  // sem cotação a tela ainda abre (os ativos aparecem "sem cotação")
  const quotes = await timed("renda variável: cotações", 12_000, () =>
    getQuotes([...open.map((p) => p.ticker), IBOV]),
  ).catch(() => new Map<string, MarketQuote>());

  // inclui o que já foi vendido: os rendimentos antigos continuam no histórico
  const classes = new Map(trades.map((t) => [t.ticker, t.assetClass]));
  const tickers = [...classes.keys()];
  const [market, records, cutoffs] = await Promise.all([
    timed("renda variável: rendimentos", 9_000, () =>
      getMarketFacts(tickers, tickers.filter((t) => classes.get(t) === "fii")),
    ).catch(() => ({ events: [], facts: new Map<string, FundFacts>() })),
    listIncome(familyId),
    getCutoffs(familyId),
  ]);
  const income = buildIncome({ trades, events: market.events, records, today: todayISO() });

  const positions: EquityPositionView[] = open.map((p) => {
    const q = quotes.get(p.ticker);
    const own = income.byTicker[p.ticker] ?? null;
    const facts = market.facts.get(p.ticker) ?? null;
    const ratio = q && facts ? q.price / facts.nav : null;
    return {
      ...valuePosition(p, q ? { price: q.price, prevClose: q.prevClose } : null),
      name: q?.name ?? null,
      quoteLabel: q?.fetchedLabel ?? null,
      income: own,
      yield12: own && own.perShare12 > 0 && q ? (own.perShare12 / q.price) * 100 : null,
      yieldOnCost: own && own.perShare12 > 0 ? (own.perShare12 / p.avgPrice) * 100 : null,
      facts,
      // fora dessa faixa é informe errado ou cota desdobrada, não preço
      priceToNav: ratio !== null && ratio > 0.1 && ratio < 10 ? ratio : null,
    };
  });

  const byClass = new Map<AssetClass, number>();
  for (const p of positions) {
    byClass.set(p.assetClass, (byClass.get(p.assetClass) ?? 0) + p.valueForTotals);
  }

  const ibov = quotes.get(IBOV);
  return {
    positions,
    totals: totalsOf(positions, realizedTotal),
    byClass: [...byClass.entries()]
      .map(([assetClass, value]) => ({ assetClass, value }))
      .sort((a, b) => b.value - a.value),
    ibov: ibov
      ? {
          price: ibov.price,
          dayPct: ibov.prevClose && ibov.prevClose > 0 ? (ibov.price / ibov.prevClose - 1) * 100 : null,
        }
      : null,
    updatedLabel:
      [...quotes.values()]
        .sort((a, b) => a.ageSeconds - b.ageSeconds)
        .map((q) => q.fetchedLabel)[0] ?? null,
    realized: {
      funds: buildPositions(trades.filter((t) => groupOf(t.assetClass) === "funds")).realizedTotal,
      stocks: buildPositions(trades.filter((t) => groupOf(t.assetClass) === "stocks")).realizedTotal,
    },
    income: income.lines.map((l) => ({ ...l, group: groupOf(classes.get(l.ticker) ?? suggestAssetClass(l.ticker)) })),
    cashCheckedOn: cutoffs.cash,
  };
}

export async function addTrade(
  familyId: string,
  createdBy: string,
  t: Omit<Trade, "id">,
) {
  await sql`
    insert into fin_family.equity_trades
      (family_id, ticker, asset_class, trade_date, side, quantity, price, fees, note, created_by)
    values (
      ${familyId}, ${t.ticker}, ${t.assetClass}, ${t.date}, ${t.side}, ${t.quantity},
      ${t.price}, ${t.fees}, ${t.note}, ${createdBy}
    )
  `;
}

/** Grava várias operações de uma vez (tudo ou nada). */
export async function addTrades(
  familyId: string,
  createdBy: string,
  trades: Array<Omit<Trade, "id">>,
) {
  if (trades.length === 0) return;
  const rows = trades.map((t) => ({
    family_id: familyId,
    ticker: t.ticker,
    asset_class: t.assetClass,
    trade_date: t.date,
    side: t.side,
    quantity: t.quantity,
    price: t.price,
    fees: t.fees,
    note: t.note,
    created_by: createdBy,
  }));
  await transaction(async (tx) => {
    // em blocos: o Postgres aceita no máximo 65 mil parâmetros por comando
    for (let i = 0; i < rows.length; i += 500) {
      await tx`insert into fin_family.equity_trades ${tx(rows.slice(i, i + 500))}`;
    }
  });
}

/** Corrige o tipo de um ativo em todas as operações dele. */
export async function setAssetClass(familyId: string, tickers: string[], assetClass: AssetClass) {
  await sql`
    update fin_family.equity_trades set asset_class = ${assetClass}
    where family_id = ${familyId} and ticker = any(${tickers}::text[])
  `;
}

export async function removeTrade(familyId: string, id: string) {
  await sql`delete from fin_family.equity_trades where family_id = ${familyId} and id = ${id}`;
}
