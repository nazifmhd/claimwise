"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";
import { AlarmClock, ArrowRight, BadgePoundSterling, Camera, FilePlus2, Inbox, Scale, ShieldAlert, Sparkles, UserPlus } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { claimSla, customerOf, evidenceOverdue, isOpen, typeLabel } from "@/lib/rules";
import { agingBuckets, exceptions, kpis, openSla, statusCounts, workload } from "@/lib/metrics";
import { gbp, relTime } from "@/lib/util";
import { Avatar, Button, Card, CardHeader, cx, PageHeader, Table, Td, Th, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { Bars, Donut } from "@/components/charts";
import { KpiTile } from "@/components/kpi";
import { dueText, SlaBadge } from "@/components/claims";

export default function CommandCentre() {
  return (
    <Guard perm="dashboard.view" what="the command centre">
      <Overview />
    </Guard>
  );
}

type Item = { id: string; icon: React.ReactNode; tone: "rose" | "amber" | "violet" | "sky" | "brand"; text: string; sub: string; href: string };

function Overview() {
  const s = useStore();
  const me = useMe()!;
  const now = useNow();
  const k = useMemo(() => kpis(s, now), [s, now]);
  const sla = useMemo(() => openSla(s, now), [s, now]);
  const aging = useMemo(() => agingBuckets(s, now), [s, now]);
  const counts = useMemo(() => statusCounts(s), [s]);
  const load = useMemo(() => workload(s, now), [s, now]);
  const ex = useMemo(() => exceptions(s, now), [s, now]);
  const logged = useRef(false);
  useEffect(() => {
    if (logged.current) return;
    logged.current = true;
    useStore.getState().log("dashboard.view", "dashboard", `${me.name} opened the command centre`);
  }, [me.name]);

  const mineOnly = me.role === "handler";
  const scope = s.claims.filter((c) => isOpen(c) && (!mineOnly || c.handlerId === me.id));
  const cname = (id: string) => customerOf(s, id).name;

  const attention: Item[] = useMemo(() => {
    const out: Item[] = [];
    for (const c of scope) {
      const st = claimSla(s, c, now);
      if (st.state === "Breached") out.push({ id: `sla-${c.id}`, icon: <AlarmClock className="h-4 w-4" />, tone: "rose", text: `${c.ref} · ${st.milestone?.label.toLowerCase()} overdue`, sub: `${cname(c.customerId)} · ${typeLabel(c.type)} · ${st.milestone ? dueText(st.milestone.due, now) : ""}`, href: `/console/claims/${c.ref}` });
    }
    for (const e of s.evidence.filter((x) => evidenceOverdue(x, now))) {
      const c = s.claims.find((x) => x.id === e.claimId)!;
      if (mineOnly && c.handlerId !== me.id) continue;
      out.push({ id: e.id, icon: <Camera className="h-4 w-4" />, tone: "amber", text: `${e.label} overdue on ${c.ref}`, sub: `${cname(c.customerId)} · requested ${relTime(e.requestedAt)}${e.reminders.length ? ` · ${e.reminders.length} reminder${e.reminders.length === 1 ? "" : "s"} sent` : ""}`, href: `/console/claims/${c.ref}` });
    }
    if (can(me, "claims.assign")) for (const c of s.claims.filter((x) => x.status === "New" && !x.handlerId)) out.push({ id: `un-${c.id}`, icon: <UserPlus className="h-4 w-4" />, tone: "violet", text: `${c.ref} has no handler`, sub: `${cname(c.customerId)} · reported ${relTime(c.reportedAt)} by ${c.channel.toLowerCase()}`, href: `/console/claims/${c.ref}` });
    if (me.authority > 0) for (const p of s.payments.filter((x) => x.status === "Pending approval" && x.createdBy !== me.id && x.amount <= me.authority)) {
      const c = s.claims.find((x) => x.id === p.claimId)!;
      out.push({ id: p.id, icon: <BadgePoundSterling className="h-4 w-4" />, tone: "brand", text: `Approve ${p.ref} · ${gbp(p.amount)}`, sub: `${c.ref} · to ${p.payee}`, href: "/console/payments" });
    }
    if (can(me, "decisions.review")) for (const a of s.approvals.filter((x) => x.route === "compliance" && x.status === "Pending")) {
      const c = s.claims.find((x) => x.id === a.claimId)!;
      out.push({ id: a.id, icon: <Scale className="h-4 w-4" />, tone: "violet", text: `Review the decline on ${c.ref}`, sub: `${cname(c.customerId)} · ${typeLabel(c.type)} · ${relTime(a.requestedAt)}`, href: "/console/review?tab=decisions" });
    }
    if (can(me, "flags.view")) for (const f of s.flags.filter((x) => x.status === "Open" && x.severity !== "Low")) {
      const c = s.claims.find((x) => x.id === f.claimId)!;
      if (mineOnly && c.handlerId !== me.id) continue;
      out.push({ id: f.id, icon: <ShieldAlert className="h-4 w-4" />, tone: "amber", text: `${f.label} · ${c.ref}`, sub: `${f.severity} · raised ${relTime(f.createdAt)}`, href: `/console/claims/${c.ref}?tab=flags` });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, now, me.id]);

  const recent = useMemo(() => [...s.events].filter((e) => !mineOnly || s.claims.find((c) => c.id === e.claimId)?.handlerId === me.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8), [s.events, s.claims, mineOnly, me.id]);
  const statusOrder = ["New", "Assessing", "Awaiting evidence", "Referred", "Decision review", "Settling"];
  const toneOf: Record<Item["tone"], string> = { rose: "bg-rose-soft text-rose", amber: "bg-amber-soft text-amber", violet: "bg-violet-soft text-violet", sky: "bg-sky-soft text-sky", brand: "bg-brand-soft text-brand" };
  const hour = now.getHours();

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        eyebrow="Command centre"
        title={`Good ${hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}, ${me.name.split(" ")[0]}`}
        description={`${scope.length} open claim${scope.length === 1 ? "" : "s"}${mineOnly ? " on your desk" : ""} · ${sla.Breached} past an SLA milestone · ${attention.length} item${attention.length === 1 ? "" : "s"} need attention`}
        actions={
          <>
            {can(me, "claims.create") && (
              <Link href="/console/claims/new">
                <Button icon={<FilePlus2 className="h-4 w-4" />}>New claim</Button>
              </Link>
            )}
            <Link href={mineOnly ? "/console/claims?view=mine" : "/console/claims"}>
              <Button variant="secondary">
                {mineOnly ? "My claims" : "All claims"} <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {k.map((x) => (
          <KpiTile key={x.key} k={x} history={s.history} compact />
        ))}
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.35fr_1fr]">
        <Card>
          <CardHeader title="Needs attention" subtitle={mineOnly ? "Your claims, most urgent first" : "Across the team, most urgent first"} icon={<Inbox className="h-4 w-4" />} />
          {attention.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-ink-3">Nothing urgent — every open claim is on track.</p>
          ) : (
            <ul className="scroll-thin max-h-[26rem] divide-y divide-line-2 overflow-y-auto">
              {attention.slice(0, 30).map((a) => (
                <li key={a.id}>
                  <Link href={a.href} className="flex items-center gap-3 px-5 py-3 transition hover:bg-paper">
                    <span className={cx("grid h-8 w-8 shrink-0 place-items-center rounded-lg", toneOf[a.tone])}>{a.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.86rem] font-semibold text-ink">{a.text}</span>
                      <span className="block truncate text-[0.75rem] text-ink-3">{a.sub}</span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-ink-3" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="grid gap-5">
          <Card>
            <CardHeader title="Open claims by SLA" subtitle="Most urgent unfinished milestone on each claim with a clock running" />
            <div className="flex items-center gap-6 px-5 py-4">
              <Donut
                size={120}
                segments={[
                  { label: "On track", value: sla["On track"], color: "var(--color-mint)" },
                  { label: "Due soon", value: sla["Due soon"], color: "var(--color-amber)" },
                  { label: "Breached", value: sla.Breached, color: "var(--color-rose)" },
                ]}
                center={
                  <div className="text-center">
                    <p className="text-[1.3rem] font-semibold text-ink tabular-nums">{sla["On track"] + sla["Due soon"] + sla.Breached}</p>
                    <p className="text-[0.65rem] text-ink-3">clocks</p>
                  </div>
                }
              />
            </div>
          </Card>
          <Card>
            <CardHeader title="Pipeline" subtitle="Open claims by stage" />
            <div className="grid grid-cols-3 gap-2 px-5 py-4 sm:grid-cols-6">
              {statusOrder.map((st) => (
                <Link key={st} href={`/console/claims?status=${encodeURIComponent(st)}`} className="rounded-xl border border-line-2 bg-raised p-2.5 text-center transition hover:border-brand/40">
                  <p className="text-[1.25rem] font-semibold text-ink tabular-nums">{counts[st] ?? 0}</p>
                  <p className="mt-0.5 text-[0.66rem] leading-tight font-medium text-ink-3">{st}</p>
                </Link>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1fr_1.35fr]">
        <Card>
          <CardHeader title="Case ageing" subtitle="Open claims by days since report; red shows those past an SLA" />
          <div className="px-5 py-5">
            <Bars data={aging.map((a) => ({ label: a.label, value: a.count, color: a.breached ? "var(--color-amber)" : "var(--color-brand)" }))} height={150} />
            <div className="mt-4 grid grid-cols-2 gap-2 text-[0.78rem] sm:grid-cols-3">
              {ex.map((e) => (
                <div key={e.label} className="flex items-center justify-between rounded-lg bg-paper px-2.5 py-1.5">
                  <span className="text-ink-3">{e.label}</span>
                  <span className={cx("font-semibold tabular-nums", e.count ? "text-ink" : "text-ink-3")}>{e.count}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Handler workload" subtitle="Open claims, SLA breaches, waiting on customers and open flags" />
          <Table>
            <thead>
              <tr>
                <Th>Handler</Th>
                <Th className="text-right">Open</Th>
                <Th className="text-right">Breached</Th>
                <Th className="text-right">Awaiting</Th>
                <Th className="text-right">Flags</Th>
                <Th className="text-right">Reserves</Th>
              </tr>
            </thead>
            <tbody>
              {load.map((w) => (
                <tr key={w.user.id} className={cx(w.user.id === me.id && "bg-brand-tint")}>
                  <Td>
                    <span className="flex items-center gap-2">
                      <Avatar name={w.user.name} hue={w.user.hue} size={26} />
                      <span>
                        <span className="block font-semibold text-ink">{w.user.name}</span>
                        <span className="block text-[0.7rem] text-ink-3">{w.user.lines.join(" · ")}</span>
                      </span>
                    </span>
                  </Td>
                  <Td className="text-right tabular-nums">{w.open}</Td>
                  <Td className={cx("text-right tabular-nums", w.breached && "font-semibold text-rose")}>{w.breached}</Td>
                  <Td className="text-right tabular-nums">{w.awaiting}</Td>
                  <Td className={cx("text-right tabular-nums", w.flags && "font-semibold text-amber")}>{w.flags}</Td>
                  <Td className="text-right tabular-nums">{gbp(w.reserve, 0)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader title="Recent activity" subtitle="Latest events on the case timelines" icon={<Sparkles className="h-4 w-4" />} />
        <ul className="divide-y divide-line-2">
          {recent.map((e) => {
            const c = s.claims.find((x) => x.id === e.claimId)!;
            return (
              <li key={e.id}>
                <Link href={`/console/claims/${c.ref}`} className="flex items-center gap-3 px-5 py-2.5 transition hover:bg-paper">
                  <span className="w-24 shrink-0 font-mono text-[0.75rem] text-ink-3">{c.ref}</span>
                  <span className="min-w-0 flex-1 truncate text-[0.84rem] text-ink">{e.text}</span>
                  <SlaBadge claim={c} />
                  <span className="hidden w-24 shrink-0 text-right text-[0.72rem] text-ink-3 sm:block">{relTime(e.at)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
