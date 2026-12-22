"use client";

import { useState, useTransition } from "react";
import { FieldError } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import {
  PROFILE_LABELS,
  PROFILE_QUESTIONS,
  PROFILE_TEXT,
  scoreProfile,
  type InvestorProfileKind,
  type ProfileAnswers,
} from "@/lib/planning";
import type { PlanningData, PlanningTab } from "./planning-client";
import { saveProfileAction } from "./actions";

const ORDER: InvestorProfileKind[] = ["conservador", "moderado", "arrojado"];

/** Teste de perfil: uma pergunta por vez; o resultado fica salvo para a pessoa logada. */
export function ProfileSection({
  data,
  onOpen,
}: {
  data: PlanningData;
  onOpen: (tab: PlanningTab) => void;
}) {
  const [answering, setAnswering] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<ProfileAnswers>({});
  const [limitedBy, setLimitedBy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  function start() {
    setAnswers({});
    setStep(0);
    setError(null);
    setAnswering(true);
  }

  function save(final: ProfileAnswers) {
    startSaving(async () => {
      const result = await saveProfileAction(final);
      if (result.error) {
        setError(result.error);
        return;
      }
      setLimitedBy(scoreProfile(final)?.limitedBy ?? null);
      setAnswering(false);
    });
  }

  function choose(option: number) {
    const next = { ...answers, [PROFILE_QUESTIONS[step].id]: option };
    setAnswers(next);
    if (step < PROFILE_QUESTIONS.length - 1) setStep(step + 1);
    else save(next);
  }

  if (answering) {
    const q = PROFILE_QUESTIONS[step];
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>
            Pergunta {step + 1} de {PROFILE_QUESTIONS.length}
          </span>
          <button
            type="button"
            disabled={saving}
            onClick={() => (step > 0 ? setStep(step - 1) : setAnswering(false))}
            className="-m-2 p-2 font-medium text-blue-700 hover:underline"
          >
            {step > 0 ? "Voltar" : "Cancelar"}
          </button>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
          <div
            className="h-full rounded-full bg-[#2a78d6] transition-[width]"
            style={{ width: `${((step + 1) / PROFILE_QUESTIONS.length) * 100}%` }}
          />
        </div>
        <h2 className="mt-4 text-base font-semibold text-slate-900">{q.title}</h2>
        <div className="mt-3 space-y-2">
          {q.options.map((o, i) => (
            <button
              key={o.label}
              type="button"
              disabled={saving}
              onClick={() => choose(i)}
              className={cn(
                "block w-full rounded-xl border px-4 py-3 text-left text-sm text-slate-900 hover:bg-slate-50 disabled:opacity-60",
                answers[q.id] === i ? "border-[#2a78d6] bg-blue-50" : "border-slate-200",
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
        {saving && <p className="mt-3 text-xs text-slate-500">Salvando seu perfil...</p>}
        {error && (
          <div className="mt-3">
            <FieldError>{error}</FieldError>
            <Button variant="outline" size="sm" className="mt-2" onClick={() => save(answers)}>
              Tentar de novo
            </Button>
          </div>
        )}
      </section>
    );
  }

  if (!data.profile) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <h2 className="text-base font-semibold text-slate-900">Qual é o seu perfil de investidor?</h2>
        <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
          São {PROFILE_QUESTIONS.length} perguntas rápidas. O resultado define a carteira de
          referência e os passos das suas metas. Cada pessoa da família tem o seu.
        </p>
        <Button size="lg" className="mt-4" onClick={start}>
          Começar o teste
        </Button>
      </section>
    );
  }

  const { profile, updatedAt } = data.profile;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <p className="text-xs text-slate-500">Seu perfil</p>
      <p className="text-3xl font-semibold text-slate-900">{PROFILE_LABELS[profile]}</p>
      <div className="mt-3 grid grid-cols-3 gap-1.5" aria-hidden>
        {ORDER.map((p) => (
          <div key={p}>
            <div className={cn("h-2 rounded-full", p === profile ? "bg-[#2a78d6]" : "bg-slate-100")} />
            <p className={cn("mt-1 text-xs", p === profile ? "font-medium text-slate-900" : "text-slate-500")}>
              {PROFILE_LABELS[p]}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-4 text-sm leading-relaxed text-slate-700">{PROFILE_TEXT[profile]}</p>
      {limitedBy && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
          Suas respostas somaram mais risco, mas o perfil foi limitado porque {limitedBy}.
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => onOpen("allocation")}>Ver minha carteira</Button>
        <Button variant="outline" onClick={start}>
          Refazer o teste
        </Button>
      </div>
      <p className="mt-4 text-xs text-slate-500">
        Respondido em {formatDate(updatedAt)}. Refaça uma vez por ano ou quando a vida mudar. É um
        teste educativo e não substitui a análise de perfil da sua corretora.
      </p>
    </section>
  );
}
