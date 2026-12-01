import postgres from "postgres";

declare global {
  var __finFamilySql: ReturnType<typeof postgres> | undefined;
}

function createSqlClient() {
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
    // Uma consulta por vez em cada conexão (sem "empilhar" várias na mesma): o pooler do
    // Supabase em modo transação pode travar quando recebe consultas encadeadas.
    // (opção existe no driver mas não está nos tipos)
    ...({ max_pipeline: 0 } as object),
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
  });
}

// Reaproveita a conexão entre hot-reloads em dev; em produção (serverless)
// cada instância cria a sua própria pool, dentro do limite do pooler.
export const sql = globalThis.__finFamilySql ?? createSqlClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__finFamilySql = sql;
}
