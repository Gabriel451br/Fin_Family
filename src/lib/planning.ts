/**
 * Planejamento: perfil do investidor, alocação estratégica por classe (nunca por ativo),
 * projeção de metas e passos para chegar lá.
 *
 * Conteúdo educativo. Os percentuais são um ponto de partida por prazo e perfil, com um ajuste
 * pequeno e explicado pelo cenário (Selic e IPCA esperados na pesquisa Focus do Banco Central).
 * As projeções usam só o rendimento básico de renda fixa: não prometem ganho extra de risco.
 */

import { addMonthsISO, formatCurrency, formatMonth, formatPercent, monthsBetween } from "@/lib/format";

export const RESERVE_GOAL_MONTHS = 6;

/* ------------------------------- perfil ------------------------------- */

export type InvestorProfileKind = "conservador" | "moderado" | "arrojado";

export const PROFILE_LABELS: Record<InvestorProfileKind, string> = {
  conservador: "Conservador",
  moderado: "Moderado",
  arrojado: "Arrojado",
};

export const PROFILE_TEXT: Record<InvestorProfileKind, string> = {
  conservador:
    "Prefere previsibilidade e não quer ver o saldo cair. Renda fixa é a base, com pouca ou nenhuma oscilação.",
  moderado:
    "Aceita alguma oscilação em troca de mais retorno no longo prazo, com a maior parte ainda em renda fixa.",
  arrojado:
    "Tolera quedas fortes sem vender no susto e tem prazo longo. Mais espaço para renda variável e exterior.",
};

export interface ProfileQuestion {
  id: string;
  title: string;
  options: Array<{ label: string; points: number }>;
}

export const PROFILE_QUESTIONS: ProfileQuestion[] = [
  {
    id: "prazo",
    title: "Quando você deve usar a maior parte desse dinheiro?",
    options: [
      { label: "Em até 2 anos", points: 0 },
      { label: "Entre 2 e 5 anos", points: 1 },
      { label: "Entre 5 e 10 anos", points: 2 },
      { label: "Depois de 10 anos", points: 3 },
    ],
  },
  {
    id: "queda",
    title: "Seus investimentos caíram 20% em um mês. O que você faz?",
    options: [
      { label: "Resgato tudo para não perder mais", points: 0 },
      { label: "Resgato uma parte", points: 1 },
      { label: "Não mexo e espero", points: 2 },
      { label: "Aproveito para investir mais", points: 3 },
    ],
  },
  {
    id: "objetivo",
    title: "O que mais importa para você?",
    options: [
      { label: "Não perder dinheiro em nenhum momento", points: 0 },
      { label: "Ganhar um pouco acima da inflação", points: 1 },
      { label: "Crescer, aceitando altos e baixos", points: 2 },
      { label: "Crescer o máximo, mesmo com quedas fortes", points: 3 },
    ],
  },
  {
    id: "reserva",
    title: "Quantos meses de despesas você tem guardados para emergência?",
    options: [
      { label: "Nenhum", points: 0 },
      { label: "Até 3 meses", points: 1 },
      { label: "De 3 a 6 meses", points: 2 },
      { label: "Mais de 6 meses", points: 3 },
    ],
  },
  {
    id: "experiencia",
    title: "Em que você já investiu?",
    options: [
      { label: "Só poupança ou nada ainda", points: 0 },
      { label: "Renda fixa (CDB, Tesouro, caixinha)", points: 1 },
      { label: "Já tive fundos, ações ou FIIs", points: 2 },
      { label: "Invisto em renda variável há anos", points: 3 },
    ],
  },
  {
    id: "renda",
    title: "Como é a sua renda?",
    options: [
      { label: "Instável, varia muito", points: 0 },
      { label: "Varia um pouco", points: 1 },
      { label: "Estável", points: 2 },
      { label: "Estável e sobra todo mês", points: 3 },
    ],
  },
];

/** respostas: id da pergunta → índice da opção escolhida */
export type ProfileAnswers = Record<string, number>;

export interface ProfileResult {
  score: number;
  profile: InvestorProfileKind;
  /** motivo de o perfil ter sido limitado, apesar da pontuação */
  limitedBy: string | null;
}

