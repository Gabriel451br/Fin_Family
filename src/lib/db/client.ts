import postgres from "postgres";

declare global {
  var __finFamilySql: ReturnType<typeof postgres> | undefined;
  var __finFamilyTxSql: ReturnType<typeof postgres> | undefined;
}

function createSqlClient(overrides: object = {}) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL não configurada. Copie .env.example para .env.local e preencha a senha do banco.",
    );
  }
  return postgres(url, {
    prepare: false,
    ssl: "require",
    max: 10,
    // Na Vercel a função "congela" entre acessos e conexões paradas podem morrer sem avisar;
    // a próxima consulta nelas ficaria esperando para sempre. Por isso fechamos conexões
    // ociosas cedo, reciclamos as antigas e não esperamos mais de 10 s para conectar.
    idle_timeout: 20,
    max_lifetime: 60 * 10,
    connect_timeout: 10,
    types: {
      // devolve date/timestamp/timestamptz como string ISO em vez de objeto Date,
      // evitando conversões de fuso horário implícitas em todo o código.
      date: {
        to: 1082,
        from: [1082],
        serialize: (x: string) => x,
        parse: (x: string) => x,
      },
      timestamp: {
        to: 1114,
        from: [1114, 1184],
        serialize: (x: string) => x,
        parse: (x: string) => x,
      },
    },
    ...overrides,
  });
}

// Uma consulta por vez em cada conexão (sem "empilhar" várias na mesma): o pooler do Supabase
// em modo transação pode travar quando recebe consultas encadeadas.
// (a opção existe no driver mas não está nos tipos)
const createMainClient = () => createSqlClient({ max_pipeline: 0 });

// Transações usam um cliente próprio: com max_pipeline 0 o driver nunca reserva a conexão e
// recusa todo BEGIN (UNSAFE_TRANSACTION). Só abre conexão quando alguma gravação precisa.
const createTxClient = () => createSqlClient({ max: 2 });

// Reaproveita a conexão entre hot-reloads em dev; em produção (serverless)
// cada instância cria a sua própria pool, dentro do limite do pooler.
export const sql = globalThis.__finFamilySql ?? createMainClient();
const txSql = globalThis.__finFamilyTxSql ?? createTxClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__finFamilySql = sql;
  globalThis.__finFamilyTxSql = txSql;
}

/**
 * Grava tudo ou nada. Use sempre esta função, nunca `sql.begin`. Dentro dela, espere cada
 * consulta terminar antes da próxima (nada de Promise.all).
 */
export function transaction<T>(fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  return txSql.begin(fn) as Promise<T>;
}
