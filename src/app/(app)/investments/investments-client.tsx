"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, Plus, ShieldCheck } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { formatCurrency, formatDayMonth, formatPercent } from "@/lib/format";
import { RESERVE_GOAL_MONTHS } from "@/lib/planning";
import { type InvestmentsOverview } from "@/lib/data/investments";
import { investmentLabel } from "./investment-label";
import { DetailPanel } from "./investment-detail";
import { InvestmentForm } from "./investment-forms";

export function InvestmentsClient({
  overview,
  currency,
  canManage,
}: {
  overview: InvestmentsOverview;
  currency: string;
  canManage: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = overview.items.find((i) => i.id === openId) ?? null;
  const { totals, reserve, indicators } = overview;

  const coverage = reserve.coverageMonths;
  const coveragePct = coverage === null ? 0 : Math.min(100, (coverage / RESERVE_GOAL_MONTHS) * 100);

  return (
    <div className="space-y-6">
      {/* Indicadores */}
      <section className="grid grid-cols-3 gap-3">
        <Indicator name="Selic ao ano" value={indicators.selic} />
        <Indicator name="CDI ao ano" value={indicators.cdiAnnual} />
        <Indicator name="IPCA 12 meses" value={indicators.ipca12m} />
      </section>
      {overview.ratesStale && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          Não consegui atualizar os indicadores do Banco Central agora. Os valores abaixo usam o
          último CDI conhecido e podem estar um pouco defasados.
        </p>
      )}

      {overview.items.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-slate-900">Nenhuma aplicação cadastrada</p>
          <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500">
            Cadastre sua reserva (ex: CDB 100% do CDI com liquidez diária) para acompanhar o
            rendimento dia a dia.
          </p>
        </section>
      ) : (
        <>
          {/* Resumo */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Saldo bruto estimado
            </p>
            <p className="text-3xl font-semibold tabular-nums text-slate-900">
              {formatCurrency(totals.gross, currency)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Líquido de IOF/IR se resgatasse hoje:{" "}
              <span className="font-medium text-slate-700">
                {formatCurrency(totals.net, currency)}
              </span>
            </p>
            <dl className="mt-4 grid grid-cols-3 gap-2 text-xs">
              <Stat title="Aplicado" value={formatCurrency(totals.principal, currency)} />
              <Stat
                title="Rendimento"
                value={`${formatCurrency(totals.gain, currency)} (${formatPercent(totals.gainPct)})`}
              />
              <Stat
                title="Contra o CDI"
                value={totals.pctOfCdi === null ? "—" : `${formatPercent(totals.pctOfCdi, 0)} do CDI`}
              />
            </dl>
          </section>

          {/* Reserva de emergência */}
          {reserve.hasReserve && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#1c5cab]" aria-hidden />
                <h2 className="text-sm font-semibold text-slate-900">Reserva de emergência</h2>
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">
                {coverage === null ? "—" : `${coverage.toFixed(1).replace(".", ",")} meses`}
                <span className="ml-2 text-sm font-normal text-slate-500">
                  de despesas cobertos
                </span>
              </p>
              <div
                className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100"
                role="progressbar"
                aria-valuenow={Math.round(coveragePct)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Cobertura da reserva: meta de ${RESERVE_GOAL_MONTHS} meses`}
              >
                <div
                  className="h-full rounded-full bg-[#2a78d6]"
                  style={{ width: `${coveragePct}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Reserva líquida {formatCurrency(reserve.net, currency)} ÷ despesa média de{" "}
                {formatCurrency(reserve.monthlyExpense, currency)}/mês (últimos meses fechados).
                Referência: {RESERVE_GOAL_MONTHS} meses.
              </p>
              <Link
                href="/planning"
                className="mt-2 inline-block text-xs font-medium text-blue-700 hover:underline"
              >
                Ver nas metas →
              </Link>
            </section>
          )}

          {/* Aplicações */}
          <section>
            <h2 className="mb-2 px-1 text-sm font-semibold text-slate-900">Aplicações</h2>
            <ul className="space-y-3">
              {overview.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setOpenId(item.id)}
                    className="block w-full rounded-2xl border border-slate-200 bg-white p-4 text-left hover:bg-slate-50"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {item.name}
                          {item.isEmergency && (
                            <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-[#1c5cab]">
                              reserva
                            </span>
                          )}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {item.institution ? `${item.institution} · ` : ""}
                          {investmentLabel(item)}
                          {item.annualPct !== null && ` · ≈ ${formatPercent(item.annualPct)} a.a.`}
                        </p>
                      </div>
                      <p className="shrink-0 text-base font-semibold tabular-nums text-slate-900">
                        {formatCurrency(item.valuation.gross, currency)}
                      </p>
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      Rendeu{" "}
                      <span className="font-medium text-slate-900">
                        {formatCurrency(item.valuation.gain, currency)} (
                        {formatPercent(item.valuation.gainPct)})
                      </span>
                      {" · "}
                      {item.valuation.calibratedAt
                        ? `saldo real de ${formatDayMonth(item.valuation.calibratedAt)}`
                        : "estimado na curva"}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {/* Projeção */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Projeção</h2>
            <p className="mb-3 text-xs text-slate-500">
              Mantendo as taxas de hoje
              {indicators.cdiAnnual !== null ? ` (CDI ${formatPercent(indicators.cdiAnnual)} a.a.` : ""}
              {indicators.cdiAnnual !== null && indicators.ipca12m !== null
                ? `, IPCA 12 meses ${formatPercent(indicators.ipca12m)}`
                : ""}
              {indicators.cdiAnnual !== null ? ")" : ""} e sem novos aportes. Valores brutos.
            </p>
            <div className="grid grid-cols-3 gap-2 text-center">
              {overview.projection.map((p) => (
                <div key={p.months} className="rounded-lg bg-slate-50 p-2">
                  <p className="text-[11px] text-slate-500">em {p.months} meses</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                    {formatCurrency(p.gross, currency)}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {canManage && (
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white py-3 text-sm font-medium text-slate-600 hover:bg-slate-50"
        >
          <Plus className="h-4 w-4" /> Adicionar aplicação
        </button>
      )}

      <p className="px-1 text-xs text-slate-500">
        Valores <strong>estimados</strong> por marcação na curva, sempre pela taxa contratada: o CDI
        diário do Banco Central × o percentual (pós-fixado), a taxa ao ano por dia útil
        (prefixado) ou o IPCA do mês + a taxa real (híbrido). O saldo oficial do banco pode
        diferir um pouco; use <em>Informar saldo real</em> para recalibrar. IR e IOF são
        estimados pela tabela regressiva (LCI/LCA isentas).
      </p>

      <Modal open={creating} onClose={() => setCreating(false)} title="Nova aplicação">
        {creating && <InvestmentForm item={null} onDone={() => setCreating(false)} />}
      </Modal>

      <Modal open={open !== null} onClose={() => setOpenId(null)} title={open?.name ?? ""}>
        {open && (
          <DetailPanel
            key={open.id}
            item={open}
            currency={currency}
            canManage={canManage}
            onClose={() => setOpenId(null)}
          />
        )}
      </Modal>
    </div>
  );
}

function Indicator({ name, value }: { name: string; value: number | null }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <p className="text-[11px] text-slate-500">{name}</p>
      <p className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
        {value === null ? "—" : formatPercent(value)}
      </p>
    </div>
  );
}

function Stat({ title, value }: { title: string; value: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-2">
      <dt className="text-slate-500">{title}</dt>
      <dd className="mt-0.5 break-words font-medium tabular-nums text-slate-900">{value}</dd>
    </div>
  );
}
