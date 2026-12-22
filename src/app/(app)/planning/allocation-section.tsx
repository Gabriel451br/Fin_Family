"use client";

import Link from "next/link";
import { useState } from "react";
import { Lightbulb } from "lucide-react";
import { Label, Select } from "@/components/ui/field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { formatCurrency, formatDate, formatPercent } from "@/lib/format";
import {
  BUCKETS,
  BUCKET_LABELS,
  BUCKET_ROLE,
  HORIZON_LABELS,
  PROFILE_LABELS,
  allocationFor,
  buildInvestmentTips,
  currentAllocation,
  type Horizon,
  type InvestorProfileKind,
} from "@/lib/planning";
import type { PlanningData, PlanningTab } from "./planning-client";

const PROFILES = Object.keys(PROFILE_LABELS) as InvestorProfileKind[];
const HORIZONS = Object.keys(HORIZON_LABELS) as Horizon[];

/** Carteira de referência por classe (sem ativos), comparada com a atual, e dicas. */
export function AllocationSection({
  data,
  onOpen,
}: {
  data: PlanningData;
  onOpen: (tab: PlanningTab) => void;
}) {
  const { scenario, currency, holdings } = data;
  const [profile, setProfile] = useState<InvestorProfileKind>(data.profile?.profile ?? "moderado");
  const [horizon, setHorizon] = useState<Horizon>("long");
  const year = Number(data.monthStart.slice(0, 4));

  const result = allocationFor(profile, horizon, scenario, year);
  const current = currentAllocation(holdings);
  // comparar só faz sentido com a carteira de longo prazo, não com a reserva
  const compare = current.total > 0 && horizon !== "reserve";
  const tips = buildInvestmentTips({
    currency,
    today: data.today,
    holdings,
    reserveMonths: data.reserve?.hasReserve ? data.reserve.coverageMonths : null,
    target: horizon === "reserve" || !data.profile ? null : result.allocation,
  });
  const shown = BUCKETS.filter((b) => result.allocation[b] > 0 || (compare && current.pct[b] >= 0.5));

  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <Label htmlFor="horizon">Para qual objetivo</Label>
          <Select id="horizon" value={horizon} onChange={(e) => setHorizon(e.target.value as Horizon)}>
            {HORIZONS.map((h) => (
              <option key={h} value={h}>
                {HORIZON_LABELS[h]}
              </option>
            ))}
          </Select>
        </div>
        {horizon !== "reserve" && (
          <SegmentedControl
            label="Perfil"
            value={profile}
            options={PROFILES.map((p) => ({ value: p, label: PROFILE_LABELS[p] }))}
            onChange={setProfile}
          />
        )}
        {!data.profile && (
          <button
            type="button"
            onClick={() => onOpen("profile")}
            className="text-xs font-medium text-blue-700 hover:underline"
          >
            Não sabe seu perfil? Faça o teste →
          </button>
        )}

        <div>
          <h2 className="text-sm font-semibold text-slate-900">Percentual por classe</h2>
          {compare && (
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
              <span className="inline-block h-3 w-0.5 bg-slate-900" aria-hidden /> O traço marca quanto
              você tem hoje, sem contar a reserva
            </p>
          )}
          <ul className="mt-3 space-y-4">
            {shown.map((b) => {
              const target = result.allocation[b];
              return (
                <li key={b}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium text-slate-900">{BUCKET_LABELS[b]}</span>
                    <span className="shrink-0 tabular-nums">
                      <span className="font-semibold text-slate-900">{target}%</span>
                      {compare && (
                        <span className="ml-2 text-xs text-slate-500">
                          hoje {formatPercent(current.pct[b], 0)}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="relative my-1.5 h-2.5 rounded-full bg-slate-100" aria-hidden>
                    <div className="h-full rounded-full bg-[#2a78d6]" style={{ width: `${target}%` }} />
                    {compare && (
                      <div
                        className="absolute -inset-y-0.5 w-0.5 bg-slate-900"
                        style={{ left: `min(${current.pct[b]}%, calc(100% - 2px))` }}
                      />
                    )}
                  </div>
                  <p className="text-xs text-slate-500">{BUCKET_ROLE[b]}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">O cenário nesta sugestão</h2>
        {scenario.focus.length > 0 && (
          <table className="mt-3 w-full text-sm tabular-nums">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th className="font-medium">Projeção</th>
                <th className="text-right font-medium">Selic</th>
                <th className="text-right font-medium">IPCA</th>
              </tr>
            </thead>
            <tbody className="text-slate-900">
              <tr className="border-t border-slate-100">
                <td className="py-1.5">Hoje</td>
                <td className="text-right">{scenario.selicNow === null ? "—" : formatPercent(scenario.selicNow)}</td>
                <td className="text-right">{scenario.ipca12m === null ? "—" : formatPercent(scenario.ipca12m)}</td>
              </tr>
              {/* depois do último Copom do ano, a pesquisa não projeta mais a Selic dele */}
              {scenario.focus.filter((f) => f.selic !== null).slice(0, 3).map((f) => (
                <tr key={f.year} className="border-t border-slate-100">
                  <td className="py-1.5">Fim de {f.year}</td>
                  <td className="text-right">{f.selic === null ? "—" : formatPercent(f.selic)}</td>
                  <td className="text-right">{f.ipca === null ? "—" : formatPercent(f.ipca)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600">
          {result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-slate-500">
          {scenario.focusDate
            ? `Fonte: pesquisa Focus do Banco Central de ${formatDate(scenario.focusDate)}, a mediana do que o mercado espera.`
            : "Não consegui ler a pesquisa Focus do Banco Central agora."}
        </p>
      </section>

      {tips.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Dicas para os seus investimentos</h2>
          <ul className="mt-2 divide-y divide-slate-100">
            {tips.map((t) => (
              <li key={t.id} className="flex gap-3 py-3">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-[#1c5cab]" aria-hidden />
                <div>
                  <p className="text-sm font-medium text-slate-900">{t.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{t.text}</p>
                </div>
              </li>
            ))}
          </ul>
          <Link href="/investments" className="text-xs font-medium text-blue-700 hover:underline">
            Abrir investimentos ({formatCurrency(holdings.reduce((s, h) => s + h.value, 0), currency)}) →
          </Link>
        </section>
      )}

      <p className="px-1 text-xs text-slate-500">
        Percentuais de referência para estudo, por classe e nunca por ativo. Não é recomendação de
        investimento: confirme com um profissional antes de decidir valores altos. ETFs aparecem em
        Ações Brasil e BDRs em Exterior.
      </p>
    </div>
  );
}
