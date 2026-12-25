/**
 * Rendimentos de fundos e dividendos de ações: junta o que o mercado anunciou por cota com a
 * quantidade que a família tinha na data e com o que foi registrado à mão. Só cálculo.
 */

import { addMonthsISO, daysBetween } from "@/lib/format";
import type { Trade } from "@/lib/equities";

export type IncomeKind = "rendimento" | "dividendo" | "jcp" | "outro";

export const INCOME_KIND_LABELS: Record<IncomeKind, string> = {
  rendimento: "Rendimento",
  dividendo: "Dividendo",
  jcp: "Juros sobre capital",
  outro: "Outro",
};

/** Provento anunciado. Recebe quem tinha a cota antes da data-ex. */
export interface DividendEvent {
  ticker: string;
  exDate: string;
  perShare: number;
}

/** O que a pessoa confirmou, digitou ou importou da B3. */
export interface IncomeRecord {
  id: string;
  ticker: string;
  kind: IncomeKind;
  exDate: string | null;
  payDate: string;
  amount: number;
  /** também virou receita na conta */
  inCash: boolean;
}

export interface IncomeLine {
  key: string;
  ticker: string;
  /** dia do pagamento, se registrado; senão a data-ex */
  date: string;
  exDate: string | null;
  quantity: number | null;
  perShare: number | null;
  amount: number;
  /** null: valor calculado pelo app, ainda não confirmado */
  record: IncomeRecord | null;
}

export interface TickerIncome {
  /** tudo o que rendeu desde a primeira compra */
  total: number;
  last12: number;
  /** soma por cota dos últimos 12 meses */
  perShare12: number;
  lastEvent: DividendEvent | null;
}

export interface IncomeSummary {
  /** do mais novo para o mais antigo */
  lines: IncomeLine[];
  byTicker: Record<string, TickerIncome>;
}

/** Quantidade em carteira no fim do dia anterior à data. */
export function quantityBefore(trades: Trade[], ticker: string, date: string) {
  return trades
    .filter((t) => t.ticker === ticker && t.date < date)
    .reduce((q, t) => q + (t.side === "buy" ? t.quantity : -t.quantity), 0);
}

/** O registro sem data-ex é deste provento? Pago depois dela e com valor parecido (JCP tem IR). */
const isSame = (r: IncomeRecord, exDate: string, amount: number) => {
  const gap = daysBetween(exDate, r.payDate);
  return gap >= 0 && gap <= 200 && r.amount >= amount * 0.78 && r.amount <= amount * 1.05;
};

export function buildIncome(input: {
  trades: Trade[];
  events: DividendEvent[];
  records: IncomeRecord[];
  today: string;
}): IncomeSummary {
  const { trades, records, today } = input;
  const since = addMonthsISO(today, -12);
  const events = input.events
    .filter((e) => e.exDate <= today)
    .sort((a, b) => a.exDate.localeCompare(b.exDate));
  const due = events
    .map((e) => {
      const quantity = quantityBefore(trades, e.ticker, e.exDate);
      return { ...e, quantity, amount: Math.round(quantity * e.perShare * 100) / 100 };
    })
    .filter((e) => e.quantity > 0 && e.amount > 0);

  // cada registro fica com o provento da data-ex dele ou, sem ela, com o último antes do pagamento
  const matched = new Map<string, IncomeRecord>();
  const keyOf = (e: { ticker: string; exDate: string | null }) => `${e.ticker}|${e.exDate}`;
  const loose: IncomeRecord[] = [];
  for (const r of records) {
    if (r.exDate && due.some((e) => keyOf(e) === keyOf(r))) matched.set(keyOf(r), r);
    else loose.push(r);
  }
  const alone: IncomeRecord[] = [];
  for (const r of loose.sort((a, b) => a.payDate.localeCompare(b.payDate))) {
    const e = due.findLast(
      (d) => d.ticker === r.ticker && !matched.has(keyOf(d)) && isSame(r, d.exDate, d.amount),
    );
    if (e) matched.set(keyOf(e), r);
    else alone.push(r);
  }

  const lines: IncomeLine[] = [];
  for (const e of due) {
    const record = matched.get(keyOf(e)) ?? null;
    lines.push({
      key: keyOf(e),
      ticker: e.ticker,
      date: record?.payDate ?? e.exDate,
      exDate: e.exDate,
      quantity: e.quantity,
      perShare: e.perShare,
      amount: record?.amount ?? e.amount,
      record,
    });
  }
  // registrado à mão e a fonte de mercado não conhece
  for (const r of alone) {
    lines.push({
      key: r.id,
      ticker: r.ticker,
      date: r.payDate,
      exDate: r.exDate,
      quantity: null,
      perShare: null,
      amount: r.amount,
      record: r,
    });
  }
  lines.sort((a, b) => b.date.localeCompare(a.date) || a.ticker.localeCompare(b.ticker));

  const byTicker: Record<string, TickerIncome> = {};
  for (const ticker of new Set([...events.map((e) => e.ticker), ...lines.map((l) => l.ticker)])) {
    const own = lines.filter((l) => l.ticker === ticker);
    const announced = events.filter((e) => e.ticker === ticker);
    byTicker[ticker] = {
      total: own.reduce((s, l) => s + l.amount, 0),
      last12: own.filter((l) => l.date > since).reduce((s, l) => s + l.amount, 0),
      perShare12: announced.filter((e) => e.exDate > since).reduce((s, e) => s + e.perShare, 0),
      lastEvent: announced[announced.length - 1] ?? null,
    };
  }
  return { lines, byTicker };
}
