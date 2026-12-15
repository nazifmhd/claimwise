"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ArrowLeft, Download, HeartHandshake, MessageSquare, RotateCcw, Send, UserRoundCog, XCircle } from "lucide-react";
import { attempt, renderTemplate, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { claimDocs, coverageChecklist, customerOf, flagScore, isOpen, milestones, nextSteps, policyOf, typeLabel, userName } from "@/lib/rules";
import { TEMPLATES } from "@/lib/catalog";
import { download, fmtDate, fmtDateTime, gbp, relTime } from "@/lib/util";
import type { Claim, Communication } from "@/lib/types";
import { Avatar, Badge, Button, Callout, Card, CardHeader, cx, done, EmptyState, Field, Modal, Select, StatusBadge, Tabs, Textarea, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { SlaBadge, Timeline } from "@/components/claims";
import { Overview } from "@/components/case/overview";
import { Documents } from "@/components/case/documents";
import { Flags } from "@/components/case/flags";
import { DecisionTab } from "@/components/case/decision";

type Tab = "overview" | "documents" | "flags" | "decision" | "messages" | "timeline";

export default function ClaimPage() {
  return (
    <Guard perm="claims.view" what="claims">
      <Suspense>
        <ClaimWorkspace />
      </Suspense>
    </Guard>
  );
}

function ClaimWorkspace() {
  const { ref } = useParams<{ ref: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const s = useStore();
  const me = useMe()!;
  const c = s.claims.find((x) => x.ref === decodeURIComponent(ref));
  const [tab, setTabState] = useState<Tab>((params.get("tab") as Tab) ?? "overview");
  const [docRef, setDocRef] = useState<string | null>(params.get("doc"));
  const [assignOpen, setAssignOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState<"withdraw" | "reopen" | null>(null);

  useEffect(() => {
    if (c) useStore.getState().viewRecord("claim", c.id, c.ref);
  }, [c?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = params.get("tab") as Tab | null;
    if (t) setTabState(t);
  }, [params]);

  if (!c)
    return (
      <Card>
        <EmptyState title="Claim not found" body={`There's no claim ${ref}.`} action={<Link href="/console/claims"><Button variant="secondary">All claims</Button></Link>} />
      </Card>
    );

  const setTab = (t: string) => {
    setTabState(t as Tab);
    router.replace(`/console/claims/${c.ref}${t === "overview" ? "" : `?tab=${t}`}`, { scroll: false });
  };
  const openDoc = (r: string) => {
    setDocRef(r);
    setTab("documents");
  };

  const cust = customerOf(s, c.customerId);
  const pol = policyOf(s, c.policyId);
  const handler = s.users.find((u) => u.id === c.handlerId);
  const docs = claimDocs(s, c.id);
  const toCheck = docs.filter((d) => d.extraction && !d.extraction.reviewedAt).length + docs.filter((d) => d.readable && !d.photo && !d.extraction).length;
  const openFlags = s.flags.filter((f) => f.claimId === c.id && f.status === "Open").length;
  const comms = s.comms.filter((m) => m.claimId === c.id);

  return (
    <div className="mx-auto max-w-[1440px]">
      <Link href="/console/claims" className="mb-3 inline-flex items-center gap-1 text-[0.8rem] font-medium text-ink-3 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Claims
      </Link>

      <div className="mb-4 flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-[1.5rem] font-semibold tracking-tight text-ink">{c.ref}</h1>
            <StatusBadge status={c.status} />
            {isOpen(c) ? <SlaBadge claim={c} withLabel /> : c.outcome && <StatusBadge status={c.outcome} />}
            <Badge tone="neutral">{c.complexity}</Badge>
          </div>
          <p className="mt-1 text-[0.88rem] text-ink-2">
            {typeLabel(c.type)} · <Link href={`/console/customers/${cust.ref}`} className="font-semibold text-brand hover:underline">{cust.name}</Link> · <Link href={`/console/policies?policy=${pol.ref}`} className="font-mono text-[0.8rem] hover:underline">{pol.ref}</Link> · incident {fmtDate(c.incidentDate)} · reported {relTime(c.reportedAt)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-xl border border-line bg-card px-3 py-1.5">
            {handler ? <Avatar name={handler.name} hue={handler.hue} size={26} /> : null}
            <div className="leading-tight">
              <p className="text-[0.68rem] text-ink-3">Handler</p>
              <p className={cx("text-[0.82rem] font-semibold", handler ? "text-ink" : "text-violet")}>{handler?.name ?? "Unassigned"}</p>
            </div>
            {can(me, "claims.assign") && isOpen(c) && (
              <button className="ml-1 rounded-md p-1 text-ink-3 hover:bg-paper hover:text-ink" aria-label="Reassign" onClick={() => setAssignOpen(true)}>
                <UserRoundCog className="h-4 w-4" />
              </button>
            )}
          </div>
          <Button variant="secondary" size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={() => exportSummary(c)}>
            Case summary
          </Button>
          {can(me, "claims.work") && isOpen(c) && (
            <Button variant="ghost" size="sm" icon={<XCircle className="h-3.5 w-3.5" />} onClick={() => setCloseOpen("withdraw")}>
              Withdraw
            </Button>
          )}
          {can(me, "claims.assign") && !isOpen(c) && (
            <Button variant="secondary" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => setCloseOpen("reopen")}>
              Reopen
            </Button>
          )}
        </div>
      </div>

      {cust.vulnerability && (
        <Callout tone="violet" icon={<HeartHandshake className="h-4 w-4" />} title="Extra care needed" className="mb-4">
          {cust.vulnerability} Prefers {cust.contactPref.toLowerCase()}.
        </Callout>
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        className="mb-5"
        items={[
          { value: "overview", label: "Overview" },
          { value: "documents", label: <>Documents {toCheck > 0 && <span className="ml-1 rounded-full bg-amber-soft px-1.5 text-[0.68rem] text-amber">{toCheck}</span>}</> },
          ...(can(me, "flags.view") ? [{ value: "flags" as Tab, label: <>Flags {openFlags > 0 && <span className="ml-1 rounded-full bg-amber-soft px-1.5 text-[0.68rem] text-amber">{openFlags}</span>}</> }] : []),
          { value: "decision", label: "Decision & payment" },
          { value: "messages", label: <>Messages <span className="ml-1 text-ink-3">{comms.length}</span></> },
          { value: "timeline", label: "Timeline" },
        ]}
      />

      {tab === "overview" && <Overview claim={c} goTab={setTab} />}
      {tab === "documents" && <Documents claim={c} docRef={docRef} setDocRef={setDocRef} />}
      {tab === "flags" && can(me, "flags.view") && <Flags claim={c} openDoc={openDoc} />}
      {tab === "decision" && <DecisionTab claim={c} />}
      {tab === "messages" && <Messages claim={c} comms={comms} />}
      {tab === "timeline" && (
        <Card>
          <CardHeader title="Case timeline" subtitle="Everything that happened, oldest at the bottom. Items marked “customer sees” appear in their account." />
          <div className="px-5 py-4">
            <Timeline claimId={c.id} />
          </div>
        </Card>
      )}

      <AssignModal claim={c} open={assignOpen} onClose={() => setAssignOpen(false)} />
      <WithdrawModal claim={c} mode={closeOpen} onClose={() => setCloseOpen(null)} />
    </div>
  );
}

function exportSummary(c: Claim) {
  const s = useStore.getState();
  const now = new Date();
  const cust = customerOf(s, c.customerId);
  const pol = policyOf(s, c.policyId);
  const dec = s.decisions.find((d) => d.id === c.decisionId);
  const lines = [
    `CASE SUMMARY — ${c.ref}`,
    `${s.settings.organisation} · produced ${fmtDateTime(now.toISOString())} by ${userName(s, s.userId)}`,
    "",
    `Customer: ${cust.name} (${cust.ref})`,
    `Policy: ${pol.ref} · ${pol.product}`,
    `Claim: ${typeLabel(c.type)} · ${c.status} · ${c.complexity}`,
    `Incident: ${fmtDate(c.incidentDate)}${c.incidentTime ? ` ${c.incidentTime}` : ""} · ${c.location}`,
    `Reported: ${fmtDateTime(c.reportedAt)} by ${c.channel}`,
    `Handler: ${userName(s, c.handlerId, "Unassigned")}`,
    `Reserve: ${gbp(c.reserve)}`,
    "",
    "WHAT HAPPENED",
    c.description,
    "",
    "COVERAGE CHECKLIST (comparison only)",
    ...coverageChecklist(s, c).map((x) => `- [${x.result}] ${x.label}: ${x.detail}`),
    "",
    "EVIDENCE",
    ...c.checklist.map((i) => `- ${i.label}: ${i.status}`),
    "",
    "SERVICE LEVELS",
    ...milestones(s, c, now).map((m) => `- ${m.label}: ${m.state}${m.done ? ` (${fmtDateTime(m.done)})` : ` (due ${fmtDateTime(m.due)})`}`),
    "",
    "REVIEW FLAGS",
    ...(s.flags.filter((f) => f.claimId === c.id).map((f) => `- ${f.ref} ${f.label} · ${f.severity} · ${f.status}${f.reviewNote ? ` — ${f.reviewNote}` : ""}`) || []),
    `Referral score: ${flagScore(s, c.id).score}`,
    "",
    "DECISION",
    dec ? `${dec.outcome} · ${dec.status} · settlement ${gbp(dec.settlement)} — ${dec.reason}` : "Not recorded",
    "",
    "NEXT STEPS",
    ...nextSteps(s, c, now).map((n) => `- ${n.label}: ${n.why}`),
  ];
  download(`${c.ref}-case-summary.txt`, lines.join("\n"), "text/plain");
  s.log("claim.summary_export", "claim", `${c.ref} case summary exported`, c.id);
}

function Messages({ claim: c, comms }: { claim: Claim; comms: Communication[] }) {
  const s = useStore();
  const me = useMe()!;
  const cust = customerOf(s, c.customerId);
  const [template, setTemplate] = useState("status_update");
  const [message, setMessage] = useState("");
  const [channel, setChannel] = useState<Communication["channel"]>(cust.contactPref === "SMS" ? "SMS" : "Email");
  const allowed = Object.entries(TEMPLATES).filter(([k]) => ["status_update", "evidence_reminder", "acknowledge"].includes(k));
  const t = TEMPLATES[template];
  const handler = s.users.find((u) => u.id === c.handlerId);
  const preview = renderTemplate(t.body, { first: cust.name.split(" ")[0], ref: c.ref, handler: handler?.name ?? "Your claims handler", contactDays: s.settings.firstContactDays, message: message || "…", item: "the item", due: "the due date" });
  const sorted = [...comms].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
      <Card>
        <CardHeader title="Messages" icon={<MessageSquare className="h-4 w-4" />} subtitle={`With ${cust.name} · prefers ${cust.contactPref.toLowerCase()}`} />
        {sorted.length === 0 ? (
          <p className="px-5 py-8 text-center text-[0.84rem] text-ink-3">No messages yet.</p>
        ) : (
          <ul className="divide-y divide-line-2">
            {sorted.map((m) => (
              <li key={m.id} className={cx("px-5 py-3", m.direction === "In" && "bg-sky-soft/30")}>
                <div className="flex flex-wrap items-center gap-2 text-[0.74rem] text-ink-3">
                  <Badge tone={m.direction === "In" ? "sky" : "neutral"}>{m.direction === "In" ? "From customer" : m.channel}</Badge>
                  <span className="font-semibold text-ink">{m.subject}</span>
                  <span className="ml-auto">
                    {m.direction === "Out" ? userName(s, m.by) : cust.name} · {fmtDateTime(m.at)}
                  </span>
                </div>
                <p className="mt-1 text-[0.84rem] whitespace-pre-line text-ink-2">{m.body}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {can(me, "comms.send") && isOpen(c) && (
        <Card className="self-start">
          <CardHeader title="Send an update" icon={<Send className="h-4 w-4" />} subtitle="Approved templates only — decision letters go through the decision workflow" />
          <div className="grid gap-3 px-5 py-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Template">
                {(id) => (
                  <Select id={id} value={template} onChange={(e) => setTemplate(e.target.value)}>
                    {allowed.map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Channel">
                {(id) => (
                  <Select id={id} value={channel} onChange={(e) => setChannel(e.target.value as Communication["channel"])}>
                    <option>Email</option>
                    <option>SMS</option>
                    <option>Portal</option>
                    <option>Letter</option>
                  </Select>
                )}
              </Field>
            </div>
            {template === "status_update" && (
              <Field label="Your update" required>
                {(id) => <Textarea id={id} rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. We've received the repair invoice and are checking it now." />}
              </Field>
            )}
            <div className="rounded-xl border border-line-2 bg-paper p-3 text-[0.8rem] text-ink-2">
              <p className="mb-1 text-[0.7rem] font-bold tracking-wide text-ink-3 uppercase">Preview</p>
              {preview}
            </div>
            <div className="flex justify-end">
              <Button
                icon={<Send className="h-4 w-4" />}
                onClick={() => {
                  if (done(attempt(() => useStore.getState().sendComm({ claimId: c.id, customerId: cust.id, template, message, channel })), "Message sent")) setMessage("");
                }}
              >
                Send
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

function AssignModal({ claim: c, open, onClose }: { claim: Claim; open: boolean; onClose: () => void }) {
  const s = useStore();
  const now = useNow(60_000);
  const handlers = s.users.filter((u) => u.role === "handler");
  const [userId, setUserId] = useState(c.handlerId ?? "");
  const [reason, setReason] = useState("");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Assign ${c.ref}`}
      description={`${c.product} claims route to handlers on that line. Open-claim counts help balance the load.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (done(attempt(() => useStore.getState().assign(c.id, userId, reason || "Reassigned by the claims manager")), "Claim assigned")) onClose();
            }}
          >
            Assign
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="grid gap-2">
          {handlers.map((u) => {
            const open = s.claims.filter((x) => x.handlerId === u.id && isOpen(x)).length;
            return (
              <label key={u.id} className={cx("flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 transition", userId === u.id ? "border-brand bg-brand-tint" : "border-line hover:border-brand/40")}>
                <input type="radio" name="handler" className="accent-[var(--color-brand)]" checked={userId === u.id} onChange={() => setUserId(u.id)} />
                <Avatar name={u.name} hue={u.hue} size={28} />
                <span className="flex-1">
                  <span className="block text-[0.86rem] font-semibold text-ink">{u.name}</span>
                  <span className="block text-[0.72rem] text-ink-3">
                    {u.lines.join(" · ")} · {open} open
                  </span>
                </span>
                {!u.lines.includes(c.product) && <Badge tone="amber">Not on {c.product}</Badge>}
              </label>
            );
          })}
        </div>
        <Field label="Reason">
          {(id) => <Textarea id={id} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Balancing workload" />}
        </Field>
        <p className="text-[0.7rem] text-ink-3">Updated {fmtDateTime(now.toISOString())}</p>
      </div>
    </Modal>
  );
}

function WithdrawModal({ claim: c, mode, onClose }: { claim: Claim; mode: "withdraw" | "reopen" | null; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const reopen = mode === "reopen";
  return (
    <Modal
      open={Boolean(mode)}
      onClose={onClose}
      title={reopen ? `Reopen ${c.ref}` : `Withdraw ${c.ref}`}
      description={reopen ? "The claim goes back to assessment with its history intact." : "Use this when the customer no longer wants to claim. The reason is recorded and the customer is told."}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={reopen ? "primary" : "danger"}
            onClick={() => {
              const r = reopen ? attempt(() => useStore.getState().reopenClaim(c.id, reason)) : attempt(() => useStore.getState().withdrawClaim(c.id, reason));
              if (done(r, reopen ? "Claim reopened" : "Claim withdrawn")) {
                setReason("");
                onClose();
              }
            }}
          >
            {reopen ? "Reopen" : "Withdraw claim"}
          </Button>
        </>
      }
    >
      <Field label="Reason" required>
        {(id) => <Textarea id={id} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={reopen ? "e.g. Customer found further damage during the repair" : "e.g. Customer decided to pay for the repair themselves"} />}
      </Field>
    </Modal>
  );
}