/** null se faltar resposta ou se alguma for inválida. */
export function scoreProfile(answers: ProfileAnswers): ProfileResult | null {
  let points = 0;
  let max = 0;
  for (const q of PROFILE_QUESTIONS) {
    const option = q.options[answers[q.id]];
    if (!option) return null;
    points += option.points;
    max += Math.max(...q.options.map((o) => o.points));
  }
  const score = Math.round((points / max) * 100);
  const byScore: InvestorProfileKind =
    score < 40 ? "conservador" : score < 72 ? "moderado" : "arrojado";

  // capacidade de risco vem antes da vontade: prazo curto, venda no susto ou falta de reserva limitam
  if (byScore !== "conservador" && answers.prazo === 0) {
    return { score, profile: "conservador", limitedBy: "o prazo é curto (até 2 anos)" };
  }
  if (byScore !== "conservador" && answers.queda === 0) {
    return { score, profile: "conservador", limitedBy: "você resgataria tudo em uma queda" };
  }
  if (byScore === "arrojado" && answers.reserva <= 1) {
    return { score, profile: "moderado", limitedBy: "a reserva de emergência ainda está curta" };
  }
  return { score, profile: byScore, limitedBy: null };
}

/* ------------------------------ alocação ------------------------------ */

export type AssetBucket = "pos" | "pre" | "inflacao" | "acoes" | "fii" | "exterior";

export const BUCKETS: AssetBucket[] = ["pos", "inflacao", "pre", "acoes", "fii", "exterior"];

export const BUCKET_LABELS: Record<AssetBucket, string> = {
  pos: "Pós-fixado (CDI/Selic)",
  inflacao: "Inflação (IPCA+)",
  pre: "Prefixado",
  acoes: "Ações Brasil",
  fii: "Fundos imobiliários",
  exterior: "Exterior",
};

export const BUCKET_ROLE: Record<AssetBucket, string> = {
  pos: "Estabilidade e dinheiro disponível",
  inflacao: "Protege o poder de compra no longo prazo",
  pre: "Trava a taxa de hoje; ganha se os juros caírem",
  acoes: "Crescimento, com oscilação forte",
  fii: "Renda de imóveis, com oscilação",
  exterior: "Diversifica fora do Brasil e protege em dólar",
};

export type Allocation = Record<AssetBucket, number>;

export type Horizon = "reserve" | "short" | "medium" | "long" | "very_long";

export const HORIZON_LABELS: Record<Horizon, string> = {
  reserve: "Reserva de emergência",
  short: "Até 2 anos (viagem, troca de carro)",
  medium: "2 a 5 anos (entrada do imóvel)",
  long: "5 a 10 anos (faculdade, casa)",
  very_long: "Mais de 10 anos (aposentadoria)",
};

const mix = (
  pos: number,
  inflacao: number,
  pre: number,
  acoes: number,
  fii: number,
  exterior: number,
): Allocation => ({ pos, inflacao, pre, acoes, fii, exterior });

const BASE: Record<Horizon, Record<InvestorProfileKind, Allocation>> = {
  reserve: {
    conservador: mix(100, 0, 0, 0, 0, 0),
    moderado: mix(100, 0, 0, 0, 0, 0),
    arrojado: mix(100, 0, 0, 0, 0, 0),
  },
  short: {
    conservador: mix(100, 0, 0, 0, 0, 0),
    moderado: mix(90, 0, 10, 0, 0, 0),
    arrojado: mix(80, 0, 20, 0, 0, 0),
  },
  medium: {
    conservador: mix(65, 25, 10, 0, 0, 0),
    moderado: mix(50, 25, 10, 5, 5, 5),
    arrojado: mix(35, 25, 10, 10, 10, 10),
  },
  long: {
    conservador: mix(45, 35, 10, 0, 5, 5),
    moderado: mix(30, 30, 10, 10, 10, 10),
    arrojado: mix(15, 25, 10, 20, 10, 20),
  },
  very_long: {
    conservador: mix(35, 40, 5, 5, 5, 10),
    moderado: mix(20, 35, 5, 15, 10, 15),
    arrojado: mix(10, 20, 5, 30, 10, 25),
  },
};

export function horizonFor(months: number): Horizon {
  if (months <= 24) return "short";
  if (months <= 60) return "medium";
  if (months <= 120) return "long";
  return "very_long";
}

export interface Scenario {
  selicNow: number | null;
  ipca12m: number | null;
  /** mediana da pesquisa Focus por ano (fim do ano) */
  focus: Array<{ year: number; selic: number | null; ipca: number | null }>;
  /** data da pesquisa Focus usada */
  focusDate: string | null;
}

