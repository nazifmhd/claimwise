// Operational measures for the command centre and reports. Each KPI is
// computed from the live workspace records; prior months come from the
// month-end history so trends can be shown.

import type { ClaimState, FlagRule, Product } from "./types";
import { FLAG_RULES } from "./catalog";
import { caseAgeDays, claimSla, evidenceOverdue, isOpen, milestones, type Milestone } from "./rules";
import { DAY, avg, monthKey } from "./util";

export type KpiKey = "fnol" | "correction" | "age" | "evidence" | "sla" | "override";

export interface Kpi {
  key: KpiKey;
  label: string;
  value: number | null;
  unit: "min" | "%" | "days";
  previous: number | null;
  better: "lower" | "higher";
  definition: string;
  basis: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const within = (iso: string | null | undefined, now: Date, days: number) => Boolean(iso) && now.getTime() - new Date(iso!).getTime() <= days * DAY && new Date(iso!).getTime() <= now.getTime();

export function fnolMinutes(s: ClaimState, now: Date, days = 30) {
  const xs = s.claims.filter((c) => within(c.reportedAt, now, days)).map((c) => (new Date(c.reportedAt).getTime() - new Date(c.fnolStartedAt).getTime()) / 60_000).filter((m) => m >= 0 && m < 24 * 60);
  return { value: xs.length ? round1(avg(xs)) : null, n: xs.length };
}

export function correctionRate(s: ClaimState, now: Date, days = 30) {
  const fields = s.documents.filter((d) => d.extraction?.reviewedAt && within(d.extraction.reviewedAt, now, days)).flatMap((d) => d.extraction!.fields);
  const corrected = fields.filter((f) => f.status === "Corrected").length;
  return { value: fields.length ? round1((corrected / fields.length) * 100) : null, corrected, n: fields.length };
}

export function averageAge(s: ClaimState, now: Date) {
  const open = s.claims.filter(isOpen);
  return { value: open.length ? round1(avg(open.map((c) => (now.getTime() - new Date(c.reportedAt).getTime()) / DAY))) : null, n: open.length };
}

export function evidenceTurnaround(s: ClaimState, now: Date, days = 90) {
  const xs = s.evidence.filter((e) => e.status === "Received" && e.receivedAt && within(e.receivedAt, now, days)).map((e) => (new Date(e.receivedAt!).getTime() - new Date(e.requestedAt).getTime()) / DAY);
  return { value: xs.length ? round1(avg(xs)) : null, n: xs.length };
}

/** Every milestone that has come due (or been completed) in the window. */
export function slaMilestones(s: ClaimState, now: Date, days = 30) {
  const out: (Milestone & { claimId: string; ref: string })[] = [];
  for (const c of s.claims) {
    if (c.status === "Withdrawn") continue;
    for (const m of milestones(s, c, now)) {
      const ref = m.done ?? (m.state === "Breached" ? m.due : null);
      if (ref && within(ref, now, days)) out.push({ ...m, claimId: c.id, ref: c.ref });
    }
  }
  return out;
}

export function slaCompliance(s: ClaimState, now: Date, days = 30) {
  const ms = slaMilestones(s, now, days);
  const met = ms.filter((m) => m.state === "Met").length;
  return { value: ms.length ? round1((met / ms.length) * 100) : null, met, n: ms.length };
}

export function overrideRate(s: ClaimState, now: Date, days = 30) {
  const decided = s.aiRuns.filter((r) => r.outcome && within(r.createdAt, now, days));
  const over = decided.filter((r) => r.outcome === "modified" || r.outcome === "rejected").length;
  return { value: decided.length ? round1((over / decided.length) * 100) : null, over, n: decided.length };
}

export function kpis(s: ClaimState, now: Date): Kpi[] {
  const last = s.history[s.history.length - 1] ?? null;
  const f = fnolMinutes(s, now);
  const c = correctionRate(s, now);
  const a = averageAge(s, now);
  const e = evidenceTurnaround(s, now);
  const l = slaCompliance(s, now);
  const o = overrideRate(s, now);
  return [
    { key: "fnol", label: "First notice time", value: f.value, unit: "min", previous: last?.fnolMinutes ?? null, better: "lower", definition: "Average time from opening the claim form or assistant to submitting the claim.", basis: `${f.n} claims in the last 30 days` },
    { key: "correction", label: "Document correction rate", value: c.value, unit: "%", previous: last?.correctionPct ?? null, better: "lower", definition: "Share of extracted fields a handler corrected when checking them against the document.", basis: `${c.corrected} of ${c.n} fields reviewed in the last 30 days` },
    { key: "age", label: "Average case age", value: a.value, unit: "days", previous: last?.avgAgeDays ?? null, better: "lower", definition: "Average days since report across open claims.", basis: `${a.n} open claims` },
    { key: "evidence", label: "Evidence turnaround", value: e.value, unit: "days", previous: last?.evidenceDays ?? null, better: "lower", definition: "Average days from requesting evidence to receiving it.", basis: `${e.n} requests answered in the last 90 days` },
    { key: "sla", label: "SLA compliance", value: l.value, unit: "%", previous: last?.slaPct ?? null, better: "higher", definition: "Acknowledgement, first contact, decision and payment milestones met on time, as a share of those that fell due.", basis: `${l.met} of ${l.n} milestones in the last 30 days` },
    { key: "override", label: "Human override rate", value: o.value, unit: "%", previous: last?.overridePct ?? null, better: "lower", definition: "Share of AI outputs a person changed or rejected before acting on them.", basis: `${o.over} of ${o.n} AI outputs acted on in the last 30 days` },
  ];
}

export const kpiText = (k: Pick<Kpi, "value" | "unit">) => (k.value === null ? "—" : k.unit === "%" ? `${k.value}%` : k.unit === "min" ? `${k.value} min` : `${k.value} days`);

/* ── Breakdowns ── */

export const AGE_BUCKETS = ["0–7 days", "8–14 days", "15–30 days", "Over 30 days"] as const;

export function agingBuckets(s: ClaimState, now: Date) {
  const out = AGE_BUCKETS.map((label) => ({ label, count: 0, breached: 0 }));
  for (const c of s.claims.filter(isOpen)) {
    const d = caseAgeDays(c, now);
    const i = d <= 7 ? 0 : d <= 14 ? 1 : d <= 30 ? 2 : 3;
    out[i].count++;
    if (claimSla(s, c, now).state === "Breached") out[i].breached++;
  }
  return out;
}

export function slaByMilestone(s: ClaimState, now: Date, days = 30) {
  const ms = slaMilestones(s, now, days);
  return (["acknowledge", "first_contact", "decision", "payment"] as const).map((key) => {
    const xs = ms.filter((m) => m.key === key);
    const met = xs.filter((m) => m.state === "Met").length;
    return { key, label: key === "acknowledge" ? "Acknowledge" : key === "first_contact" ? "First contact" : key === "decision" ? "Decision" : "Payment", met, total: xs.length, pct: xs.length ? round1((met / xs.length) * 100) : null };
  });
}

/** SLA state of every open claim right now. */
export function openSla(s: ClaimState, now: Date) {
  const out = { "On track": 0, "Due soon": 0, Breached: 0 };
  for (const c of s.claims.filter(isOpen)) {
    const st = claimSla(s, c, now).state;
    if (st === "On track" || st === "Due soon" || st === "Breached") out[st]++;
  }
  return out;
}

export function statusCounts(s: ClaimState) {
  const out: Record<string, number> = {};
  for (const c of s.claims) out[c.status] = (out[c.status] ?? 0) + 1;
  return out;
}

export function workload(s: ClaimState, now: Date) {
  return s.users
    .filter((u) => u.role === "handler")
    .map((u) => {
      const mine = s.claims.filter((c) => c.handlerId === u.id && isOpen(c));
      return {
        user: u,
        open: mine.length,
        breached: mine.filter((c) => claimSla(s, c, now).state === "Breached").length,
        awaiting: mine.filter((c) => c.status === "Awaiting evidence").length,
        flags: s.flags.filter((f) => f.status === "Open" && mine.some((c) => c.id === f.claimId)).length,
        reserve: mine.reduce((a, c) => a + c.reserve, 0),
      };
    });
}

/** Flags raised per rule: the past year's month-end history plus the current month. */
export function flagTrend(s: ClaimState, now: Date) {
  const thisMonth = monthKey(now);
  const current = {} as Record<FlagRule, number>;
  (Object.keys(FLAG_RULES) as FlagRule[]).forEach((k) => (current[k] = s.flags.filter((f) => f.rule === k && monthKey(f.createdAt) === thisMonth).length));
  return [...s.history.map((h) => ({ month: h.month, flags: h.flags })), { month: thisMonth, flags: current }];
}

/** Exceptions by type for the period: what slowed claims down. */
export function exceptions(s: ClaimState, now: Date, days = 30) {
  const recent = s.claims.filter((c) => within(c.reportedAt, now, days) || isOpen(c));
  return [
    { label: "Evidence overdue", count: s.evidence.filter((e) => evidenceOverdue(e, now)).length },
    { label: "Open review flags", count: s.flags.filter((f) => f.status === "Open").length },
    { label: "Referred for investigation", count: s.claims.filter((c) => c.status === "Referred").length },
    { label: "SLA breached (open)", count: recent.filter((c) => isOpen(c) && claimSla(s, c, now).state === "Breached").length },
    { label: "Payments awaiting approval", count: s.payments.filter((p) => p.status === "Pending approval").length },
    { label: "Reconciliation exceptions", count: s.payments.filter((p) => p.recon === "Exception").length },
  ];
}

export function byProduct(s: ClaimState) {
  return (["Motor", "Home", "Travel"] as Product[]).map((p) => {
    const cs = s.claims.filter((c) => c.product === p);
    return { product: p, open: cs.filter(isOpen).length, closed: cs.filter((c) => !isOpen(c)).length, reserve: cs.filter(isOpen).reduce((a, c) => a + c.reserve, 0), paid: s.payments.filter((x) => x.status === "Released" && cs.some((c) => c.id === x.claimId)).reduce((a, x) => a + x.amount, 0) };
  });
}

export function paidThisMonth(s: ClaimState, now: Date) {
  const m = monthKey(now);
  return s.payments.filter((p) => p.status === "Released" && p.releasedAt && monthKey(p.releasedAt) === m).reduce((a, p) => a + p.amount, 0);
}
