"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckCircle2, ChevronRight, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { formatBalance, formatCurrency, formatDate, formatPercent } from "@/lib/format";
import type { BankConnection, BankPosition } from "@/lib/data/connections";
import {
  addConnectionAction,
  applyBalanceAction,
  discardFileRowsAction,
  removeConnectionAction,
  resyncConnectionAction,
} from "./actions";
import { FileImport } from "./file-import";

const NEEDS_LOGIN = ["LOGIN_ERROR", "WAITING_USER_INPUT", "WAITING_USER_ACTION", "OUTDATED"];

export function ConnectionsClient({
  configured,
  connections,
  app,
  investments,
  toReview,
  fileRows,
  canReview,
  currency,
  canManage,
}: {
  configured: boolean;
  connections: BankConnection[];
  app: { bank: number; card: number } | null;
  /** lançamentos do banco esperando revisão */
  toReview: number;
  /** quantos dos que esperam (ou já estavam no app) vieram de arquivo */
  fileRows: number;
  canReview: boolean;
  investments: { id: string; name: string }[];
  currency: string;
  canManage: boolean;
}) {
  const all = connections.flatMap((c) => c.positions);
  const sum = (source: BankPosition["source"]) =>
    all.filter((p) => p.source === source).reduce((s, p) => s + p.balance, 0);
  const rows = app
    ? [
        { label: "Conta", bank: sum("account"), app: app.bank, show: all.some((p) => p.source === "account") },
        { label: "Fatura do cartão", bank: sum("card"), app: app.card, show: all.some((p) => p.source === "card") },
      ].filter((r) => r.show)
    : [];

  return (
    <div className="space-y-6">
      {(connections.length > 0 || toReview > 0) && canReview && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Para revisar</h2>
          <p className="mt-1 text-sm text-slate-600">
            {toReview === 0
              ? "Tudo revisado."
              : `${toReview} ${toReview === 1 ? "lançamento espera" : "lançamentos esperam"} sua confirmação.`}
          </p>
          <Link
            href="/connections/review"
            className={
              toReview > 0
                ? "mt-3 flex w-full items-center justify-center rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
                : "mt-2 inline-block text-xs font-medium text-blue-700 hover:underline"
            }
          >
            {toReview > 0 ? "Revisar agora" : "Abrir revisão →"}
          </Link>
          {fileRows > 0 && <DiscardFileRows count={fileRows} />}
        </section>
      )}

      {canReview && <FileImport currency={currency} />}

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">Conferir saldos à mão</h2>
        <ul className="mt-1 divide-y divide-slate-100">
          {[
            { href: "/cash", title: "Conta e fatura", text: "Informe o saldo real e ajuste a diferença" },
            { href: "/investments", title: "Caixinhas e renda fixa", text: "Abra a aplicação e informe o saldo real" },
            { href: "/investments?tab=funds", title: "Fundos e ações", text: "Compras, vendas e rendimentos" },
          ].map((l) => (
            <li key={l.title}>
              <Link href={l.href} className="flex items-center gap-3 py-3 hover:bg-slate-50">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-slate-900">{l.title}</span>
                  <span className="block text-xs text-slate-500">{l.text}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {rows.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">O app bate com o banco?</h2>
          <ul className="mt-2 divide-y divide-slate-100">
            {rows.map((r) => {
              const diff = Math.round((r.bank - r.app) * 100) / 100;
              return (
                <li key={r.label} className="py-3 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium text-slate-900">{r.label}</span>
                    <span className="font-semibold tabular-nums text-slate-900">
                      {formatBalance(r.bank, currency)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    No app: {formatBalance(r.app, currency)}.{" "}
                    {diff === 0
                      ? "Tudo certo."
                      : `Diferença de ${formatCurrency(Math.abs(diff), currency)}.`}
                  </p>
                </li>
              );
            })}
          </ul>
          {toReview > 0 ? (
            <p className="text-xs text-slate-600">Revise o extrato antes: ele costuma explicar a diferença.</p>
          ) : (
            <Link href="/cash" className="text-xs font-medium text-blue-700 hover:underline">
              Conferir e ajustar no Caixa →
            </Link>
          )}
        </section>
      )}

      {connections.map((c) => (
        <ConnectionCard
          key={c.id}
          connection={c}
          investments={investments}
          currency={currency}
          canManage={canManage}
          configured={configured}
        />
      ))}

      <details className="rounded-2xl border border-slate-200 bg-white p-5" open={connections.length > 0}>
        <summary className="cursor-pointer text-sm font-semibold text-slate-900">
          Conexão automática <span className="font-normal text-slate-500">(opcional)</span>
        </summary>
        <p className="mt-2 text-xs text-slate-500">
          Traz extrato, fatura e saldos sem arquivo, pelo Open Finance. Só lê os dados: o app não faz Pix,
          pagamento nem investimento. Se você já enviou arquivos, nada entra em dobro.
        </p>
        <div className="mt-4">
          {!configured ? <SetupSteps /> : canManage && <AddForm first={connections.length === 0} />}
        </div>
      </details>
    </div>
  );
}

function DiscardFileRows({ count }: { count: number }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (confirm(`Descartar ${count} ${count === 1 ? "linha" : "linhas"} de arquivo ainda não confirmadas? O que você já confirmou não muda.`)) {
            start(async () => setError((await discardFileRowsAction()).error ?? null));
          }
        }}
        className="mt-3 block text-xs font-medium text-slate-500 hover:text-red-600 disabled:opacity-50"
      >
        Enviei o arquivo errado: descartar o que não confirmei
      </button>
      <FieldError>{error}</FieldError>
    </>
  );
}

