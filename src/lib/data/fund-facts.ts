import { after } from "next/server";
import { sql, transaction } from "@/lib/db/client";
import { zipEntries } from "@/lib/xlsx-read";
import type { DividendEvent } from "@/lib/income";

/**
 * Proventos (Yahoo Finance) e valor patrimonial dos fundos imobiliários (dados abertos da CVM),
 * com cache em market_dividends e market_facts. Nada aqui derruba a tela: sem a fonte, o app usa
 * o que já tinha guardado.
 */

export interface FundFacts {
  /** valor patrimonial por cota */
  nav: number;
  /** mês do informe (AAAA-MM-01) */
  navMonth: string;
  shareholders: number | null;
}

/** Proventos dos últimos 5 anos; null se a fonte falhou. */
async function fetchDividends(symbol: string): Promise<DividendEvent[] | null> {
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(`${symbol}.SA`)}?range=5y&interval=1mo&events=div`,
      { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(6000), cache: "no-store" },
    );
    if (res.status === 404) return [];
    if (!res.ok) return null;
    const events = (await res.json())?.chart?.result?.[0]?.events?.dividends ?? {};
    const byDay = new Map<string, number>();
    for (const e of Object.values(events) as Array<{ date?: number; amount?: number }>) {
      if (!e.date || !e.amount || e.amount <= 0) continue;
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(e.date * 1000);
      byDay.set(day, (byDay.get(day) ?? 0) + e.amount);
    }
    return [...byDay].map(([exDate, perShare]) => ({ ticker: symbol, exDate, perShare }));
  } catch {
    return null;
  }
}

async function refreshDividends(symbols: string[]) {
  const found = await Promise.all(symbols.map(async (s) => ({ s, events: await fetchDividends(s) })));
  const ok = found.filter((f) => f.events !== null).map((f) => f.s);
  if (ok.length === 0) return;
  const rows = found.flatMap((f) =>
    (f.events ?? []).map((e) => ({ symbol: e.ticker, ex_date: e.exDate, amount: e.perShare })),
  );
  // só troca o histórico de quem trouxe algum: resposta vazia não apaga o que já se sabia
  const withData = [...new Set(rows.map((r) => r.symbol))];
  await transaction(async (tx) => {
    if (rows.length > 0) {
      await tx`delete from fin_family.market_dividends where symbol = any(${withData}::text[])`;
      for (let i = 0; i < rows.length; i += 1000) {
        await tx`
          insert into fin_family.market_dividends ${tx(rows.slice(i, i + 1000))}
          on conflict (symbol, ex_date) do update set amount = excluded.amount
        `;
      }
    }
    await tx`
      insert into fin_family.market_facts (symbol, dividends_at)
      select s, now() from unnest(${ok}::text[]) as s
      on conflict (symbol) do update set dividends_at = now()
    `;
  });
}

/** Linhas do CSV da CVM (separado por ponto e vírgula) com as colunas pedidas, pelo nome. */
function* csvColumns(text: string, names: string[]) {
  let index: number[] | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const cells = line.split(";").map((c) => c.replace(/^"|"$/g, ""));
    if (!index) {
      index = names.map((n) => cells.indexOf(n));
      if (index.some((i) => i < 0)) throw new Error("A CVM mudou o formato do informe mensal.");
      continue;
    }
    yield index.map((i) => cells[i] ?? "");
  }
}

/**
 * Último valor patrimonial de cada código, no informe mensal de FII da CVM. O ISIN traz as quatro
 * letras do código (BRHGLGCTF004 → HGLG); quando duas classes usam as mesmas, vale a que tem
 * mais cotistas, que é a negociada em bolsa.
 */
async function fetchFundFacts(symbols: string[], year: number): Promise<Map<string, FundFacts>> {
  const out = new Map<string, FundFacts>();
  const res = await fetch(
    `https://dados.cvm.gov.br/dados/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_${year}.zip`,
    { signal: AbortSignal.timeout(15_000), cache: "no-store" },
  );
  if (res.status === 404) return out;
  if (!res.ok) throw new Error(`CVM respondeu ${res.status}`);
  const entries = zipEntries(new Uint8Array(await res.arrayBuffer()), "windows-1252");
  const read = async (part: string) => {
    const name = [...entries.keys()].find((n) => n.includes(`_${part}_`));
    if (!name) throw new Error("A CVM mudou os arquivos do informe mensal.");
    return entries.get(name)!();
  };

  const wanted = new Map(symbols.map((s) => [s.slice(0, 4), s]));
  const owner = new Map<string, string>();
  for (const [cnpj, isin] of csvColumns(await read("geral"), ["CNPJ_Fundo_Classe", "Codigo_ISIN"])) {
    const symbol = wanted.get(isin.slice(2, 6));
    if (symbol && isin.startsWith("BR")) owner.set(cnpj, symbol);
  }
  const latest = new Map<string, FundFacts & { version: number }>();
  for (const [cnpj, month, version, holders, nav] of csvColumns(await read("complemento"), [
    "CNPJ_Fundo_Classe", "Data_Referencia", "Versao", "Total_Numero_Cotistas", "Valor_Patrimonial_Cotas",
  ])) {
    if (!owner.has(cnpj) || !(Number(nav) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(month)) continue;
    const before = latest.get(cnpj);
    if (before && (before.navMonth > month || (before.navMonth === month && before.version > Number(version)))) continue;
    latest.set(cnpj, {
      nav: Number(nav), navMonth: month, shareholders: Number(holders) || null, version: Number(version),
    });
  }
  for (const [cnpj, { nav, navMonth, shareholders }] of latest) {
    const symbol = owner.get(cnpj)!;
    if ((out.get(symbol)?.shareholders ?? -1) < (shareholders ?? 0)) out.set(symbol, { nav, navMonth, shareholders });
  }
  return out;
}

