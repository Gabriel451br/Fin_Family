"use client";

import { useState } from "react";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { CashflowProfile } from "@/lib/data/cashflow";
import type { InvestmentsOverview } from "@/lib/data/investments";
import type { SavedProfile } from "@/lib/data/planning";
import { baseRealRate, type Goal, type HoldingSummary, type Scenario } from "@/lib/planning";
import { GoalsSection } from "./goals-section";
import { ProfileSection } from "./profile-section";
import { AllocationSection } from "./allocation-section";
import { Calculator } from "./calculator";

export type PlanningTab = "goals" | "profile" | "allocation" | "calculator";

export interface PlanningData {
  monthStart: string;
  today: string;
  goals: Goal[];
  profile: SavedProfile | null;
  cashflow: CashflowProfile;
  scenario: Scenario;
  reserve: InvestmentsOverview["reserve"] | null;
  holdings: HoldingSummary[];
  currency: string;
  canEdit: boolean;
}

export function PlanningClient({ initialTab, ...data }: PlanningData & { initialTab: PlanningTab }) {
  const [tab, setTab] = useState<PlanningTab>(initialTab);
  const realRate = baseRealRate(data.scenario, Number(data.monthStart.slice(0, 4)));

  return (
    <div className="space-y-6">
      <SegmentedControl
        label="Parte do planejamento"
        value={tab}
        options={[
          { value: "goals", label: "Metas" },
          { value: "profile", label: "Perfil" },
          { value: "allocation", label: "Carteira" },
          { value: "calculator", label: "Simular" },
        ]}
        onChange={setTab}
      />
      {tab === "goals" && <GoalsSection data={data} realRate={realRate} onOpen={setTab} />}
      {tab === "profile" && <ProfileSection data={data} onOpen={setTab} />}
      {tab === "allocation" && <AllocationSection data={data} onOpen={setTab} />}
      {tab === "calculator" && (
        <Calculator
          defaultRate={realRate}
          surplus={data.cashflow.surplus}
          currency={data.currency}
          monthStart={data.monthStart}
        />
      )}
    </div>
  );
}