function AddForm({ first }: { first: boolean }) {
  const [error, setError] = useState<string | null>(null);
  async function submit(formData: FormData) {
    const result = await addConnectionAction(formData);
    setError(result.error ?? null);
  }
  return (
    <form action={submit} className="space-y-3">
      <h2 className="text-sm font-semibold text-slate-900">
        {first ? "Conectar o primeiro banco" : "Conectar outro banco"}
      </h2>
      <div>
        <Label htmlFor="item_id">Item ID</Label>
        <Input
          id="item_id"
          name="item_id"
          required
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="00000000-0000-0000-0000-000000000000"
        />
        <p className="mt-1 text-xs text-slate-500">
          Está no Pluggy Passport, em &quot;Connections in the API&quot;, abaixo do nome do banco. O extrato
          entra a partir da sua última conferência no Caixa.
        </p>
      </div>
      <FieldError>{error}</FieldError>
      <SubmitButton className="w-full" pendingText="Buscando no banco...">
        Conectar
      </SubmitButton>
    </form>
  );
}

function SetupSteps() {
  const steps = [
    {
      title: "Conecte o banco no Pluggy Passport",
      text: "Entre em passport.pluggy.ai e escolha o Nubank. A autorização acontece dentro do app do banco: nunca digite sua senha do Nubank em outro lugar.",
    },
    {
      title: "Crie o acesso à API",
      text: "No Pluggy Passport, abra API access, escolha o banco e toque em Create access. Guarde o Client ID, o Client Secret (só aparece uma vez) e o Item ID.",
    },
    {
      title: "Cadastre as credenciais na Vercel",
      text: "No projeto, em Settings > Environment Variables, crie PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET e faça um novo deploy. Não envie esses valores por mensagem.",
    },
    { title: "Volte aqui e cole o Item ID", text: "O app busca extrato, fatura, caixinhas e investimentos." },
  ];
  return (
    <div>
      <p className="text-xs text-slate-500">
        O Nubank não abre uma API para o cliente ler a própria conta. O caminho é o Open Finance, por
        uma instituição autorizada. O app já está pronto para a Pluggy.
      </p>
      <ol className="mt-4 space-y-4">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">{s.title}</p>
              <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-600">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

const SOURCE_LABELS: Record<BankPosition["source"], string> = {
  account: "Conta",
  card: "Cartão",
  reserve: "Caixinha",
  investment: "Investimento",
};

function ConnectionCard({
  connection: c,
  investments,
  currency,
  canManage,
  configured,
}: {
  connection: BankConnection;
  investments: { id: string; name: string }[];
  currency: string;
  canManage: boolean;
  configured: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const stale = c.status !== null && NEEDS_LOGIN.includes(c.status);

  function run(action: () => Promise<{ error?: string }>) {
    start(async () => setError((await action()).error ?? null));
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-slate-900">{c.institution}</h2>
          <p className="text-xs text-slate-500">
            {c.sourceDate ? `Dados de ${formatDate(c.sourceDate)}` : "Sem data de atualização"}
            {c.consentDate ? `, autorização até ${formatDate(c.consentDate)}` : ""}
          </p>
        </div>
        {canManage && (
          <>
            {configured && (
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => resyncConnectionAction(c.id))}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                aria-label={`Atualizar ${c.institution}`}
              >
                <RefreshCw className={cn("h-4 w-4", pending && "animate-spin")} />
              </button>
            )}
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (confirm(`Tirar ${c.institution} do app? Seus lançamentos não mudam. Para cancelar a autorização, use o Pluggy Passport ou o app do banco.`)) {
                  run(() => removeConnectionAction(c.id));
                }
              }}
              className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
              aria-label={`Remover ${c.institution}`}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
      {stale && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
          O banco parou de mandar dados novos. Abra o Pluggy Passport e autorize de novo.
        </p>
      )}
      <FieldError>{error}</FieldError>
      {c.positions.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">O banco não informou contas nem investimentos.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100">
          {c.positions.map((p) => (
            <li key={p.id} className="py-3">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate font-medium text-slate-900">{p.name}</span>
                <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                  {formatBalance(p.balance, currency)}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {SOURCE_LABELS[p.source]}
                {p.cdiPct !== null ? `, ${formatPercent(p.cdiPct, 0)} do CDI` : ""}
                {p.dueDate ? `, vence em ${formatDate(p.dueDate)}` : ""}
              </p>
              {canManage && (p.source === "reserve" || p.source === "investment") && (
                <ApplyBalance position={p} investments={investments} />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Usa o saldo do banco como "saldo real" de uma aplicação cadastrada no app. */
function ApplyBalance({
  position,
  investments,
}: {
  position: BankPosition;
  investments: { id: string; name: string }[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const [choice, setChoice] = useState(position.investmentId ?? "");
  if (investments.length === 0) {
    return (
      <Link href="/investments" className="text-xs font-medium text-blue-700 hover:underline">
        Cadastre esta aplicação para acompanhar →
      </Link>
    );
  }
  // sem <form>: ao terminar, o React limpa o formulário e a escolha sumiria da tela
  function save() {
    start(async () => {
      const result = await applyBalanceAction(position.id, choice);
      setError(result.error ?? null);
      setDone(!result.error);
    });
  }
  return (
    <div className="mt-2">
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Select
          aria-label={`Aplicação do app para ${position.name}`}
          value={choice}
          onChange={(e) => {
            setChoice(e.target.value);
            setDone(false);
          }}
        >
          <option value="" disabled>
            Qual aplicação é esta?
          </option>
          {investments.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </Select>
        <Button variant="outline" disabled={!choice || pending} onClick={save}>
          {pending ? "Salvando..." : "Usar saldo"}
        </Button>
      </div>
      {done && (
        <p className="mt-1 flex items-center gap-1 text-xs font-medium text-[#1c5cab]">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Saldo atualizado em Investimentos
        </p>
      )}
      <FieldError>{error}</FieldError>
    </div>
  );
}