/** Selic e IPCA esperados para o fim do ano que vem (ou o ano mais próximo disponível). */
export function outlook(s: Scenario, currentYear: number) {
  const next = s.focus.find((f) => f.year === currentYear + 1) ?? s.focus[0];
  return { year: next?.year ?? null, selic: next?.selic ?? null, ipca: next?.ipca ?? null };
}

export interface AllocationResult {
  allocation: Allocation;
  base: Allocation;
  /** por que o cenário mudou (ou não) os percentuais */
  notes: string[];
}

const TILT = 5;

/** Alocação de referência: prazo + perfil, com no máximo 5 pontos de ajuste por sinal do cenário. */
export function allocationFor(
  profile: InvestorProfileKind,
  horizon: Horizon,
  scenario: Scenario,
  currentYear: number,
): AllocationResult {
  const base = BASE[horizon][profile];
  const allocation = { ...base };
  const notes: string[] = [];
  const move = (from: AssetBucket, to: AssetBucket) => {
    const amount = Math.min(TILT, allocation[from]);
    allocation[from] -= amount;
    allocation[to] += amount;
    return amount;
  };

  // reserva e curto prazo não seguem cenário: precisam estar disponíveis
  if (horizon === "reserve" || horizon === "short") {
    notes.push("Prazo curto não muda com o cenário: o que importa é o dinheiro estar disponível.");
    return { allocation, base, notes };
  }

  const next = outlook(scenario, currentYear);
  if (scenario.selicNow !== null && next.selic !== null) {
    const change = next.selic - scenario.selicNow;
    const path = `de ${formatPercent(scenario.selicNow)} para ${formatPercent(next.selic)} no fim de ${next.year}`;
    if (change <= -1) {
      const moved = move("pos", "pre");
      if (moved) {
        notes.push(`O mercado espera Selic em queda, ${path}: +${moved} pontos em prefixado, para travar parte da taxa de hoje.`);
      }
    } else if (change >= 0.5) {
      const moved = move("pre", "pos");
      if (moved) {
        notes.push(`O mercado espera Selic em alta, ${path}: +${moved} pontos em pós-fixado, que acompanha os juros.`);
      }
    } else {
      notes.push(`O mercado espera Selic parecida com a de hoje, ${path}: sem ajuste por juros.`);
    }
  }
  if (scenario.selicNow !== null && next.ipca !== null) {
    const real = ((1 + scenario.selicNow / 100) / (1 + next.ipca / 100) - 1) * 100;
    if (real >= 6 && allocation.acoes >= 10) {
      const moved = move("acoes", "inflacao");
      notes.push(`O juro acima da inflação está alto (cerca de ${formatPercent(real, 1)} ao ano): +${moved} pontos em IPCA+, tirados de ações.`);
    }
  }
  if (notes.length === 0) notes.push("Sem dados do cenário agora: percentuais só pelo prazo e perfil.");
  return { allocation, base, notes };
}

/* ------------------------------ simulação ------------------------------ */

/** Rendimento básico acima da inflação, já com 15% de IR, % a.a. Limitado a 0–4 por prudência. */
export function baseRealRate(s: Scenario, currentYear: number): number {
  const next = outlook(s, currentYear);
  const selics = [s.selicNow, next.selic].filter((v): v is number => v !== null);
  const ipca = next.ipca ?? s.ipca12m;
  if (selics.length === 0 || ipca === null) return 3;
  const nominal = (selics.reduce((a, b) => a + b, 0) / selics.length) * 0.85;
  const real = ((1 + nominal / 100) / (1 + ipca / 100) - 1) * 100;
  return Math.round(Math.min(4, Math.max(0, real)) * 10) / 10;
}

const monthly = (annualPct: number) => Math.pow(1 + annualPct / 100, 1 / 12) - 1;

/** Valor no futuro com aportes no fim de cada mês. */
export function futureValue(initial: number, perMonth: number, annualPct: number, months: number) {
  const r = monthly(annualPct);
  const growth = Math.pow(1 + r, months);
  return initial * growth + (r === 0 ? perMonth * months : (perMonth * (growth - 1)) / r);
}

/** Aporte mensal para chegar em `target`; 0 se o que já existe basta, null se não há mais prazo. */
export function requiredMonthly(target: number, initial: number, annualPct: number, months: number) {
  if (initial >= target) return 0;
  if (months <= 0) return null;
  const r = monthly(annualPct);
  const growth = Math.pow(1 + r, months);
  const gap = target - initial * growth;
  if (gap <= 0) return 0;
  return r === 0 ? gap / months : (gap * r) / (growth - 1);
}

