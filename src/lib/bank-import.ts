/**
 * Transforma o extrato da conta e a fatura do cartão (Open Finance) em lançamentos para revisar:
 * diz o que é cada linha, reconhece o que já está no app e sugere a categoria. Só cálculo, sem
 * banco nem rede. Nada é gravado sem a pessoa confirmar.
 */

import { addMonthsISO, daysBetween, monthStartOf } from "@/lib/format";
import {
  fixedActiveInMonth,
  fixedDueDate,
  type FixedItem,
  type FixedPayment,
  type FlowType,
  type PayMethod,
} from "@/lib/finance";

/** card_payment: pagou a fatura; transfer: dinheiro que mudou de lugar; refund: estorno no cartão. */
export type BankHint = "card_payment" | "transfer" | "refund";

/** De onde a linha veio. O mesmo banco pode chegar por arquivo e pela conexão automática. */
export interface BankOrigin {
  connection: string;
  institution: string;
}

export interface BankRow {
  id: string;
  origin: BankOrigin;
  source: "account" | "card";
  direction: "in" | "out";
  date: string;
  description: string;
  /** categoria dada pela Pluggy (em inglês) */
  bankCategory: string | null;
  amount: number;
  hint: BankHint | null;
  installment: { number: number; total: number } | null;
  /** new: esperando revisão; imported: virou lançamento; ignored: a pessoa dispensou */
  state: "new" | "imported" | "ignored";
  /** a pessoa disse que não é igual ao que o app achou */
  noMatch: boolean;
}

export interface ExistingEntry {
  id: string;
  type: FlowType;
  wallet: PayMethod;
  date: string;
  amount: number;
  description: string;
  /** origem da linha do banco que criou este lançamento; null se foi digitado */
  origin: BankOrigin | null;
}

export interface CategoryOption {
  id: string;
  name: string;
  kind: string;
}

/** Descrição já classificada antes (importada ou digitada) e a categoria usada. */
export interface LearnedCategory {
  text: string;
  categoryId: string;
  type: FlowType;
}

/** O que fazer com a linha: cada opção vira uma gravação diferente. */
export type Suggestion =
  | { kind: "entry"; type: FlowType; categoryId: string | null }
  | { kind: "installment"; categoryId: string | null; number: number; total: number }
  | { kind: "bill"; ruleId: string; month: string; name: string }
  | { kind: "card_payment" }
  | { kind: "transfer" }
  | { kind: "refund" };

export interface InboxItem {
  row: BankRow;
  suggestion: Suggestion;
}

export interface BankInbox {
  /** para revisar, do mais novo para o mais antigo */
  pending: InboxItem[];
  /** já estavam no app, com o nome do que foi reconhecido */
  matched: Array<{ row: BankRow; reason: string }>;
  /** anteriores à última conferência do caixa: o saldo já conta com eles */
  covered: number;
}

