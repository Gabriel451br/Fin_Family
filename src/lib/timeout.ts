/**
 * Limites de tempo para etapas que dependem de rede ou banco. Sem isso, uma conexão que
 * "morreu" faz a página esperar até o limite da função (300 s) em vez de falhar logo.
 */

/** Rejeita se `promise` não terminar em `ms`. A operação original continua, mas ninguém espera. */
export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  promise.catch(() => undefined); // evita erro não tratado se terminar depois do limite
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Tempo esgotado em: ${label} (${ms / 1000}s)`)), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/**
 * Executa `fn` com limite de tempo e registra nos logs da Vercel quando a etapa demora
 * (mais de 2 s) ou estoura o limite, para sabermos exatamente onde a tela travou.
 */
export async function timed<T>(label: string, ms: number, fn: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    const result = await withTimeout(fn(), ms, label);
    const took = Date.now() - started;
    if (took > 2000) console.warn(`[lento] ${label}: ${took} ms`);
    return result;
  } catch (err) {
    console.error(`[falha] ${label} após ${Date.now() - started} ms:`, err);
    throw err;
  }
}
