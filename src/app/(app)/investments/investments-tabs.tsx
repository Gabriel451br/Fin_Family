"use client";

import Link from "next/link";
import { ChevronRight, Compass, Landmark } from "lucide-react";
import { useState } from "react";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { formatCurrency, formatPercent } from "@/lib/format";
import type { InvestmentsOverview } from "@/lib/data/investments";
import type { EquitiesOverview } from "@/lib/data/equities";
import { groupOf, type EquityGroup } from "@/lib/equities";
import { cn } from "@/lib/cn";
import { InvestmentsClient } from "./investments-client";
import { EquitiesClient } from "./equities-client";

export type InvestmentsTab = "fixed" | "funds" | "stocks";

/** Patrimônio investido (renda fixa + renda variável) e as abas de cada tipo de investimento. */
export function InvestmentsTabs({
  initialTab,
  fixed,
  equities,
  currency,
  canManage,
}: {
  initialTab: InvestmentsTab;
  fixed: InvestmentsOverview;
  equities: EquitiesOverview;
  currency: string;
  canManage: boolean;
}) {
  const [tab, setTab] = useState(initialTab);

  const fixedValue = fixed.totals.net;
  const valueOf = (group: EquityGroup) =>
    equities.byClass.filter((c) => groupOf(c.assetClass) === group).reduce((s, c) => s + c.value, 0);
  const total = fixedValue + equities.totals.marketValue;
  const parts = [
    { label: "Renda fixa", value: fixedValue, color: "bg-[#2a78d6]" },
    { label: "Fundos", value: valueOf("funds"), color: "bg-[#1baf7a]" },
    { label: "Ações e ETFs", value: valueOf("stocks"), color: "bg-[#eb6834]" },
  ].map((p) => ({ ...p, pct: total > 0 ? (p.value / total) * 100 : 0 }));

  return (
    <div className="space-y-6">
      {total > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Patrimônio investido
          </p>
          <p className="text-3xl font-semibold tabular-nums text-slate-900">
            {formatCurrency(total, currency)}
          </p>
          <div
            className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-slate-100"
            role="img"
            aria-label={parts.map((p) => `${p.label} ${formatPercent(p.pct, 0)}`).join(", ")}
          >
            {parts
              .filter((p) => p.value > 0)
              .map((p) => (
                <div key={p.label} className={cn("h-full", p.color)} style={{ width: `${p.pct}%` }} />
              ))}
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
            {parts.map((p) => (
              <p key={p.label} className="min-w-0 text-slate-600">
                <span className={cn("mr-1.5 inline-block h-2 w-2 rounded-full", p.color)} />
                {p.label}
                <span className="block font-medium tabular-nums text-slate-900">
                  {formatCurrency(p.value, currency)}
                </span>
                <span className="block text-slate-500">{formatPercent(p.pct, 0)}</span>
              </p>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Renda fixa pelo valor líquido estimado; o resto pelo valor de mercado.
          </p>
        </section>
      )}

      <nav className="grid grid-cols-2 gap-3" aria-label="Atalhos de investimentos">
        {[
          { href: "/planning?tab=allocation", Icon: Compass, title: "Carteira e dicas", text: "Quanto por classe" },
          { href: "/connections", Icon: Landmark, title: "Extrato e banco", text: "Arquivo ou automático" },
        ].map(({ href, Icon, title, text }) => (
          <Link
            key={href}
            href={href}
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 hover:bg-slate-50"
          >
            <Icon className="h-4 w-4 shrink-0 text-[#1c5cab]" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-slate-900">{title}</span>
              <span className="block truncate text-xs text-slate-500">{text}</span>
            </span>
            <ChevronRight className="hidden h-4 w-4 shrink-0 text-slate-300 sm:block" aria-hidden />
          </Link>
        ))}
      </nav>

      <SegmentedControl
        label="Tipo de investimento"
        value={tab}
        options={[
          { value: "fixed", label: "Renda fixa" },
          { value: "funds", label: "Fundos" },
          { value: "stocks", label: "Ações e ETFs" },
        ]}
        onChange={setTab}
      />

      {tab === "fixed" ? (
        <InvestmentsClient overview={fixed} currency={currency} canManage={canManage} />
      ) : (
        <EquitiesClient key={tab} group={tab} overview={equities} currency={currency} canManage={canManage} />
      )}
    </div>
  );
}
