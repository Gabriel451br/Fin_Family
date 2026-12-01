/**
 * Cálculo de rentabilidade de aplicações pós-fixadas (% do CDI) por marcação
 * na curva. Tudo aqui é ESTIMATIVA: usa o CDI diário publicado pelo Banco
 * Central, não a cota/saldo oficial da instituição. O saldo real informado
 * pelo usuário (checkpoint) recalibra a estimativa.
 *
 * Arquivo sem dependências para poder ser testado isoladamente.
 */

export type InvestmentKind =
  | "cdb"
  | "rdb"
  | "lci"
  | "lca"
  | "tesouro_selic"
  | "tesouro_ipca"
  | "tesouro_pre"
  | "fundo_di"
  | "poupanca"
  | "acao"
  | "fii"
  | "etf"
  | "outro";

export interface Movement {
  id: string;
  date: string;
  kind: "deposit" | "withdrawal";
  amount: number;
  note: string | null;
  /**
   * Só para IR/IOF: data em que esse dinheiro foi aplicado de verdade (quando o saldo inicial
   * já existia antes de começarmos a contar o rendimento). Sem ela vale a data do movimento.
   */
  taxDate?: string | null;
}

export interface Checkpoint {
  id: string;
  date: string;
  grossBalance: number;
}

/** CDI diário (% ao dia, como publica o Banco Central), em ordem crescente de data. */
export interface CdiPoint {
  date: string;
  /** ex: 0.050788 = 0,050788% ao dia */
  rate: number;
}

export interface Valuation {
  /** saldo bruto estimado */
  gross: number;
  /** valor aplicado que ainda está no saldo (aportes − resgates proporcionais) */
  principal: number;
  /** rendimento bruto acumulado do saldo atual */
  gain: number;
  gainPct: number;
  iof: number;
  ir: number;
  /** saldo líquido estimado de IOF e IR se resgatasse hoje */
  net: number;
  /** quanto os mesmos aportes teriam rendido a 100% do CDI (referência) */
  benchGain: number;
  /** rendimento do saldo como % do que o CDI 100% teria rendido nos mesmos aportes */
  pctOfCdi: number | null;
  /** data do saldo real usado para recalibrar, se houver */
  calibratedAt: string | null;
  /** dias úteis sem CDI publicado em que usamos a última taxa conhecida */
  extrapolatedDays: number;
}

const IOF_TABLE = [
  96, 93, 90, 86, 83, 80, 76, 73, 70, 66, 63, 60, 56, 53, 50, 46, 43, 40, 36, 33, 30, 26, 23, 20,
  16, 13, 10, 6, 3,
]; // dias 1..29 (% do rendimento); a partir do dia 30 não há IOF

export function iofRate(ageDays: number) {
  if (ageDays < 1) return 0.96;
  return ageDays <= IOF_TABLE.length ? IOF_TABLE[ageDays - 1] / 100 : 0;
}

/** Tabela regressiva do IR sobre renda fixa. */
export function irRate(ageDays: number) {
  if (ageDays <= 180) return 0.225;
  if (ageDays <= 360) return 0.2;
  if (ageDays <= 720) return 0.175;
  return 0.15;
}

function dayMs(iso: string) {
  return Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
}

export function daysBetween(a: string, b: string) {
  return Math.round((dayMs(b) - dayMs(a)) / 86_400_000);
}

