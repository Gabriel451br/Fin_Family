"use client";

import { useState, useTransition } from "react";
import { FileSpreadsheet, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { FieldError, Select } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import {
  formatBalance,
  formatCurrency,
  formatDate,
  formatNumber,
  formatPercent,
  formatSignedPercent,
} from "@/lib/format";
import {
  ASSET_CLASS_LABELS,
  groupOf,
  isEtfName,
  totalsOf,
  type AssetClass,
  type EquityGroup,
} from "@/lib/equities";
import type { EquitiesOverview, EquityPositionView } from "@/lib/data/equities";
import { B3Import } from "./b3-import";
import { TradeForm } from "./equity-forms";
import { IncomeSection } from "./income-section";
import { refreshQuotesAction, removeTradeAction, setAssetClassAction } from "./equity-actions";

type Trading = { ticker?: string; assetClass?: EquityPositionView["assetClass"]; side?: "buy" | "sell" } | null;

/** Variação com sinal e cor (azul ganha, vermelho perde); o sinal vai no texto, não só na cor. */
function Delta({ value, pct, currency }: { value: number | null; pct?: number | null; currency: string }) {
  if (value === null) return <span className="text-slate-400">—</span>;
  const color = value < 0 ? "text-[#d03b3b]" : value > 0 ? "text-[#1c5cab]" : "text-slate-500";
  const text = `${value < 0 ? "−" : value > 0 ? "+" : ""}${formatCurrency(Math.abs(value), currency)}`;
  return (
    <span className={cn("font-medium tabular-nums", color)}>
      {text}
      {pct !== undefined && pct !== null && ` (${formatSignedPercent(pct)})`}
    </span>
  );
}

const formatRatio = (v: number) => v.toFixed(2).replace(".", ",");

const GROUP_TEXT = {
  funds: {
    empty: "Nenhum fundo imobiliário",
    help: "Registre a compra pelo código (ex: HGLG11). A cotação, os rendimentos e o preço sobre o valor patrimonial aparecem sozinhos.",
    list: "Seus fundos",
  },
  stocks: {
    empty: "Nenhuma ação ou ETF",
    help: "Registre suas compras de ações, ETFs ou BDRs. O preço médio, o resultado e os dividendos são calculados com os dados da bolsa.",
    list: "Seus ativos",
  },
} as const;

/** Uma aba de renda variável: fundos imobiliários ou ações, ETFs e BDRs. */
export function EquitiesClient({
  group,
  overview,
  currency,
  canManage,
}: {
  group: EquityGroup;
  overview: EquitiesOverview;
  currency: string;
  canManage: boolean;
}) {
  const [trading, setTrading] = useState<Trading>(null);
  const [importing, setImporting] = useState(false);
  const [openTicker, setOpenTicker] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const open = overview.positions.find((p) => p.ticker === openTicker) ?? null;
  const { ibov } = overview;
  const wrongType = overview.positions
    .filter((p) => p.assetClass === "fii" && isEtfName(p.name))
    .map((p) => p.ticker);
  const positions = overview.positions.filter((p) => groupOf(p.assetClass) === group);
  const income = overview.income.filter((l) => l.group === group);
  const totals = totalsOf(positions, overview.realized[group]);
  const byClass = overview.byClass.filter((c) => groupOf(c.assetClass) === group);
  const total = byClass.reduce((s, c) => s + c.value, 0);
  const text = GROUP_TEXT[group];

  function refresh() {
    startRefresh(async () => {
      const result = await refreshQuotesAction();
      setError(result.error ?? null);
    });
  }

  return (
    <div className="space-y-6">
      <section className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <div className="min-w-0">
          <p className="text-[11px] text-slate-500">Ibovespa</p>
          <p className="truncate text-base font-semibold tabular-nums text-slate-900">
            {ibov ? `${formatNumber(ibov.price)} pts` : "—"}
            {ibov?.dayPct !== null && ibov?.dayPct !== undefined && (
              <span
                className={cn(
                  "ml-2 text-xs font-medium",
                  ibov.dayPct < 0 ? "text-[#d03b3b]" : "text-[#1c5cab]",
                )}
              >
                {formatSignedPercent(ibov.dayPct)} hoje
              </span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} aria-hidden />
          {refreshing ? "Atualizando..." : "Atualizar cotações"}
        </button>
      </section>
      <FieldError>{error}</FieldError>

      {canManage && wrongType.length > 0 && <WrongTypeNotice tickers={wrongType} />}

      {positions.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-slate-900">{text.empty}</p>
          <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500">
            {text.help}
          </p>
        </section>
      ) : (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Valor de mercado
            </p>
            <p className="text-3xl font-semibold tabular-nums text-slate-900">
              {formatCurrency(totals.marketValue, currency)}
            </p>
            <dl className="mt-4 grid grid-cols-1 gap-2 text-sm">
              <Row label="Custo (com taxas)" value={formatCurrency(totals.cost, currency)} />
              <Row
                label="Resultado"
                value={<Delta value={totals.unrealized} pct={totals.unrealizedPct} currency={currency} />}
              />
              <Row label="Hoje" value={<Delta value={totals.dayChange} currency={currency} />} />
              {totals.realized !== 0 && (
                <Row
                  label="Já realizado em vendas"
                  value={<Delta value={totals.realized} currency={currency} />}
                />
              )}
            </dl>
            {byClass.length > 1 && total > 0 && (
              <p className="mt-3 text-xs text-slate-500">
                {byClass
                  .map((c) => `${ASSET_CLASS_LABELS[c.assetClass]} ${formatPercent((c.value / total) * 100, 0)}`)
                  .join(" · ")}
              </p>
            )}
            {totals.missingQuotes > 0 && (
              <p className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                {totals.missingQuotes === 1
                  ? "1 ativo está sem cotação agora e entra nos totais pelo custo."
                  : `${totals.missingQuotes} ativos estão sem cotação agora e entram nos totais pelo custo.`}{" "}
                Toque em &quot;Atualizar cotações&quot;.
              </p>
            )}
          </section>

          <IncomeSection
            group={group}
            lines={income}
            positions={positions}
            cashCheckedOn={overview.cashCheckedOn}
            currency={currency}
            canManage={canManage}
          />

          <section>
            <h2 className="mb-2 px-1 text-sm font-semibold text-slate-900">{text.list}</h2>
            <ul className="space-y-3">
              {positions.map((p) => (
                <li key={p.ticker}>
                  <button
                    type="button"
                    onClick={() => setOpenTicker(p.ticker)}
                    className="block w-full rounded-2xl border border-slate-200 bg-white p-4 text-left hover:bg-slate-50"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">
                          {p.ticker}
                          <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            {ASSET_CLASS_LABELS[p.assetClass]}
                          </span>
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {p.name ?? "sem cotação"}
                        </p>
                      </div>
                      <p className="shrink-0 text-base font-semibold tabular-nums text-slate-900">
                        {formatCurrency(p.valueForTotals, currency)}
                      </p>
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      {formatNumber(p.quantity)} × {p.price !== null ? formatCurrency(p.price, currency) : "—"}{" "}
                      · PM {formatCurrency(p.avgPrice, currency)}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Resultado <Delta value={p.unrealized} pct={p.unrealizedPct} currency={currency} />
                      {p.dayChangePct !== null && (
                        <>
                          {" · hoje "}
                          <span
                            className={cn(
                              "font-medium tabular-nums",
                              p.dayChangePct < 0 ? "text-[#d03b3b]" : "text-[#1c5cab]",
                            )}
                          >
                            {formatSignedPercent(p.dayChangePct)}
                          </span>
                        </>
                      )}
                    </p>
                    {(p.yield12 !== null || p.priceToNav !== null) && (
                      <p className="mt-1 text-xs text-slate-600">
                        {[
                          p.yield12 !== null &&
                            `${group === "funds" ? "Rendimento" : "Dividendos"} 12 meses ${formatPercent(p.yield12, 1)}`,
                          p.priceToNav !== null && `P/VP ${formatRatio(p.priceToNav)}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {canManage && (
        <div className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setTrading(group === "funds" ? { assetClass: "fii" } : {})}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white py-3 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            <Plus className="h-4 w-4" /> Registrar compra ou venda
          </button>
          <button
            type="button"
            onClick={() => setImporting(true)}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white py-3 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-4 w-4" /> Importar extrato da B3
          </button>
        </div>
      )}

      <p className="px-1 text-xs text-slate-500">
        Cotações e proventos via Yahoo Finance{group === "funds" ? "; valor patrimonial da CVM" : ""}
        {overview.updatedLabel ? `, atualizadas em ${overview.updatedLabel}` : ""}. Podem ter atraso
        de alguns minutos e não são oficiais. O resultado não inclui{" "}
        {group === "funds" ? "rendimentos" : "dividendos"} nem impostos sobre vendas.
      </p>

      <Modal open={importing} onClose={() => setImporting(false)} title="Importar extrato da B3">
        {importing && <B3Import onDone={() => setImporting(false)} />}
      </Modal>

      <Modal open={trading !== null} onClose={() => setTrading(null)} title="Compra ou venda">
        {trading && (
          <TradeForm
            key={`${trading.ticker ?? "novo"}-${trading.side ?? "buy"}`}
            presetTicker={trading.ticker}
            presetClass={trading.assetClass}
            presetSide={trading.side}
            onDone={() => setTrading(null)}
          />
        )}
      </Modal>

      <Modal open={open !== null} onClose={() => setOpenTicker(null)} title={open?.ticker ?? ""}>
        {open && (
          <PositionDetail
            key={open.ticker}
            position={open}
            currency={currency}
            canManage={canManage}
            onTrade={(side) => {
              setOpenTicker(null);
              setTrading({ ticker: open.ticker, assetClass: open.assetClass, side });
            }}
          />
        )}
      </Modal>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-slate-500">{label}</dt>
      <dd className="tabular-nums text-slate-900">{value}</dd>
    </div>
  );
}

/** Ativos registrados como FII que a bolsa lista como ETF. Só muda se a pessoa tocar. */
function WrongTypeNotice({ tickers }: { tickers: string[] }) {
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();
  const many = tickers.length > 1;
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <p>
        <strong>{tickers.join(", ")}</strong> {many ? "estão como FII, mas são ETFs" : "está como FII, mas é um ETF"}{" "}
        na bolsa.
      </p>
      <button
        type="button"
        disabled={saving}
        onClick={() => start(async () => setError((await setAssetClassAction(tickers, "etf")).error ?? null))}
        className="mt-2 font-medium underline disabled:opacity-50"
      >
        {saving ? "Mudando..." : "Mudar para ETF"}
      </button>
      <FieldError>{error}</FieldError>
    </div>
  );
}

/** O que o ativo rendeu e, nos fundos, quanto custa em relação ao patrimônio. */
function IncomeFacts({ position: p, currency }: { position: EquityPositionView; currency: string }) {
  const last = p.income?.lastEvent ?? null;
  const rows: Array<[string, string]> = [];
  if (p.income && p.income.total > 0) {
    rows.push(["Já rendeu para você", formatCurrency(p.income.total, currency)]);
    if (p.unrealized !== null) {
      rows.push(["Resultado com o que rendeu", formatBalance(p.unrealized + p.realized + p.income.total, currency)]);
    }
  }
  if (p.yield12 !== null) rows.push(["Rendimento em 12 meses", formatPercent(p.yield12, 1)]);
  if (p.yieldOnCost !== null) rows.push(["Sobre o seu preço médio", formatPercent(p.yieldOnCost, 1)]);
  if (last) {
    rows.push(["Último por cota", `${formatNumber(last.perShare, 4)} em ${formatDate(last.exDate)}`]);
  }
  if (p.facts) {
    rows.push([`Valor patrimonial (${formatDate(p.facts.navMonth).slice(3)})`, formatCurrency(p.facts.nav, currency)]);
  }
  if (p.priceToNav !== null) rows.push(["Preço ÷ patrimônio (P/VP)", formatRatio(p.priceToNav)]);
  if (p.facts?.shareholders) rows.push(["Cotistas", formatNumber(p.facts.shareholders)]);

  return (
    <div>
      {rows.length > 0 && (
        <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-3 px-3 py-2">
              <dt className="text-slate-500">{k}</dt>
              <dd className="shrink-0 font-medium tabular-nums text-slate-900">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {p.priceToNav !== null && (
        <p className="mt-2 text-xs text-slate-500">
          P/VP abaixo de 1: a cota custa menos que o patrimônio dela. Não diz sozinho se é bom negócio.
        </p>
      )}
      {p.assetClass === "fii" && (
        <a
          href={`https://www.fundsexplorer.com.br/funds/${p.ticker.toLowerCase()}`}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-block text-xs font-medium text-blue-700 hover:underline"
        >
          Ver {p.ticker} no Funds Explorer →
        </a>
      )}
    </div>
  );
}

function PositionDetail({
  position: p,
  currency,
  canManage,
  onTrade,
}: {
  position: EquityPositionView;
  currency: string;
  canManage: boolean;
  onTrade: (side: "buy" | "sell") => void;
}) {
  const [error, setError] = useState<string | null>(null);

  async function remove(id: string) {
    if (!confirm("Excluir esta operação? O preço médio é recalculado.")) return;
    const result = await removeTradeAction(id);
    setError(result.error ?? null);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-xs text-slate-500">
          {p.name ?? p.ticker}
          {!canManage && ` · ${ASSET_CLASS_LABELS[p.assetClass]}`}
        </p>
        {canManage && (
          <Select
            aria-label="Tipo do ativo"
            className="w-auto! shrink-0"
            value={p.assetClass}
            onChange={async (e) =>
              setError((await setAssetClassAction([p.ticker], e.target.value as AssetClass)).error ?? null)
            }
          >
            {(Object.keys(ASSET_CLASS_LABELS) as AssetClass[]).map((c) => (
              <option key={c} value={c}>
                {ASSET_CLASS_LABELS[c]}
              </option>
            ))}
          </Select>
        )}
      </div>

      <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
        {[
          ["Quantidade", formatNumber(p.quantity)],
          ["Preço médio", formatCurrency(p.avgPrice, currency)],
          ["Cotação", p.price !== null ? formatCurrency(p.price, currency) : "sem cotação"],
          ["Custo", formatCurrency(p.cost, currency)],
          ["Valor de mercado", p.marketValue !== null ? formatCurrency(p.marketValue, currency) : "—"],
        ].map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-3 px-3 py-2">
            <dt className="text-slate-500">{k}</dt>
            <dd className="font-medium tabular-nums text-slate-900">{v}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-3 px-3 py-2">
          <dt className="text-slate-500">Resultado</dt>
          <dd>
            <Delta value={p.unrealized} pct={p.unrealizedPct} currency={currency} />
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 px-3 py-2">
          <dt className="text-slate-500">Hoje</dt>
          <dd>
            <Delta value={p.dayChange} pct={p.dayChangePct} currency={currency} />
          </dd>
        </div>
        {p.realized !== 0 && (
          <div className="flex items-baseline justify-between gap-3 px-3 py-2">
            <dt className="text-slate-500">Realizado em vendas</dt>
            <dd>
              <Delta value={p.realized} currency={currency} />
            </dd>
          </div>
        )}
      </dl>
      {p.quoteLabel && <p className="text-xs text-slate-500">Cotação de {p.quoteLabel}.</p>}

      <IncomeFacts position={p} currency={currency} />

      {canManage && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onTrade("buy")}
            className="rounded-lg bg-[#2a78d6] py-2 text-sm font-semibold text-white hover:bg-[#1c5cab]"
          >
            Comprar mais
          </button>
          <button
            type="button"
            onClick={() => onTrade("sell")}
            className="rounded-lg border border-slate-300 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Vender
          </button>
        </div>
      )}

      <div>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Operações
        </h3>
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {[...p.trades].reverse().map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block text-slate-900">
                  {t.side === "buy" ? "Compra" : "Venda"} · {formatNumber(t.quantity)} ×{" "}
                  {formatCurrency(t.price, currency)}
                </span>
                <span className="block text-xs text-slate-500">
                  {formatDate(t.date)}
                  {t.fees > 0 ? ` · taxas ${formatBalance(t.fees, currency)}` : ""}
                </span>
              </span>
              {canManage && (
                <button
                  type="button"
                  aria-label="Excluir operação"
                  onClick={() => remove(t.id)}
                  className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      <FieldError>{error}</FieldError>
    </div>
  );
}