export function normalizeText(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const NOISE =
  /\b(compra|no|na|de|do|da|em|debito|credito|cartao|pix|qr|code|transferencia|enviad[ao]|recebid[ao]|pagamento|pagto|efetuad[ao]|realizad[ao]|pelo|via|parcela|parc|ltda|sa|me|eireli|pag|mp|ec|br|com)\b/g;

/** Nome do estabelecimento sem datas, parcelas e palavras que todo banco repete. */
export function merchantKey(description: string) {
  return normalizeText(description.replace(/\b\d{1,2}\s?\/\s?\d{1,3}\b/g, " "))
    .replace(NOISE, " ")
    .replace(/\b\d{3,}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Descobre pelo texto o que não é gasto nem receita de verdade. */
export function detectHint(t: {
  source: "account" | "card";
  direction: "in" | "out";
  description: string;
  bankCategory: string | null;
  operationType: string | null;
  samePerson: boolean;
}): BankHint | null {
  const text = normalizeText(t.description);
  const category = normalizeText(t.bankCategory ?? "");
  const paysCard =
    /credit card payment/.test(category) ||
    /pagamento fatura/.test(normalizeText(t.operationType ?? "")) ||
    /\b(pagamento|pagto|pgto|debito) (da |de |do )?(fatura|cartao de credito)\b|\bfatura (do |de )?cartao\b/.test(text);
  if (t.source === "card") {
    if (t.direction === "out") return null;
    return paysCard || /\bpagamento (recebido|efetuado)\b|\bpagamento em\b/.test(text)
      ? "card_payment"
      : "refund";
  }
  if (paysCard && t.direction === "out") return "card_payment";
  if (t.samePerson || /same person transfer/.test(category)) return "transfer";
  if (/rendimento|\bjuros\b|dividendo|proceeds|interest|dividend/.test(`${text} ${category}`)) return null;
  if (
    /\b(aplicacao|resgate|caixinha|dinheiro (guardado|resgatado|reservado)|tesouro direto|nuinvest|nu invest)\b/.test(text) ||
    /^(investment|fixed income|mutual fund|variable income|treasury)/.test(category)
  ) {
    return "transfer";
  }
  return null;
}

/** Palavras do banco → nomes de categoria que costumam existir, do mais específico ao geral. */
const THEMES: Array<{ type: FlowType; words: RegExp; names: string[] }> = [
  { type: "expense", words: /\b(ifood|ifd|rappi|aiqfome|ze delivery|uber ?eats|food delivery)\b/, names: ["ifood", "delivery", "restaurante", "alimentacao"] },
  { type: "expense", words: /amazon|mercado ?livre|mercadolivre|magalu|magazine|shopee|shein|aliexpress|renner|riachuelo|\bzara\b|casas bahia|leroy|kabum|\b(online )?shopping\b|clothing|electronics/, names: ["compras", "outros gastos"] },
  { type: "expense", words: /supermerc|\bmercado\b(?! pago)|atacad|\bassai\b|carrefour|hortifrut|padaria|panificadora|acougue|groceries/, names: ["mercado", "supermercado", "alimentacao"] },
  { type: "expense", words: /restaurant|lanchon|pizz|burger|mcdonald|\bcafe\b|cafeteria|\bbar\b|sorvet|churrasc|eating out/, names: ["restaurante", "alimentacao"] },
  { type: "expense", words: /\buber\b|\b99( ?app| ?pop| ?taxi| ?tecnologia)?\b|\bposto\b|combustiv|\bshell\b|ipiranga|estacionamento|estapar|pedagio|sem parar|veloe|\bmetro\b|\btaxi\b|ride hailing|gas station|parking|transportation|\btoll|automotive/, names: ["transporte", "combustivel", "carro"] },
  { type: "expense", words: /\bpet\b|petshop|petlove|cobasi|\bpetz\b|veterin/, names: ["pet"] },
  { type: "expense", words: /farmac|drogaria|drogasil|droga ?raia|pague menos|hospital|clinica|\bmedic|dentist|odonto|laborator|unimed|pharmac|health|\bdoctor/, names: ["saude", "farmacia"] },
  { type: "expense", words: /barbea|barber|\bsalao\b|cabele|estetica|manicure|boticario|sephora|\bnatura\b|academia|smart ?fit|\bgym|wellness|beauty/, names: ["cuidados pessoais", "beleza", "saude"] },
  { type: "expense", words: /netflix|spotify|prime video|disney|\bhbo\b|youtube|apple|icloud|google one|openai|chatgpt|anthropic|claude|microsoft|deezer|globoplay|streaming|digital services/, names: ["assinaturas", "streaming", "lazer"] },
  { type: "expense", words: /\bescola\b|colegio|faculdade|universidade|\bcurso|udemy|alura|livraria|education|\bschool/, names: ["educacao"] },
  { type: "expense", words: /aluguel|condominio|\benergia\b|\benel\b|cemig|copel|\bcpfl\b|sabesp|saneamento|copasa|comgas|\binternet\b|\bvivo\b|\bclaro\b|\btim\b|\brent\b|utilities|electricity|\bwater\b|telecom|housing/, names: ["moradia", "casa", "contas"] },
  { type: "expense", words: /cinema|cinemark|ingresso|\bsteam\b|playstation|\bxbox\b|\bhotel|airbnb|booking|\blatam\b|decolar|leisure|\btravel|tickets|entertainment|airline|accom+odation/, names: ["lazer", "viagem"] },
  { type: "expense", words: /tarifa|anuidade|\biof\b|\bjuros\b|\bmulta\b|bank fees|\btaxes\b/, names: ["taxas", "outros gastos"] },
  { type: "income", words: /salario|\bfolha\b|provento|\bsalary\b|payroll/, names: ["salario"] },
  { type: "income", words: /rendimento|\bjuros\b|dividendo|proceeds|interest|dividend/, names: ["rendimentos"] },
];

const hasPhrase = (text: string, phrase: string) => ` ${text} `.includes(` ${phrase} `);

export function suggestCategory(
  row: Pick<BankRow, "description" | "bankCategory">,
  type: FlowType,
  categories: CategoryOption[],
  learned: LearnedCategory[],
): string | null {
  const options = categories.filter((c) => c.kind === type);
  const valid = new Set(options.map((c) => c.id));
  const key = merchantKey(row.description);
  const text = normalizeText(row.description);

  // 1. o que a família já escolheu para este lugar (o mais recente vem primeiro na lista)
  const past = learned.filter((l) => l.type === type && valid.has(l.categoryId));
  if (key.length >= 3) {
    const same = past.find((l) => merchantKey(l.text) === key);
    if (same) return same.categoryId;
  }
  // 2. o nome da categoria aparece no texto (ex.: "IFOOD *RESTAURANTE" → Ifood)
  const named = options.find((c) => {
    const n = normalizeText(c.name);
    return n.length >= 3 && n !== "compras" && hasPhrase(text, n);
  });
  if (named) return named.id;

  const byTheme = (source: string) => {
    for (const theme of THEMES) {
      if (theme.type !== type || !source || !theme.words.test(source)) continue;
      for (const name of theme.names) {
        const found = options.find((c) => normalizeText(c.name).includes(name));
        if (found) return found.id;
      }
    }
    return null;
  };
  // 3. palavras conhecidas; 4. algo que a pessoa digitou aparece no texto; 5. categoria da Pluggy
  const inside = () =>
    past.find((l) => {
      const k = merchantKey(l.text);
      return k.length >= 4 && hasPhrase(key, k);
    })?.categoryId ?? null;
  return byTheme(text) ?? inside() ?? byTheme(normalizeText(row.bankCategory ?? ""));
}

const sameAmount = (a: number, b: number) => Math.abs(a - b) < 0.011;
const distance = (a: string, b: string) => Math.abs(daysBetween(a, b));

/** As duas descrições têm alguma palavra relevante em comum? */
function sharesWord(a: string, b: string) {
  const words = new Set(merchantKey(a).split(" ").filter((w) => w.length >= 4));
  return merchantKey(b)
    .split(" ")
    .some((w) => words.has(w));
}

export function buildBankInbox(input: {
  rows: BankRow[];
  entries: ExistingEntry[];
  fixed: FixedItem[];
  payments: FixedPayment[];
  cardPayments: Array<{ id: string; date: string; amount: number }>;
  /** ajustes do caixa: é onde transferências e estornos importados ficam gravados */
  adjustments: Array<{ id: string; wallet: string; date: string; amount: number; note: string | null }>;
  categories: CategoryOption[];
  learned: LearnedCategory[];
  /** data da última conferência da conta e da fatura (null = nunca conferiu) */
  cutoff: { cash: string | null; credit: string | null };
}): BankInbox {
  const inbox: BankInbox = { pending: [], matched: [], covered: 0 };
  // Cada registro do app só casa com uma linha. A exceção é o mesmo banco vindo por arquivo e
  // pela conexão: são duas cópias do mesmo lançamento e as duas apontam para o mesmo registro.
  const uses = new Map<string, BankOrigin[]>();
  const take = (id: string, by: BankOrigin) => uses.set(id, [...(uses.get(id) ?? []), by]);
  const isUsed = (id: string, by: BankOrigin) =>
    (uses.get(id) ?? []).some((u) => u.connection === by.connection || u.institution !== by.institution);
  for (const e of input.entries) if (e.origin) take(e.id, e.origin);

  // do mais antigo para o mais novo: cada lançamento do app só casa com uma linha do banco
  const ordered = [...input.rows].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  // parcelas da mesma compra que o banco mandou juntas: só a primeira vai para revisão
  const purchases = new Map<string, number>();
  const purchaseKey = (r: BankRow) =>
    `${merchantKey(r.description)}|${r.installment?.total}|${Math.round(r.amount)}`;
  for (const r of ordered) {
    if (!r.installment || r.state !== "new") continue;
    const k = purchaseKey(r);
    purchases.set(k, Math.min(purchases.get(k) ?? Infinity, r.installment.number));
  }

  /** O que já existe no app e corresponde a esta linha; null se não há nada. */
  function findMatch(r: BankRow): string | null {
    const wallet: PayMethod = r.source === "card" ? "credit" : "cash";
    // importado antes de a conexão ser removida e refeita: mesmo dia, valor e texto
    const adjusted = input.adjustments.find(
      (a) =>
        !isUsed(a.id, r.origin) && a.wallet === wallet && a.date === r.date &&
        a.note === r.description && sameAmount(Math.abs(a.amount), r.amount),
    );
    if (adjusted) {
      take(adjusted.id, r.origin);
      return "Ajuste já registrado no Caixa";
    }
    if (r.hint === "card_payment") {
      if (r.source === "card") {
        // o mesmo pagamento aparece na conta e na fatura: vale o da conta
        const twin = ordered.find(
          (o) =>
            o.source === "account" && o.hint === "card_payment" && !isUsed(`twin:${o.id}`, r.origin) &&
            sameAmount(o.amount, r.amount) && distance(o.date, r.date) <= 5,
        );
        if (twin) {
          take(`twin:${twin.id}`, r.origin);
          return "Pagamento da fatura que saiu da conta";
        }
      }
      const paid = input.cardPayments.find(
        (p) => !isUsed(p.id, r.origin) && sameAmount(p.amount, r.amount) && distance(p.date, r.date) <= 5,
      );
      if (!paid) return null;
      take(paid.id, r.origin);
      return "Pagamento de fatura já registrado";
    }

    const type: FlowType = r.direction === "in" ? "income" : "expense";
    const candidates = input.entries
      .filter(
        (e) =>
          !isUsed(e.id, r.origin) && e.type === type && e.wallet === wallet &&
          sameAmount(e.amount, r.amount) && distance(e.date, r.date) <= 3 &&
          (!e.origin || sharesWord(e.description, r.description) || e.date === r.date),
      )
      .sort(
        (a, b) =>
          Number(sharesWord(b.description, r.description)) - Number(sharesWord(a.description, r.description)) ||
          distance(a.date, r.date) - distance(b.date, r.date),
      );
    if (candidates[0]) {
      take(candidates[0].id, r.origin);
      return candidates[0].description;
    }
    if (r.hint) return null;

    if (r.installment) {
      const plan = input.fixed.find(
        (f) =>
          f.installments?.total === r.installment!.total && Math.abs(f.amount - r.amount) <= 1 &&
          !isUsed(`${f.id}:${r.installment!.number}`, r.origin),
      );
      if (plan) {
        take(`${plan.id}:${r.installment.number}`, r.origin);
        return `${plan.description} (parcela ${r.installment.number}/${r.installment.total})`;
      }
      if (r.installment.number > (purchases.get(purchaseKey(r)) ?? 0)) {
        return `Parcela ${r.installment.number}/${r.installment.total} da mesma compra`;
      }
      return null;
    }

    const bill = findBill(r, type);
    if (!bill) return null;
    const settled =
      type === "income" ||
      bill.item.autoDebit ||
      input.payments.some((p) => p.ruleId === bill.item.id && p.month === bill.month);
    if (!settled) return null;
    take(`${bill.item.id}:${bill.month}`, r.origin);
    return `${bill.item.description} (${type === "income" ? "receita fixa" : "conta fixa"})`;
  }

  /** Conta ou receita fixa com vencimento perto: valor igual, ou nome parecido e valor próximo. */
  function findBill(r: BankRow, type: FlowType) {
    let best: { item: FixedItem; month: string; gap: number } | null = null;
    const month = monthStartOf(r.date);
    for (const item of input.fixed) {
      if (item.type !== type || item.installments || item.wallet !== "cash") continue;
      if (type === "expense" && item.onCard !== (r.source === "card")) continue;
      const close =
        sameAmount(item.amount, r.amount) ||
        (sharesWord(item.description, r.description) && Math.abs(item.amount - r.amount) <= item.amount * 0.3);
      if (!close) continue;
      for (const m of [addMonthsISO(month, -1), month, addMonthsISO(month, 1)]) {
        if (!fixedActiveInMonth(item, m) || isUsed(`${item.id}:${m}`, r.origin)) continue;
        const payment = input.payments.find((p) => p.ruleId === item.id && p.month === m);
        const gap = distance(payment?.paidDate ?? fixedDueDate(item, m), r.date);
        if (gap <= (payment ? 4 : 10) && (!best || gap < best.gap)) best = { item, month: m, gap };
      }
    }
    return best;
  }

  function suggest(r: BankRow): Suggestion {
    if (r.hint) return { kind: r.hint };
    const type: FlowType = r.direction === "in" ? "income" : "expense";
    const categoryId = suggestCategory(r, type, input.categories, input.learned);
    if (r.installment) return { kind: "installment", categoryId, ...r.installment };
    if (type === "expense" && !r.noMatch) {
      const bill = findBill(r, type);
      if (bill) {
        take(`${bill.item.id}:${bill.month}`, r.origin);
        return { kind: "bill", ruleId: bill.item.id, month: bill.month, name: bill.item.description };
      }
    }
    return { kind: "entry", type, categoryId };
  }

  // o que já foi importado ocupa o que gravou, para outra linha igual não ser confundida com ele
  // (os lançamentos comuns já vêm sem os que nasceram da importação)
  for (const row of ordered) {
    if (row.state === "imported" && (row.installment || row.hint)) findMatch(row);
  }

  // a outra cópia (arquivo × conexão) de uma linha que já está na fila ou foi dispensada
  const queued = ordered.filter((r) => r.state === "ignored");
  const isCopy = (r: BankRow) => {
    const copy = queued.find(
      (o) =>
        o.origin.connection !== r.origin.connection && o.origin.institution === r.origin.institution &&
        o.source === r.source && o.direction === r.direction &&
        sameAmount(o.amount, r.amount) && distance(o.date, r.date) <= 1 && !isUsed(`copy:${o.id}`, r.origin),
    );
    if (copy) take(`copy:${copy.id}`, r.origin);
    return Boolean(copy);
  };

  for (const row of ordered) {
    if (row.state !== "new") continue;
    const cutoff = row.source === "card" ? input.cutoff.credit : input.cutoff.cash;
    if (cutoff && row.date <= cutoff) {
      inbox.covered++;
      continue;
    }
    const reason = row.noMatch ? null : isCopy(row) ? "Veio também pelo arquivo ou pela conexão" : findMatch(row);
    if (reason) {
      inbox.matched.push({ row, reason });
      continue;
    }
    queued.push(row);
    inbox.pending.push({ row, suggestion: suggest(row) });
  }
  inbox.pending.reverse();
  inbox.matched.reverse();
  return inbox;
}
