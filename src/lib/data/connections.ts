import { sql, transaction } from "@/lib/db/client";
import type { BankPositionInput } from "@/lib/pluggy";
import { fetchBankSnapshot, fetchBankTransactions, pluggyConfigured } from "@/lib/pluggy";
import { getCutoffs, importStart, storeBankTransactions } from "@/lib/data/bank-import";
import { todayISO } from "@/lib/format";
import { saveCheckpoint } from "@/lib/data/investments";

export interface BankPosition {
  id: string;
  source: BankPositionInput["source"];
  name: string;
  balance: number;
  /** % do CDI, quando o banco informa */
  cdiPct: number | null;
  dueDate: string | null;
  investmentId: string | null;
}

export interface BankConnection {
  id: string;
  institution: string;
  status: string | null;
  /** dia em que o banco mandou os dados (AAAA-MM-DD) */
  sourceDate: string | null;
  consentDate: string | null;
  positions: BankPosition[];
}

export async function listConnections(familyId: string): Promise<BankConnection[]> {
  const [connections, positions] = await Promise.all([
    sql<
      { id: string; institution: string; status: string | null; source_date: string | null; consent_date: string | null }[]
    >`
      select id, institution, status,
             to_char(source_updated_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as source_date,
             to_char(consent_expires_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as consent_date
      from fin_family.bank_connections
      where family_id = ${familyId} and not manual
      order by created_at asc
    `,
    sql<
      {
        id: string;
        connection_id: string;
        source: BankPositionInput["source"];
        name: string;
        balance: string;
        rate: string | null;
        due_date: string | null;
        investment_id: string | null;
      }[]
    >`
      select id, connection_id, source, name, balance, rate, due_date, investment_id
      from fin_family.bank_positions
      where family_id = ${familyId}
      order by balance desc
    `,
  ]);
  return connections.map((c) => ({
    id: c.id,
    institution: c.institution,
    status: c.status,
    sourceDate: c.source_date,
    consentDate: c.consent_date,
    positions: positions
      .filter((p) => p.connection_id === c.id)
      .map((p) => ({
        id: p.id,
        source: p.source,
        name: p.name,
        balance: Number(p.balance),
        cdiPct: p.rate === null ? null : Number(p.rate),
        dueDate: p.due_date,
        investmentId: p.investment_id,
      })),
  }));
}

/** Busca os dados na Pluggy e guarda. `itemId` cria a conexão se ela ainda não existe. */
export async function syncConnection(familyId: string, userId: string, itemId: string) {
  const [owner] = await sql<{ family_id: string; created: string }[]>`
    select family_id, to_char(created_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as created
    from fin_family.bank_connections where item_id = ${itemId}
  `;
  if (owner && owner.family_id !== familyId) throw new Error("Essa conexão já está em uso.");

  const today = todayISO();
  const [snap, cutoff] = await Promise.all([fetchBankSnapshot(itemId), getCutoffs(familyId)]);
  const fetched: Parameters<typeof storeBankTransactions>[3] = [];
  for (const p of snap.positions) {
    if (p.source !== "account" && p.source !== "card") continue;
    const from = importStart(cutoff[p.source === "card" ? "credit" : "cash"], owner?.created ?? today, today);
    const rows = from > today ? [] : await fetchBankTransactions({ id: p.externalId, source: p.source }, from, today);
    fetched.push({ source: p.source, from, rows });
  }
  await transaction(async (tx) => {
    const [connection] = await tx<{ id: string }[]>`
      insert into fin_family.bank_connections
        (family_id, item_id, institution, status, source_updated_at, consent_expires_at, synced_at, created_by)
      values (${familyId}, ${itemId}, ${snap.institution}, ${snap.status}, ${snap.sourceUpdatedAt},
              ${snap.consentExpiresAt}, now(), ${userId})
      on conflict (item_id) do update
        set institution = excluded.institution, status = excluded.status,
            source_updated_at = excluded.source_updated_at,
            consent_expires_at = excluded.consent_expires_at, synced_at = now()
        where fin_family.bank_connections.family_id = ${familyId}
      returning id
    `;
    if (!connection) throw new Error("Essa conexão já está em uso.");

    const keep = snap.positions.map((p) => p.externalId);
    // some da lista o que o banco não informa mais (conta fechada, aplicação resgatada)
    await tx`
      delete from fin_family.bank_positions
      where connection_id = ${connection.id} and not (external_id = any(${keep}::text[]))
    `;
    if (snap.positions.length > 0) {
      const rows = snap.positions.map((p) => ({
        family_id: familyId,
        connection_id: connection.id,
        external_id: p.externalId,
        source: p.source,
        name: p.name,
        kind: p.kind,
        balance: p.balance,
        indexer: p.cdiPct === null ? null : "cdi_pct",
        rate: p.cdiPct,
        due_date: p.dueDate,
        purchase_date: p.purchaseDate,
      }));
      await tx`
        insert into fin_family.bank_positions ${tx(rows)}
        on conflict (connection_id, external_id) do update
          set name = excluded.name, kind = excluded.kind, balance = excluded.balance,
              indexer = excluded.indexer, rate = excluded.rate, due_date = excluded.due_date,
              purchase_date = excluded.purchase_date, updated_at = now()
      `;
    }
    await storeBankTransactions(tx, familyId, connection.id, fetched);
  });
}

