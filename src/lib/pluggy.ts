import "server-only";
import { detectHint, type BankHint } from "@/lib/bank-import";

/**
 * Leitura de contas e investimentos pelo Open Finance, via Pluggy (Meu Pluggy). Só consulta:
 * nenhuma chamada daqui movimenta dinheiro. As credenciais ficam nas variáveis de ambiente
 * PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET e nunca vão para o navegador nem para o banco.
 *
 * Formato dos dados conferido no SDK oficial (pluggy-sdk 0.98).
 */

const API = "https://api.pluggy.ai";

export function pluggyConfigured() {
  return Boolean(process.env.PLUGGY_CLIENT_ID && process.env.PLUGGY_CLIENT_SECRET);
}

let cachedKey: { value: string; until: number } | null = null;

async function getApiKey(): Promise<string> {
  if (cachedKey && cachedKey.until > Date.now()) return cachedKey.value;
  const res = await fetch(`${API}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      clientId: process.env.PLUGGY_CLIENT_ID,
      clientSecret: process.env.PLUGGY_CLIENT_SECRET,
      nonExpiring: false,
    }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!res.ok) {
    console.error(`Pluggy recusou a autenticação: ${res.status}`);
    throw new Error(
      res.status < 500
        ? "A Pluggy recusou as credenciais. Confira PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET na Vercel."
        : "A Pluggy está fora do ar agora. Tente de novo em alguns minutos.",
    );
  }
  const { apiKey } = (await res.json()) as { apiKey: string };
  cachedKey = { value: apiKey, until: Date.now() + 60 * 60_000 };
  return apiKey;
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API}/${path}`, {
    headers: { "X-API-KEY": await getApiKey(), Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (res.status === 401 || res.status === 403) {
    cachedKey = null;
    throw new Error("A Pluggy não liberou esse acesso. Confira se a conexão foi compartilhada com a sua API.");
  }
  if (res.status === 404) throw new Error("Conexão não encontrada na Pluggy. Confira o Item ID.");
  if (!res.ok) {
    console.error(`Pluggy respondeu ${res.status} em ${path.split("?")[0].split("/")[0]}`);
    throw new Error("A Pluggy não respondeu agora. Tente de novo em alguns minutos.");
  }
  return (await res.json()) as T;
}

interface Page<T> {
  results: T[];
  totalPages: number;
}

interface PluggyItem {
  id: string;
  connector: { name: string } | null;
  status: string;
  lastUpdatedAt: string | null;
  consentExpiresAt: string | null;
}

interface PluggyAccount {
  id: string;
  type: "BANK" | "CREDIT";
  name: string;
  marketingName: string | null;
  balance: number;
  creditData: { balanceDueDate: string | null } | null;
  bankData: {
    reservedBalances:
      | Array<{
          name: string | null;
          identification: string;
          availableAmounts: Array<{
            amount: number;
            remuneration: { postFixedIndexerPercentage: number | null; indexer: string | null } | null;
          }>;
        }>
      | null;
  } | null;
}

interface PluggyInvestment {
  id: string;
  name: string;
  type: string;
  subtype: string | null;
  /** líquido */
  balance: number;
  /** bruto, antes de impostos */
  amount: number | null;
  dueDate: string | null;
  purchaseDate: string | null;
  status: string | null;
}

interface PluggyTransaction {
  id: string;
  date: string;
  description: string;
  type: "DEBIT" | "CREDIT";
  amount: number;
  amountInAccountCurrency: number | null;
  category: string | null;
  status?: "PENDING" | "POSTED";
  operationType: string | null;
  merchant?: { name?: string } | null;
  paymentData?: {
    payer?: PluggyParticipant | null;
    receiver?: PluggyParticipant | null;
  } | null;
  creditCardMetadata: { installmentNumber?: number; totalInstallments?: number } | null;
}

interface PluggyParticipant {
  name?: string | null;
  documentNumber?: { value?: string | null } | null;
}

export interface BankPositionInput {
  externalId: string;
  source: "account" | "card" | "reserve" | "investment";
  name: string;
  kind: string;
  balance: number;
  /** só % do CDI das caixinhas, quando o banco informa */
  cdiPct: number | null;
  dueDate: string | null;
  purchaseDate: string | null;
}

export interface BankSnapshot {
  institution: string;
  status: string;
  sourceUpdatedAt: string | null;
  consentExpiresAt: string | null;
  positions: BankPositionInput[];
}

const day = (v: string | null) => (v ? v.slice(0, 10) : null);

export async function fetchBankSnapshot(itemId: string): Promise<BankSnapshot> {
  const id = encodeURIComponent(itemId);
  const item = await get<PluggyItem>(`items/${id}`);
  const accounts = await get<Page<PluggyAccount>>(`accounts?itemId=${id}`);
  const investments: PluggyInvestment[] = [];
  for (let page = 1; page <= 10; page++) {
    const r = await get<Page<PluggyInvestment>>(`investments?itemId=${id}&pageSize=500&page=${page}`);
    investments.push(...r.results);
    if (page >= (r.totalPages || 1)) break;
  }

  const positions: BankPositionInput[] = [];
  for (const a of accounts.results) {
    positions.push({
      externalId: a.id,
      source: a.type === "CREDIT" ? "card" : "account",
      name: (a.marketingName || a.name || "Conta").slice(0, 80),
      kind: a.type,
      balance: Number(a.balance) || 0,
      cdiPct: null,
      dueDate: day(a.creditData?.balanceDueDate ?? null),
      purchaseDate: null,
    });
    // caixinhas do Nubank e parecidos: dinheiro separado dentro da conta
    for (const r of a.bankData?.reservedBalances ?? []) {
      const rate = r.availableAmounts.find((x) => x.remuneration?.indexer === "CDI")?.remuneration;
      positions.push({
        externalId: `${a.id}:${r.identification}`,
        source: "reserve",
        name: (r.name || "Dinheiro guardado").slice(0, 80),
        kind: "RESERVE",
        balance: r.availableAmounts.reduce((s, x) => s + (Number(x.amount) || 0), 0),
        // vem como fração: 1,1 = 110% do CDI
        cdiPct: rate?.postFixedIndexerPercentage ? rate.postFixedIndexerPercentage * 100 : null,
        dueDate: null,
        purchaseDate: null,
      });
    }
  }
  for (const i of investments) {
    if (i.status === "TOTAL_WITHDRAWAL") continue;
    positions.push({
      externalId: i.id,
      source: "investment",
      name: (i.name || "Investimento").slice(0, 80),
      kind: i.subtype ?? i.type,
      // o app calibra pelo bruto; sem ele, usa o líquido
      balance: Number(i.amount ?? i.balance) || 0,
      cdiPct: null,
      dueDate: day(i.dueDate),
      purchaseDate: day(i.purchaseDate),
    });
  }
  return {
    institution: (item.connector?.name ?? "Banco").slice(0, 60),
    status: item.status,
    sourceUpdatedAt: item.lastUpdatedAt,
    consentExpiresAt: item.consentExpiresAt,
    positions,
  };
}

export interface BankTransactionInput {
  externalId: string;
  source: "account" | "card";
  direction: "in" | "out";
  date: string;
  description: string;
  bankCategory: string | null;
  amount: number;
  /** compra da fatura aberta: o banco ainda pode mudar */
  pending: boolean;
  hint: BankHint | null;
  installment: { number: number; total: number } | null;
}

/** Meia-noite UTC é só "o dia"; outros horários são convertidos para o dia no Brasil. */
function localDay(value: string) {
  if (value.length === 10 || /T00:00:00(\.0+)?Z$/.test(value)) return value.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(value));
}

function toBankTransaction(t: PluggyTransaction, source: "account" | "card"): BankTransactionInput {
  const direction = t.type === "CREDIT" ? "in" : "out";
  const { payer, receiver } = t.paymentData ?? {};
  const other = direction === "out" ? receiver : payer;
  const base = (t.description || t.merchant?.name || "Sem descrição").replace(/\s*\|\s*/g, " - ").trim();
  // Pix costuma vir só como "Transferência enviada": acrescenta para quem foi (nunca o documento)
  const description =
    other?.name && !base.toLowerCase().includes(other.name.toLowerCase()) ? `${base} - ${other.name}` : base;
  const payerDoc = payer?.documentNumber?.value;
  const { installmentNumber: number, totalInstallments: total } = t.creditCardMetadata ?? {};
  const bankCategory = t.category?.slice(0, 80) ?? null;
  return {
    externalId: t.id,
    source,
    direction,
    date: localDay(t.date),
    description: description.slice(0, 140),
    bankCategory,
    amount: Math.round(Math.abs(t.amountInAccountCurrency ?? t.amount) * 100) / 100,
    pending: t.status === "PENDING",
    hint: detectHint({
      source,
      direction,
      description,
      bankCategory,
      operationType: t.operationType,
      samePerson: Boolean(payerDoc) && payerDoc === receiver?.documentNumber?.value,
    }),
    installment:
      number && total && total >= 2 && total <= 480 && number >= 1 && number <= total
        ? { number, total }
        : null,
  };
}

/**
 * Extrato da conta (`account`) ou compras do cartão (`card`) a partir de uma data. Deixa de fora
 * o que ainda não aconteceu: agendamentos e parcelas futuras.
 */
export async function fetchBankTransactions(
  account: { id: string; source: "account" | "card" },
  from: string,
  today: string,
): Promise<BankTransactionInput[]> {
  const result: BankTransactionInput[] = [];
  let after: string | null = null;
  for (let page = 0; page < 20; page++) {
    const query = new URLSearchParams({ accountId: account.id, dateFrom: from });
    if (after) query.set("after", after);
    const r: { results: PluggyTransaction[]; next: string | null } = await get(`v2/transactions?${query}`);
    for (const t of r.results) {
      const tx = toBankTransaction(t, account.source);
      if (tx.amount <= 0 || tx.date > today || tx.date < from) continue;
      // na conta, pendente é agendamento; no cartão, é a compra da fatura aberta
      if (tx.pending && tx.source === "account") continue;
      result.push(tx);
    }
    after = r.next ? new URL(r.next, API).searchParams.get("after") : null;
    if (!after) return result;
  }
  // incompleto: melhor avisar do que tratar o que faltou como apagado pelo banco
  throw new Error("São lançamentos demais para buscar de uma vez.");
}
