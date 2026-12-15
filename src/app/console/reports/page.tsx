"use client";

import { useEffect, useMemo, useRef } from "react";
import { Download, Printer } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { FLAG_RULES } from "@/lib/catalog";
import { agingBuckets, byProduct, exceptions, flagTrend, kpis, kpiText, paidThisMonth, slaByMilestone, workload } from "@/lib/metrics";
import { download, gbp, monthLabel, toCsv } from "@/lib/util";
import type { FlagRule } from "@/lib/types";
import { Button, Card, CardHeader, cx, PageHeader, Table, Td, Th, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { Bars, Trend } from "@/components/charts";
import { HISTORY_KEY, KpiTile } from "@/components/kpi";

export default function ReportsPage() {
  return (
    <Guard perm="reports.view" what="reports">
      <Reports />
    </Guard>
  );
}

function Reports() {
  const s = useStore();
  const me = useMe()!;
  const now = useNow(60_000);
  const k = useMemo(() => kpis(s, now), [s, now]);
  const sla = useMemo(() => slaByMilestone(s, now), [s, now]);
  const aging = useMemo(() => agingBuckets(s, now), [s, now]);
  const ex = useMemo(() => exceptions(s, now), [s, now]);
  const products = useMemo(() => byProduct(s), [s]);
  const load = useMemo(() => workload(s, now), [s, now]);
  const trend = useMemo(() => flagTrend(s, now), [s, now]);
  const logged = useRef(false);
  useEffect(() => {
    if (logged.current) return;
    logged.current = true;
    useStore.getState().log("report.view", "report", `${me.name} opened the claims performance report`);
  }, [me.name]);

  const months = [...s.history.map((h) => h.month), now.toISOString().slice(0, 7)];
  const labels = months.map((m) => monthLabel(m));
  const rules = Object.keys(FLAG_RULES) as FlagRule[];

  const exportCsv = () => {
    const rows = [
      ...k.map((x) => ({ Section: "KPI", Measure: x.label, "This period": x.value ?? "", "Last month": x.previous ?? "", Unit: x.unit, Definition: x.definition, Basis: x.basis })),
      ...sla.map((m) => ({ Section: "SLA by milestone", Measure: m.label, "This period": m.pct ?? "", "Last month": "", Unit: "%", Definition: `${m.met} of ${m.total} met`, Basis: "Milestones due in the last 30 days" })),
      ...aging.map((a) => ({ Section: "Case ageing", Measure: a.label, "This period": a.count, "Last month": "", Unit: "claims", Definition: `${a.breached} past an SLA`, Basis: "Open claims" })),
      ...ex.map((e) => ({ Section: "Exceptions", Measure: e.label, "This period": e.count, "Last month": "", Unit: "items", Definition: "", Basis: "Now" })),
      ...s.history.map((h) => ({ Section: "Monthly history", Measure: h.month, "This period": h.opened, "Last month": h.closed, Unit: "opened / closed", Definition: `SLA ${h.slaPct}% · age ${h.avgAgeDays} d · FNOL ${h.fnolMinutes} min · correction ${h.correctionPct}% · override ${h.overridePct}%`, Basis: `Paid ${h.paid}` })),
    ];
    download(`claims-performance-${now.toISOString().slice(0, 10)}.csv`, toCsv(rows));
    useStore.getState().log("report.export", "report", `${me.name} exported the claims performance report`);
  };

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        eyebrow="Oversight"
        title="Claims performance"
        description="The six service KPIs with definitions, SLA compliance by milestone, case ageing, exceptions and review-flag trends."
        actions={
          <>
            <Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>
              Print
            </Button>
            <Button icon={<Download className="h-4 w-4" />} onClick={exportCsv}>
              Export CSV
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {k.map((x) => (
          <KpiTile key={x.key} k={x} history={s.history} />
        ))}
      </div>

      <Card className="mt-5">
        <CardHeader title="KPI definitions" subtitle="How each figure is calculated, so it can be checked" />
        <Table>
          <thead>
            <tr>
              <Th>KPI</Th>
              <Th>Definition</Th>
              <Th>Basis</Th>
              <Th className="text-right">Now</Th>
              <Th className="text-right">Last month</Th>
              <Th>Better</Th>
            </tr>
          </thead>
          <tbody>
            {k.map((x) => (
              <tr key={x.key}>
                <Td className="font-semibold text-ink">{x.label}</Td>
                <Td className="max-w-[28rem] text-[0.8rem] text-ink-2">{x.definition}</Td>
                <Td className="text-[0.78rem] text-ink-3">{x.basis}</Td>
                <Td className="text-right tabular-nums">{kpiText(x)}</Td>
                <Td className="text-right text-ink-3 tabular-nums">{kpiText({ value: x.previous, unit: x.unit })}</Td>
                <Td className="text-[0.78rem] text-ink-3">{x.better}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="SLA compliance by milestone" subtitle="Milestones due in the last 30 days that were met on time" />
          <ul className="grid gap-3 px-5 py-4">
            {sla.map((m) => (
              <li key={m.key}>
                <div className="flex items-center justify-between text-[0.84rem]">
                  <span className="font-medium text-ink">{m.label}</span>
                  <span className="text-ink-3 tabular-nums">
                    {m.pct === null ? "—" : `${m.pct}%`} <span className="text-[0.72rem]">({m.met}/{m.total})</span>
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-line-2">
                  <div className={cx("h-full rounded-full", (m.pct ?? 100) >= 95 ? "bg-mint" : (m.pct ?? 100) >= 85 ? "bg-amber" : "bg-rose")} style={{ width: `${m.pct ?? 0}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <div className="border-t border-line-2 px-5 py-4">
            <p className="mb-2 text-[0.78rem] font-semibold text-ink-2">Overall SLA compliance, 12 months</p>
            <Trend points={[...s.history.map((h) => h.slaPct), k.find((x) => x.key === "sla")?.value ?? s.history.at(-1)!.slaPct]} labels={labels} format={(v) => `${v.toFixed(1)}%`} height={120} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Case ageing" subtitle="Open claims by days since report (amber: past an SLA)" />
          <div className="px-5 py-5">
            <Bars data={aging.map((a) => ({ label: a.label, value: a.count, color: a.breached ? "var(--color-amber)" : "var(--color-brand)" }))} height={150} />
          </div>
          <div className="border-t border-line-2 px-5 py-4">
            <p className="mb-2 text-[0.78rem] font-semibold text-ink-2">Average case age, 12 months</p>
            <Trend points={[...s.history.map((h) => h[HISTORY_KEY.age] as number), k.find((x) => x.key === "age")?.value ?? 0]} labels={labels} format={(v) => `${v.toFixed(1)} d`} height={120} color="var(--color-accent)" />
          </div>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1fr_1.2fr]">
        <Card>
          <CardHeader title="Exceptions" subtitle="What is slowing claims down right now" />
          <ul className="divide-y divide-line-2">
            {ex.map((e) => (
              <li key={e.label} className="flex items-center justify-between px-5 py-2.5 text-[0.84rem]">
                <span className="text-ink-2">{e.label}</span>
                <span className={cx("font-semibold tabular-nums", e.count ? "text-ink" : "text-ink-3")}>{e.count}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="By product" subtitle={`Open claims, reserves and payments · paid this month ${gbp(paidThisMonth(s, now), 0)}`} />
          <Table>
            <thead>
              <tr>
                <Th>Product</Th>
                <Th className="text-right">Open</Th>
                <Th className="text-right">Closed</Th>
                <Th className="text-right">Reserves</Th>
                <Th className="text-right">Paid</Th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.product}>
                  <Td className="font-semibold text-ink">{p.product}</Td>
                  <Td className="text-right tabular-nums">{p.open}</Td>
                  <Td className="text-right tabular-nums">{p.closed}</Td>
                  <Td className="text-right tabular-nums">{gbp(p.reserve, 0)}</Td>
                  <Td className="text-right tabular-nums">{gbp(p.paid, 0)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Review flags raised by rule" subtitle="Monthly counts — a sudden rise in one rule is worth a look at the rule settings or the source" />
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full text-[0.74rem]">
              <thead>
                <tr className="text-ink-3">
                  <th className="px-4 py-2 text-left font-medium">Rule</th>
                  {trend.slice(-6).map((t) => (
                    <th key={t.month} className="px-2 py-2 text-right font-medium">
                      {monthLabel(t.month)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-2">
                {rules.map((r) => (
                  <tr key={r}>
                    <td className="px-4 py-1.5 text-ink-2">{FLAG_RULES[r].label}</td>
                    {trend.slice(-6).map((t) => (
                      <td key={t.month} className={cx("px-2 py-1.5 text-right tabular-nums", t.flags[r] ? "text-ink" : "text-ink-3")}>
                        {t.flags[r] ?? 0}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card>
          <CardHeader title="Handler workload" />
          <Table>
            <thead>
              <tr>
                <Th>Handler</Th>
                <Th className="text-right">Open</Th>
                <Th className="text-right">Breached</Th>
                <Th className="text-right">Flags</Th>
              </tr>
            </thead>
            <tbody>
              {load.map((w) => (
                <tr key={w.user.id}>
                  <Td className="font-medium text-ink">{w.user.name}</Td>
                  <Td className="text-right tabular-nums">{w.open}</Td>
                  <Td className={cx("text-right tabular-nums", w.breached && "font-semibold text-rose")}>{w.breached}</Td>
                  <Td className="text-right tabular-nums">{w.flags}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="border-t border-line-2 px-5 py-4">
            <p className="mb-2 text-[0.78rem] font-semibold text-ink-2">Claims opened and closed, 12 months</p>
            <Bars data={s.history.map((h) => ({ label: monthLabel(h.month).slice(0, 3), value: h.opened }))} height={110} />
          </div>
        </Card>
      </div>
    </div>
  );
}
