import { after } from "next/server";
import { sql } from "@/lib/db/client";
import { timed } from "@/lib/timeout";
import { addMonthsISO, currentMonthStartISO, todayISO } from "@/lib/format";
import {
  accumulate,
  annualRate,
  annualizeDaily,
  projectBalance,
  valueInvestment,
  type CdiPoint,
  type Checkpoint,
  type Indexer,
  type InvestmentKind,
  type IpcaPoint,
  type Movement,
  type Valuation,
} from "@/lib/investments";
import { listFixedItems } from "@/lib/data/fixed";
import { getMonthlyVariableTotals } from "@/lib/data/transactions";
import { fixedActiveInMonth } from "@/lib/finance";

/* ----------------------------- indicadores (BCB) ----------------------------- */

// Séries públicas do Banco Central (SGS), sem chave de API.
const BCB = "https://api.bcb.gov.br/dados/serie/bcdata.sgs";
const SGS_CDI_DAILY = 12; // CDI, % ao dia
const SGS_SELIC_META = 432; // meta Selic, % ao ano
const SGS_IPCA_MONTHLY = 433; // IPCA, variação mensal %

interface SgsPoint {
  data: string; // dd/mm/aaaa
  valor: string;
}

const isoFromBr = (d: string) => `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}`;
const brFromIso = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

