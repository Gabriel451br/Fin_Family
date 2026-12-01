"use client";

import { useState } from "react";
import { AlertTriangle, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { Input, Label, Select, FieldError } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Modal } from "@/components/ui/modal";
import { SubmitButton } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { formatCurrency, formatDate, formatDayMonth, formatPercent, todayISO } from "@/lib/format";
import type { InvestmentView, InvestmentsOverview } from "@/lib/data/investments";
import {
  addMovementAction,
  removeCheckpointAction,
  removeInvestmentAction,
  removeMovementAction,
  saveCheckpointAction,
  saveInvestmentAction,
} from "./actions";

const KIND_LABELS: Record<string, string> = {
  rdb: "RDB",
  cdb: "CDB",
  lci: "LCI",
  lca: "LCA",
};

/** Meta de cobertura da reserva de emergência (meses de despesa). Ajustável na fase de perfil. */
const RESERVE_GOAL_MONTHS = 6;

function label(item: InvestmentView) {
  return `${KIND_LABELS[item.kind] ?? item.kind.toUpperCase()} ${formatPercent(item.ratePct, item.ratePct % 1 === 0 ? 0 : 1)} do CDI`;
}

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
        <Indicator name="Selic (meta)" value={indicators.selic} suffix=" a.a." />
        <Indicator name="CDI" value={indicators.cdiAnnual} suffix=" a.a." />
        <Indicator name="IPCA 12m" value={indicators.ipca12m} />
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
                Meta de referência: {RESERVE_GOAL_MONTHS} meses — vamos ajustar quando definirmos
                o seu perfil.
              </p>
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
                          {label(item)}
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
              Se o CDI ficar como hoje
              {indicators.cdiAnnual !== null ? ` (${formatPercent(indicators.cdiAnnual)} a.a.)` : ""} e
              sem novos aportes. Valores brutos.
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
        Valores <strong>estimados</strong> por marcação na curva: o app aplica o CDI diário do
        Banco Central × o percentual contratado sobre os seus aportes. O saldo oficial do banco
        pode diferir um pouco; use <em>Informar saldo real</em> para recalibrar. IR e IOF são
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

