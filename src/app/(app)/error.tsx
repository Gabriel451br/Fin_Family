"use client";

import { useEffect } from "react";
import { RefreshCw } from "lucide-react";

/**
 * Se uma tela falhar ao carregar, mostra uma mensagem em português com a opção de tentar
 * de novo (em vez da tela de erro genérica) e o código do erro para facilitar o diagnóstico.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center">
      <h1 className="text-base font-semibold text-slate-900">Não foi possível carregar esta tela</h1>
      <p className="mt-2 text-sm text-slate-500">
        Pode ser uma falha passageira de conexão. Tente de novo; se continuar, me avise com o código
        abaixo.
      </p>
      {error.digest && (
        <p className="mt-2 text-xs tabular-nums text-slate-400">Código: {error.digest}</p>
      )}
      <button
        type="button"
        onClick={reset}
        className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#2a78d6] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1c5cab]"
      >
        <RefreshCw className="h-4 w-4" aria-hidden /> Tentar de novo
      </button>
    </div>
  );
}