/** Meses até chegar em `target`; null se não chega em 80 anos. */
export function monthsToReach(target: number, initial: number, perMonth: number, annualPct: number) {
  const r = monthly(annualPct);
  let value = initial;
  for (let m = 0; m <= 960; m++) {
    if (value >= target - 0.005) return m;
    value = value * (1 + r) + perMonth;
  }
  return null;
}

export function formatMonths(months: number) {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const y = years > 0 ? `${years} ${years === 1 ? "ano" : "anos"}` : "";
  const m = rest > 0 ? `${rest} ${rest === 1 ? "mês" : "meses"}` : "";
  return [y, m].filter(Boolean).join(" e ") || "agora";
}

/* -------------------------------- metas -------------------------------- */

export type GoalKind = "reserve" | "travel" | "car" | "home" | "education" | "retirement" | "other";

export const GOAL_KIND_LABELS: Record<GoalKind, string> = {
  reserve: "Reserva de emergência",
  travel: "Viagem",
  car: "Carro",
  home: "Casa",
  education: "Educação",
  retirement: "Aposentadoria",
  other: "Outra",
};

export interface Goal {
  id: string;
  name: string;
  kind: GoalKind;
  /** em dinheiro de hoje */
  target: number;
  targetDate: string;
  saved: number;
  monthly: number;
}

export interface GoalPlan {
  months: number;
  /** % já guardado */
  progress: number;
  /** quanto terá na data, em dinheiro de hoje */
  projected: number;
  required: number | null;
  status: "done" | "on_track" | "behind" | "late";
  horizon: Horizon;
  /** quando chega mantendo o aporte atual */
  reachMonth: string | null;
}

export function planGoal(goal: Goal, monthStart: string, realRate: number): GoalPlan {
  const months = Math.max(0, monthsBetween(monthStart, goal.targetDate));
  const projected = futureValue(goal.saved, goal.monthly, realRate, months);
  const required = requiredMonthly(goal.target, goal.saved, realRate, months);
  const reach = monthsToReach(goal.target, goal.saved, goal.monthly, realRate);
  const done = goal.saved >= goal.target;
  return {
    months,
    progress: Math.min(100, (goal.saved / goal.target) * 100),
    projected,
    required,
    status: done
      ? "done"
      : months === 0
        ? "late"
        : required !== null && goal.monthly >= required - 0.01
          ? "on_track"
          : "behind",
    horizon: goal.kind === "reserve" ? "reserve" : horizonFor(months),
    reachMonth: reach === null ? null : addMonthsISO(monthStart, reach),
  };
}

export interface GoalContext {
  currency: string;
  monthStart: string;
  realRate: number;
  profile: InvestorProfileKind | null;
  scenario: Scenario;
  /** meses de despesa cobertos pela reserva; null = sem reserva cadastrada */
  reserveMonths: number | null;
  /** sobra mensal menos o que já vai para as outras metas */
  available: number;
  payday: number | null;
  /** parcela que termina antes da data da meta e libera dinheiro */
  freeing: { name: string; lastMonth: string; amount: number } | null;
}

export interface Step {
  title: string;
  text: string;
}

