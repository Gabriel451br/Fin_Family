import Link from "next/link";
import { AlertTriangle, ChevronDown, CircleAlert, Lightbulb, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatCurrency, formatPercent } from "@/lib/format";
import {
  FIXED_SHARE_REF,
  SAVE_SHARE_REF,
  SPENDING_PROFILE_LABELS,
  type SpendingProfile,
  type Tip,
  type TipsResult,
} from "@/lib/tips";

const MAX_SHOWN = 3;

const TONE: Record<Tip["tone"], { Icon: React.ElementType; color: string }> = {
  alert: { Icon: AlertTriangle, color: "text-[#d03b3b]" },
  warn: { Icon: CircleAlert, color: "text-amber-700" },
  good: { Icon: Sparkles, color: "text-[#1c5cab]" },
  idea: { Icon: Lightbulb, color: "text-[#1c5cab]" },
};

function TipItem({ tip }: { tip: Tip }) {
  const { Icon, color } = TONE[tip.tone];
  return (
    <li className="flex gap-3 py-3">
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", color)} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-slate-900">{tip.title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{tip.text}</p>
        <Link href={tip.href} className="mt-1 inline-block py-0.5 text-xs font-medium text-blue-700 hover:underline">
          {tip.action} →
        </Link>
      </div>
    </li>
  );
}

/** Para onde vai cada R$ 100 que entram: fixas, variáveis e o que sobra. */
function ProfileBar({ profile, currency }: { profile: SpendingProfile; currency: string }) {
  const save = Math.max(0, profile.savePct);
  const whole = Math.max(100, profile.fixedPct + profile.variablePct);
  const parts = [
    { label: "Fixas", value: profile.fixedPct, color: "bg-[#1c5cab]", hint: `ref. até ${FIXED_SHARE_REF}%` },
    { label: "Dia a dia", value: profile.variablePct, color: "bg-[#eb6834]", hint: "ref. até 30%" },
    { label: "Sobra", value: profile.savePct, color: "bg-[#7fb0ee]", hint: `ref. ${SAVE_SHARE_REF}%` },
  ];
  return (
    <div className="mt-3">
      <p className="text-sm font-medium text-slate-900">{SPENDING_PROFILE_LABELS[profile.kind]}</p>
      <p className="text-xs text-slate-500">
        {profile.surplus >= 0 ? "Sobram" : "Faltam"}{" "}
        {formatCurrency(Math.abs(profile.surplus), currency)} por mês,{" "}
        {profile.months > 0
          ? `na média de ${profile.months} ${profile.months === 1 ? "mês fechado" : "meses fechados"}`
          : "pelo que está planejado (ainda não há mês fechado)"}
      </p>
      <div className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
        <div className="bg-[#1c5cab]" style={{ width: `${(profile.fixedPct / whole) * 100}%` }} />
        <div className="bg-[#eb6834]" style={{ width: `${(profile.variablePct / whole) * 100}%` }} />
        <div className="bg-[#7fb0ee]" style={{ width: `${(save / whole) * 100}%` }} />
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
        {parts.map((p) => (
          <div key={p.label}>
            <dt className="flex items-center gap-1.5 text-slate-600">
              <span className={cn("h-2 w-2 rounded-full", p.color)} aria-hidden /> {p.label}
            </dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-slate-900">
              {p.value < 0 ? "−" : ""}
              {formatPercent(Math.abs(p.value), 0)}
              <span className="block font-normal text-slate-500">{p.hint}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Dicas de gastos a partir do perfil da família: as 3 mais importantes e o resto recolhido. */
export function TipsCard({ result, currency }: { result: TipsResult; currency: string }) {
  const { profile, tips } = result;
  if (!profile && tips.length === 0) return null;
  const more = tips.slice(MAX_SHOWN);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-sm font-semibold text-slate-900">Dicas para o seu dinheiro</h2>
      {profile && <ProfileBar profile={profile} currency={currency} />}
      {tips.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
          {tips.slice(0, MAX_SHOWN).map((t) => (
            <TipItem key={t.id} tip={t} />
          ))}
        </ul>
      )}
      {more.length > 0 && (
        <details className="group border-t border-slate-100 pt-3">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-blue-700 [&::-webkit-details-marker]:hidden">
            {more.length === 1 ? "Ver mais 1 dica" : `Ver mais ${more.length} dicas`}
            <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="divide-y divide-slate-100">
            {more.map((t) => (
              <TipItem key={t.id} tip={t} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
