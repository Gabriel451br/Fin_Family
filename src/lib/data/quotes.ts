import { after } from "next/server";
import { sql } from "@/lib/db/client";

/**
 * Cotações da B3 com cache em fin_family.market_quotes.
 *
 * Não existe API oficial gratuita da B3 com cotação "ao vivo", então usamos:
 *  1. brapi.dev (dados da B3), se a variável de ambiente BRAPI_TOKEN estiver definida;
 *  2. Yahoo Finance (gráfico público, sem chave) para o que a brapi não devolver.
 * As cotações podem ter atraso de alguns minutos e não são oficiais.
 */

export const IBOV = "^BVSP";

export interface MarketQuote {
  symbol: string;
  name: string | null;
  price: number;
  prevClose: number | null;
  currency: string | null;
  source: string;
  /** quando foi buscada, no horário de Brasília (ex: 02/12 15:42) */
  fetchedLabel: string;
  ageSeconds: number;
}

type Fetched =
  | {
      status: "ok";
      quote: {
        name: string | null;
        price: number;
        prevClose: number | null;
        currency: string | null;
        quoteTime: string | null;
        source: string;
      };
    }
  | { status: "notfound" }
  | { status: "error" };

const HEADERS = { "User-Agent": "Mozilla/5.0", Accept: "application/json" };
const TIMEOUT_MS = 6000;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

async function fetchYahoo(symbol: string): Promise<Fetched> {
  const ySymbol = symbol.startsWith("^") ? symbol : `${symbol}.SA`;
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySymbol)}?range=1d&interval=1d`,
      { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" },
    );
    if (res.status === 404) return { status: "notfound" };
    if (!res.ok) return { status: "error" };
    const meta = (await res.json())?.chart?.result?.[0]?.meta;
    const price = num(meta?.regularMarketPrice);
    if (!meta || price === null) return { status: "notfound" };
    const time = num(meta.regularMarketTime);
    return {
      status: "ok",
      quote: {
        name: (meta.longName ?? meta.shortName ?? null) as string | null,
        price,
        prevClose: num(meta.chartPreviousClose ?? meta.previousClose),
        currency: (meta.currency ?? null) as string | null,
        quoteTime: time ? new Date(time * 1000).toISOString() : null,
        source: "yahoo",
      },
    };
  } catch {
    return { status: "error" };
  }
}

/** brapi: devolve só os códigos que encontrou (a chave grátis cobre ações, FIIs e ETFs da B3). */
async function fetchBrapi(tickers: string[], token: string): Promise<Map<string, Fetched>> {
  const out = new Map<string, Fetched>();
  try {
    const res = await fetch(
      `https://brapi.dev/api/quote/${tickers.map(encodeURIComponent).join(",")}?token=${encodeURIComponent(token)}`,
      { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" },
    );
    if (!res.ok) return out;
    const results = ((await res.json())?.results ?? []) as Array<Record<string, unknown>>;
    for (const r of results) {
      const price = num(r.regularMarketPrice);
      const symbol = String(r.symbol ?? "");
      if (!symbol || price === null) continue;
      const t = r.regularMarketTime ? new Date(String(r.regularMarketTime)) : null;
      out.set(symbol, {
        status: "ok",
        quote: {
          name: (r.longName ?? r.shortName ?? null) as string | null,
          price,
          prevClose: num(r.regularMarketPreviousClose),
          currency: (r.currency ?? null) as string | null,
          quoteTime: t && !Number.isNaN(t.getTime()) ? t.toISOString() : null,
          source: "brapi",
        },
      });
    }
  } catch {
    // cai para o Yahoo
  }
  return out;
}

/**
 * Busca as cotações nas fontes externas e grava no cache. Devolve, por código, se achou
 * ("ok"), se o código não existe ("notfound") ou se a fonte falhou ("error").
 */
