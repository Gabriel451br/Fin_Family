"use client";

import Link from "next/link";
import { ChevronRight, Compass, Landmark } from "lucide-react";
import { useState } from "react";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { formatCurrency, formatPercent } from "@/lib/format";
import type { InvestmentsOverview } from "@/lib/data/investments";
import type { EquitiesOverview } from "@/lib/data/equities";
import { InvestmentsClient } from "./investments-client";
import { EquitiesClient } from "./equities-client";

type Tab = "fixed" | "equities";

/** Patrimônio investido (renda fixa + renda variável) e as abas de cada tipo de investimento. */
export function InvestmentsTabs({
  fixed,
  equities,
  currency,
  canManage,
}: {
  fixed: InvestmentsOverview;
  equities: EquitiesOverview;
  currency: string;
  canManage: boolean;
}) {
  const [tab, setTab] = useState<Tab>("fixed");

  const fixedValue = fixed.totals.net;
  const equityValue = equities.totals.marketValue;
  const total = fixedValue + equityValue;
  const fixedPct = total > 0 ? (fixedValue / total) * 100 : 0;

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
            className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-100"
            role="img"
            aria-label={`Renda fixa ${formatPercent(fixedPct, 0)}, renda variável ${formatPercent(100 - fixedPct, 0)}`}
          >
            <div className="h-full bg-[#2a78d6]" style={{ width: `${fixedPct}%` }} />
            <div className="h-full bg-[#eb6834]" style={{ width: `${100 - fixedPct}%` }} />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3 text-xs">
            <p className="text-slate-600">
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#2a78d6]" />
              Renda fixa {formatPercent(fixedPct, 0)}
              <span className="block pl-3.5 font-medium tabular-nums text-slate-900">
                {formatCurrency(fixedValue, currency)}
              </span>
            </p>
            <p className="text-slate-600">
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#eb6834]" />
              Renda variável {formatPercent(100 - fixedPct, 0)}
              <span className="block pl-3.5 font-medium tabular-nums text-slate-900">
                {formatCurrency(equityValue, currency)}
              </span>
            </p>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Renda fixa pelo valor líquido estimado; renda variável pelo valor de mercado.
          </p>
        </section>
      )}

      <nav className="grid grid-cols-2 gap-3" aria-label="Atalhos de investimentos">
        {[
          { href: "/planning?tab=allocation", Icon: Compass, title: "Carteira e dicas", text: "Quanto por classe" },
          { href: "/connections", Icon: Landmark, title: "Conectar banco", text: "Via Open Finance" },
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
          { value: "equities", label: "Renda variável" },
        ]}
        onChange={setTab}
      />

      {tab === "fixed" ? (
        <InvestmentsClient overview={fixed} currency={currency} canManage={canManage} />
      ) : (
        <EquitiesClient overview={equities} currency={currency} canManage={canManage} />
      )}
    </div>
  );
}
