"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { decodeBankText, parseBankFile, type BankFile } from "@/lib/bank-file";
import { formatCurrency, formatDate, formatDayMonth } from "@/lib/format";
import { readFirstSheet } from "@/lib/xlsx-read";
import { importFileAction } from "./actions";

/** Extrato ou fatura por arquivo: escolhe, confere o que o app entendeu e manda para a revisão. */
export function FileImport({ currency }: { currency: string }) {
  const [content, setContent] = useState<string | string[][] | null>(null);
  const [file, setFile] = useState<BankFile | null>(null);
  const [institution, setInstitution] = useState("Nubank");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  function read(data: string | string[][], source?: BankFile["source"]) {
    try {
      setFile(parseBankFile(data, source));
      setContent(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui ler o arquivo.");
    }
  }

  async function open(chosen: File | undefined) {
    if (!chosen) return;
    setMessage(null);
    try {
      if (/\.pdf$/i.test(chosen.name)) throw new Error("PDF não funciona aqui. Exporte em OFX ou CSV.");
      read(
        /\.xlsx$/i.test(chosen.name)
          ? await readFirstSheet(chosen)
          : decodeBankText(await chosen.arrayBuffer()),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui abrir o arquivo.");
    }
  }

  function send() {
    if (!file) return;
    startSaving(async () => {
      const r = await importFileAction({ source: file.source, institution, rows: file.rows });
      setError(r.error ?? null);
      if (r.error) return;
      setMessage(r.message ?? "Pronto.");
      setFile(null);
      setContent(null);
    });
  }

  const dates = file?.rows.map((r) => r.date).sort() ?? [];
  const sum = (d: "in" | "out") =>
    file?.rows.filter((r) => r.direction === d).reduce((s, r) => s + r.amount, 0) ?? 0;

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">Enviar extrato ou fatura</h2>
        <p className="mt-1 text-sm text-slate-600">
          Exporte do app do banco em OFX ou CSV. O app classifica por categoria e você confirma.
        </p>
      </div>

      {message && (
        <div className="space-y-2 rounded-xl bg-blue-50 px-4 py-3 text-sm text-[#1c5cab]" role="status">
          <p>{message}</p>
          <Link href="/connections/review" className="inline-block font-medium hover:underline">
            Abrir revisão →
          </Link>
        </div>
      )}

      {file && content ? (
        <>
          <SegmentedControl
            label="De onde é o arquivo"
            value={file.source}
            options={[
              { value: "account", label: "Extrato da conta" },
              { value: "card", label: "Fatura do cartão" },
            ]}
            onChange={(source) => read(content, source)}
          />
          <div>
            <Label htmlFor="file-bank">Banco</Label>
            <Input
              id="file-bank"
              value={institution}
              maxLength={40}
              onChange={(e) => setInstitution(e.target.value)}
            />
          </div>
          <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
            {[
              ["Lançamentos", `${file.rows.length}`],
              ["Período", `${formatDate(dates[0])} a ${formatDate(dates[dates.length - 1])}`],
              [file.source === "card" ? "Compras" : "Saídas", formatCurrency(sum("out"), currency)],
              [file.source === "card" ? "Pagamentos e estornos" : "Entradas", formatCurrency(sum("in"), currency)],
            ].map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-3 px-3 py-2">
                <dt className="text-slate-500">{k}</dt>
                <dd className="text-right font-medium tabular-nums text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
          <ul className="space-y-1 text-xs text-slate-500">
            {file.rows.slice(0, 3).map((r, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">
                  {formatDayMonth(r.date)} · {r.description}
                </span>
                <span className="shrink-0 tabular-nums">
                  {r.direction === "in" ? "+" : "−"}
                  {formatCurrency(r.amount, currency)}
                </span>
              </li>
            ))}
          </ul>
          {file.skipped > 0 && (
            <p className="text-xs text-amber-800">
              {file.skipped === 1 ? "1 linha sem data ou valor ficou" : `${file.skipped} linhas sem data ou valor ficaram`} de fora.
            </p>
          )}
          <FieldError>{error}</FieldError>
          <Button size="lg" className="w-full" disabled={saving} onClick={send}>
            {saving ? "Enviando..." : "Mandar para a revisão"}
          </Button>
          <Button
            variant="ghost"
            className="w-full"
            disabled={saving}
            onClick={() => {
              setFile(null);
              setContent(null);
              setError(null);
            }}
          >
            Escolher outro arquivo
          </Button>
        </>
      ) : (
        <>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 py-6 text-sm font-medium text-blue-700 focus-within:ring-2 focus-within:ring-blue-200 hover:bg-slate-50">
            <FileUp className="h-5 w-5" aria-hidden /> Escolher arquivo
            <input
              type="file"
              className="sr-only"
              onChange={(e) => {
                void open(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <FieldError>{error}</FieldError>
          <details className="text-sm text-slate-700">
            <summary className="cursor-pointer text-xs font-medium text-slate-600">
              Como exportar no Nubank
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed">
              <li>Conta: abra o extrato, escolha o mês e toque em Exportar extrato.</li>
              <li>
                Cartão: abra a fatura já fechada e toque no ícone de compartilhar. A fatura aberta não
                pode ser exportada.
              </li>
              <li>Escolha OFX ou CSV. O arquivo chega no seu e-mail.</li>
            </ul>
          </details>
          <p className="text-xs text-slate-500">
            Pode enviar o mesmo período mais de uma vez: o que já veio não entra de novo. O arquivo não
            fica guardado, só os lançamentos.
          </p>
        </>
      )}
    </section>
  );
}
