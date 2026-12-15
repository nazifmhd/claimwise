"use client";

import { Fragment, useEffect, useState } from "react";
import { Activity, Check, Minus, Palette, RotateCcw, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can, MATRIX, PERM_GROUPS, ROLE_LABEL } from "@/lib/rbac";
import type { Role, Settings } from "@/lib/types";
import { Button, Callout, Card, CardHeader, cx, done, Field, Input, Modal, PageHeader, Table, Tabs, Td, Th } from "@/components/ui";
import { Guard } from "@/components/console-shell";

type Tab = "general" | "operations" | "roles" | "system";
const ROLES: Role[] = ["admin", "manager", "handler", "policy", "service", "compliance", "customer"];

export default function SettingsPage() {
  return (
    <Guard perm="settings.manage" what="settings">
      <SettingsView />
    </Guard>
  );
}

function SettingsView() {
  const s = useStore();
  const me = useMe();
  const [tab, setTab] = useState<Tab>("general");
  const [draft, setDraft] = useState<Settings>(s.settings);
  const [restore, setRestore] = useState(false);
  useEffect(() => setDraft(s.settings), [s.settings]);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(s.settings);
  const save = () => done(attempt(() => s.updateSettings(draft)), "Settings saved");

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader
        eyebrow="Oversight"
        title="Settings"
        description={`Configuration for ${s.settings.organisation}.`}
        actions={dirty && <><Button variant="secondary" onClick={() => setDraft(s.settings)}>Discard</Button><Button onClick={save}>Save changes</Button></>}
      />
      <Tabs
        value={tab}
        onChange={setTab}
        className="mb-5"
        items={[
          { value: "general", label: "Organisation & branding" },
          { value: "operations", label: "Service levels & rules" },
          { value: "roles", label: "Roles & permissions" },
          { value: "system", label: "System" },
        ]}
      />

      {tab === "general" && (
        <Card className="max-w-3xl p-5">
          <CardHeader title="Organisation & branding" icon={<Palette className="h-4 w-4" />} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Organisation name">{(id) => <Input id={id} value={draft.organisation} onChange={(e) => set("organisation", e.target.value)} />}</Field>
            <Field label="Short name">{(id) => <Input id={id} value={draft.shortName} onChange={(e) => set("shortName", e.target.value)} />}</Field>
            <Field label="Product name">{(id) => <Input id={id} value={draft.productName} onChange={(e) => set("productName", e.target.value)} />}</Field>
            <div />
            <Field label="Primary colour">{(id) => <div className="flex gap-2"><input id={id} type="color" value={draft.primary} onChange={(e) => set("primary", e.target.value)} className="h-10 w-12 cursor-pointer rounded-lg border border-line" /><Input value={draft.primary} onChange={(e) => set("primary", e.target.value)} /></div>}</Field>
            <Field label="Accent colour">{(id) => <div className="flex gap-2"><input id={id} type="color" value={draft.accent} onChange={(e) => set("accent", e.target.value)} className="h-10 w-12 cursor-pointer rounded-lg border border-line" /><Input value={draft.accent} onChange={(e) => set("accent", e.target.value)} /></div>}</Field>
          </div>
          <div className="mt-4 space-y-2">
            <Toggle label="Show the guided tour button" checked={draft.tourEnabled} onChange={(v) => set("tourEnabled", v)} />
          </div>
        </Card>
      )}

      {tab === "operations" && (
        <div className="grid max-w-5xl gap-5 lg:grid-cols-2">
          <Card className="p-5">
            <CardHeader title="Service levels" icon={<SlidersHorizontal className="h-4 w-4" />} subtitle="Clocks run from when a claim is reported; evidence requests pause the decision clock" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Acknowledge within (hours)" hint="Customer gets the claim reference and handler">{(id) => <Input id={id} type="number" min={1} max={72} step={1} value={draft.acknowledgeHours} onChange={(e) => set("acknowledgeHours", Number(e.target.value))} />}</Field>
              <Field label="First contact within (days)" hint="Handler speaks to the customer">{(id) => <Input id={id} type="number" min={1} max={10} step={1} value={draft.firstContactDays} onChange={(e) => set("firstContactDays", Number(e.target.value))} />}</Field>
              {(["Fast track", "Standard", "Complex"] as const).map((c) => (
                <Field key={c} label={`Decision — ${c.toLowerCase()} (days)`}>{(id) => <Input id={id} type="number" min={1} max={90} value={draft.decisionDays[c]} onChange={(e) => set("decisionDays", { ...draft.decisionDays, [c]: Number(e.target.value) })} />}</Field>
              ))}
              <Field label="Pay within (days of approval)" hint="Release after approval">{(id) => <Input id={id} type="number" min={1} max={15} step={1} value={draft.paymentDays} onChange={(e) => set("paymentDays", Number(e.target.value))} />}</Field>
            </div>
          </Card>
          <Card className="p-5">
            <CardHeader title="Evidence, extraction and review rules" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Evidence due (days)" hint="From the request">{(id) => <Input id={id} type="number" min={3} max={60} step={1} value={draft.evidenceDays} onChange={(e) => set("evidenceDays", Number(e.target.value))} />}</Field>
              <Field label="Reminder after (days)" hint="Automatic reminder">{(id) => <Input id={id} type="number" min={1} max={30} step={1} value={draft.reminderDays} onChange={(e) => set("reminderDays", Number(e.target.value))} />}</Field>
              <Field label="Extraction review threshold (%)" hint="Below this a value must be checked">{(id) => <Input id={id} type="number" min={50} max={99} value={Math.round(draft.confidenceThreshold * 100)} onChange={(e) => set("confidenceThreshold", Number(e.target.value) / 100)} />}</Field>
              <Field label="Referral score" hint="Flag weights at which referral is suggested">{(id) => <Input id={id} type="number" min={10} max={100} step={1} value={draft.referralScore} onChange={(e) => set("referralScore", Number(e.target.value))} />}</Field>
              <Field label="Early claim window (days)" hint="Incident this soon after cover starts is flagged">{(id) => <Input id={id} type="number" min={7} max={120} step={1} value={draft.earlyClaimDays} onChange={(e) => set("earlyClaimDays", Number(e.target.value))} />}</Field>
              <Field label="Late notification (days)" hint="Reported this long after the incident is flagged">{(id) => <Input id={id} type="number" min={7} max={180} step={1} value={draft.lateNotificationDays} onChange={(e) => set("lateNotificationDays", Number(e.target.value))} />}</Field>
              <Field label="Fast-track limit (£)" hint="Simple claims under this are fast-tracked">{(id) => <Input id={id} type="number" min={0} max={10000} step={100} value={draft.fastTrackLimit} onChange={(e) => set("fastTrackLimit", Number(e.target.value))} />}</Field>
              <Field label="Claims line">{(id) => <Input id={id} value={draft.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} />}</Field>
              <Field label="Claims email">{(id) => <Input id={id} value={draft.supportEmail} onChange={(e) => set("supportEmail", e.target.value)} />}</Field>
              <Field label="Keep closed claims (years)" hint="Then anonymised">{(id) => <Input id={id} type="number" min={1} max={15} step={1} value={draft.retentionYears} onChange={(e) => set("retentionYears", Number(e.target.value))} />}</Field>
            </div>
            <p className="mt-3 text-[0.72rem] text-ink-3">Payment authority limits are set per person. Declines always go to compliance, whatever these settings say.</p>
          </Card>
        </div>
      )}

      {tab === "roles" && (
        <Card>
          <CardHeader title="Role permissions" subtitle="Enforced on every action; blocked attempts are written to the audit log" icon={<ShieldCheck className="h-4 w-4" />} />
          <Table>
            <thead>
              <tr>
                <Th>Permission</Th>
                {ROLES.map((r) => <Th key={r} className="text-center text-[0.68rem]">{ROLE_LABEL[r]}</Th>)}
              </tr>
            </thead>
            <tbody>
              {PERM_GROUPS.map((g) => (
                <Fragment key={g.label}>
                  <tr className="bg-paper-2"><Td colSpan={ROLES.length + 1} className="text-[0.72rem] font-semibold uppercase tracking-wide text-ink-3">{g.label}</Td></tr>
                  {g.perms.map((p) => (
                    <tr key={p}>
                      <Td className="font-mono text-[0.74rem] text-ink-2">{p}</Td>
                      {ROLES.map((r) => (
                        <Td key={r} className="text-center">{MATRIX[p].includes(r) ? <Check className="mx-auto h-4 w-4 text-mint" /> : <Minus className="mx-auto h-3.5 w-3.5 text-line" />}</Td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </Table>
          <p className="p-4 text-[0.72rem] text-ink-3">Customers see only their own policies and claims, in customer-safe language. Payment approval also depends on each person’s authority limit and the four-eyes rule. Every claim, customer and policy a member of staff opens is recorded in the access history.</p>
        </Card>
      )}

      {tab === "system" && (
        <div className="grid max-w-5xl gap-5 lg:grid-cols-2">
          <SystemHealth />
          <Card className="p-5">
            <CardHeader title="Restore starting data" icon={<RotateCcw className="h-4 w-4" />} />
            <p className="text-[0.82rem] text-ink-2">Returns this workspace to its starting data set: customers, policies, claims, documents, flags, decisions, payments, messages and history, with the clock back at 09:15 today. Settings changes are also reverted. This can&apos;t be undone.</p>
            <Button className="mt-4" variant="danger" disabled={!can(me, "workspace.reset")} onClick={() => setRestore(true)}>Restore starting data</Button>
          </Card>
        </div>
      )}

      <Modal open={restore} onClose={() => setRestore(false)} title="Restore starting data?" size="sm" footer={<><Button variant="secondary" onClick={() => setRestore(false)}>Cancel</Button><Button variant="danger" onClick={() => { const r = attempt(() => s.reset()); if (done(r, "Starting data restored")) setRestore(false); }}>Restore</Button></>}>
        <Callout tone="amber">All changes made in this workspace will be replaced by the starting data.</Callout>
      </Modal>
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between rounded-lg px-1 py-1.5 text-[0.85rem] text-ink-2">
      {label}
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={cx("relative h-6 w-11 rounded-full transition", checked ? "bg-brand" : "bg-line")}>
        <span className={cx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition", checked ? "left-[22px]" : "left-0.5")} />
      </button>
    </label>
  );
}

function SystemHealth() {
  const [h, setH] = useState<{ status: string; version: string; uptimeSeconds?: number; ai?: { configured: boolean } } | null>(null);
  const [ai, setAi] = useState<{ live: boolean; model: string } | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then(setH).catch(() => setErr(true));
    fetch("/api/ai").then((r) => r.json()).then(setAi).catch(() => setAi(null));
  }, []);
  const s = useStore();
  return (
    <Card className="p-5">
      <CardHeader title="Service status" icon={<Activity className="h-4 w-4" />} />
      <dl className="space-y-2.5 text-[0.82rem]">
        <Row k="Application" v={err ? "Unreachable" : h ? (h.status === "ok" ? "Operational" : h.status) : "Checking…"} good={h?.status === "ok"} />
        <Row k="Version" v={h?.version ?? "—"} />
        <Row k="AI service" v={ai ? (ai.live ? `Connected · ${ai.model}` : "Rules engine (AI service not configured)") : "Checking…"} good={ai?.live} />
        <Row k="Workspace" v={s.workspaceId.slice(0, 8)} />
        <Row k="Records" v={`${s.customers.length} customers · ${s.policies.length} policies · ${s.claims.length} claims · ${s.documents.length} documents`} />
      </dl>
    </Card>
  );
}

function Row({ k, v, good }: { k: string; v: string; good?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line-2 pb-2 last:border-0">
      <dt className="text-ink-3">{k}</dt>
      <dd className={cx("text-right font-medium", good === undefined ? "text-ink" : good ? "text-mint" : "text-amber")}>{v}</dd>
    </div>
  );
}
