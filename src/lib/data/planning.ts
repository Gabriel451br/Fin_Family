import { after } from "next/server";
import { sql } from "@/lib/db/client";
import { todayISO } from "@/lib/format";
import type { Goal, GoalKind, InvestorProfileKind, ProfileAnswers, Scenario } from "@/lib/planning";

/* ------------------------------- metas ------------------------------- */

interface GoalRow {
  id: string;
  name: string;
  kind: GoalKind;
  target_amount: string;
  target_date: string;
  saved_amount: string;
  monthly_amount: string;
}

export async function listGoals(familyId: string): Promise<Goal[]> {
  const rows = await sql<GoalRow[]>`
    select id, name, kind, target_amount, target_date, saved_amount, monthly_amount
    from fin_family.financial_goals
    where family_id = ${familyId}
    order by (kind = 'reserve') desc, target_date asc, created_at asc
  `;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    target: Number(r.target_amount),
    targetDate: r.target_date,
    saved: Number(r.saved_amount),
    monthly: Number(r.monthly_amount),
  }));
}

export type GoalInput = Omit<Goal, "id">;

export async function saveGoal(familyId: string, id: string | null, createdBy: string, g: GoalInput) {
  if (id) {
    await sql`
      update fin_family.financial_goals
      set name = ${g.name}, kind = ${g.kind}, target_amount = ${g.target},
          target_date = ${g.targetDate}, saved_amount = ${g.saved}, monthly_amount = ${g.monthly},
          updated_at = now()
      where family_id = ${familyId} and id = ${id}
    `;
    return;
  }
  await sql`
    insert into fin_family.financial_goals
      (family_id, name, kind, target_amount, target_date, saved_amount, monthly_amount, created_by)
    values (${familyId}, ${g.name}, ${g.kind}, ${g.target}, ${g.targetDate}, ${g.saved},
            ${g.monthly}, ${createdBy})
  `;
}

export async function removeGoal(familyId: string, id: string) {
  await sql`delete from fin_family.financial_goals where family_id = ${familyId} and id = ${id}`;
}

/* ------------------------------- perfil ------------------------------- */

export interface SavedProfile {
  profile: InvestorProfileKind;
  score: number;
  updatedAt: string;
}

export async function getInvestorProfile(memberId: string): Promise<SavedProfile | null> {
  const [row] = await sql<{ profile: InvestorProfileKind; score: number; updated_at: string }[]>`
    select profile, score, to_char(updated_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as updated_at
    from fin_family.investor_profiles where member_id = ${memberId}
  `;
  return row ? { profile: row.profile, score: row.score, updatedAt: row.updated_at } : null;
}

export async function saveInvestorProfile(data: {
  familyId: string;
  memberId: string;
  answers: ProfileAnswers;
  score: number;
  profile: InvestorProfileKind;
}) {
  await sql`
    insert into fin_family.investor_profiles (member_id, family_id, answers, score, profile)
    values (${data.memberId}, ${data.familyId}, ${sql.json(data.answers)}, ${data.score}, ${data.profile})
    on conflict (member_id) do update
      set answers = excluded.answers, score = excluded.score, profile = excluded.profile,
          updated_at = now()
  `;
}

/* ------------------------- cenário (Focus/BCB) ------------------------- */

// Pesquisa Focus: mediana das projeções de mercado, API pública do Banco Central, sem chave.
const FOCUS =
  "https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais";

interface FocusRow {
  Indicador: string;
  Data: string;
  DataReferencia: string;
  Mediana: number;
}

async function pullFocus() {
  const today = todayISO();
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 21 * 86_400_000).toISOString().slice(0, 10);
  const params: Record<string, string> = {
    $filter: `(Indicador eq 'Selic' or Indicador eq 'IPCA') and baseCalculo eq 0 and Data ge '${since}'`,
    $orderby: "Data desc",
    $top: "60",
    $format: "json",
    $select: "Indicador,Data,DataReferencia,Mediana",
  };
  // o OData do BCB quer espaços como %20 (não "+")
  const query = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  const res = await fetch(`${FOCUS}?${query}`, {
    signal: AbortSignal.timeout(6000),
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Focus respondeu ${res.status}`);
  const body = (await res.json()) as { value?: FocusRow[] };
  const seen = new Set<string>();
  const rows: Array<{ series: string; ref_date: string; value: number }> = [];
  let asOf = "";
  const year = Number(today.slice(0, 4));
  // vem da pesquisa mais nova para a mais antiga: a primeira de cada ano é a que vale
  for (const r of body.value ?? []) {
    const refYear = Number(r.DataReferencia);
    if (!(refYear >= year && refYear <= year + 3) || !Number.isFinite(Number(r.Mediana))) continue;
    const series = r.Indicador === "Selic" ? "focus_selic" : r.Indicador === "IPCA" ? "focus_ipca" : null;
    if (!series || seen.has(`${series}${refYear}`)) continue;
    seen.add(`${series}${refYear}`);
    rows.push({ series, ref_date: `${refYear}-12-31`, value: Number(r.Mediana) });
    if (r.Data > asOf) asOf = r.Data.slice(0, 10);
  }
  if (rows.length === 0) throw new Error("Focus sem projeções na resposta");
  rows.push({ series: "focus_survey", ref_date: asOf, value: 1 });
  await sql`
    insert into fin_family.market_rates ${sql(rows, "series", "ref_date", "value")}
    on conflict (series, ref_date) do update set value = excluded.value, fetched_at = now()
  `;
}

/**
 * Projeções do Focus em cache, renovadas uma vez por dia em segundo plano. Só espera o Banco
 * Central na primeira vez. Nunca lança erro: sem Focus, a alocação usa só prazo e perfil.
 */
export async function getFocus(): Promise<Pick<Scenario, "focus" | "focusDate">> {
  const read = () => sql<{ series: string; ref_date: string; value: string; fresh: boolean }[]>`
    select series, ref_date, value, fetched_at > now() - interval '24 hours' as fresh
    from fin_family.market_rates
    where series in ('focus_selic', 'focus_ipca', 'focus_survey')
    order by ref_date asc
  `;
  try {
    let rows = await read();
    if (rows.length === 0) {
      await pullFocus();
      rows = await read();
    } else if (!rows.some((r) => r.fresh)) {
      after(() => pullFocus().catch((err) => console.error("Falha ao atualizar o Focus:", err)));
    }
    const year = Number(todayISO().slice(0, 4));
    const years = [...new Set(rows.filter((r) => r.series !== "focus_survey").map((r) => Number(r.ref_date.slice(0, 4))))]
      .filter((y) => y >= year);
    const value = (series: string, y: number) => {
      const row = rows.find((r) => r.series === series && r.ref_date.startsWith(String(y)));
      return row ? Number(row.value) : null;
    };
    return {
      focus: years.map((y) => ({ year: y, selic: value("focus_selic", y), ipca: value("focus_ipca", y) })),
      focusDate: rows.filter((r) => r.series === "focus_survey").at(-1)?.ref_date ?? null,
    };
  } catch (err) {
    console.error("Falha ao ler as projeções do Focus:", err);
    return { focus: [], focusDate: null };
  }
}
