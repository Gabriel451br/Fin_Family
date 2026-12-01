/** Validações de formulário compartilhadas pelas Server Actions. */

export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Primeiro dia de um mês (AAAA-MM-01). */
export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])-01$/;

/** Lê uma data AAAA-MM-DD do formulário; `label` entra na mensagem de erro ("Informe a data"). */
export function readDate(value: FormDataEntryValue | null, label = "a data") {
  const date = String(value ?? "");
  if (!DATE_RE.test(date)) throw new Error(`Informe ${label}.`);
  return date;
}

/** Texto livre opcional: apara, limita o tamanho e devolve null se vazio. */
export function readNote(value: FormDataEntryValue | null, max = 120) {
  const note = String(value ?? "").trim().slice(0, max);
  return note || null;
}
