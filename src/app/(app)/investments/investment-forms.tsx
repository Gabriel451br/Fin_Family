"use client";

import { useState } from "react";
import { Input, Label, Select, FieldError } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SubmitButton } from "@/components/ui/submit-button";
import { formatCurrency, todayISO } from "@/lib/format";
import { type InvestmentView } from "@/lib/data/investments";
import { addMovementAction, saveCheckpointAction, saveInvestmentAction } from "./actions";

export function InvestmentForm({ item, onDone }: { item: InvestmentView | null; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  // data em que o rendimento começa a contar (hoje, ou o dia da aplicação se for um aporte só)
  const [startDate, setStartDate] = useState(todayISO());
  const startsToday = startDate >= todayISO();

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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="inv-initial">{startsToday ? "Saldo hoje" : "Valor aplicado"}</Label>
              <MoneyInput id="inv-initial" name="initial_amount" required />
            </div>
            <div>
              <Label htmlFor="inv-start">Data da aplicação</Label>
              <Input
                id="inv-start"
                name="start_date"
                type="date"
                required
                max={todayISO()}
                value={startDate}
                onChange={(e) => setStartDate(e.target.value || todayISO())}
              />
            </div>
          </div>
          <p className="text-xs text-slate-500">
            {startsToday ? (
              <>
                Com vários aportes e saques em datas diferentes, deixe a data de{" "}
                <strong>hoje</strong> e informe o saldo como aparece no app do banco: o rendimento
                passa a ser contado daqui para frente, com o CDI de cada dia (a variação da Selic
                entra na conta).
              </>
            ) : (
              <>
                O rendimento é contado desde essa data, com o CDI de cada dia. Se houve outros
                aportes ou saques, lance cada um depois em &quot;Aporte / resgate&quot;.
              </>
            )}
          </p>
          {startsToday && (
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
          )}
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

export function MovementForm({ item, onDone }: { item: InvestmentView; onDone: () => void }) {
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
      <SegmentedControl
        label="Aporte ou resgate"
        value={kind}
        options={[
          { value: "deposit", label: "Aporte (+)" },
          { value: "withdrawal", label: "Resgate (−)" },
        ]}
        onChange={setKind}
      />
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

export function BalanceForm({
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