export async function refreshQuotes(
  symbols: string[],
): Promise<Record<string, "ok" | "notfound" | "error">> {
  const unique = [...new Set(symbols)];
  const fetched = new Map<string, Fetched>();

  const token = process.env.BRAPI_TOKEN;
  if (token) {
    const stocks = unique.filter((s) => !s.startsWith("^"));
    for (let i = 0; i < stocks.length; i += 10) {
      const got = await fetchBrapi(stocks.slice(i, i + 10), token);
      for (const [k, v] of got) fetched.set(k, v);
    }
  }
  await Promise.all(
    unique
      .filter((s) => !fetched.has(s))
      .map(async (s) => {
        fetched.set(s, await fetchYahoo(s));
      }),
  );

  const rows = [];
  const status: Record<string, "ok" | "notfound" | "error"> = {};
  for (const s of unique) {
    const f = fetched.get(s) ?? { status: "error" as const };
    status[s] = f.status;
    if (f.status === "ok") {
      rows.push({
        symbol: s,
        name: f.quote.name,
        price: f.quote.price,
        prev_close: f.quote.prevClose,
        currency: f.quote.currency,
        quote_time: f.quote.quoteTime,
        source: f.quote.source,
      });
    }
  }
  if (rows.length > 0) {
    await sql`
      insert into fin_family.market_quotes
        ${sql(rows, "symbol", "name", "price", "prev_close", "currency", "quote_time", "source")}
      on conflict (symbol) do update set
        name = excluded.name, price = excluded.price, prev_close = excluded.prev_close,
        currency = excluded.currency, quote_time = excluded.quote_time,
        source = excluded.source, fetched_at = now()
    `;
  }
  return status;
}

/** Durante o pregão (seg-sex, 10h às 18h15 de Brasília) o cache vale 10 min; fora dele, 6 h. */
function ttlSeconds(now = new Date()) {
  const brt = new Date(now.getTime() - 3 * 3_600_000); // Brasília = UTC−3
  const minutes = brt.getUTCHours() * 60 + brt.getUTCMinutes();
  const open = brt.getUTCDay() >= 1 && brt.getUTCDay() <= 5 && minutes >= 600 && minutes <= 1095;
  return open ? 600 : 6 * 3600;
}

interface CacheRow {
  symbol: string;
  name: string | null;
  price: number;
  prev_close: number | null;
  currency: string | null;
  source: string | null;
  fetched_label: string;
  age_s: number;
}

async function readCache(symbols: string[]): Promise<Map<string, MarketQuote>> {
  const out = new Map<string, MarketQuote>();
  if (symbols.length === 0) return out;
  const rows = await sql<CacheRow[]>`
    select symbol, name, price::float8 as price, prev_close::float8 as prev_close, currency, source,
           to_char(fetched_at at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as fetched_label,
           extract(epoch from now() - fetched_at)::float8 as age_s
    from fin_family.market_quotes
    where symbol = any(${symbols})
  `;
  for (const r of rows) {
    out.set(r.symbol, {
      symbol: r.symbol,
      name: r.name,
      price: Number(r.price),
      prevClose: r.prev_close === null ? null : Number(r.prev_close),
      currency: r.currency,
      source: r.source ?? "yahoo",
      fetchedLabel: r.fetched_label,
      ageSeconds: Number(r.age_s),
    });
  }
  return out;
}

/** Códigos cuja busca falhou há pouco (por instância): não seguram a tela de novo por 60 s. */
const recentFailures = new Map<string, number>();
const RETRY_AFTER_MS = 60_000;

/**
 * Cotações do cache. O que ainda não tem cotação é buscado na hora (a tela espera, com
 * limite de 6s por fonte); o que está velho é atualizado em segundo plano, depois da página.
 * Nunca lança erro: sem cotação, a tela mostra o ativo "sem cotação".
 */
export async function getQuotes(symbols: string[]): Promise<Map<string, MarketQuote>> {
  const unique = [...new Set(symbols)];
  try {
    let cache = await readCache(unique);
    const missing = unique.filter(
      (s) => !cache.has(s) && Date.now() - (recentFailures.get(s) ?? 0) > RETRY_AFTER_MS,
    );
    const ttl = ttlSeconds();
    const stale = unique.filter((s) => cache.has(s) && (cache.get(s)?.ageSeconds ?? 0) > ttl);

    if (missing.length > 0) {
      const status = await refreshQuotes(missing);
      for (const [symbol, result] of Object.entries(status)) {
        if (result === "ok") recentFailures.delete(symbol);
        else recentFailures.set(symbol, Date.now());
      }
      cache = await readCache(unique);
    }
    if (stale.length > 0) {
      const refreshInBackground = async () => {
        try {
          await refreshQuotes(stale);
        } catch (err) {
          console.error("Falha ao atualizar cotações:", err);
        }
      };
      try {
        after(refreshInBackground);
      } catch {
        void refreshInBackground();
      }
    }
    return cache;
  } catch (err) {
    console.error("Falha ao carregar cotações:", err);
    return new Map();
  }
}