/** O caminho até a meta, na ordem em que deve ser feito. */
export function goalSteps(goal: Goal, plan: GoalPlan, ctx: GoalContext): Step[] {
  const money = (v: number) => formatCurrency(v, ctx.currency);
  if (plan.status === "done") {
    return [
      {
        title: "Meta alcançada",
        text: "Mantenha o dinheiro em pós-fixado até usar e direcione o aporte para a próxima meta.",
      },
    ];
  }
  const steps: Step[] = [];

  if (goal.kind !== "reserve" && (ctx.reserveMonths ?? 0) < 3) {
    steps.push({
      title: "Antes, monte a reserva de emergência",
      text: `Junte pelo menos 3 meses de despesas (o ideal são ${RESERVE_GOAL_MONTHS}). Sem ela, um imprevisto tira dinheiro desta meta.`,
    });
  }

  if (plan.required === null) {
    steps.push({
      title: "Escolha uma nova data",
      text:
        plan.reachMonth && goal.monthly > 0
          ? `O prazo chegou e faltam ${money(goal.target - goal.saved)}. Com ${money(goal.monthly)} por mês você chega em ${formatMonth(plan.reachMonth)}.`
          : `O prazo chegou e faltam ${money(goal.target - goal.saved)}. Defina outra data e um valor por mês.`,
    });
    return steps;
  }

  const when = ctx.payday ? `no dia ${ctx.payday}, quando cai sua principal receita` : "no dia em que você recebe";
  if (plan.status === "on_track") {
    steps.push({
      title: `Continue com ${money(goal.monthly)} por mês`,
      text: `Está no ritmo. Programe a transferência ${when}, para não depender de sobrar no fim do mês.`,
    });
  } else {
    steps.push({
      title: `Guarde ${money(plan.required)} por mês`,
      text:
        goal.monthly > 0
          ? `Hoje são ${money(goal.monthly)}: faltam ${money(plan.required - goal.monthly)} por mês. Programe a transferência ${when}.`
          : `Programe a transferência ${when}, para não depender de sobrar no fim do mês.`,
    });
    if (plan.required > Math.max(0, ctx.available)) {
      const possible = Math.max(0, ctx.available);
      const alternative =
        possible > 0 ? monthsToReach(goal.target, goal.saved, possible, ctx.realRate) : null;
      steps.push({
        title: "Ajuste a meta ao que cabe no bolso",
        text:
          possible > 0
            ? `Sobram cerca de ${money(possible)} por mês. ${
                alternative !== null
                  ? `Com esse valor você chega em ${formatMonth(addMonthsISO(ctx.monthStart, alternative))}; para manter a data, `
                  : "Para manter a data, "
              }corte ${money(plan.required - possible)} por mês das despesas ou reduza o valor da meta.`
            : "Hoje não sobra dinheiro no mês. Comece pelas dicas de gastos do Painel e depois volte para definir o aporte.",
      });
    }
  }

  if (ctx.freeing) {
    steps.push({
      title: `Use a parcela que termina em ${formatMonth(ctx.freeing.lastMonth)}`,
      text: `${ctx.freeing.name} libera ${money(ctx.freeing.amount)} por mês. Some esse valor ao aporte no mês seguinte.`,
    });
  }

  if (plan.horizon === "reserve" || plan.horizon === "short") {
    steps.push({
      title: "Deixe em pós-fixado com resgate rápido",
      text: "O prazo é curto: evite qualquer coisa que possa cair ou que prenda o dinheiro além da data.",
    });
  } else if (ctx.profile) {
    const { allocation } = allocationFor(
      ctx.profile,
      plan.horizon,
      ctx.scenario,
      Number(ctx.monthStart.slice(0, 4)),
    );
    const parts = BUCKETS.filter((b) => allocation[b] > 0)
      .map((b) => `${allocation[b]}% ${BUCKET_LABELS[b]}`)
      .join(", ");
    steps.push({ title: "Divida o aporte entre as classes", text: `${parts}.` });
    steps.push({
      title: `Reduza o risco a partir de ${formatMonth(addMonthsISO(goal.targetDate, -24))}`,
      text: "Nos 2 últimos anos, passe aos poucos para pós-fixado, para uma queda não atrapalhar a data.",
    });
  } else {
    steps.push({
      title: "Faça o teste de perfil",
      text: "Com ele o app sugere quanto colocar em cada classe para o prazo desta meta.",
    });
  }

  // próximo marco: 25, 50, 75 ou 100%
  const next = [25, 50, 75, 100].find((p) => plan.progress < p) ?? 100;
  const contribution = Math.max(goal.monthly, plan.required);
  const months = monthsToReach((goal.target * next) / 100, goal.saved, contribution, ctx.realRate);
  if (months !== null && months > 0) {
    steps.push({
      title: `Próximo marco: ${next}% em ${formatMonth(addMonthsISO(ctx.monthStart, months))}`,
      text: `São ${money((goal.target * next) / 100)} guardados, com ${money(contribution)} por mês. Atualize aqui o valor guardado.`,
    });
  }
  return steps;
}

/* ------------------------- dicas de investimento ------------------------- */

export interface HoldingSummary {
  name: string;
  bucket: AssetBucket;
  value: number;
  institution: string | null;
  isEmergency: boolean;
  /** só no vencimento */
  locked: boolean;
  maturityDate: string | null;
  /** % do CDI equivalente, já considerando isenção de IR (só pós-fixado) */
  cdiEquivalent: number | null;
  /** RDB, CDB, LCI e LCA: cobertos pelo FGC */
  fgc: boolean;
}

export interface InvestmentTip {
  id: string;
  title: string;
  text: string;
}

const FGC_LIMIT = 250_000;

