import { PermissionError } from "@/lib/permissions";

export interface ActionResult {
  ok?: boolean;
  error?: string;
}

export function actionError(err: unknown): ActionResult {
  if (err instanceof PermissionError) return { error: err.message };
  // Erro do banco ou da rede (tem código): vai para o log, e a tela mostra algo que faz sentido.
  if (err instanceof Error && "code" in err) {
    console.error("[ação] falha técnica:", err);
    return { error: "Não consegui salvar agora. Tente de novo em instantes." };
  }
  if (err instanceof Error) return { error: err.message };
  return { error: "Erro inesperado. Tente novamente." };
}
