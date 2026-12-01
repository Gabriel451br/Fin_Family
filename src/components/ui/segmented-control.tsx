"use client";

import { cn } from "@/lib/cn";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  /** classe de cor da bolinha antes do texto (ex: "bg-[#2a78d6]") */
  dot?: string;
}

/**
 * Grupo de botões de escolha única (ex: Conta / Cartão / VA/VR). Substitui os grupos
 * de botões que se repetiam em vários formulários.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  variant = "filled",
  size = "md",
}: {
  options: ReadonlyArray<SegmentOption<T>>;
  value: T;
  onChange: (value: T) => void;
  /** descrição para leitores de tela */
  label: string;
  /** filled: escolhido fica escuro; outline: escolhido fica com borda forte */
  variant?: "filled" | "outline";
  size?: "md" | "lg";
}) {
  const large = size === "lg";
  return (
    <div
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      role="group"
      aria-label={label}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={selected}
            className={cn(
              "border transition-colors",
              large
                ? "flex items-center justify-center gap-2 rounded-xl border-2 py-2.5 text-sm font-semibold"
                : "rounded-lg py-2 text-sm font-medium",
              variant === "outline" || large
                ? selected
                  ? cn("border-slate-900 bg-white text-slate-900", !large && "ring-1 ring-slate-900")
                  : "border-slate-200 bg-slate-50 text-slate-500 hover:bg-white"
                : selected
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            {o.dot && <span className={cn("h-2.5 w-2.5 rounded-full", o.dot)} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
