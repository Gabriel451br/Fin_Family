/**
 * Dicas de gastos do Painel: lê o perfil de gastos e recebimentos da família e devolve poucas
 * dicas, em ordem de importância, sempre com o número que motivou cada uma.
 *
 * As referências (fixas até 50% da renda, guardar 20%, parcelas até 15%) são regras de bolso de
 * planejamento pessoal, não limites rígidos; a tela diz isso.
 */

import { formatCurrency, formatMonth, formatPercent } from "@/lib/format";

export const FIXED_SHARE_REF = 50;
export const SAVE_SHARE_REF = 20;
export const INSTALLMENT_SHARE_REF = 15;

export type SpendingProfileKind = "negative" | "tight" | "balanced" | "comfortable";

export const SPENDING_PROFILE_LABELS: Record<SpendingProfileKind, string> = {
  negative: "Gastando mais do que recebe",
  tight: "Orçamento apertado",
  balanced: "Equilibrado",
  comfortable: "Com folga",
};

export interface TipsInput {
  currency: string;
  /** média mensal dos meses fechados (ou o planejado do mês, se ainda não há histórico) */
  income: number;
  expense: number;
  /** quantos meses fechados entraram na média; 0 = usamos o planejado */
  months: number;
  /** contas fixas do mês, com as parcelas */
  fixedMonthly: number;
  installments: {
    monthly: number;
    /** a próxima compra parcelada a terminar */
    next: { name: string; lastMonth: string; amount: number } | null;
  };
  categories: Array<{
    id: string | null;
    name: string;
    current: number;
    average: number;
    /** limite do orçamento (0 = sem limite) */
    limit: number;
  }>;
  daysLeft: number;
  /** caixa de hoje */
  bank: number;
  cardDebt: number;
}

export interface Tip {
  id: string;
  tone: "alert" | "warn" | "good" | "idea";
  title: string;
  text: string;
  href: string;
  action: string;
}

export interface SpendingProfile {
  kind: SpendingProfileKind;
  /** % da renda que sobra (negativo = falta) */
  savePct: number;
  fixedPct: number;
  variablePct: number;
  installmentPct: number;
  surplus: number;
  months: number;
}

export interface TipsResult {
  profile: SpendingProfile | null;
  tips: Tip[];
}

const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

export function buildSpendingProfile(i: TipsInput): SpendingProfile | null {
  if (i.income <= 0) return null;
  const surplus = i.income - i.expense;
  const savePct = pct(surplus, i.income);
  const fixedPct = pct(i.fixedMonthly, i.income);
  return {
    kind:
      savePct < 0 ? "negative" : savePct < 5 ? "tight" : savePct < SAVE_SHARE_REF ? "balanced" : "comfortable",
    savePct,
    fixedPct,
    variablePct: Math.max(0, pct(i.expense, i.income) - fixedPct),
    installmentPct: pct(i.installments.monthly, i.income),
    surplus,
    months: i.months,
  };
}