/**
 * Busca de novo as conexões paradas há mais de 6 horas. Roda em segundo plano ao abrir o app;
 * a marcação em `synced_at` evita duas buscas ao mesmo tempo.
 */
export async function syncStaleConnections(familyId: string, userId: string) {
  if (!pluggyConfigured()) return;
  const stale = await sql<{ item_id: string; institution: string }[]>`
    update fin_family.bank_connections set synced_at = now()
    where family_id = ${familyId} and not manual and (synced_at is null or synced_at < now() - interval '6 hours')
    returning item_id, institution
  `;
  for (const c of stale) {
    try {
      await syncConnection(familyId, userId, c.item_id);
    } catch (err) {
      console.error(`Falha ao atualizar ${c.institution}:`, err);
    }
  }
}

export async function resyncConnection(familyId: string, userId: string, id: string) {
  const [row] = await sql<{ item_id: string }[]>`
    select item_id from fin_family.bank_connections where id = ${id} and family_id = ${familyId} and not manual
  `;
  if (!row) throw new Error("Conexão não encontrada.");
  await syncConnection(familyId, userId, row.item_id);
}

/** Tira a conexão do app. O consentimento no banco é cancelado no Meu Pluggy ou no próprio banco. */
export async function removeConnection(familyId: string, id: string) {
  await sql`delete from fin_family.bank_connections where id = ${id} and family_id = ${familyId}`;
}

/** Liga a posição do banco a uma aplicação do app e usa o saldo como "saldo real" da data. */
export async function applyToInvestment(data: {
  familyId: string;
  userId: string;
  positionId: string;
  investmentId: string;
}) {
  const [row] = await sql<{ balance: string; source_date: string }[]>`
    select p.balance,
           to_char(coalesce(c.source_updated_at, c.synced_at, now()) at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as source_date
    from fin_family.bank_positions p
    join fin_family.bank_connections c on c.id = p.connection_id
    where p.id = ${data.positionId} and p.family_id = ${data.familyId}
      and p.source in ('reserve', 'investment')
  `;
  if (!row) throw new Error("Saldo não encontrado. Atualize a conexão.");
  // confere que a aplicação é da família e grava o saldo
  await saveCheckpoint({
    familyId: data.familyId,
    investmentId: data.investmentId,
    date: row.source_date,
    grossBalance: Number(row.balance),
    createdBy: data.userId,
  });
  await sql`
    update fin_family.bank_positions set investment_id = ${data.investmentId}
    where id = ${data.positionId} and family_id = ${data.familyId}
  `;
}

export async function listInvestmentNames(familyId: string) {
  return sql<{ id: string; name: string }[]>`
    select id, name from fin_family.investments
    where family_id = ${familyId} and is_active = true order by name asc
  `;
}
