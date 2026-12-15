"use client";

import { useState } from "react";
import { BellRing, CalendarClock, Car, CheckCircle2, CircleAlert, CircleDashed, ClipboardCheck, Home, Info, MapPin, Plane, PoundSterling, Send, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { coverageChecklist, evidenceOverdue, milestones, nextSteps, policyOf, riskLine, type CheckResult } from "@/lib/rules";
import { fmtDate, fmtDateTime, gbp, relTime } from "@/lib/util";
import type { Claim } from "@/lib/types";
import { Button, Card, CardHeader, cx, done, Field, Input, Modal, Select, StatusBadge, Textarea, useNow } from "@/components/ui";
import { Assistant } from "@/components/assistant";
import { dueText } from "@/components/claims";

const RESULT: Record<CheckResult, { icon: React.ReactNode; tone: string }> = {
  Matches: { icon: <CheckCircle2 className="h-4 w-4" />, tone: "text-mint" },
  Check: { icon: <CircleAlert className="h-4 w-4" />, tone: "text-amber" },
  Missing: { icon: <CircleDashed className="h-4 w-4" />, tone: "text-ink-3" },
};

export function Overview({ claim: c, goTab }: { claim: Claim; goTab: (t: string) => void }) {
  const s = useStore();
  const me = useMe()!;
  const now = useNow(30_000);
  const pol = policyOf(s, c.policyId);
  const checks = coverageChecklist(s, c);
  const steps = nextSteps(s, c, now);
  const ms = milestones(s, c, now);
  const reqs = s.evidence.filter((e) => e.claimId === c.id).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  const work = can(me, "claims.work");
  const [ask, setAsk] = useState<{ key: string; label: string } | null>(null);
  const [waive, setWaive] = useState<{ key: string; label: string } | null>(null);
  const [msg, setMsg] = useState("");
  const [reserveOpen, setReserveOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [note, setNote] = useState("");
  const ProductIcon = c.product === "Motor" ? Car : c.product === "Home" ? Home : Plane;

  const stepAction = (id: string) => {
    if (id === "acknowledge") return () => done(attempt(() => useStore.getState().acknowledge(c.id)), "Acknowledged — the customer has been told");
    if (id === "extract_documents" || id === "review_extraction") return () => goTab("documents");
    if (id === "review_flags") return () => goTab("flags");
    if (id === "record_decision" || id === "draft_payment") return () => goTab("decision");
    if (id === "request_evidence") {
      const item = c.checklist.find((i) => i.required && i.status === "Outstanding" && !reqs.some((e) => e.item === i.key && e.status === "Open"));
      return item ? () => setAsk({ key: item.key, label: item.label }) : undefined;
    }
    if (id === "chase_evidence") {
      const ev = reqs.find((e) => evidenceOverdue(e, now));
      return ev ? () => done(attempt(() => useStore.getState().chaseEvidence(ev.id)), "Reminder sent") : undefined;
    }
    if (id === "close") return () => done(attempt(() => useStore.getState().closeClaim(c.id)), `${c.ref} closed`);
    return undefined;
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
      <div className="grid content-start gap-5">
        <Card>
          <CardHeader title="What happened" icon={<ProductIcon className="h-4 w-4" />} subtitle={`${pol.ref} · ${riskLine(pol)}`} />
          <div className="px-5 py-4">
            <p className="text-[0.9rem] leading-relaxed text-ink">{c.description}</p>
            <dl className="mt-4 grid gap-x-6 gap-y-2.5 text-[0.82rem] sm:grid-cols-2">
              <Row icon={<CalendarClock className="h-3.5 w-3.5" />} k="Incident" v={`${fmtDate(c.incidentDate)}${c.incidentTime ? ` at ${c.incidentTime}` : ""}`} />
              <Row icon={<MapPin className="h-3.5 w-3.5" />} k="Where" v={c.location || "—"} />
              {c.vehicleReg && <Row k="Vehicle" v={c.vehicleReg} mono />}
              {c.driver && <Row k="Driver" v={c.driver} />}
              {c.thirdParty && <Row k="Other party" v={`${c.thirdParty.name || "Unknown"}${c.thirdParty.reg ? ` · ${c.thirdParty.reg}` : ""}${c.thirdParty.insurer ? ` · ${c.thirdParty.insurer}` : ""}`} />}
              <Row k="Injuries" v={c.injuries ? "Yes — reported at first notice" : "None reported"} />
              {c.policeRef && <Row k="Police ref" v={c.policeRef} mono />}
              <Row k="Customer's estimate" v={c.estimate !== null ? gbp(c.estimate) : "Not given"} />
              <Row k="Reported" v={`${fmtDateTime(c.reportedAt)} · ${c.channel}`} />
              <Row k="Complexity" v={c.complexity} />
            </dl>
          </div>
        </Card>

        <Card>
          <CardHeader title="Coverage checklist" icon={<ShieldCheck className="h-4 w-4" />} subtitle="The claim compared with the policy schedule. It shows what to check — the coverage decision is yours." />
          <ul className="divide-y divide-line-2">
            {checks.map((x) => (
              <li key={x.key} className="flex gap-3 px-5 py-2.5">
                <span className={cx("mt-0.5", RESULT[x.result].tone)}>{RESULT[x.result].icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.85rem] font-medium text-ink">{x.label}</span>
                  <span className="block text-[0.76rem] text-ink-3">{x.detail}</span>
                </span>
                <StatusBadge status={x.result} />
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Evidence" icon={<ClipboardCheck className="h-4 w-4" />} subtitle={`${c.checklist.filter((i) => i.status !== "Outstanding").length} of ${c.checklist.length} items in · requests pause the decision clock`} />
          <ul className="divide-y divide-line-2">
            {c.checklist.map((i) => {
              const req = reqs.find((e) => e.item === i.key && e.status === "Open");
              return (
                <li key={i.key} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.85rem] font-medium text-ink">
                      {i.label} {!i.required && <span className="font-normal text-ink-3">(optional)</span>}
                    </span>
                    <span className="block text-[0.74rem] text-ink-3">
                      {i.status === "Received" ? `${i.docIds.length} document${i.docIds.length === 1 ? "" : "s"}` : i.status === "Waived" ? `Waived${i.note ? ` — ${i.note}` : ""}` : req ? `Requested ${relTime(req.requestedAt)} · ${dueText(req.dueAt, now)}${req.reminders.length ? ` · ${req.reminders.length} reminder${req.reminders.length === 1 ? "" : "s"}` : ""}` : "Not requested yet"}
                    </span>
                  </span>
                  {req ? <StatusBadge status={evidenceOverdue(req, now) ? "Overdue" : "Requested"} /> : <StatusBadge status={i.status} />}
                  {work && i.status === "Outstanding" && (
                    <span className="flex gap-1.5">
                      {req ? (
                        <Button size="sm" variant="secondary" icon={<BellRing className="h-3.5 w-3.5" />} onClick={() => done(attempt(() => useStore.getState().chaseEvidence(req.id)), "Reminder sent to the customer")}>
                          Chase
                        </Button>
                      ) : (
                        <Button size="sm" variant="secondary" icon={<Send className="h-3.5 w-3.5" />} onClick={() => setAsk({ key: i.key, label: i.label })}>
                          Request
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setWaive({ key: i.key, label: i.label })}>
                        Waive
                      </Button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>

        <Assistant
          agent="summary"
          opts={{ claimId: c.id }}
          title="Case Summary Assistant"
          subtitle="Summarises the file and points to the next step. Facts only — no coverage or settlement advice."
          starters={["Summarise this claim", "What's still outstanding?", "What should I do next?"]}
          compactIntro
          className="min-h-[22rem]"
        />
      </div>

      <div className="grid content-start gap-5">
        <Card>
          <CardHeader title="Next steps" icon={<Sparkles className="h-4 w-4" />} subtitle="Worked out from the rules and the file" />
          {steps.length === 0 ? (
            <p className="px-5 py-6 text-center text-[0.84rem] text-ink-3">{c.status === "Closed" || c.status === "Withdrawn" ? `Claim ${c.status.toLowerCase()}${c.outcome ? ` · ${c.outcome}` : ""}` : "Nothing outstanding."}</p>
          ) : (
            <ul className="divide-y divide-line-2">
              {steps.map((st, i) => {
                const act = work || st.id === "assign" ? stepAction(st.id) : undefined;
                return (
                  <li key={st.id} className="flex items-center gap-3 px-5 py-2.5">
                    <span className={cx("grid h-6 w-6 shrink-0 place-items-center rounded-full text-[0.72rem] font-bold", i === 0 ? "bg-brand text-white" : "bg-paper text-ink-3")}>{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[0.85rem] font-semibold text-ink">{st.label}</span>
                      <span className="block text-[0.74rem] text-ink-3">{st.why}</span>
                    </span>
                    {act && (
                      <Button size="sm" variant={i === 0 ? "primary" : "secondary"} onClick={act}>
                        Go
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Service levels" icon={<CalendarClock className="h-4 w-4" />} subtitle={c.pausedSince ? `Decision clock paused since ${fmtDate(c.pausedSince)} — waiting on the customer` : c.pausedDays ? `${Math.round(c.pausedDays)} days paused for evidence so far` : "Clocks run from when the claim was reported"} />
          <ul className="divide-y divide-line-2">
            {ms.map((m) => (
              <li key={m.key + m.label} className="flex items-center gap-3 px-5 py-2.5 text-[0.84rem]">
                <span className="flex-1 font-medium text-ink">{m.label}</span>
                <span className="text-[0.74rem] text-ink-3">{m.done ? `done ${fmtDateTime(m.done)}` : dueText(m.due, now)}</span>
                <StatusBadge status={m.state} />
              </li>
            ))}
          </ul>
          {work && isActionable(c) && (!c.acknowledgedAt || !c.firstContactAt) && (
            <div className="flex flex-wrap gap-2 border-t border-line-2 px-5 py-3">
              {!c.acknowledgedAt && (
                <Button size="sm" onClick={() => done(attempt(() => useStore.getState().acknowledge(c.id)), "Acknowledged — the customer has been told")}>
                  Acknowledge
                </Button>
              )}
              {!c.firstContactAt && (
                <Button size="sm" variant="secondary" icon={<UserCheck className="h-3.5 w-3.5" />} onClick={() => setContactOpen(true)}>
                  Log first contact
                </Button>
              )}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Reserve"
            icon={<PoundSterling className="h-4 w-4" />}
            subtitle="Expected cost held against the claim"
            action={
              can(me, "reserves.set") && isActionable(c) ? (
                <Button size="sm" variant="secondary" onClick={() => setReserveOpen(true)}>
                  Adjust
                </Button>
              ) : undefined
            }
          />
          <div className="px-5 py-4">
            <p className="text-[1.5rem] font-semibold text-ink tabular-nums">{gbp(c.reserve)}</p>
            <ul className="mt-2 space-y-1 text-[0.74rem] text-ink-3">
              {[...c.reserveHistory].reverse().slice(0, 4).map((r, i) => (
                <li key={i}>
                  {fmtDate(r.at)} · {gbp(r.amount, 0)} · {r.reason}
                  {r.by ? ` · ${s.users.find((u) => u.id === r.by)?.name ?? ""}` : ""}
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card>
          <CardHeader title="Add a file note" icon={<Info className="h-4 w-4" />} subtitle="Internal — the customer doesn't see notes" />
          <div className="px-5 py-4">
            <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened, what you checked, what you agreed…" aria-label="File note" />
            <div className="mt-2 flex justify-end">
              <Button
                size="sm"
                disabled={!note.trim()}
                onClick={() => {
                  if (done(attempt(() => useStore.getState().addNote(c.id, note)), "Note added")) setNote("");
                }}
              >
                Add note
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <Modal
        open={Boolean(ask)}
        onClose={() => setAsk(null)}
        title={`Request: ${ask?.label ?? ""}`}
        description={`The customer is asked by ${pol.product === "Travel" ? "email" : "their preferred channel"} and can upload it in their account. Due in ${s.settings.evidenceDays} days; reminders go automatically.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsk(null)}>
              Cancel
            </Button>
            <Button
              icon={<Send className="h-4 w-4" />}
              onClick={() => {
                if (done(attempt(() => useStore.getState().requestEvidence(c.id, ask!.key, msg)), "Request sent — the decision clock is paused")) {
                  setAsk(null);
                  setMsg("");
                }
              }}
            >
              Send request
            </Button>
          </>
        }
      >
        <Field label="Message to the customer" hint="Optional — say what would help">
          {(id) => <Textarea id={id} rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="e.g. Two or three photos showing the damage to the rear of the car are fine." />}
        </Field>
      </Modal>

      <WaiveModal claim={c} item={waive} onClose={() => setWaive(null)} />
      <ReserveModal claim={c} open={reserveOpen} onClose={() => setReserveOpen(false)} />
      <ContactModal claim={c} open={contactOpen} onClose={() => setContactOpen(false)} />
    </div>
  );
}

const isActionable = (c: Claim) => c.status !== "Closed" && c.status !== "Withdrawn";

function Row({ k, v, icon, mono }: { k: string; v: string; icon?: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex gap-2">
      <dt className="flex w-32 shrink-0 items-center gap-1 text-ink-3">
        {icon}
        {k}
      </dt>
      <dd className={cx("min-w-0 text-ink", mono && "font-mono text-[0.8rem]")}>{v}</dd>
    </div>
  );
}

function WaiveModal({ claim, item, onClose }: { claim: Claim; item: { key: string; label: string } | null; onClose: () => void }) {
  const [note, setNote] = useState("");
  return (
    <Modal
      open={Boolean(item)}
      onClose={onClose}
      title={`Waive: ${item?.label ?? ""}`}
      description="Record why this evidence isn't needed. The reason goes on the file."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (done(attempt(() => useStore.getState().waiveEvidence(claim.id, item!.key, note)), "Evidence waived")) {
                setNote("");
                onClose();
              }
            }}
          >
            Waive
          </Button>
        </>
      }
    >
      <Field label="Reason" required>
        {(id) => <Textarea id={id} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Repairer's photos on the invoice show the damage" />}
      </Field>
    </Modal>
  );
}

function ReserveModal({ claim, open, onClose }: { claim: Claim; open: boolean; onClose: () => void }) {
  const [amount, setAmount] = useState(String(claim.reserve));
  const [reason, setReason] = useState("");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Adjust the reserve"
      description="Reserves are the expected total cost. Every change is recorded with a reason."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (done(attempt(() => useStore.getState().setReserve(claim.id, Number(amount), reason)), "Reserve updated")) {
                setReason("");
                onClose();
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="New reserve (£)" required>
          {(id) => <Input id={id} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} />}
        </Field>
        <Field label="Reason" required>
          {(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Repair invoice received" />}
        </Field>
      </div>
    </Modal>
  );
}

function ContactModal({ claim, open, onClose }: { claim: Claim; open: boolean; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [how, setHow] = useState("Phone call");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Log first contact"
      description="Record the first conversation with the customer. The claim moves to assessment."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (done(attempt(() => useStore.getState().logFirstContact(claim.id, `${how}: ${note}`)), "First contact logged")) {
                setNote("");
                onClose();
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="How">
          {(id) => (
            <Select id={id} value={how} onChange={(e) => setHow(e.target.value)}>
              <option>Phone call</option>
              <option>Email</option>
              <option>Video call</option>
              <option>Site visit</option>
            </Select>
          )}
        </Field>
        <Field label="What was discussed" required>
          {(id) => <Textarea id={id} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Confirmed the details, explained next steps and the evidence needed" />}
        </Field>
      </div>
    </Modal>
  );
}
