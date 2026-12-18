"use client";

// Application service layer: a persisted, per-browser workspace. Every
// mutating action authorises the signed-in user (independently of what the
// screen shows), applies the deterministic rules and writes an audit event.
// Emails and texts are simulated and logged in the outbox, never sent.

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { AiRun, Approval, Claim, ClaimEvent, ClaimState, ClaimStatus, ClaimType, Communication, ContactPref, Customer, Decision, DocumentRec, EventKind, EvidenceRequest, ExtractedField, Outcome, PaymentDraft, Policy, ReviewFlag, Settings, ThirdParty, User } from "./types";
import { createSeed, STATE_VERSION } from "./seed";
import { can, PermissionError, type Permission } from "./rbac";
import { CLAIM_TYPES, TEMPLATES } from "./catalog";
import type { DocContent } from "./docs";
import { approvalBlock, canMove, complexityFor, coverageOf, decisionBlockers, detectFlags, inForce, isOpen, routeHandler, settlement } from "./rules";
import { addDays, clockNow, fmtDate, gbp, isoDate, normSortCode, nowIso, round2, setClock, uuid } from "./util";

export interface Session {
  userId: string | null;
  tourOpen: boolean;
}

type NewRec = "id" | "workspaceId" | "createdAt" | "updatedAt" | "deletedAt";

export interface ClaimInput {
  policyId: string;
  type: ClaimType;
  incidentDate: string;
  incidentTime: string | null;
  location: string;
  description: string;
  estimate: number | null;
  thirdParty: ThirdParty | null;
  injuries: boolean;
  policeRef: string | null;
  driver?: string | null;
  vehicleReg?: string | null;
  channel: Claim["channel"];
  fnolStartedAt: string;
  intakeRunId?: string | null;
}

export type UploadInput = DocContent & { dataUrl?: string | null; readable?: boolean };

interface Actions {
  signIn(userId: string | null): void;
  setTour(open: boolean): void;
  reset(): void;
  log(action: string, entity: string, detail: string, entityId?: string | null): void;
  /** Access history: who opened which customer or claim record. */
  viewRecord(entity: "claim" | "customer" | "policy", id: string, label: string): void;
  updateSettings(patch: Partial<Settings>): void;
  tick(): number;

  // Claims
  submitClaim(input: ClaimInput): { claimId: string; ref: string };
  assign(claimId: string, userId: string, reason: string): void;
  acknowledge(claimId: string): void;
  logFirstContact(claimId: string, note: string): void;
  addNote(claimId: string, text: string): void;
  setStatus(claimId: string, to: ClaimStatus, reason: string): void;
  setReserve(claimId: string, amount: number, reason: string): void;
  withdrawClaim(claimId: string, reason: string): void;
  closeClaim(claimId: string): void;
  reopenClaim(claimId: string, reason: string): void;

  // Documents and evidence
  uploadDocuments(claimId: string, docs: UploadInput[], source?: DocumentRec["source"]): string[];
  saveExtraction(docId: string, fields: ExtractedField[], runId: string | null, engine: "ai" | "rules"): void;
  reviewField(docId: string, key: string, status: "Accepted" | "Corrected" | "Not found", value?: string): void;
  completeReview(docId: string): void;
  requestEvidence(claimId: string, itemKey: string, message: string): string;
  waiveEvidence(claimId: string, itemKey: string, note: string): void;
  chaseEvidence(requestId: string): void;

  // Review flags
  reviewFlag(flagId: string, action: "explain" | "refer", note: string): void;
  closeReferral(claimId: string, note: string): void;

  // Decisions and payments
  recordDecision(claimId: string, input: { outcome: Outcome; reason: string; basis: string; assessed: number; aiSuggested?: Outcome | null }): string;
  reviewDecision(decisionId: string, approve: boolean, note: string): void;
  draftPayment(claimId: string, input: { payee: string; payeeType: PaymentDraft["payeeType"]; sortCode: string; account: string }): string;
  approvePayment(paymentId: string, note?: string): void;
  rejectPayment(paymentId: string, note: string): void;
  releasePayment(paymentId: string): void;
  reconcilePayment(paymentId: string, result: "Matched" | "Exception", note?: string): void;

  // Communications
  sendComm(input: { claimId: string | null; customerId: string; template: string; message?: string; channel?: Communication["channel"] }): string;
  customerMessage(claimId: string, text: string): void;

  // Customers and policies
  updateCustomer(customerId: string, patch: Partial<Pick<Customer, "phone" | "email" | "contactPref" | "vulnerability" | "marketingOptIn">> & { address?: Customer["address"] }): void;
  addNamedDriver(policyId: string, name: string): void;
  removeNamedDriver(policyId: string, name: string): void;
  addPolicyNote(policyId: string, note: string): void;

  // AI
  recordAiRun(run: Omit<AiRun, NewRec | "approval" | "feedback" | "outcome"> & { approval?: AiRun["approval"]; outcome?: AiRun["outcome"] }): string;
  setRunFeedback(runId: string, feedback: "up" | "down"): void;
  setRunOutcome(runId: string, outcome: NonNullable<AiRun["outcome"]>): void;
  resolveRun(runId: string, approval: "approved" | "dismissed"): void;
}

export type Store = ClaimState & Session & Actions;

const baseRec = (ws: string) => ({ id: uuid(), workspaceId: ws, createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null });
const fresh = (): ClaimState & Session => {
  const s = createSeed(new Date());
  setClock(s.clock.anchor, s.clock.startedAt);
  return { ...s, userId: null, tourOpen: false };
};
type Coll = "claims" | "documents" | "evidence" | "flags" | "decisions" | "payments" | "approvals" | "customers" | "policies";
const DAY = 86_400_000;

/** Fills a message template's {placeholders}. Unknown placeholders are left out. */
export function renderTemplate(text: string, vars: Record<string, string | number | null | undefined>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] === undefined || vars[k] === null ? "" : String(vars[k]))).replace(/\s{2,}/g, " ").trim();
}