/** Soma por classe, sem a reserva de emergência (ela tem outro papel). */
export function currentAllocation(holdings: HoldingSummary[]) {
  const values: Allocation = mix(0, 0, 0, 0, 0, 0);
  for (const h of holdings) if (!h.isEmergency) values[h.bucket] += h.value;
  const total = BUCKETS.reduce((s, b) => s + values[b], 0);
  const pct = { ...values };
  for (const b of BUCKETS) pct[b] = total > 0 ? (values[b] / total) * 100 : 0;
  return { values, pct, total };
}

export function buildInvestmentTips(args: {
  currency: string;
  today: string;
  holdings: HoldingSummary[];
  reserveMonths: number | null;
  target: Allocation | null;
}): InvestmentTip[] {
  const { holdings, target } = args;
  const money = (v: number) => formatCurrency(v, args.currency);
  const tips: InvestmentTip[] = [];

  if (args.reserveMonths === null || args.reserveMonths < RESERVE_GOAL_MONTHS) {
    tips.push({
      id: "reserve",
      title: args.reserveMonths === null ? "Comece pela reserva de emergência" : "Complete a reserva primeiro",
      text:
        args.reserveMonths === null
          ? `Marque a aplicação que é sua reserva em Investimentos. A referência são ${RESERVE_GOAL_MONTHS} meses de despesas em pós-fixado com resgate no dia.`
          : `Ela cobre ${args.reserveMonths.toFixed(1).replace(".", ",")} meses de despesas; a referência são ${RESERVE_GOAL_MONTHS}. Novos aportes vão para ela antes de assumir risco.`,
    });
  }

  for (const h of holdings.filter((x) => x.isEmergency && x.locked)) {
    tips.push({
      id: `locked-${h.name}`,
      title: `${h.name} é reserva, mas só resgata no vencimento`,
      text: "Reserva precisa estar disponível no mesmo dia. Prefira uma aplicação com liquidez diária para essa parte.",
    });
  }

  const soon = holdings
    .filter((h) => h.maturityDate && h.maturityDate >= args.today)
    .map((h) => ({ h, days: Math.round((Date.parse(h.maturityDate!) - Date.parse(args.today)) / 86_400_000) }))
    .filter((x) => x.days <= 60);
  for (const { h, days } of soon) {
    tips.push({
      id: `due-${h.name}`,
      title: `${h.name} vence em ${days} ${days === 1 ? "dia" : "dias"}`,
      text: `São ${money(h.value)}. Já decida o destino, para não ficar parado na conta.`,
    });
  }

  for (const h of holdings.filter((x) => x.cdiEquivalent !== null && x.cdiEquivalent < 95 && x.value > 0)) {
    tips.push({
      id: `low-${h.name}`,
      title: `${h.name} rende abaixo do CDI`,
      text: `Equivale a cerca de ${formatPercent(h.cdiEquivalent!, 0)} do CDI. Há pós-fixados simples que pagam perto de 100%: compare antes do próximo aporte.`,
    });
  }

  const byBank = new Map<string, number>();
  for (const h of holdings) {
    if (h.fgc && h.institution) byBank.set(h.institution, (byBank.get(h.institution) ?? 0) + h.value);
  }
  for (const [bank, value] of byBank) {
    if (value > FGC_LIMIT) {
      tips.push({
        id: `fgc-${bank}`,
        title: `Mais de ${money(FGC_LIMIT)} em ${bank}`,
        text: "O FGC garante até esse valor por CPF em cada conglomerado financeiro. Divida o que passar entre instituições.",
      });
    }
  }

  const { pct, total } = currentAllocation(holdings);
  if (target && total > 0) {
    const gaps = BUCKETS.map((b) => ({ b, gap: pct[b] - target[b] })).sort((x, y) => y.gap - x.gap);
    const over = gaps[0];
    const under = gaps[gaps.length - 1];
    if (over.gap >= 10 && under.gap <= -10) {
      tips.push({
        id: "rebalance",
        title: `${BUCKET_LABELS[under.b]} abaixo da referência`,
        text: `Você tem ${formatPercent(pct[under.b], 0)} e a referência é ${target[under.b]}%, enquanto ${BUCKET_LABELS[over.b]} passa em ${formatPercent(over.gap, 0)}. Corrija com os próximos aportes, sem precisar vender (e pagar imposto) agora.`,
      });
    } else {
      tips.push({
        id: "balanced",
        title: "Carteira perto da referência",
        text: "Nenhuma classe está 10 pontos fora. Revise a cada 6 meses ou quando a vida mudar.",
      });
    }
  }
  return tips;
}
