"use client";

import { useState } from "react";
import { Input, Label, Select, FieldError } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SubmitButton } from "@/components/ui/submit-button";
import { todayISO } from "@/lib/format";
import {
  ASSET_CLASS_LABELS,
  normalizeTicker,
  suggestAssetClass,
  type AssetClass,
} from "@/lib/equities";
import { addTradeAction } from "./equity-actions";

/** Registro de compra ou venda de ação, FII, ETF ou BDR. */
export function TradeForm({
  presetTicker,
  presetClass,
  presetSide = "buy",
  onDone,
}: {
  presetTicker?: string;
  presetClass?: AssetClass;
  presetSide?: "buy" | "sell";
  onDone: () => void;
}) {
  const [side, setSide] = useState<"buy" | "sell">(presetSide);
  const [ticker, setTicker] = useState(presetTicker ?? "");
  const [picked, setPicked] = useState<AssetClass | null>(presetClass ?? null);
  const [error, setError] = useState<string | null>(null);

  const assetClass = picked ?? suggestAssetClass(normalizeTicker(ticker));

  async function submit(formData: FormData) {
    const result = await addTradeAction(formData);
    if (result.error) setError(result.error);
    else onDone();
  }

  return (
    <form action={submit} className="space-y-4">
      <input type="hidden" name="side" value={side} />
      <SegmentedControl
        label="Compra ou venda"
        value={side}
        options={[
          { value: "buy", label: "Compra" },
          { value: "sell", label: "Venda" },
        ]}
        onChange={setSide}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="eq-ticker">Código</Label>
          <Input
            id="eq-ticker"
            name="ticker"
            required
            maxLength={12}
            autoCapitalize="characters"
            autoComplete="off"
            placeholder={presetClass === "fii" ? "Ex: HGLG11" : "Ex: PETR4"}
            value={ticker}
            readOnly={Boolean(presetTicker)}
            onChange={(e) => setTicker(e.target.value.toUpperCase())}
          />
        </div>
        <div>
          <Label htmlFor="eq-class">Tipo</Label>
          <Select
            id="eq-class"
            name="asset_class"
            value={assetClass}
            onChange={(e) => setPicked(e.target.value as AssetClass)}
          >
            {(Object.keys(ASSET_CLASS_LABELS) as AssetClass[]).map((c) => (
              <option key={c} value={c}>
                {ASSET_CLASS_LABELS[c]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="eq-qty">Quantidade</Label>
          <Input id="eq-qty" name="quantity" inputMode="numeric" required placeholder="Ex: 100" />
        </div>
        <div>
          <Label htmlFor="eq-price">Preço por unidade</Label>
          <MoneyInput id="eq-price" name="price" required />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="eq-date">Data</Label>
          <Input id="eq-date" name="date" type="date" required defaultValue={todayISO()} />
        </div>
        <div>
          <Label htmlFor="eq-fees">Taxas (opcional)</Label>
          <MoneyInput id="eq-fees" name="fees" />
        </div>
      </div>
      <p className="text-xs text-slate-500">
        O preço médio considera as taxas de corretagem e emolumentos que você informar.
      </p>

      <FieldError>{error}</FieldError>
      <SubmitButton size="lg" className="w-full">
        {side === "buy" ? "Registrar compra" : "Registrar venda"}
      </SubmitButton>
    </form>
  );
}