export const useStore = create<Store>()(
  persist(
    (set, get) => {
      const me = (): User | null => {
        const s = get();
        return s.users.find((u) => u.id === s.userId) ?? null;
      };
      const audit = (action: string, entity: string, entityId: string | null, detail: string) => {
        const s = get();
        set({ audit: [{ ...baseRec(s.workspaceId), actorId: s.userId, action, entity, entityId, detail }, ...s.audit].slice(0, 1000) });
      };
      /** Blocked attempts are written to the audit log before the error is raised. */
      const deny = (perm: Permission) => {
        audit("access.denied", "permission", null, `${me()?.name ?? "Anonymous"} was blocked from ${perm}`);
        return new PermissionError(perm);
      };
      const authorize = (...perms: Permission[]) => {
        const u = me();
        if (!perms.some((p) => can(u, p))) throw deny(perms[0]);
        return u!;
      };
      /** A business rule stopped the action: log it, then explain why. */
      const block = (entity: string, entityId: string | null, reason: string): never => {
        audit("rule.blocked", entity, entityId, reason);
        throw new Error(reason);
      };
      function find(key: "claims", id: string): Claim;
      function find(key: "documents", id: string): DocumentRec;
      function find(key: "evidence", id: string): EvidenceRequest;
      function find(key: "flags", id: string): ReviewFlag;
      function find(key: "decisions", id: string): Decision;
      function find(key: "payments", id: string): PaymentDraft;
      function find(key: "approvals", id: string): Approval;
      function find(key: "customers", id: string): Customer;
      function find(key: "policies", id: string): Policy;
      function find(key: Coll, id: string): unknown {
        const x = (get()[key] as { id: string }[]).find((y) => y.id === id);
        if (!x) throw new Error("Record not found");
        return x;
      }
      const patch = <K extends Coll>(key: K, id: string, p: Partial<ClaimState[K][number]>) => set((s) => ({ [key]: (s[key] as { id: string }[]).map((x) => (x.id === id ? { ...x, ...p, updatedAt: nowIso() } : x)) }) as Partial<Store>);
      const nextRef = (prefix: string, list: { ref: string }[], start: number) => `${prefix}-${list.reduce((a, x) => Math.max(a, Number(x.ref.replace(/\D/g, "")) || 0), start) + 1}`;
      const event = (claimId: string, kind: EventKind, text: string, customerVisible = false, system = false) => {
        const s = get();
        const e: ClaimEvent = { ...baseRec(s.workspaceId), claimId, at: nowIso(), by: system ? null : s.userId, kind, text, customerVisible };
        set({ events: [...s.events, e] });
      };
      const userName = (id: string | null) => get().users.find((u) => u.id === id)?.name ?? "Our claims team";
      /** The customer may act on their own claims only. */
      const ownClaim = (u: User, c: Claim) => {
        if (u.role === "customer" && u.customerId !== c.customerId) throw deny("portal.customer");
      };
      const varsFor = (c: Claim | null, cust: Customer) => {
        const s = get();
        return { first: cust.name.split(" ")[0], ref: c?.ref ?? "", handler: c?.handlerId ? userName(c.handlerId) : "Our claims team", contactDays: s.settings.firstContactDays, paymentDays: s.settings.paymentDays, phone: s.settings.contactPhone };
      };
      const outbox = (c: Claim | null, cust: Customer, template: string, extra: Record<string, string | number | null> = {}, system = false, channel?: Communication["channel"]) => {
        const s = get();
        const t = TEMPLATES[template];
        const vars = { ...varsFor(c, cust), ...extra };
        const ch: Communication["channel"] = channel ?? (cust.contactPref === "SMS" ? "SMS" : cust.contactPref === "Post" ? "Letter" : "Email");
        const m: Communication = { ...baseRec(s.workspaceId), ref: nextRef("MSG", s.comms, 88000), claimId: c?.id ?? null, customerId: cust.id, channel: ch, direction: "Out", template, subject: renderTemplate(t.subject, vars), body: renderTemplate(t.body, vars), by: system ? null : s.userId, at: nowIso(), status: ch === "Letter" ? "Sent" : "Delivered" };
        set({ comms: [m, ...s.comms] });
        if (c) event(c.id, "communication", `${t.label} sent by ${ch === "SMS" ? "text" : ch.toLowerCase()}`, true, system);
        return m;
      };
      /** Raise any configured review flags that aren't already on the claim. */
      const raiseFlags = (claimId: string) => {
        const s = get();
        const existing = new Set(s.flags.filter((f) => f.claimId === claimId).map((f) => f.key));
        const found = detectFlags(s, claimId).filter((f) => !existing.has(f.key));
        if (!found.length) return 0;
        let flags = s.flags;
        for (const f of found) {
          const flag: ReviewFlag = { ...baseRec(s.workspaceId), ref: nextRef("FLG", flags, 2200), claimId, ...f, status: "Open", reviewedBy: null, reviewedAt: null, reviewNote: null };
          flags = [...flags, flag];
          event(claimId, "flag", `Review flag raised: ${f.label} (${flag.ref})`, false, true);
          audit("flag.raised", "flag", flag.id, `${flag.ref} ${f.label}`);
        }
        set({ flags });
        return found.length;
      };
      /** Close the evidence pause once nothing is outstanding with the customer. */
      const unpause = (claimId: string) => {
        const s = get();
        const c = find("claims", claimId);
        if (s.evidence.some((e) => e.claimId === claimId && e.status === "Open")) return;
        const extra = c.pausedSince ? Math.max(0, (clockNow().getTime() - new Date(c.pausedSince).getTime()) / DAY) : 0;
        patch("claims", claimId, { pausedDays: round2(c.pausedDays + extra), pausedSince: null, status: c.status === "Awaiting evidence" ? "Assessing" : c.status });
        if (c.status === "Awaiting evidence") event(claimId, "status", "All requested evidence is in — back to assessment", true, true);
      };
      const move = (c: Claim, to: ClaimStatus) => {
        if (c.status !== to && !canMove(c.status, to)) block("claim", c.id, `${c.ref} can't move from ${c.status} to ${to}`);
        patch("claims", c.id, { status: to });
      };

      return {
        ...fresh(),

        signIn(userId) {
          set({ userId });
          if (userId) audit("auth.login", "user", userId, `${get().users.find((u) => u.id === userId)?.name} signed in`);
        },
        setTour(open) {
          set({ tourOpen: open });
        },
        reset() {
          const userId = get().userId;
          set({ ...fresh(), userId });
          audit("workspace.reset", "workspace", null, "Starting data restored");
        },
        log(action, entity, detail, entityId = null) {
          audit(action, entity, entityId, detail);
        },
        viewRecord(entity, id, label) {
          const s = get();
          if (!s.userId) return;
          const recent = s.audit.find((a) => a.action === "record.view" && a.entityId === id && a.actorId === s.userId);
          if (recent && clockNow().getTime() - new Date(recent.createdAt).getTime() < 10 * 60_000) return;
          audit("record.view", entity, id, `${me()?.name} opened ${label}`);
        },
        updateSettings(p) {
          authorize("settings.manage");
          if (p.confidenceThreshold !== undefined && (p.confidenceThreshold < 0.5 || p.confidenceThreshold > 0.99)) block("settings", null, "The confidence threshold must be between 50% and 99%");
          set((s) => ({ settings: { ...s.settings, ...p } }));
          audit("settings.update", "settings", null, Object.keys(p).join(", "));
        },

        /** Background job: evidence reminders go out every few days until the item arrives. */
        tick() {
          const s = get();
          const now = clockNow().getTime();
          let n = 0;
          for (const e of s.evidence) {
            if (e.status !== "Open") continue;
            const last = e.reminders.length ? e.reminders[e.reminders.length - 1] : e.requestedAt;
            if (now - new Date(last).getTime() < s.settings.reminderDays * DAY) continue;
            const c = s.claims.find((x) => x.id === e.claimId);
            const cust = c && s.customers.find((x) => x.id === c.customerId);
            if (!c || !cust || !isOpen(c)) continue;
            outbox(c, cust, "evidence_reminder", { item: e.label.toLowerCase(), due: fmtDate(e.dueAt) }, true);
            patch("evidence", e.id, { reminders: [...e.reminders, nowIso()] });
            n++;
          }
          return n;
        },

        /* ── Claims ── */
        submitClaim(input) {
          const u = authorize("claims.create", "portal.customer");
          const s = get();
          const pol = s.policies.find((p) => p.id === input.policyId);
          if (!pol) return block("claim", null, "Choose the policy this claim is about");
          if (u.role === "customer" && u.customerId !== pol.customerId) throw deny("portal.customer");
          const cust = find("customers", pol.customerId);
          const def = CLAIM_TYPES[input.type];
          if (def.product !== pol.product) block("claim", null, `${def.label} isn't something a ${pol.product.toLowerCase()} policy covers — choose the right policy`);
          if (pol.status === "Cancelled") block("claim", null, `${pol.ref} was cancelled on ${fmtDate(pol.cancelledOn)} — speak to us on ${s.settings.contactPhone}`);
          const today = isoDate(clockNow());
          if (!/^\d{4}-\d{2}-\d{2}$/.test(input.incidentDate)) block("claim", null, "Give the date it happened");
          if (input.incidentDate > today) block("claim", null, "The incident date can't be in the future");
          if (input.description.trim().length < 10) block("claim", null, "Describe what happened in a sentence or two");
          if (input.estimate !== null && !(input.estimate >= 0)) block("claim", null, "The estimate must be a positive amount");
          const dup = s.claims.find((c) => c.policyId === pol.id && c.type === input.type && c.incidentDate === input.incidentDate && c.status !== "Withdrawn" && !c.deletedAt);
          if (dup) block("claim", dup.id, `This looks like ${dup.ref}, already reported for the same policy and date — add to that claim instead`);
          const handler = routeHandler(s, pol.product);
          const complexity = complexityFor(input.type, input.estimate, input.injuries, s.settings);
          const c: Claim = {
            ...baseRec(s.workspaceId),
            ref: nextRef("CLM", s.claims, 58000),
            customerId: cust.id,
            policyId: pol.id,
            product: pol.product,
            type: input.type,
            section: def.section,
            status: "New",
            complexity,
            channel: input.channel,
            incidentDate: input.incidentDate,
            incidentTime: input.incidentTime,
            location: input.location.trim(),
            description: input.description.trim(),
            estimate: input.estimate,
            thirdParty: input.thirdParty,
            injuries: input.injuries,
            policeRef: input.policeRef?.trim() || null,
            driver: pol.vehicle ? (input.driver ?? pol.vehicle.drivers[0]) : null,
            vehicleReg: pol.vehicle ? (input.vehicleReg ?? pol.vehicle.reg) : null,
            fnolStartedAt: input.fnolStartedAt,
            reportedAt: nowIso(),
            acknowledgedAt: null,
            firstContactAt: null,
            handlerId: handler?.id ?? null,
            checklist: def.evidence.map((e) => ({ key: e.key, label: e.label, required: e.required, status: "Outstanding", docIds: [], note: null })),
            reserve: 0,
            reserveHistory: [],
            decisionId: null,
            closedAt: null,
            outcome: null,
            intakeRunId: input.intakeRunId ?? null,
            pausedDays: 0,
            pausedSince: null,
          };
          set({ claims: [c, ...s.claims] });
          event(c.id, "status", `Claim reported ${c.channel === "Portal" ? "online" : `by ${c.channel.toLowerCase()}`}${u.role === "customer" ? "" : ` (taken by ${u.name})`}`, true);
          if (!inForce(pol, c.incidentDate)) event(c.id, "note", `Incident date ${fmtDate(c.incidentDate)} is outside the current policy term — check cover before going further`, false, true);
          if (c.injuries) event(c.id, "note", "Injuries reported — handled as a complex claim; a specialist will call", false, true);
          if (handler) {
            const a = { ...baseRec(s.workspaceId), claimId: c.id, userId: handler.id, assignedBy: null, at: nowIso(), endedAt: null, reason: `Routed to ${pol.product.toLowerCase()} claims (lowest open caseload)` };
            set({ assignments: [...get().assignments, a] });
            event(c.id, "assignment", `Assigned to ${handler.name}`, false, true);
          }
          // Acknowledgement goes out straight away
          outbox(get().claims.find((x) => x.id === c.id)!, cust, "acknowledge", {}, true);
          patch("claims", c.id, { acknowledgedAt: nowIso() });
          raiseFlags(c.id);
          if (input.intakeRunId) get().setRunOutcome(input.intakeRunId, "accepted");
          audit("claim.created", "claim", c.id, `${c.ref} ${def.label} on ${pol.ref} (${c.channel})`);
          return { claimId: c.id, ref: c.ref };
        },
        assign(claimId, userId, reason) {
          const u = authorize("claims.assign");
          const c = find("claims", claimId);
          const h = get().users.find((x) => x.id === userId);
          if (!h || h.role !== "handler" && h.role !== "manager") return block("claim", claimId, "Choose a claims handler");
          if (h.role === "handler" && !h.lines.includes(c.product)) block("claim", claimId, `${h.name} doesn't handle ${c.product.toLowerCase()} claims`);
          if (c.handlerId === userId) return;
          if (!isOpen(c)) block("claim", claimId, `${c.ref} is closed`);
          set((s) => ({ assignments: [...s.assignments.map((a) => (a.claimId === claimId && !a.endedAt ? { ...a, endedAt: nowIso() } : a)), { ...baseRec(s.workspaceId), claimId, userId, assignedBy: u.id, at: nowIso(), endedAt: null, reason: reason.trim() || "Reassigned" }] }));
          patch("claims", claimId, { handlerId: userId });
          event(claimId, "assignment", `Assigned to ${h.name}${reason.trim() ? ` — ${reason.trim()}` : ""}`);
          audit("claim.assigned", "claim", claimId, `${c.ref} → ${h.name}`);
        },
        acknowledge(claimId) {
          authorize("claims.work");
          const c = find("claims", claimId);
          if (c.acknowledgedAt) block("claim", claimId, `${c.ref} was acknowledged on ${fmtDate(c.acknowledgedAt)}`);
          outbox(c, find("customers", c.customerId), "acknowledge");
          patch("claims", claimId, { acknowledgedAt: nowIso() });
          audit("claim.acknowledged", "claim", claimId, c.ref);
        },
        logFirstContact(claimId, note) {
          authorize("claims.work");
          const c = find("claims", claimId);
          if (c.firstContactAt) block("claim", claimId, "First contact is already recorded");
          if (note.trim().length < 5) block("claim", claimId, "Note what was discussed");
          patch("claims", claimId, { firstContactAt: nowIso(), status: c.status === "New" ? "Assessing" : c.status });
          event(claimId, "note", `First contact: ${note.trim()}`);
          if (c.status === "New") event(claimId, "status", "Being assessed", true);
          audit("claim.first_contact", "claim", claimId, c.ref);
        },
        addNote(claimId, text) {
          authorize("claims.work", "comms.send", "flags.review");
          const c = find("claims", claimId);
          if (!text.trim()) block("claim", claimId, "Write a note");
          event(claimId, "note", text.trim());
          audit("claim.note", "claim", claimId, `${c.ref}: ${text.slice(0, 60)}`);
        },
        setStatus(claimId, to, reason) {
          authorize("claims.work");
          const c = find("claims", claimId);
          if (to === "Closed" || to === "Withdrawn" || to === "Settling" || to === "Decision review") block("claim", claimId, "Use the decision, payment or close actions for that");
          move(c, to);
          event(claimId, "status", `${to}${reason.trim() ? ` — ${reason.trim()}` : ""}`, to !== "Referred");
          audit("claim.status", "claim", claimId, `${c.ref}: ${c.status} → ${to}`);
        },
        setReserve(claimId, amount, reason) {
          const u = authorize("reserves.set");
          const c = find("claims", claimId);
          if (!isOpen(c)) block("claim", claimId, `${c.ref} is closed`);
          if (!(amount >= 0) || !Number.isFinite(amount)) block("claim", claimId, "Enter the reserve in pounds");
          if (!reason.trim()) block("claim", claimId, "Give a reason for the reserve change");
          const limit = u.role === "manager" ? Infinity : 10_000;
          if (amount > limit) block("claim", claimId, `Reserves over ${gbp(limit, 0)} need a claims manager`);
          patch("claims", claimId, { reserve: round2(amount), reserveHistory: [...c.reserveHistory, { at: nowIso(), by: u.id, amount: round2(amount), reason: reason.trim() }] });
          event(claimId, "reserve", `Reserve ${c.reserve ? `changed from ${gbp(c.reserve, 0)} ` : ""}to ${gbp(amount, 0)} — ${reason.trim()}`);
          audit("claim.reserve", "claim", claimId, `${c.ref}: ${gbp(c.reserve, 0)} → ${gbp(amount, 0)}`);
        },
        withdrawClaim(claimId, reason) {
          const u = authorize("claims.work", "portal.customer");
          const c = find("claims", claimId);
          ownClaim(u, c);
          if (!isOpen(c)) block("claim", claimId, `${c.ref} is already ${c.status.toLowerCase()}`);
          if (get().payments.some((p) => p.claimId === claimId && (p.status === "Approved" || p.status === "Released"))) block("claim", claimId, "A payment has already been approved on this claim — call us to withdraw it");
          set((s) => ({ evidence: s.evidence.map((e) => (e.claimId === claimId && e.status === "Open" ? { ...e, status: "Cancelled" as const } : e)), payments: s.payments.map((p) => (p.claimId === claimId && p.status === "Pending approval" ? { ...p, status: "Cancelled" as const } : p)) }));
          patch("claims", claimId, { status: "Withdrawn", outcome: "Withdrawn", closedAt: nowIso(), reserve: 0, pausedSince: null });
          event(claimId, "status", `Claim withdrawn${reason.trim() ? ` — ${reason.trim()}` : ""}`, true);
          audit("claim.withdrawn", "claim", claimId, `${c.ref} withdrawn by ${u.name}`);
        },
        closeClaim(claimId) {
          authorize("claims.work");
          const s = get();
          const c = find("claims", claimId);
          if (!isOpen(c)) block("claim", claimId, `${c.ref} is already closed`);
          const pays = s.payments.filter((p) => p.claimId === claimId);
          if (pays.some((p) => p.status === "Pending approval" || p.status === "Approved")) block("claim", claimId, "A payment is still waiting to be approved or released");
          const dec = s.decisions.find((d) => d.id === c.decisionId);
          if (!dec || dec.status === "Returned" || dec.status === "Pending review") block("claim", claimId, "Record the decision before closing the claim");
          if (dec!.settlement > 0 && !pays.some((p) => p.status === "Released")) block("claim", claimId, "The settlement hasn't been paid yet");
          patch("claims", claimId, { status: "Closed", closedAt: nowIso(), outcome: dec!.outcome === "Decline" ? "Declined" : dec!.settlement > 0 ? "Settled" : "No payment", reserve: 0 });
          event(claimId, "status", "Claim closed", true);
          audit("claim.closed", "claim", claimId, c.ref);
        },
        reopenClaim(claimId, reason) {
          authorize("claims.assign");
          const c = find("claims", claimId);
          if (isOpen(c)) block("claim", claimId, `${c.ref} is still open`);
          if (reason.trim().length < 5) block("claim", claimId, "Say why the claim is being reopened");
          patch("claims", claimId, { status: "Assessing", closedAt: null, outcome: null });
          event(claimId, "status", `Reopened — ${reason.trim()}`, true);
          audit("claim.reopened", "claim", claimId, `${c.ref}: ${reason}`);
        },

        /* ── Documents and evidence ── */
        uploadDocuments(claimId, docs, source) {
          const u = authorize("claims.work", "portal.customer");
          const c = find("claims", claimId);
          ownClaim(u, c);
          if (!isOpen(c)) block("claim", claimId, `${c.ref} is closed — contact us to add documents`);
          if (!docs.length) block("document", null, "Choose at least one file");
          const ids: string[] = [];
          for (const dc of docs) {
            const s = get();
            const d: DocumentRec = { ...baseRec(s.workspaceId), ref: nextRef("DOC", s.documents, 70000), claimId, kind: dc.kind, title: dc.title, filename: dc.filename, source: source ?? (u.role === "customer" ? "Customer portal" : "Staff upload"), uploadedBy: u.id, text: dc.text, ocr: dc.ocr === dc.text ? "" : dc.ocr, scanned: dc.scanned, photo: dc.photo, dataUrl: dc.dataUrl ?? null, readable: dc.readable ?? true, extraction: null, checklistKey: dc.checklistKey };
            set({ documents: [...s.documents, d] });
            ids.push(d.id);
            // Tick off the checklist item the document satisfies
            const cl = find("claims", claimId);
            const item = cl.checklist.find((i) => i.key === d.checklistKey) ?? cl.checklist.find((i) => i.status === "Outstanding" && CLAIM_TYPES[cl.type].evidence.find((e) => e.key === i.key)?.kinds.includes(d.kind));
            if (item) patch("claims", claimId, { checklist: cl.checklist.map((i) => (i.key === item.key ? { ...i, status: i.status === "Waived" ? i.status : "Received", docIds: [...i.docIds, d.id] } : i)) });
            const req = get().evidence.find((e) => e.claimId === claimId && e.status === "Open" && item && e.item === item.key);
            if (req) {
              patch("evidence", req.id, { status: "Received", receivedAt: nowIso(), docIds: [...req.docIds, d.id] });
              event(claimId, "evidence", `Received: ${req.label} (${req.ref})`, true);
            }
            event(claimId, "document", `${d.title} uploaded (${d.ref})${d.readable ? "" : " — file type can't be read automatically"}`, true);
            audit("document.uploaded", "document", d.id, `${d.ref} ${d.title} on ${c.ref}`);
          }
          unpause(claimId);
          raiseFlags(claimId);
          return ids;
        },
        saveExtraction(docId, fields, runId, engine) {
          authorize("documents.review");
          const d = find("documents", docId);
          if (!d.readable) block("document", docId, `${d.ref} can't be read automatically — key the values in by hand`);
          if (d.extraction?.reviewedAt) block("document", docId, `${d.ref} has already been reviewed`);
          patch("documents", docId, { extraction: { runId, at: nowIso(), engine, fields, reviewedBy: null, reviewedAt: null } });
          const low = fields.filter((f) => f.status === "Needs review").length;
          event(d.claimId, "ai", `Fields extracted from ${d.ref}: ${fields.length} found${low ? `, ${low} need${low === 1 ? "s" : ""} checking` : ""}`);
          audit("document.extracted", "document", docId, `${d.ref}: ${fields.length} fields (${engine})`);
          raiseFlags(d.claimId);
        },
        reviewField(docId, key, status, value) {
          authorize("documents.review");
          const d = find("documents", docId);
          if (!d.extraction) return block("document", docId, "Extract the fields first");
          if (d.extraction.reviewedAt) block("document", docId, `${d.ref} review is complete`);
          if (status === "Corrected" && !value?.trim()) block("document", docId, "Enter the corrected value");
          const f = d.extraction.fields.find((x) => x.key === key);
          if (!f) return block("document", docId, "Field not found");
          if (status === "Corrected" && value!.trim() === f.original) status = "Accepted";
          patch("documents", docId, { extraction: { ...d.extraction, fields: d.extraction.fields.map((x) => (x.key === key ? { ...x, status, value: status === "Corrected" ? value!.trim() : x.original } : x)) } });
          if (status === "Corrected") audit("document.field_corrected", "document", docId, `${d.ref} ${f.label}: "${f.original}" → "${value!.trim()}"`);
        },
        completeReview(docId) {
          const u = authorize("documents.review");
          const d = find("documents", docId);
          if (!d.extraction) return block("document", docId, "Extract the fields first");
          const pending = d.extraction.fields.filter((f) => f.status === "Needs review");
          if (pending.length) block("document", docId, `${pending.length} field${pending.length === 1 ? "" : "s"} still need checking against the document (${pending[0].label})`);
          patch("documents", docId, { extraction: { ...d.extraction, reviewedBy: u.id, reviewedAt: nowIso() } });
          const corrected = d.extraction.fields.filter((f) => f.status === "Corrected").length;
          event(d.claimId, "document", `${d.ref} checked by ${u.name}${corrected ? ` — ${corrected} field${corrected === 1 ? "" : "s"} corrected` : ""}`);
          if (d.extraction.runId) {
            get().setRunOutcome(d.extraction.runId, corrected ? "modified" : "accepted");
            get().resolveRun(d.extraction.runId, "approved");
          }
          audit("document.reviewed", "document", docId, `${d.ref} verified by ${u.name} (${corrected} corrected)`);
          raiseFlags(d.claimId);
        },
        requestEvidence(claimId, itemKey, message) {
          const u = authorize("claims.work");
          const s = get();
          const c = find("claims", claimId);
          if (!isOpen(c)) block("claim", claimId, `${c.ref} is closed`);
          const item = c.checklist.find((i) => i.key === itemKey);
          const label = item?.label ?? itemKey.trim();
          if (!label) return block("evidence", null, "Choose what you need from the customer");
          if (item && item.status !== "Outstanding") block("evidence", null, `${item.label} is already ${item.status.toLowerCase()}`);
          if (s.evidence.some((e) => e.claimId === claimId && e.item === itemKey && e.status === "Open")) block("evidence", null, `${label} has already been requested`);
          const e: EvidenceRequest = { ...baseRec(s.workspaceId), ref: nextRef("EV", s.evidence, 3100), claimId, item: item?.key ?? "other", label, message: message.trim(), requestedBy: u.id, requestedAt: nowIso(), dueAt: addDays(clockNow(), s.settings.evidenceDays).toISOString(), status: "Open", receivedAt: null, docIds: [], reminders: [] };
          set({ evidence: [...s.evidence, e] });
          const cust = find("customers", c.customerId);
          outbox(c, cust, "evidence_request", { item: label.toLowerCase(), message: message.trim(), due: fmtDate(e.dueAt) });
          patch("claims", claimId, { pausedSince: c.pausedSince ?? nowIso(), status: c.status === "Assessing" || c.status === "New" ? "Awaiting evidence" : c.status });
          event(claimId, "evidence", `Requested: ${label} (${e.ref}), due ${fmtDate(e.dueAt)}`, true);
          audit("evidence.requested", "evidence", e.id, `${e.ref} ${label} on ${c.ref}`);
          return e.id;
        },
        waiveEvidence(claimId, itemKey, note) {
          const u = authorize("claims.work");
          const c = find("claims", claimId);
          const item = c.checklist.find((i) => i.key === itemKey);
          if (!item) return block("evidence", null, "Checklist item not found");
          if (note.trim().length < 5) block("evidence", null, "Say why the item isn't needed");
          patch("claims", claimId, { checklist: c.checklist.map((i) => (i.key === itemKey ? { ...i, status: "Waived", note: note.trim() } : i)) });
          set((s) => ({ evidence: s.evidence.map((e) => (e.claimId === claimId && e.item === itemKey && e.status === "Open" ? { ...e, status: "Waived" as const } : e)) }));
          event(claimId, "evidence", `${item.label} waived by ${u.name} — ${note.trim()}`);
          unpause(claimId);
          audit("evidence.waived", "claim", claimId, `${c.ref} ${item.label}: ${note}`);
        },
        chaseEvidence(requestId) {
          authorize("claims.work", "comms.send");
          const e = find("evidence", requestId);
          if (e.status !== "Open") block("evidence", requestId, `${e.ref} is ${e.status.toLowerCase()}`);
          const c = find("claims", e.claimId);
          outbox(c, find("customers", c.customerId), "evidence_reminder", { item: e.label.toLowerCase(), due: fmtDate(e.dueAt) });
          patch("evidence", requestId, { reminders: [...e.reminders, nowIso()] });
          audit("evidence.chased", "evidence", requestId, e.ref);
        },

        /* ── Review flags ── */
        reviewFlag(flagId, action, note) {
          const u = authorize("flags.review");
          const f = find("flags", flagId);
          if (f.status !== "Open") block("flag", flagId, `${f.ref} has already been reviewed`);
          if (note.trim().length < 10) block("flag", flagId, "Record what you checked (at least a short sentence)");
          patch("flags", flagId, { status: action === "refer" ? "Referred" : "Explained", reviewedBy: u.id, reviewedAt: nowIso(), reviewNote: note.trim() });
          const c = find("claims", f.claimId);
          if (action === "refer" && isOpen(c) && c.status !== "Referred") {
            if (canMove(c.status, "Referred")) patch("claims", c.id, { status: "Referred" });
            event(c.id, "status", "Referred for further checks", false);
          }
          event(c.id, "flag", `${f.ref} ${action === "refer" ? "referred for investigation" : "reviewed — explained"}: ${note.trim()}`);
          audit(`flag.${action === "refer" ? "referred" : "explained"}`, "flag", flagId, `${f.ref} on ${c.ref}`);
        },
        closeReferral(claimId, note) {
          const u = authorize("flags.review");
          const c = find("claims", claimId);
          if (c.status !== "Referred") block("claim", claimId, `${c.ref} isn't referred`);
          if (note.trim().length < 10) block("claim", claimId, "Record the outcome of the checks");
          set((s) => ({ flags: s.flags.map((f) => (f.claimId === claimId && f.status === "Referred" ? { ...f, status: "Explained" as const, reviewNote: `${f.reviewNote ?? ""} Outcome: ${note.trim()}`.trim(), reviewedBy: u.id, reviewedAt: nowIso() } : f)) }));
          patch("claims", claimId, { status: "Assessing" });
          event(claimId, "status", `Checks complete — back to assessment. ${note.trim()}`);
          audit("flag.referral_closed", "claim", claimId, `${c.ref}: ${note}`);
        },

        /* ── Decisions and payments ── */
        recordDecision(claimId, input) {
          const u = authorize("decisions.record");
          const s = get();
          const c = find("claims", claimId);
          if (!isOpen(c)) block("claim", claimId, `${c.ref} is closed`);
          const blockers = decisionBlockers(s, c, input.outcome);
          if (blockers.length) block("decision", null, blockers[0]);
          if (input.reason.trim().length < 15) block("decision", null, "Explain the decision in plain words — the customer will see it");
          if (!input.basis.trim()) block("decision", null, "Cite the policy section the decision relies on");
          if (input.outcome !== "Decline" && !(input.assessed > 0)) block("decision", null, "Enter the assessed loss");
          const cov = coverageOf(s, c.policyId, c.section);
          const calc = settlement(input.outcome, input.outcome === "Decline" ? 0 : input.assessed, cov?.limit ?? null, cov?.excess ?? 0);
          const dec: Decision = { ...baseRec(s.workspaceId), claimId, outcome: input.outcome, reason: input.reason.trim(), basis: input.basis.trim(), assessed: input.outcome === "Decline" ? 0 : round2(input.assessed), limit: cov?.limit ?? null, excess: cov?.excess ?? 0, settlement: calc.settlement, decidedBy: u.id, decidedAt: nowIso(), status: input.outcome === "Decline" ? "Pending review" : "Recorded", reviewerId: null, reviewNote: null, reviewedAt: null, aiSuggested: input.aiSuggested ?? null };
          set({ decisions: [...s.decisions, dec] });
          patch("claims", claimId, { decisionId: dec.id });
          const label = input.outcome === "Accept" ? "accepted" : input.outcome === "Partial" ? "partly accepted" : "declined";
          if (input.outcome === "Decline") {
            const ap: Approval = { ...baseRec(s.workspaceId), ref: nextRef("APR", get().approvals, 9000), subject: "decision", subjectId: dec.id, claimId, amount: null, requestedBy: u.id, requestedAt: nowIso(), route: "compliance", status: "Pending", decidedBy: null, decidedAt: null, note: null };
            set({ approvals: [...get().approvals, ap] });
            move(find("claims", claimId), "Decision review");
            event(claimId, "decision", `Decision recorded: declined — sent to compliance review (${ap.ref}) before the customer is told`);
          } else if (calc.settlement > 0) {
            move(find("claims", claimId), "Settling");
            event(claimId, "decision", `Decision recorded: ${label} — settlement ${gbp(calc.settlement)} (${gbp(calc.capped)} less ${gbp(dec.excess, 0)} excess)`, true);
          } else {
            patch("claims", claimId, { status: "Closed", closedAt: nowIso(), outcome: "No payment", reserve: 0 });
            event(claimId, "decision", `Decision recorded: ${label} — the loss is below the ${gbp(dec.excess, 0)} excess, so nothing is payable`, true);
            outbox(find("claims", claimId), find("customers", c.customerId), "status_update", { message: `We've agreed the loss of ${gbp(dec.assessed)}, but it's below your ${gbp(dec.excess, 0)} excess, so there's nothing to pay. We've closed the claim.` });
          }
          if (input.aiSuggested) {
            const run = s.aiRuns.find((r) => r.subject === claimId && r.agent === "summary" && r.outcome === null);
            if (run) get().setRunOutcome(run.id, input.aiSuggested === input.outcome ? "accepted" : "modified");
          }
          audit("decision.recorded", "decision", dec.id, `${c.ref}: ${input.outcome} ${gbp(calc.settlement)} by ${u.name}`);
          return dec.id;
        },
        reviewDecision(decisionId, approve, note) {
          const u = authorize("decisions.review");
          const dec = find("decisions", decisionId);
          if (dec.status !== "Pending review") block("decision", decisionId, "This decision isn't waiting for review");
          if (dec.decidedBy === u.id) block("decision", decisionId, "A different person must review this decision");
          if (!approve && note.trim().length < 10) block("decision", decisionId, "Say what needs to change");
          const c = find("claims", dec.claimId);
          patch("decisions", decisionId, { status: approve ? "Approved" : "Returned", reviewerId: u.id, reviewNote: note.trim() || null, reviewedAt: nowIso() });
          set((s) => ({ approvals: s.approvals.map((a) => (a.subjectId === decisionId && a.status === "Pending" ? { ...a, status: approve ? ("Approved" as const) : ("Returned" as const), decidedBy: u.id, decidedAt: nowIso(), note: note.trim() || null } : a)) }));
          if (approve) {
            patch("claims", c.id, { status: "Closed", closedAt: nowIso(), outcome: "Declined", reserve: 0 });
            outbox(find("claims", c.id), find("customers", c.customerId), "decision_decline", { message: dec.reason }, false, "Email");
            event(c.id, "decision", `Decline reviewed and approved by ${u.name}; decision letter sent`, true);
          } else {
            patch("claims", c.id, { status: "Assessing" });
            event(c.id, "decision", `Decision returned by ${u.name}: ${note.trim()}`);
          }
          audit(approve ? "decision.approved" : "decision.returned", "decision", decisionId, `${c.ref}: ${note || "approved"}`);
        },
        draftPayment(claimId, input) {
          const u = authorize("payments.draft");
          const s = get();
          const c = find("claims", claimId);
          const dec = s.decisions.find((d) => d.id === c.decisionId);
          if (!dec || dec.outcome === "Decline" || dec.status !== "Recorded") return block("payment", null, "Record an accept or partial decision first");
          if (dec.settlement <= 0) block("payment", null, "Nothing is payable on this decision");
          if (s.payments.some((p) => p.claimId === claimId && ["Draft", "Pending approval", "Approved", "Released"].includes(p.status))) block("payment", null, "There's already a payment for this settlement");
          input = { ...input, sortCode: normSortCode(input.sortCode), account: input.account.replace(/\s/g, "") };
          if (!input.payee.trim()) block("payment", null, "Enter the payee");
          if (!/^\d{2}-\d{2}-\d{2}$/.test(input.sortCode.trim())) block("payment", null, "Sort code must look like 12-34-56");
          if (!/^\d{8}$/.test(input.account.trim())) block("payment", null, "Account number must be 8 digits");
          const p: PaymentDraft = { ...baseRec(s.workspaceId), ref: nextRef("PAY", s.payments, 41000), claimId, payee: input.payee.trim(), payeeType: input.payeeType, method: "Bank transfer", sortCode: input.sortCode.trim(), account: input.account.trim(), amount: dec.settlement, breakdown: { assessed: dec.assessed, excess: dec.excess, limit: dec.limit }, createdBy: u.id, status: "Pending approval", approvalId: null, releasedAt: null, bankRef: null, recon: "Unreconciled", reconNote: null };
          const ap: Approval = { ...baseRec(s.workspaceId), ref: nextRef("APR", s.approvals, 9000), subject: "payment", subjectId: p.id, claimId, amount: p.amount, requestedBy: u.id, requestedAt: nowIso(), route: "authority", status: "Pending", decidedBy: null, decidedAt: null, note: null };
          p.approvalId = ap.id;
          set({ payments: [...s.payments, p], approvals: [...s.approvals, ap] });
          // Another account already paid to this bank account on a different claim raises a flag
          raiseFlags(claimId);
          event(claimId, "payment", `Payment ${p.ref} of ${gbp(p.amount)} to ${p.payee} drafted — waiting for approval (${ap.ref})`);
          audit("payment.drafted", "payment", p.id, `${p.ref} ${gbp(p.amount)} to ${p.payee} on ${c.ref}`);
          return p.id;
        },
        approvePayment(paymentId, note) {
          const u = authorize("payments.approve");
          const p = find("payments", paymentId);
          if (p.status !== "Pending approval") block("payment", paymentId, `${p.ref} is ${p.status.toLowerCase()}`);
          const why = approvalBlock(u, p);
          if (why) block("payment", paymentId, why);
          if (get().flags.some((f) => f.claimId === p.claimId && f.status === "Open")) block("payment", paymentId, "The claim has open review flags — review them before approving");
          patch("payments", paymentId, { status: "Approved" });
          set((s) => ({ approvals: s.approvals.map((a) => (a.id === p.approvalId ? { ...a, status: "Approved" as const, decidedBy: u.id, decidedAt: nowIso(), note: note?.trim() || null } : a)) }));
          event(p.claimId, "payment", `${p.ref} approved by ${u.name}`);
          audit("payment.approved", "payment", paymentId, `${p.ref} ${gbp(p.amount)} approved by ${u.name}`);
        },
        rejectPayment(paymentId, note) {
          const u = authorize("payments.approve");
          const p = find("payments", paymentId);
          if (p.status !== "Pending approval") block("payment", paymentId, `${p.ref} is ${p.status.toLowerCase()}`);
          if (note.trim().length < 5) block("payment", paymentId, "Say why the payment is rejected");
          patch("payments", paymentId, { status: "Rejected" });
          set((s) => ({ approvals: s.approvals.map((a) => (a.id === p.approvalId ? { ...a, status: "Rejected" as const, decidedBy: u.id, decidedAt: nowIso(), note: note.trim() } : a)) }));
          event(p.claimId, "payment", `${p.ref} rejected by ${u.name}: ${note.trim()}`);
          audit("payment.rejected", "payment", paymentId, `${p.ref}: ${note}`);
        },
        releasePayment(paymentId) {
          const u = authorize("payments.reconcile");
          const p = find("payments", paymentId);
          if (p.status !== "Approved") block("payment", paymentId, `${p.ref} must be approved before it's released`);
          const bankRef = `HM${String(100000 + (get().payments.filter((x) => x.bankRef).length * 7919) % 900000)}`;
          patch("payments", paymentId, { status: "Released", releasedAt: nowIso(), bankRef });
          const c = find("claims", p.claimId);
          outbox(c, find("customers", c.customerId), "payment_released", { amount: gbp(p.amount), payee: p.payee, bankRef }, true);
          event(p.claimId, "payment", `${p.ref} released to ${p.payee} (bank reference ${bankRef})`, true);
          audit("payment.released", "payment", paymentId, `${p.ref} ${gbp(p.amount)} released by ${u.name}`);
        },
        reconcilePayment(paymentId, result, note) {
          authorize("payments.reconcile");
          const p = find("payments", paymentId);
          if (p.status !== "Released") block("payment", paymentId, `${p.ref} hasn't been released`);
          if (result === "Exception" && !note?.trim()) block("payment", paymentId, "Describe the exception");
          patch("payments", paymentId, { recon: result, reconNote: note?.trim() || null });
          audit("payment.reconciled", "payment", paymentId, `${p.ref}: ${result}${note ? ` — ${note}` : ""}`);
        },

        /* ── Communications ── */
        sendComm({ claimId, customerId, template, message, channel }) {
          authorize("comms.send", "claims.work");
          const s = get();
          const cust = find("customers", customerId);
          const c = claimId ? find("claims", claimId) : null;
          if (!TEMPLATES[template]) return block("comms", null, "Choose a message template");
          if (/\{message\}/.test(TEMPLATES[template].body) && !message?.trim()) block("comms", null, "Write the message");
          if (template === "decision_decline") block("comms", null, "Decline letters are sent automatically once compliance approves the decision");
          const extra: Record<string, string> = { message: message?.trim() ?? "" };
          if (c) {
            const dec = s.decisions.find((d) => d.id === c.decisionId);
            const pay = s.payments.find((p) => p.claimId === c.id && p.status !== "Rejected" && p.status !== "Cancelled");
            if (dec) Object.assign(extra, { amount: gbp(dec.settlement), excess: gbp(dec.excess, 0) });
            if (pay) Object.assign(extra, { payee: pay.payee, bankRef: pay.bankRef ?? "" });
          }
          const m = outbox(c, cust, template, extra, false, channel);
          audit("comms.sent", "communication", m.id, `${m.ref} ${TEMPLATES[template].label} to ${cust.name}`);
          return m.id;
        },
        customerMessage(claimId, text) {
          const u = authorize("portal.customer");
          const c = find("claims", claimId);
          ownClaim(u, c);
          if (text.trim().length < 2) block("comms", null, "Write a message");
          const s = get();
          const m: Communication = { ...baseRec(s.workspaceId), ref: nextRef("MSG", s.comms, 88000), claimId, customerId: c.customerId, channel: "Portal", direction: "In", template: "customer_message", subject: `Message about ${c.ref}`, body: text.trim(), by: u.id, at: nowIso(), status: "Received" };
          set({ comms: [m, ...s.comms] });
          event(claimId, "communication", "Message from the customer", true);
          audit("comms.received", "communication", m.id, `${m.ref} from ${u.name}`);
        },

        /* ── Customers and policies ── */
        updateCustomer(customerId, p) {
          const u = authorize("customers.edit");
          const cust = find("customers", customerId);
          if (p.email !== undefined && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)) block("customer", customerId, "Enter a valid email address");
          if (p.phone !== undefined && p.phone.replace(/\D/g, "").length < 10) block("customer", customerId, "Enter a valid phone number");
          if (p.address && (!p.address.line1.trim() || !/^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/i.test(p.address.postcode.trim()))) block("customer", customerId, "Enter the first line of the address and a valid postcode");
          const changes = Object.keys(p).filter((k) => JSON.stringify((p as Record<string, unknown>)[k]) !== JSON.stringify((cust as unknown as Record<string, unknown>)[k]));
          if (!changes.length) return;
          patch("customers", customerId, { ...p, ...(p.address ? { address: { ...p.address, postcode: p.address.postcode.toUpperCase().trim() } } : {}) });
          audit("customer.updated", "customer", customerId, `${cust.ref} ${changes.join(", ")} updated by ${u.name}`);
        },
        addNamedDriver(policyId, name) {
          const u = authorize("policies.service");
          const p = find("policies", policyId);
          if (!p.vehicle) return block("policy", policyId, "Named drivers apply to motor policies only");
          const n = name.trim().replace(/\s+/g, " ");
          if (!/^[A-Za-z'’-]+( [A-Za-z'’-]+)+$/.test(n)) block("policy", policyId, "Enter the driver's full name");
          if (p.vehicle.drivers.some((d) => d.toLowerCase() === n.toLowerCase())) block("policy", policyId, `${n} is already a named driver`);
          if (p.vehicle.drivers.length >= 5) block("policy", policyId, "A policy can have up to five drivers");
          patch("policies", policyId, { vehicle: { ...p.vehicle, drivers: [...p.vehicle.drivers, n] }, notes: `${p.notes}${p.notes ? "\n" : ""}${isoDate(clockNow())}: ${n} added as a named driver (${u.name})` });
          audit("policy.driver_added", "policy", policyId, `${p.ref}: ${n}`);
        },
        removeNamedDriver(policyId, name) {
          const u = authorize("policies.service");
          const p = find("policies", policyId);
          if (!p.vehicle) return block("policy", policyId, "Named drivers apply to motor policies only");
          const holder = get().customers.find((c) => c.id === p.customerId)?.name;
          if (name === holder) block("policy", policyId, "The policyholder can't be removed");
          if (get().claims.some((c) => c.policyId === policyId && isOpen(c) && c.driver === name)) block("policy", policyId, `${name} was driving on an open claim — keep them on cover until it's settled`);
          patch("policies", policyId, { vehicle: { ...p.vehicle, drivers: p.vehicle.drivers.filter((d) => d !== name) }, notes: `${p.notes}${p.notes ? "\n" : ""}${isoDate(clockNow())}: ${name} removed as a named driver (${u.name})` });
          audit("policy.driver_removed", "policy", policyId, `${p.ref}: ${name}`);
        },
        addPolicyNote(policyId, note) {
          const u = authorize("policies.service", "customers.edit");
          const p = find("policies", policyId);
          if (!note.trim()) block("policy", policyId, "Write a note");
          patch("policies", policyId, { notes: `${p.notes}${p.notes ? "\n" : ""}${isoDate(clockNow())}: ${note.trim()} (${u.name})` });
          audit("policy.note", "policy", policyId, `${p.ref}: ${note.slice(0, 60)}`);
        },

        /* ── AI ── */
        recordAiRun(run) {
          const s = get();
          const r: AiRun = { ...baseRec(s.workspaceId), ...run, approval: run.approval ?? (run.kind === "awaiting-approval" ? "pending" : null), outcome: run.outcome ?? null, feedback: null };
          set({ aiRuns: [r, ...s.aiRuns].slice(0, 400) });
          audit("ai.run", "ai_run", r.id, `${run.agent} · ${run.mode === "live" ? run.model : "rules engine"} · ${run.validation}`);
          return r.id;
        },
        setRunFeedback(runId, feedback) {
          set((s) => ({ aiRuns: s.aiRuns.map((r) => (r.id === runId ? { ...r, feedback } : r)) }));
          audit("ai.feedback", "ai_run", runId, feedback === "up" ? "Helpful" : "Not helpful");
        },
        setRunOutcome(runId, outcome) {
          const run = get().aiRuns.find((r) => r.id === runId);
          if (!run || run.outcome === outcome) return;
          set((s) => ({ aiRuns: s.aiRuns.map((x) => (x.id === runId ? { ...x, outcome } : x)) }));
          audit("ai.outcome", "ai_run", runId, `AI output ${outcome}`);
        },
        resolveRun(runId, approval) {
          const run = get().aiRuns.find((r) => r.id === runId);
          if (!run || run.approval === approval || (run.kind === "completed" && approval === "approved")) return;
          set((s) => ({ aiRuns: s.aiRuns.map((x) => (x.id === runId ? { ...x, approval: x.approval === null ? null : approval, kind: approval === "approved" ? "completed" : x.kind, outcome: approval === "dismissed" ? "rejected" : x.outcome } : x)) }));
          audit(`ai.${approval}`, "ai_run", runId, `AI output ${approval === "approved" ? "acted on" : "dismissed"}`);
        },
      };
    },
    {
      name: "claimwise-workspace",
      version: STATE_VERSION,
      storage: createJSONStorage(() => ({
        getItem: (k) => {
          try {
            return localStorage.getItem(k);
          } catch {
            return null;
          }
        },
        setItem: (k, v) => {
          try {
            localStorage.setItem(k, v);
          } catch {
            /* storage full or blocked: keep working in memory */
          }
        },
        removeItem: (k) => {
          try {
            localStorage.removeItem(k);
          } catch {
            /* ignore */
          }
        },
      })),
      partialize: (s) => Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== "function")) as Partial<Store>,
      onRehydrateStorage: () => (state) => {
        if (state?.clock) setClock(state.clock.anchor, state.clock.startedAt);
      },
      migrate: () => fresh() as unknown as Store,
    },
  ),
);

export function useMe(): User | null {
  return useStore((s) => s.users.find((u) => u.id === s.userId) ?? null);
}

/** Runs a store action and turns permission/rule errors into a toast-friendly message. */
export function attempt<T>(fn: () => T): { ok: true; value: T } | { ok: false; error: string } {
  try {
    return { ok: true, value: fn() };
  } catch (e) {
    if (e instanceof PermissionError) return { ok: false, error: "You don't have permission to do that. The action was blocked and logged." };
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong" };
  }
}

export type { ContactPref };
