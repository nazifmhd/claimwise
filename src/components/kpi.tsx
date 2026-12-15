"use client";

import { ArrowDownRight, ArrowUpRight, Info } from "lucide-react";
import type { Kpi } from "@/lib/metrics";
import { kpiText } from "@/lib/metrics";
import type { MonthStat } from "@/lib/types";
import { Spark } from "./charts";
import { cx } from "./ui";

export const HISTORY_KEY: Record<Kpi["key"], keyof MonthStat> = { fnol: "fnolMinutes", correction: "correctionPct", age: "avgAgeDays", evidence: "evidenceDays", sla: "slaPct", override: "overridePct" };

/** One KPI with its change against last month and a 12-month sparkline. */
export function KpiTile({ k, history, compact }: { k: Kpi; history: MonthStat[]; compact?: boolean }) {
  const delta = k.value !== null && k.previous !== null ? Math.round((k.value - k.previous) * 10) / 10 : null;
  const good = delta === null || delta === 0 ? null : (delta < 0) === (k.better === "lower");
  const points = [...history.map((h) => h[HISTORY_KEY[k.key]] as number), ...(k.value !== null ? [k.value] : [])];
  return (
    <div className={cx("group relative rounded-2xl border border-line bg-card shadow-card", compact ? "p-3.5" : "p-4")}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[0.76rem] font-semibold text-ink-3">{k.label}</p>
        <span className="text-ink-3/70" title={`${k.definition} ${k.basis}.`}>
          <Info className="h-3.5 w-3.5" />
        </span>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <p className="text-[1.55rem] leading-none font-semibold tracking-tight text-ink tabular-nums">{kpiText(k)}</p>
        <Spark points={points} color={good === false ? "var(--color-rose)" : "var(--color-brand)"} width={78} height={26} />
      </div>
      <p className="mt-2 flex items-center gap-1 text-[0.72rem] text-ink-3">
        {delta !== null && delta !== 0 && (
          <span className={cx("inline-flex items-center font-semibold", good ? "text-mint" : "text-rose")}>
            {delta > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
            {Math.abs(delta)}
            {k.unit === "%" ? " pts" : k.unit === "min" ? " min" : " days"}
          </span>
        )}
        {delta === 0 && <span className="font-semibold">No change</span>}
        <span>vs last month</span>
      </p>
      {!compact && <p className="mt-1 truncate text-[0.7rem] text-ink-3">{k.basis}</p>}
    </div>
  );
}