async function fetchSgs(path: string): Promise<SgsPoint[]> {
  const res = await fetch(`${BCB}.${path}${path.includes("?") ? "&" : "?"}formato=json`, {
    signal: AbortSignal.timeout(6000),
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`BCB respondeu ${res.status}`);
  return (await res.json()) as SgsPoint[];
}

async function saveSeries(series: string, points: SgsPoint[]) {
  const rows = points
    .map((p) => ({ series, ref_date: isoFromBr(p.data), value: Number(p.valor) }))
    .filter((r) => Number.isFinite(r.value));
  if (rows.length === 0) return;
  await sql`
    insert into fin_family.market_rates ${sql(rows, "series", "ref_date", "value")}
    on conflict (series, ref_date) do update set value = excluded.value, fetched_at = now()
  `;
}

/** Busca no Banco Central e grava no cache. Lança erro se o BCB falhar. */
async function pullMarketRates(startFrom: string) {
  const today = todayISO();
  const selicFrom = new Date(Date.parse(`${today}T00:00:00Z`) - 40 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const [cdi, selic, ipca] = await Promise.all([
    fetchSgs(
      `${SGS_CDI_DAILY}/dados?dataInicial=${brFromIso(startFrom)}&dataFinal=${brFromIso(today)}`,
    ),
    // só até hoje: a série da Selic meta também traz datas futuras já programadas
    fetchSgs(
      `${SGS_SELIC_META}/dados?dataInicial=${brFromIso(selicFrom)}&dataFinal=${brFromIso(today)}`,
    ),
    fetchSgs(`${SGS_IPCA_MONTHLY}/dados/ultimos/14`),
  ]);
  await Promise.all([
    saveSeries("cdi_daily", cdi),
    saveSeries("selic_meta", selic),
    saveSeries("ipca_monthly", ipca),
  ]);
}

/**
 * Mantém o cache de CDI/Selic/IPCA em dia sem travar a tela:
 * - se o cache já cobre a data inicial e está velho (6h), atualiza em segundo plano, depois
 *   de a página ser enviada;
 * - só espera o Banco Central quando falta histórico para calcular (ex: aplicação mais antiga
 *   que o cache). Nunca lança erro: se o BCB falhar, o app segue com o último valor conhecido.
 */
export async function ensureMarketRates(neededFrom: string): Promise<{ ok: boolean }> {
  try {
    const [info] = await sql<
      { mn: string | null; mx: string | null; recent: boolean | null; selic_ok: number }[]
    >`
      select min(ref_date) as mn, max(ref_date) as mx,
             (max(fetched_at) > now() - interval '6 hours') as recent,
             (select count(*)::int from fin_family.market_rates
               where series = 'selic_meta' and ref_date <= current_date) as selic_ok
      from fin_family.market_rates where series = 'cdi_daily'
    `;
    // o cache cobre o pedido se o 1º CDI guardado é de até 7 dias depois da data inicial
    // (a 1ª data de CDI cai no dia útil seguinte ao aporte)
    const limit = new Date(Date.parse(`${neededFrom}T00:00:00Z`) + 7 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const covers = Boolean(info?.mn && info.mn <= limit);
    const fresh = Boolean(info?.recent) && (info?.selic_ok ?? 0) > 0;
    if (covers && fresh) return { ok: true };

    if (covers) {
      const from = info?.mx ?? neededFrom;
      const refreshInBackground = async () => {
        try {
          await pullMarketRates(from);
        } catch (err) {
          console.error("Falha ao atualizar indicadores do Banco Central:", err);
        }
      };
      try {
        after(refreshInBackground);
      } catch {
        // fora de uma requisição (ex: teste): dispara sem esperar
        void refreshInBackground();
      }
      return { ok: true };
    }

    await pullMarketRates(neededFrom);
    return { ok: true };
  } catch (err) {
    console.error("Falha ao sincronizar indicadores do Banco Central:", err);
    return { ok: false };
  }
}

/**
 * Histórico do IPCA mensal para aplicações IPCA+. O cache normal guarda só ~14 meses; se a
 * aplicação é mais antiga, busca o que falta no Banco Central (uma vez; depois fica em cache).
 * Nunca lança erro: sem o histórico, o motor usa o último IPCA conhecido e avisa que é estimativa.
 */
async function ensureIpcaHistory(neededFrom: string) {
  try {
    const monthStart = `${neededFrom.slice(0, 7)}-01`;
    const [info] = await sql<{ mn: string | null }[]>`
      select min(ref_date) as mn from fin_family.market_rates where series = 'ipca_monthly'
    `;
    if (info?.mn && info.mn <= monthStart) return;
    const points = await fetchSgs(
      `${SGS_IPCA_MONTHLY}/dados?dataInicial=${brFromIso(monthStart)}&dataFinal=${brFromIso(todayISO())}`,
    );
    await saveSeries("ipca_monthly", points);
  } catch (err) {
    console.error("Falha ao buscar histórico do IPCA:", err);
  }
}

async function getIpcaSeries(from: string): Promise<IpcaPoint[]> {
  const rows = await sql<{ ref_date: string; value: string }[]>`
    select ref_date, value from fin_family.market_rates
    where series = 'ipca_monthly' and ref_date >= ${`${from.slice(0, 7)}-01`}::date
    order by ref_date asc
  `;
  return rows.map((r) => ({ month: r.ref_date, pct: Number(r.value) }));
}

async function getCdiSeries(from: string): Promise<CdiPoint[]> {
  const rows = await sql<{ ref_date: string; value: string }[]>`
    select ref_date, value from fin_family.market_rates
    where series = 'cdi_daily' and ref_date >= ${from}::date
    order by ref_date asc
  `;
  return rows.map((r) => ({ date: r.ref_date, rate: Number(r.value) }));
}

export interface Indicators {
  /** meta Selic atual, % a.a. */
  selic: number | null;
  /** CDI anualizado, % a.a. */
  cdiAnnual: number | null;
  cdiDate: string | null;
  /** IPCA acumulado nos últimos 12 meses, % */
  ipca12m: number | null;
}

async function getIndicators(): Promise<Indicators> {
  // Uma única consulta para tudo (cada ida ao banco custa tempo):
  //  selic: meta vigente hoje; selic_next: a mais próxima, usada se só houver datas futuras;
  //  cdi: última taxa diária; ipca: últimas 12 variações mensais.
  const rows = await sql<{ k: string; ref_date: string; value: string }[]>`
    (select 'selic' as k, ref_date, value from fin_family.market_rates
      where series = 'selic_meta' and ref_date <= current_date order by ref_date desc limit 1)
    union all
    (select 'selic_next', ref_date, value from fin_family.market_rates
      where series = 'selic_meta' order by ref_date asc limit 1)
    union all
    (select 'cdi', ref_date, value from fin_family.market_rates
      where series = 'cdi_daily' order by ref_date desc limit 1)
    union all
    (select 'ipca', ref_date, value from fin_family.market_rates
      where series = 'ipca_monthly' order by ref_date desc limit 12)
  `;
  const first = (k: string) => rows.find((r) => r.k === k);
  const selic = first("selic") ?? first("selic_next");
  const cdi = first("cdi");
  const ipca = rows.filter((r) => r.k === "ipca");
  return {
    selic: selic ? Number(selic.value) : null,
    cdiAnnual: cdi ? annualizeDaily(Number(cdi.value)) : null,
    cdiDate: cdi?.ref_date ?? null,
    ipca12m: ipca.length === 12 ? accumulate(ipca.map((r) => Number(r.value))) : null,
  };
}

/**
 * Despesa mensal média dos últimos 3 meses fechados (variáveis lançadas + contas fixas
 * previstas do mês), para saber quantos meses a reserva cobre. Duas consultas leves em vez
 * de montar o Painel inteiro. Sem histórico, usa o mês atual.
 */
async function getAverageMonthlyExpense(familyId: string): Promise<number> {
  const current = currentMonthStartISO();
  const first = addMonthsISO(current, -3);
  const [items, variable] = await Promise.all([
    listFixedItems(familyId),
    getMonthlyVariableTotals(familyId, first, current),
  ]);
  const monthExpense = (month: string) =>
    (variable[month]?.expense ?? 0) +
    items
      .filter((i) => i.type === "expense" && fixedActiveInMonth(i, month))
      .reduce((sum, i) => sum + i.amount, 0);

  const closed = [-3, -2, -1].map((d) => monthExpense(addMonthsISO(current, d))).filter((v) => v > 0);
  return closed.length > 0
    ? closed.reduce((sum, v) => sum + v, 0) / closed.length
    : monthExpense(current);
}

/* ------------------------------- aplicações ------------------------------- */

interface InvestmentRow {
  id: string;
  name: string;
  institution: string | null;
  kind: InvestmentKind;
  indexer: Indexer;
  rate: string;
  liquidity: "daily" | "maturity";
  start_date: string;
  maturity_date: string | null;
  is_emergency: boolean;
  tax_exempt: boolean;
}

export interface InvestmentView {
  id: string;
  name: string;
  institution: string | null;
  kind: InvestmentKind;
  indexer: Indexer;
  /** pós-fixado: % do CDI; prefixado: % a.a.; IPCA+: taxa real % a.a. */
  rate: number;
  liquidity: "daily" | "maturity";
  startDate: string;
  maturityDate: string | null;
  isEmergency: boolean;
  taxExempt: boolean;
  /** rendimento anual efetivo estimado com o CDI de hoje, % a.a. */
  annualPct: number | null;
  valuation: Valuation;
  movements: Movement[];
  checkpoint: Checkpoint | null;
}

export interface InvestmentsOverview {
  today: string;
  items: InvestmentView[];
  totals: {
    gross: number;
    net: number;
    principal: number;
    gain: number;
    gainPct: number;
    pctOfCdi: number | null;
  };
  reserve: {
    hasReserve: boolean;
    net: number;
    /** despesa mensal média dos últimos meses fechados */
    monthlyExpense: number;
    /** meses de despesa cobertos pela reserva (líquida) */
    coverageMonths: number | null;
  };
  projection: Array<{ months: number; gross: number }>;
  indicators: Indicators;
  ratesStale: boolean;
}

export async function getInvestmentsOverview(familyId: string): Promise<InvestmentsOverview> {
  const today = todayISO();

  const [rows, moveRows, checkRows] = await timed("investimentos: aplicações", 15_000, () =>
    Promise.all([
    sql<InvestmentRow[]>`
      select id, name, institution, kind, indexer, rate, liquidity, start_date, maturity_date,
             is_emergency, tax_exempt
      from fin_family.investments
      where family_id = ${familyId} and is_active = true
      order by is_emergency desc, start_date asc, name asc
    `,
    sql<
      { id: string; investment_id: string; move_date: string; kind: "deposit" | "withdrawal"; amount: string; note: string | null; tax_date: string | null }[]
    >`
      select id, investment_id, move_date, kind, amount, note, tax_date
      from fin_family.investment_movements
      where family_id = ${familyId}
      order by move_date asc, created_at asc
    `,
    sql<{ id: string; investment_id: string; check_date: string; gross_balance: string }[]>`
      select distinct on (investment_id) id, investment_id, check_date, gross_balance
      from fin_family.investment_checkpoints
      where family_id = ${familyId}
      order by investment_id, check_date desc
    `,
  ]),
  );

  // CDI desde o primeiro aporte (inclusive aportes lançados com data anterior ao cadastro)
  const earliestStart = rows.reduce((min, r) => (r.start_date < min ? r.start_date : min), today);
  const earliest = moveRows.reduce((min, m) => (m.move_date < min ? m.move_date : min), earliestStart);
  // pede o CDI desde um dia antes do primeiro aporte
  const syncFrom = earliest < today ? earliest : addMonthsISO(currentMonthStartISO(), -1);
  const sync = await timed("investimentos: indicadores BCB", 10_000, () =>
    ensureMarketRates(syncFrom),
  ).catch(() => ({ ok: false }));
  // IPCA+: garante o histórico do IPCA desde a primeira aplicação híbrida
  const ipcaStart = rows
    .filter((r) => r.indexer === "ipca_plus")
    .reduce<string | null>((min, r) => (min === null || r.start_date < min ? r.start_date : min), null);
  const ipcaFrom =
    ipcaStart === null
      ? null
      : moveRows
          .filter((m) => rows.some((r) => r.id === m.investment_id && r.indexer === "ipca_plus"))
          .reduce((min, m) => (m.move_date < min ? m.move_date : min), ipcaStart);
  const ipcaPromise: Promise<IpcaPoint[]> =
    ipcaFrom === null
      ? Promise.resolve([])
      : timed("investimentos: IPCA", 12_000, async () => {
          await ensureIpcaHistory(ipcaFrom);
          return getIpcaSeries(ipcaFrom);
        }).catch(() => []);

  const [cdi, ipcaSeries, indicators, monthlyExpense] = await Promise.all([
    timed("investimentos: série do CDI", 12_000, () => getCdiSeries(syncFrom)),
    ipcaPromise,
    timed("investimentos: indicadores", 12_000, () => getIndicators()).catch(
      (): Indicators => ({ selic: null, cdiAnnual: null, cdiDate: null, ipca12m: null }),
    ),
    // só serve para a cobertura da reserva; se falhar, a tela segue sem essa parte
    timed("investimentos: despesa média", 6_000, () => getAverageMonthlyExpense(familyId)).catch(
      () => 0,
    ),
  ]);

  const lastCdiDaily = cdi.length ? cdi[cdi.length - 1].rate : null;

  const items: InvestmentView[] = rows.map((r) => {
    const movements: Movement[] = moveRows
      .filter((m) => m.investment_id === r.id)
      .map((m) => ({
        id: m.id,
        date: m.move_date,
        kind: m.kind,
        amount: Number(m.amount),
        note: m.note,
        taxDate: m.tax_date,
      }));
    const c = checkRows.find((x) => x.investment_id === r.id);
    const checkpoint: Checkpoint | null = c
      ? { id: c.id, date: c.check_date, grossBalance: Number(c.gross_balance) }
      : null;
    const rate = Number(r.rate);
    return {
      id: r.id,
      name: r.name,
      institution: r.institution,
      kind: r.kind,
      indexer: r.indexer,
      rate,
      liquidity: r.liquidity,
      startDate: r.start_date,
      maturityDate: r.maturity_date,
      isEmergency: r.is_emergency,
      taxExempt: r.tax_exempt,
      annualPct: annualRate(r.indexer, rate, {
        cdiDaily: lastCdiDaily,
        ipca12m: indicators.ipca12m,
      }),
      valuation: valueInvestment({
        movements,
        checkpoint,
        cdi,
        ipca: ipcaSeries,
        indexer: r.indexer,
        rate,
        maturityDate: r.maturity_date,
        taxExempt: r.tax_exempt,
        asOf: today,
      }),
      movements,
      checkpoint,
    };
  });

  const sum = (f: (i: InvestmentView) => number) => items.reduce((s, i) => s + f(i), 0);
  const principal = sum((i) => i.valuation.principal);
  const gain = sum((i) => i.valuation.gain);
  const benchGain = sum((i) => i.valuation.benchGain);

  const reserveItems = items.filter((i) => i.isEmergency);
  const reserveNet = reserveItems.reduce((s, i) => s + i.valuation.net, 0);

  const projection = [3, 6, 12].map((months) => ({
    months,
    gross: items.reduce(
      (s, i) => s + (i.annualPct === null ? i.valuation.gross : projectBalance(i.valuation.gross, i.annualPct, months)),
      0,
    ),
  }));

  return {
    today,
    items,
    totals: {
      gross: sum((i) => i.valuation.gross),
      net: sum((i) => i.valuation.net),
      principal,
      gain,
      gainPct: principal > 0 ? (gain / principal) * 100 : 0,
      pctOfCdi: benchGain > 0.005 ? (gain / benchGain) * 100 : null,
    },
    reserve: {
      hasReserve: reserveItems.length > 0,
      net: reserveNet,
      monthlyExpense,
      coverageMonths: monthlyExpense > 0 ? reserveNet / monthlyExpense : null,
    },
    projection,
    indicators,
    ratesStale: !sync.ok || cdi.length === 0,
  };
}

/* --------------------------------- gravação -------------------------------- */

export interface InvestmentInput {
  name: string;
  institution: string | null;
  kind: InvestmentKind;
  indexer: Indexer;
  /** pós-fixado: % do CDI; prefixado: % a.a.; IPCA+: taxa real % a.a. */
  rate: number;
  liquidity: "daily" | "maturity";
  startDate: string;
  maturityDate: string | null;
  isEmergency: boolean;
  taxExempt: boolean;
}

export async function createInvestment(
  familyId: string,
  createdBy: string,
  input: InvestmentInput,
  initialAmount: number,
  /** data real da aplicação, só para IR/IOF do saldo inicial (opcional) */
  initialTaxDate: string | null = null,
) {
  const [row] = await sql<{ id: string }[]>`
    insert into fin_family.investments
      (family_id, name, institution, kind, indexer, rate, liquidity, start_date, maturity_date,
       is_emergency, tax_exempt, created_by)
    values (
      ${familyId}, ${input.name}, ${input.institution}, ${input.kind}, ${input.indexer}, ${input.rate},
      ${input.liquidity}, ${input.startDate}, ${input.maturityDate}, ${input.isEmergency},
      ${input.taxExempt}, ${createdBy}
    )
    returning id
  `;
  if (initialAmount > 0) {
    await sql`
      insert into fin_family.investment_movements
        (family_id, investment_id, move_date, kind, amount, note, tax_date, created_by)
      values (${familyId}, ${row.id}, ${input.startDate}, 'deposit', ${initialAmount}, 'Saldo inicial', ${initialTaxDate}, ${createdBy})
    `;
  }
}

export async function updateInvestment(familyId: string, id: string, input: InvestmentInput) {
  await sql`
    update fin_family.investments
    set name = ${input.name}, institution = ${input.institution}, kind = ${input.kind},
        indexer = ${input.indexer}, rate = ${input.rate}, liquidity = ${input.liquidity}, maturity_date = ${input.maturityDate},
        is_emergency = ${input.isEmergency}, tax_exempt = ${input.taxExempt}
    where family_id = ${familyId} and id = ${id}
  `;
}

export async function removeInvestment(familyId: string, id: string) {
  await sql`delete from fin_family.investments where family_id = ${familyId} and id = ${id}`;
}

async function assertOwned(familyId: string, investmentId: string) {
  const [row] = await sql<{ id: string }[]>`
    select id from fin_family.investments where id = ${investmentId} and family_id = ${familyId}
  `;
  if (!row) throw new Error("Aplicação não encontrada.");
}

export async function addMovement(data: {
  familyId: string;
  investmentId: string;
  date: string;
  kind: "deposit" | "withdrawal";
  amount: number;
  note: string | null;
  createdBy: string;
}) {
  await assertOwned(data.familyId, data.investmentId);
  await sql`
    insert into fin_family.investment_movements
      (family_id, investment_id, move_date, kind, amount, note, created_by)
    values (${data.familyId}, ${data.investmentId}, ${data.date}, ${data.kind}, ${data.amount}, ${data.note}, ${data.createdBy})
  `;
}

export async function removeMovement(familyId: string, id: string) {
  await sql`delete from fin_family.investment_movements where family_id = ${familyId} and id = ${id}`;
}

export async function saveCheckpoint(data: {
  familyId: string;
  investmentId: string;
  date: string;
  grossBalance: number;
  createdBy: string;
}) {
  await assertOwned(data.familyId, data.investmentId);
  await sql`
    insert into fin_family.investment_checkpoints
      (family_id, investment_id, check_date, gross_balance, created_by)
    values (${data.familyId}, ${data.investmentId}, ${data.date}, ${data.grossBalance}, ${data.createdBy})
    on conflict (investment_id, check_date)
    do update set gross_balance = excluded.gross_balance, created_by = excluded.created_by
  `;
}

export async function removeCheckpoint(familyId: string, id: string) {
  await sql`delete from fin_family.investment_checkpoints where family_id = ${familyId} and id = ${id}`;
}
