import { revalidatePath } from "next/cache";

/**
 * Painel, Caixa, Contas, Lançar e Investimentos mostram números que dependem uns dos
 * outros. Depois de qualquer gravação, atualiza todas as telas de uma vez para nenhuma
 * ficar com valor velho.
 */
export function refreshApp() {
  revalidatePath("/", "layout");
}