function Indicator({ name, value, suffix = "" }: { name: string; value: number | null; suffix?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <p className="text-[11px] text-slate-500">{name}</p>
      <p className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
        {value === null ? "—" : `${formatPercent(value)}${suffix}`}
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

type Mode = "view" | "move" | "balance" | "edit";

function DetailPanel({
  item,
  currency,
  canManage,
  onClose,
}: {
  item: InvestmentView;
  currency: string;
  canManage: boolean;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>("view");
  const [error, setError] = useState<string | null>(null);
  const v = item.valuation;

  async function run(fn: () => Promise<{ error?: string }>, after?: () => void) {
    const result = await fn();
    setError(result.error ?? null);
    if (!result.error) after?.();
  }

  if (mode === "edit") {
    return <InvestmentForm item={item} onDone={() => setMode("view")} />;
  }
  if (mode === "move") {
    return <MovementForm item={item} onDone={() => setMode("view")} />;
  }
  if (mode === "balance") {
    return <BalanceForm item={item} currency={currency} onDone={() => setMode("view")} />;
  }

  const rows: Array<[string, string]> = [
    ["Aplicado", formatCurrency(v.principal, currency)],
    ["Saldo bruto estimado", formatCurrency(v.gross, currency)],
    ["Rendimento bruto", `${formatCurrency(v.gain, currency)} (${formatPercent(v.gainPct)})`],
    ["IOF estimado", formatCurrency(v.iof, currency)],
    ["IR estimado", item.taxExempt ? "isento" : formatCurrency(v.ir, currency)],
    ["Saldo líquido estimado", formatCurrency(v.net, currency)],
    ["Contra o CDI", v.pctOfCdi === null ? "—" : `${formatPercent(v.pctOfCdi, 0)} do CDI`],
  ];

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">
        {item.institution ? `${item.institution} · ` : ""}
        {label(item)} · liquidez {item.liquidity === "daily" ? "diária" : "no vencimento"}
        {item.maturityDate ? ` · vence ${formatDate(item.maturityDate)}` : ""}
      </p>

      <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {rows.map(([k, val]) => (
          <div key={k} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
            <dt className="text-slate-500">{k}</dt>
            <dd className="font-medium tabular-nums text-slate-900">{val}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-slate-500">
        {v.calibratedAt
          ? `Recalibrado com o saldo real de ${formatDate(v.calibratedAt)}; depois disso é estimativa na curva.`
          : "Estimativa na curva (sem saldo real informado)."}
        {v.extrapolatedDays > 0 &&
          ` ${v.extrapolatedDays === 1 ? "O último dia útil usa" : `Os últimos ${v.extrapolatedDays} dias úteis usam`} a última taxa de CDI conhecida.`}
      </p>

      {canManage && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode("move")}
            className="rounded-lg bg-[#2a78d6] py-2 text-sm font-semibold text-white hover:bg-[#1c5cab]"
          >
            Aporte / resgate
          </button>
          <button
            type="button"
            onClick={() => setMode("balance")}
            className="rounded-lg border border-slate-300 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Informar saldo real
          </button>
          <button
            type="button"
            onClick={() => setMode("edit")}
            className="col-span-2 rounded-lg border border-slate-200 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Editar aplicação
          </button>
        </div>
      )}

      {item.checkpoint && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <span>
            Saldo real informado: {formatCurrency(item.checkpoint.grossBalance, currency)} em{" "}
            {formatDate(item.checkpoint.date)}
          </span>
          {canManage && (
            <button
              type="button"
              className="shrink-0 font-medium text-red-600"
              onClick={() => run(() => removeCheckpointAction(item.checkpoint!.id))}
            >
              Remover
            </button>
          )}
        </div>
      )}

      <div>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Movimentações
        </h3>
        {item.movements.length === 0 ? (
          <p className="text-xs text-slate-500">Nenhuma movimentação.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {[...item.movements].reverse().map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block text-slate-900">
                    {m.kind === "deposit" ? "Aporte" : "Resgate"}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {formatDate(m.date)}
                    {m.note ? ` · ${m.note}` : ""}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 font-medium tabular-nums",
                    m.kind === "deposit" ? "text-[#1c5cab]" : "text-slate-900",
                  )}
                >
                  {m.kind === "deposit" ? "+" : "−"}
                  {formatCurrency(m.amount, currency)}
                </span>
                {canManage && (
                  <button
                    type="button"
                    aria-label="Excluir movimentação"
                    onClick={() => {
                      if (confirm("Excluir esta movimentação?")) run(() => removeMovementAction(m.id));
                    }}
                    className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <FieldError>{error}</FieldError>

      {canManage && (
        <button
          type="button"
          onClick={() => {
            if (!confirm(`Remover "${item.name}" e todo o histórico dela?`)) return;
            run(() => removeInvestmentAction(item.id), onClose);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium text-red-600 hover:bg-red-50"
        >
          <Trash2 className="h-4 w-4" /> Remover aplicação
        </button>
      )}
    </div>
  );
}

function InvestmentForm({ item, onDone }: { item: InvestmentView | null; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);

  async function submit(formData: FormData) {
    const result = await saveInvestmentAction(item?.id ?? null, formData);
    if (result.error) setError(result.error);
    else onDone();
  }

  return (
    <form action={submit} className="space-y-4">
      <div>
        <Label htmlFor="inv-name">Nome</Label>
        <Input
          id="inv-name"
          name="name"
          required
          maxLength={60}
          defaultValue={item?.name}
          placeholder="Ex: Reserva de emergência"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="inv-institution">Instituição</Label>
          <Input
            id="inv-institution"
            name="institution"
            maxLength={40}
            defaultValue={item?.institution ?? ""}
            placeholder="Ex: Nubank"
          />
        </div>
        <div>
          <Label htmlFor="inv-kind">Tipo</Label>
          <Select id="inv-kind" name="kind" defaultValue={item?.kind ?? "rdb"}>
            <option value="rdb">RDB (caixinha)</option>
            <option value="cdb">CDB</option>
            <option value="lci">LCI (isenta de IR)</option>
            <option value="lca">LCA (isenta de IR)</option>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="inv-rate">% do CDI</Label>
          <Input
            id="inv-rate"
            name="rate"
            inputMode="decimal"
            required
            defaultValue={item ? String(item.ratePct).replace(".", ",") : "100"}
          />
        </div>
        <div>
          <Label htmlFor="inv-liquidity">Liquidez</Label>
          <Select id="inv-liquidity" name="liquidity" defaultValue={item?.liquidity ?? "daily"}>
            <option value="daily">Diária</option>
            <option value="maturity">No vencimento</option>
          </Select>
        </div>
      </div>
      {!item && (
        <>
          <div>
            <Label htmlFor="inv-initial">Saldo hoje</Label>
            <MoneyInput id="inv-initial" name="initial_amount" required />
            <p className="mt-1 text-xs text-slate-500">
              Como aparece hoje no app do banco. O rendimento passa a ser contado <strong>a partir
              de hoje</strong>, com o CDI de cada dia (a variação da Selic entra na conta). Não
              precisa lançar aportes e resgates antigos.
            </p>
          </div>
          <div>
            <Label htmlFor="inv-age">Há quanto tempo esse dinheiro está aplicado?</Label>
            <Select id="inv-age" name="age_days" defaultValue="90">
              <option value="0">Menos de 30 dias</option>
              <option value="90">1 a 6 meses</option>
              <option value="270">6 meses a 1 ano</option>
              <option value="540">1 a 2 anos</option>
              <option value="800">Mais de 2 anos</option>
            </Select>
            <p className="mt-1 text-xs text-slate-500">
              Só serve para estimar IR e IOF (aproximado, se foram vários aportes).
            </p>
          </div>
          <input type="hidden" name="start_date" value={todayISO()} />
        </>
      )}
      {item && <input type="hidden" name="start_date" value={item.startDate} />}
      <div>
        <Label htmlFor="inv-maturity">Vencimento (opcional)</Label>
        <Input
          id="inv-maturity"
          name="maturity_date"
          type="date"
          defaultValue={item?.maturityDate ?? ""}
        />
      </div>
      <label className="flex items-start gap-3 rounded-lg border border-slate-200 p-3">
        <input
          type="checkbox"
          name="is_emergency"
          defaultChecked={item?.isEmergency ?? true}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
        />
        <span>
          <span className="block text-sm font-medium text-slate-900">Faz parte da reserva de emergência</span>
          <span className="block text-xs text-slate-500">
            Entra na conta de quantos meses de despesas a reserva cobre.
          </span>
        </span>
      </label>
      <FieldError>{error}</FieldError>
      <SubmitButton size="lg" className="w-full">
        Salvar
      </SubmitButton>
    </form>
  );
}

function MovementForm({ item, onDone }: { item: InvestmentView; onDone: () => void }) {
  const [kind, setKind] = useState<"deposit" | "withdrawal">("deposit");
  const [error, setError] = useState<string | null>(null);

  async function submit(formData: FormData) {
    const result = await addMovementAction(item.id, formData);
    if (result.error) setError(result.error);
    else onDone();
  }

  return (
    <form action={submit} className="space-y-4">
      <input type="hidden" name="kind" value={kind} />
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Aporte ou resgate">
        {(
          [
            ["deposit", "Aporte (+)"],
            ["withdrawal", "Resgate (−)"],
          ] as const
        ).map(([value, text]) => (
          <button
            key={value}
            type="button"
            onClick={() => setKind(value)}
            aria-pressed={kind === value}
            className={cn(
              "rounded-lg border py-2 text-sm font-medium",
              kind === value
                ? "border-slate-900 bg-slate-900 text-white"
                : "border-slate-200 bg-white text-slate-700",
            )}
          >
            {text}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="mv-amount">Valor</Label>
          <MoneyInput id="mv-amount" name="amount" required />
        </div>
        <div>
          <Label htmlFor="mv-date">Data</Label>
          <Input id="mv-date" name="date" type="date" required defaultValue={todayISO()} />
        </div>
      </div>
      <div>
        <Label htmlFor="mv-note">Observação (opcional)</Label>
        <Input id="mv-note" name="note" maxLength={80} />
      </div>
      <FieldError>{error}</FieldError>
      <SubmitButton size="lg" className="w-full">
        Registrar
      </SubmitButton>
      <button type="button" onClick={onDone} className="w-full py-2 text-sm text-slate-500">
        Voltar
      </button>
    </form>
  );
}

function BalanceForm({
  item,
  currency,
  onDone,
}: {
  item: InvestmentView;
  currency: string;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);

  async function submit(formData: FormData) {
    const result = await saveCheckpointAction(item.id, formData);
    if (result.error) setError(result.error);
    else onDone();
  }

  return (
    <form action={submit} className="space-y-4">
      <div className="rounded-lg bg-slate-50 p-3 text-sm">
        <p className="text-xs text-slate-500">Saldo bruto estimado hoje</p>
        <p className="font-semibold tabular-nums text-slate-900">
          {formatCurrency(item.valuation.gross, currency)}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="cp-balance">Saldo real</Label>
          <MoneyInput id="cp-balance" name="balance" required />
        </div>
        <div>
          <Label htmlFor="cp-date">Em</Label>
          <Input id="cp-date" name="date" type="date" required defaultValue={todayISO()} />
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Informe o saldo <strong>bruto</strong> (antes de IR/IOF) como aparece no banco. A partir
        dessa data o app volta a estimar na curva, partindo do valor real.
      </p>
      <FieldError>{error}</FieldError>
      <SubmitButton size="lg" className="w-full">
        Recalibrar
      </SubmitButton>
      <button type="button" onClick={onDone} className="w-full py-2 text-sm text-slate-500">
        Voltar
      </button>
    </form>
  );
}
