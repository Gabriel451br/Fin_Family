import "server-only";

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
      dueDate: null,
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
