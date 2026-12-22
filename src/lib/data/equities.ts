import { sql, transaction } from "@/lib/db/client";
import {
  buildPositions,
  totalsOf,
  valuePosition,
  type AssetClass,
  type EquityTotals,
  type PositionValue,
  type Trade,
} from "@/lib/equities";
import { IBOV, getQuotes } from "@/lib/data/quotes";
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
}

export interface EquitiesOverview {
  positions: EquityPositionView[];
  totals: EquityTotals;
  /** valor de mercado por classe de ativo */
  byClass: Array<{ assetClass: AssetClass; value: number }>;
  ibov: { price: number; dayPct: number | null } | null;
  updatedLabel: string | null;
}

export async function getEquitiesOverview(familyId: string): Promise<EquitiesOverview> {
  const trades = await timed("renda variável: operações", 15_000, () => listTrades(familyId));
  const { open, realizedTotal } = buildPositions(trades);

  // sem cotação a tela ainda abre (os ativos aparecem "sem cotação")
  const quotes = await timed("renda variável: cotações", 12_000, () =>
    getQuotes([...open.map((p) => p.ticker), IBOV]),
  ).catch(() => new Map<string, MarketQuote>());

  const positions: EquityPositionView[] = open.map((p) => {
    const q = quotes.get(p.ticker);
    return {
      ...valuePosition(p, q ? { price: q.price, prevClose: q.prevClose } : null),
      name: q?.name ?? null,
      quoteLabel: q?.fetchedLabel ?? null,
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

export async function removeTrade(familyId: string, id: string) {
  await sql`delete from fin_family.equity_trades where family_id = ${familyId} and id = ${id}`;
}