async function refreshFundFacts(symbols: string[]) {
  const year = new Date().getUTCFullYear();
  const facts = await fetchFundFacts(symbols, year);
  // em janeiro o arquivo do ano novo ainda não tem informe
  const missing = symbols.filter((s) => !facts.has(s));
  if (missing.length > 0) for (const [s, f] of await fetchFundFacts(missing, year - 1)) facts.set(s, f);
  const rows = symbols.map((s) => {
    const f = facts.get(s);
    return {
      symbol: s,
      nav: f?.nav ?? null,
      nav_month: f?.navMonth ?? null,
      shareholders: f?.shareholders ?? null,
    };
  });
  await sql`
    insert into fin_family.market_facts ${sql(rows)}
    on conflict (symbol) do update set
      nav = coalesce(excluded.nav, fin_family.market_facts.nav),
      nav_month = coalesce(excluded.nav_month, fin_family.market_facts.nav_month),
      shareholders = coalesce(excluded.shareholders, fin_family.market_facts.shareholders)
  `;
  await sql`update fin_family.market_facts set facts_at = now() where symbol = any(${symbols}::text[])`;
}

/** Fontes que falharam há pouco (por instância) não são chamadas de novo a cada tela aberta. */
const retryAt = new Map<string, number>();
const RETRY_MS = 10 * 60_000;

/** Roda a busca só para os códigos fora do intervalo de nova tentativa. */
async function attempt(kind: string, symbols: string[], job: (s: string[]) => Promise<void>) {
  const due = symbols.filter((s) => (retryAt.get(`${kind}:${s}`) ?? 0) < Date.now());
  if (due.length === 0) return;
  for (const s of due) retryAt.set(`${kind}:${s}`, Date.now() + RETRY_MS);
  try {
    await job(due);
  } catch (err) {
    console.error(`Falha ao buscar ${kind}:`, err);
  }
}

/**
 * Proventos de todos os códigos e dados patrimoniais dos fundos. Quem nunca foi buscado espera a
 * fonte de proventos (até 6 s); o resto é atualizado depois da página.
 */
export async function getMarketFacts(symbols: string[], funds: string[]) {
  const events: DividendEvent[] = [];
  const facts = new Map<string, FundFacts>();
  if (symbols.length === 0) return { events, facts };
  const state = () => sql<
    { symbol: string; nav: string | null; nav_month: string | null; shareholders: number | null; div_age: number | null; facts_age: number | null }[]
  >`
    select symbol, nav, nav_month, shareholders,
           extract(epoch from now() - dividends_at)::float8 as div_age,
           extract(epoch from now() - facts_at)::float8 as facts_age
    from fin_family.market_facts where symbol = any(${symbols}::text[])
  `;
  const rows = await state();
  const row = (s: string) => rows.find((r) => r.symbol === s);

  const never = symbols.filter((s) => (row(s)?.div_age ?? null) === null);
  if (never.length > 0) await attempt("proventos", never, refreshDividends);
  const old = symbols.filter((s) => (row(s)?.div_age ?? 0) > 12 * 3600);
  const oldFacts = funds.filter((s) => (row(s)?.facts_age ?? Infinity) > 3 * 86_400);
  if (old.length > 0 || oldFacts.length > 0) {
    after(async () => {
      if (old.length > 0) await attempt("proventos", old, refreshDividends);
      if (oldFacts.length > 0) await attempt("valor patrimonial", oldFacts, refreshFundFacts);
    });
  }

  for (const r of rows) {
    if (r.nav && r.nav_month) {
      facts.set(r.symbol, { nav: Number(r.nav), navMonth: r.nav_month, shareholders: r.shareholders });
    }
  }
  const dividends = await sql<{ symbol: string; ex_date: string; amount: string }[]>`
    select symbol, ex_date, amount from fin_family.market_dividends
    where symbol = any(${symbols}::text[]) order by ex_date asc
  `;
  for (const d of dividends) events.push({ ticker: d.symbol, exDate: d.ex_date, perShare: Number(d.amount) });
  return { events, facts };
}

/** Busca de novo proventos e valor patrimonial agora (botão "Atualizar"). */
export async function refreshMarketFacts(symbols: string[], funds: string[]) {
  if (symbols.length > 0) await refreshDividends(symbols);
  if (funds.length > 0) await refreshFundFacts(funds);
}
