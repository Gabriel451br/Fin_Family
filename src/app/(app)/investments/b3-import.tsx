"use client";

import { useState, useTransition } from "react";
import { FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Label, Select, Textarea } from "@/components/ui/field";
import { ASSET_CLASS_LABELS, type AssetClass } from "@/lib/equities";
import {
  parseB3Income,
  parseB3Trades,
  splitTable,
  type ImportResult,
  type ImportedIncome,
} from "@/lib/b3-import";
import { formatCurrency, formatDate, todayISO } from "@/lib/format";
import { readFirstSheet } from "@/lib/xlsx-read";
import { importIncomeAction, importTradesAction } from "./equity-actions";

/** Importa extratos da B3 (Negociação, Movimentação ou Proventos): escolhe, confere e salva. */
export function B3Import({ onDone }: { onDone: () => void }) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [income, setIncome] = useState<ImportedIncome[] | null>(null);
  const [classes, setClasses] = useState<Record<string, AssetClass>>({});
  const [pasted, setPasted] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  function load(table: string[][]) {
    try {
      const received = parseB3Income(table, todayISO());
      if (received) {
        if (received.length === 0) throw new Error("Não achei rendimentos nem dividendos neste extrato.");
        setRows(table);
        setIncome(received);
        setError(null);
        return;
      }
      const parsed = parseB3Trades(table, todayISO());
      if (parsed.trades.length === 0) throw new Error("Não achei nenhuma compra ou venda à vista no extrato.");
      setRows(table);
      setResult(parsed);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui ler o extrato.");
    }
  }

  async function openFile(file: File | undefined) {
    if (!file) return;
    try {
      load(/\.xlsx$/i.test(file.name) ? await readFirstSheet(file) : splitTable(await file.text()));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui abrir o arquivo.");
    }
  }

  function save() {
    if (!rows) return;
    startSaving(async () => {
      const r = income ? await importIncomeAction(rows) : await importTradesAction(rows, classes);
      if (r.error) setError(r.error);
      else setMessage(r.message ?? "Importado.");
    });
  }

  if (message) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-slate-700">{message}</p>
        <Button size="lg" className="w-full" onClick={onDone}>
          Fechar
        </Button>
      </div>
    );
  }

  if (income) {
    const dates = income.map((i) => i.payDate).sort();
    const tickers = [...new Set(income.map((i) => i.ticker))].sort();
    return (
      <div className="space-y-4">
        <p className="text-sm text-slate-700">
          <strong>
            {income.length} {income.length === 1 ? "rendimento" : "rendimentos"}
          </strong>{" "}
          somando {formatCurrency(income.reduce((s, i) => s + i.amount, 0))}, de {formatDate(dates[0])} a{" "}
          {formatDate(dates[dates.length - 1])}. Os que já estão no app não entram de novo.
        </p>
        <p className="max-h-24 overflow-y-auto text-xs leading-relaxed text-slate-500">{tickers.join(", ")}</p>
        <p className="text-xs text-slate-500">
          Entram só no histórico de rendimentos. O saldo da conta não muda.
        </p>
        <FieldError>{error}</FieldError>
        <Button size="lg" className="w-full" disabled={saving} onClick={save}>
          {saving ? "Importando..." : "Importar rendimentos"}
        </Button>
        <Button
          variant="ghost"
          className="w-full"
          disabled={saving}
          onClick={() => {
            setIncome(null);
            setError(null);
          }}
        >
          Escolher outro arquivo
        </Button>
      </div>
    );
  }

  if (result) {
    const tickers = [...new Set(result.trades.map((t) => t.ticker))].sort();
    const dates = result.trades.map((t) => t.date).sort();
    // final 11 pode ser FII, ETF ou unit de ação: só esses a pessoa precisa conferir
    const unsure = tickers.filter((t) => t.endsWith("11"));
    return (
      <div className="space-y-4">
        <p className="text-sm text-slate-700">
          <strong>{result.trades.length} operações</strong> de {tickers.length}{" "}
          {tickers.length === 1 ? "ativo" : "ativos"}, de {formatDate(dates[0])} a{" "}
          {formatDate(dates[dates.length - 1])}. As que já estão no app não entram de novo.
        </p>
        <p className="max-h-24 overflow-y-auto text-xs leading-relaxed text-slate-500">{tickers.join(", ")}</p>
        {unsure.length > 0 && (
          <div>
            <p className="text-sm font-medium text-slate-900">Confira o tipo destes códigos</p>
            <ul className="mt-2 max-h-52 space-y-2 overflow-y-auto">
              {unsure.map((t) => (
                <li key={t} className="grid grid-cols-[1fr_9rem] items-center gap-3 text-sm text-slate-900">
                  {t}
                  <Select
                    aria-label={`Tipo de ${t}`}
                    value={classes[t] ?? "fii"}
                    onChange={(e) => setClasses({ ...classes, [t]: e.target.value as AssetClass })}
                  >
                    {(Object.keys(ASSET_CLASS_LABELS) as AssetClass[]).map((c) => (
                      <option key={c} value={c}>
                        {ASSET_CLASS_LABELS[c]}
                      </option>
                    ))}
                  </Select>
                </li>
              ))}
            </ul>
          </div>
        )}
        {result.skipped.length > 0 && (
          <details className="text-xs text-slate-500">
            <summary className="cursor-pointer font-medium text-slate-700">
              {result.skipped.length} {result.skipped.length === 1 ? "linha ignorada" : "linhas ignoradas"}
            </summary>
            <ul className="mt-1 max-h-32 overflow-y-auto">
              {result.skipped.map((s) => (
                <li key={s.line}>
                  Linha {s.line}: {s.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
        <FieldError>{error}</FieldError>
        <Button size="lg" className="w-full" disabled={saving} onClick={save}>
          {saving ? "Importando..." : "Importar operações"}
        </Button>
        <Button
          variant="ghost"
          className="w-full"
          disabled={saving}
          onClick={() => {
            setResult(null);
            setError(null);
          }}
        >
          Escolher outro arquivo
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
        <li>
          Entre na{" "}
          <a
            href="https://www.investidor.b3.com.br"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-blue-700 hover:underline"
          >
            Área do Investidor da B3
          </a>
          .
        </li>
        <li>
          Em Extratos, abra Negociação (compras e vendas) ou Movimentação (rendimentos) e escolha o
          período.
        </li>
        <li>Baixe em Excel e envie o arquivo aqui.</li>
      </ol>
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 py-6 text-sm font-medium text-blue-700 focus-within:ring-2 focus-within:ring-blue-200 hover:bg-slate-50">
        <FileSpreadsheet className="h-5 w-5" aria-hidden /> Escolher arquivo
        <input
          type="file"
          accept=".xlsx,.csv,.txt"
          className="sr-only"
          onChange={(e) => {
            void openFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      <details>
        <summary className="cursor-pointer text-xs font-medium text-slate-600">
          Ou cole as linhas da planilha
        </summary>
        <Label htmlFor="b3-paste" className="mt-3">
          Linhas, com o cabeçalho
        </Label>
        <Textarea id="b3-paste" rows={5} value={pasted} onChange={(e) => setPasted(e.target.value)} />
        <Button variant="outline" className="mt-2" disabled={!pasted.trim()} onClick={() => load(splitTable(pasted))}>
          Ler linhas
        </Button>
      </details>
      <FieldError>{error}</FieldError>
      <p className="text-xs text-slate-500">
        Nada é salvo antes de você conferir. Taxas entram como zero, e
        desdobramentos e bonificações precisam ser lançados à parte.
      </p>
    </div>
  );
}