function addDays(iso: string, n: number) {
  const d = new Date(dayMs(iso) + n * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function isWeekday(iso: string) {
  const dow = new Date(dayMs(iso)).getUTCDay();
  return dow !== 0 && dow !== 6;
}

interface Lot {
  /** data em que o lote começa a render */
  date: string;
  /** data usada para a idade do IR/IOF */
  taxDate: string;
  principal: number;
  value: number;
}

type Event =
  | { date: string; type: "deposit"; amount: number; taxDate: string }
  | { date: string; type: "withdrawal"; amount: number }
  | { date: string; type: "checkpoint"; amount: number };

/**
 * Rende os aportes dia a dia pelo CDI × percentual contratado.
 * Convenção: um aporte feito no dia t passa a render a partir do dia seguinte.
 */
function simulate(
  movements: Movement[],
  checkpoint: Checkpoint | null,
  cdi: CdiPoint[],
  ratePct: number,
  asOf: string,
) {
  const events: Event[] = movements
    .filter((m) => m.date <= asOf)
    .map((m): Event =>
      m.kind === "deposit"
        ? { date: m.date, type: "deposit", amount: m.amount, taxDate: m.taxDate ?? m.date }
        : { date: m.date, type: "withdrawal", amount: m.amount },
    );
  if (checkpoint && checkpoint.date <= asOf) {
    events.push({ date: checkpoint.date, type: "checkpoint", amount: checkpoint.grossBalance });
  }
  // na mesma data: aportes/resgates antes da calibragem (o saldo real já considera tudo do dia)
  const order = { deposit: 0, withdrawal: 1, checkpoint: 2 } as const;
  events.sort((a, b) => a.date.localeCompare(b.date) || order[a.type] - order[b.type]);

  const lots: Lot[] = [];
  let extrapolatedDays = 0;
  if (events.length === 0) return { lots, extrapolatedDays };

  const first = events[0].date;
  const lastCdi = cdi.length ? cdi[cdi.length - 1] : null;

  // dias de rendimento: dias do CDI publicado + dias úteis seguintes com a última taxa
  const days: Array<{ date: string; rate: number; extrapolated: boolean }> = [];
  for (const p of cdi) if (p.date > first && p.date <= asOf) days.push({ ...p, extrapolated: false });
  if (lastCdi) {
    for (let d = addDays(lastCdi.date, 1); d <= asOf; d = addDays(d, 1)) {
      if (d > first && isWeekday(d)) days.push({ date: d, rate: lastCdi.rate, extrapolated: true });
    }
  }

  let ei = 0;
  const apply = (e: Event) => {
    if (e.type === "deposit") {
      lots.push({ date: e.date, taxDate: e.taxDate, principal: e.amount, value: e.amount });
    } else if (e.type === "withdrawal") {
      const total = lots.reduce((s, l) => s + l.value, 0);
      if (total <= 0 || e.amount >= total) {
        lots.length = 0;
      } else {
        const keep = 1 - e.amount / total;
        for (const l of lots) {
          l.principal *= keep;
          l.value *= keep;
        }
      }
    } else {
      const total = lots.reduce((s, l) => s + l.value, 0);
      if (total > 0) {
        const k = e.amount / total;
        for (const l of lots) l.value *= k;
      } else if (e.amount > 0) {
        lots.push({ date: e.date, taxDate: e.date, principal: e.amount, value: e.amount });
      }
    }
  };

  for (const day of days) {
    while (ei < events.length && events[ei].date < day.date) apply(events[ei++]);
    const factor = 1 + (day.rate / 100) * (ratePct / 100);
    for (const l of lots) l.value *= factor;
    if (day.extrapolated) extrapolatedDays += 1;
  }
  while (ei < events.length) apply(events[ei++]);
  return { lots, extrapolatedDays };
}

export function valueInvestment(args: {
  movements: Movement[];
  checkpoint: Checkpoint | null;
  cdi: CdiPoint[];
  /** % do CDI contratado (100 = 100% do CDI) */
  ratePct: number;
  taxExempt: boolean;
  asOf: string;
}): Valuation {
  const { movements, checkpoint, cdi, ratePct, taxExempt, asOf } = args;
  const { lots, extrapolatedDays } = simulate(movements, checkpoint, cdi, ratePct, asOf);

  const gross = lots.reduce((s, l) => s + l.value, 0);
  const principal = lots.reduce((s, l) => s + l.principal, 0);
  const gain = gross - principal;

  let iof = 0;
  let ir = 0;
  if (!taxExempt) {
    for (const l of lots) {
      const lotGain = Math.max(0, l.value - l.principal);
      const age = daysBetween(l.taxDate, asOf);
      const lotIof = lotGain * iofRate(age);
      iof += lotIof;
      ir += (lotGain - lotIof) * irRate(age);
    }
  }

  // referência: os mesmos aportes a 100% do CDI, sem recalibrar
  const bench = simulate(movements, null, cdi, 100, asOf);
  const benchGain =
    bench.lots.reduce((s, l) => s + l.value, 0) - bench.lots.reduce((s, l) => s + l.principal, 0);

  return {
    gross,
    principal,
    gain,
    gainPct: principal > 0 ? (gain / principal) * 100 : 0,
    iof,
    ir,
    net: gross - iof - ir,
    benchGain,
    pctOfCdi: benchGain > 0.005 ? (gain / benchGain) * 100 : null,
    calibratedAt: checkpoint && checkpoint.date <= asOf ? checkpoint.date : null,
    extrapolatedDays,
  };
}

/** Taxa anual efetiva (% a.a.) de um CDI diário (% ao dia), em 252 dias úteis. */
export function annualizeDaily(dailyPct: number, ratePct = 100) {
  return (Math.pow(1 + (dailyPct / 100) * (ratePct / 100), 252) - 1) * 100;
}

/** Saldo projetado daqui a `months` meses mantendo a taxa atual e sem novos aportes. */
export function projectBalance(gross: number, annualPct: number, months: number) {
  return gross * Math.pow(1 + annualPct / 100, months / 12);
}

/** IPCA acumulado (%) a partir de variações mensais (%), ex: últimos 12 meses. */
export function accumulate(monthlyPct: number[]) {
  return (monthlyPct.reduce((acc, v) => acc * (1 + v / 100), 1) - 1) * 100;
}