export function buildTips(i: TipsInput): TipsResult {
  const money = (v: number) => formatCurrency(v, i.currency);
  const profile = buildSpendingProfile(i);
  const ranked: Array<Tip & { weight: number }> = [];
  const add = (weight: number, tip: Tip) => ranked.push({ ...tip, weight });
  // fonte do número: média real ou, sem histórico, o que está planejado
  const basis = i.months > 0 ? "por mês, em média" : "por mês, no planejado";

  if (i.cardDebt > 0 && i.cardDebt > i.bank) {
    add(100, {
      id: "card-over-bank",
      tone: "alert",
      title: "A fatura está maior que o saldo do banco",
      text: `Faltam ${money(i.cardDebt - Math.max(0, i.bank))} para pagar a fatura inteira hoje. Segure compras no cartão até a próxima receita: o rotativo é dos juros mais caros que existem.`,
      href: "/cash",
      action: "Ver caixa",
    });
  }

  if (profile && profile.surplus < 0) {
    add(95, {
      id: "negative",
      tone: "alert",
      title: "Está saindo mais do que entra",
      text: `Faltam ${money(-profile.surplus)} ${basis}. Comece pelas categorias que mais pesam e defina um limite para cada uma.`,
      href: "/budgets",
      action: "Ajustar orçamento",
    });
  }

  // uma dica por categoria: estourou > perto do limite > acima da média
  for (const c of i.categories) {
    const link = `/transactions?c=${c.id ?? "none"}`;
    if (c.limit > 0 && c.current > c.limit) {
      add(85 + Math.min(9, pct(c.current - c.limit, c.limit) / 20), {
        id: `over-${c.id}`,
        tone: "alert",
        title: `${c.name} passou do orçamento`,
        text: `Já foram ${money(c.current)} de ${money(c.limit)}. Veja o que dá para adiar ou revise o limite se ele estiver fora da realidade.`,
        href: link,
        action: "Ver gastos",
      });
    } else if (c.limit > 0 && c.current >= c.limit * 0.8 && i.daysLeft >= 5) {
      const left = c.limit - c.current;
      add(70, {
        id: `near-${c.id}`,
        tone: "warn",
        title: `${c.name} está perto do limite`,
        text: `Restam ${money(left)} para ${i.daysLeft} dias, cerca de ${money(left / i.daysLeft)} por dia.`,
        href: link,
        action: "Ver gastos",
      });
    } else if (c.average > 0 && c.current > c.average * 1.2 && c.current - c.average >= 50) {
      add(60 + Math.min(8, pct(c.current - c.average, c.average) / 25), {
        id: `above-${c.id}`,
        tone: "warn",
        title: `${c.name} acima do seu normal`,
        text: `Foram ${money(c.current)} neste mês, contra ${money(c.average)} de média. São ${money(c.current - c.average)} a mais.`,
        href: link,
        action: "Ver gastos",
      });
    }
  }

  if (profile && profile.installmentPct > INSTALLMENT_SHARE_REF) {
    add(66, {
      id: "installments-high",
      tone: "warn",
      title: "Parcelas pesando na renda",
      text: `Elas levam ${formatPercent(profile.installmentPct, 0)} do que entra (${money(i.installments.monthly)} por mês). Evite parcelar mais até alguma terminar.`,
      href: "/fixed",
      action: "Ver parcelas",
    });
  }

  if (profile && profile.fixedPct > FIXED_SHARE_REF) {
    add(64, {
      id: "fixed-high",
      tone: "warn",
      title: "Contas fixas acima da metade da renda",
      text: `São ${formatPercent(profile.fixedPct, 0)} do que entra. Reveja planos, assinaturas e seguros: o que você corta aqui economiza todo mês.`,
      href: "/fixed",
      action: "Rever contas",
    });
  }

  if (i.installments.next && i.installments.next.amount > 0) {
    const n = i.installments.next;
    add(40, {
      id: "installment-ending",
      tone: "idea",
      title: `${n.name} termina em ${formatMonth(n.lastMonth)}`,
      text: `Depois disso sobram ${money(n.amount)} por mês. Decida agora para qual meta vai esse dinheiro, antes que ele vire gasto.`,
      href: "/planning",
      action: "Ver metas",
    });
  }

  const noLimit = i.categories
    .filter((c) => c.limit === 0 && c.id !== null)
    .map((c) => ({ ...c, reference: c.average > 0 ? c.average : c.current }))
    .sort((a, b) => b.reference - a.reference)[0];
  if (noLimit && noLimit.reference >= 100) {
    add(50, {
      id: `nolimit-${noLimit.id}`,
      tone: "idea",
      title: `Defina um limite para ${noLimit.name}`,
      text: `É seu maior gasto sem orçamento. Começar em ${money(Math.round((noLimit.reference * 0.9) / 10) * 10)} (10% abaixo do normal) economiza cerca de ${money(noLimit.reference * 0.1 * 12)} por ano.`,
      href: "/budgets",
      action: "Definir limite",
    });
  }

  if (profile && profile.surplus > 0) {
    const reached = profile.savePct >= SAVE_SHARE_REF;
    const gap = i.income * (SAVE_SHARE_REF / 100) - profile.surplus;
    add(reached ? 45 : 48, {
      id: "surplus",
      tone: reached ? "good" : "idea",
      title: reached
        ? `Sobram ${formatPercent(profile.savePct, 0)} da sua renda`
        : `Sobram ${money(profile.surplus)} por mês`,
      text: reached
        ? `São ${money(profile.surplus)} ${basis}. Programe a transferência para o dia do salário e dê um destino a cada parte.`
        : `Com mais ${money(gap)} por mês você chega a guardar ${SAVE_SHARE_REF}% da renda, uma boa referência.`,
      href: "/planning",
      action: "Planejar metas",
    });
  }

  ranked.sort((a, b) => b.weight - a.weight);
  return {
    profile,
    tips: ranked.map(({ weight: _weight, ...tip }) => {
      void _weight;
      return tip;
    }),
  };
}
