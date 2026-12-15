// Deterministic business rules. Coverage checks, review flags, SLA clocks,
// settlement maths, payment authority and status transitions live here —
// never in the AI layer. The AI explains; these rules decide what's allowed.

import type { Claim, ClaimState, ClaimStatus, ClaimType, Complexity, Coverage, Customer, DocumentRec, FlagRule, Outcome, PaymentDraft, Policy, Product, ReviewFlag, Settings, ThirdParty, User } from "./types";
import { CLAIM_TYPES, FLAG_RULES, SECTIONS } from "./catalog";
import { dateOf, fieldValue, moneyOf, ocrOf } from "./docs";
import { addDays, daysBetween, DAY, fmtDate, gbp, isoDate, money, round2, WEEKDAYS } from "./util";

type S = ClaimState;

/* ── Lookups ── */

export const customerOf = (s: Pick<S, "customers">, id: string) => s.customers.find((c) => c.id === id) as Customer;
export const policyOf = (s: Pick<S, "policies">, id: string) => s.policies.find((p) => p.id === id) as Policy;
export const coverageOf = (s: Pick<S, "coverages">, policyId: string, section: string): Coverage | undefined => s.coverages.find((c) => c.policyId === policyId && c.section === section && !c.deletedAt);
export const userName = (s: Pick<S, "users">, id: string | null | undefined, fallback = "System") => s.users.find((u) => u.id === id)?.name ?? fallback;
export const claimDocs = (s: Pick<S, "documents">, claimId: string) => s.documents.filter((d) => d.claimId === claimId && !d.deletedAt);
export const isOpen = (c: Pick<Claim, "status">) => c.status !== "Closed" && c.status !== "Withdrawn";
export const typeLabel = (t: ClaimType) => CLAIM_TYPES[t].label;
export const normReg = (r: string | null | undefined) => (r ?? "").toUpperCase().replace(/\s+/g, "");

/** What a policy covers, in a line ("Comprehensive · excess £250"). */
export function riskLine(p: Policy): string {
  if (p.vehicle) return `${p.vehicle.make} ${p.vehicle.model} (${p.vehicle.reg}) · ${p.vehicle.cover}`;
  if (p.home) return `${p.home.address.line1}, ${p.home.address.postcode} · ${p.home.cover}${p.home.accidentalDamage ? " + accidental damage" : ""}`;
  if (p.travel) return `${p.travel.cover} · ${p.travel.region}${p.travel.tripFrom ? ` · ${fmtDate(p.travel.tripFrom)} – ${fmtDate(p.travel.tripTo)}` : ""}`;
  return p.product;
}

/* ── Status transitions ── */

const FLOW: Record<ClaimStatus, ClaimStatus[]> = {
  New: ["Assessing", "Awaiting evidence", "Withdrawn"],
  Assessing: ["Awaiting evidence", "Referred", "Decision review", "Settling", "Closed", "Withdrawn"],
  "Awaiting evidence": ["Assessing", "Referred", "Withdrawn"],
  Referred: ["Assessing", "Awaiting evidence", "Withdrawn"],
  "Decision review": ["Assessing", "Closed"],
  Settling: ["Closed", "Assessing"],
  Closed: ["Assessing"],
  Withdrawn: ["Assessing"],
};
export const canMove = (from: ClaimStatus, to: ClaimStatus) => FLOW[from].includes(to);

/* ── Policy in force ── */

export function inForce(p: Policy, date: string): boolean {
  if (date < p.inception || date > p.renewal) return false;
  if (p.cancelledOn && date >= p.cancelledOn) return false;
  return true;
}

/** Active policies a customer can claim on today. */
export const claimablePolicies = (s: Pick<S, "policies">, customerId: string) => s.policies.filter((p) => p.customerId === customerId && !p.deletedAt && p.status !== "Cancelled");

/* ── Coverage checklist (comparison only — never a coverage decision) ── */

export type CheckResult = "Matches" | "Check" | "Missing";
export interface CoverageCheck {
  key: string;
  label: string;
  result: CheckResult;
  detail: string;
}

export function coverageChecklist(s: S, c: Claim): CoverageCheck[] {
  const p = policyOf(s, c.policyId);
  const cov = coverageOf(s, p.id, c.section);
  const out: CoverageCheck[] = [];
  const inTerm = inForce(p, c.incidentDate);
  out.push({ key: "in_force", label: "Policy in force on the incident date", result: inTerm ? "Matches" : "Check", detail: inTerm ? `${fmtDate(c.incidentDate)} is inside the term ${fmtDate(p.inception)} – ${fmtDate(p.renewal)}` : p.cancelledOn && c.incidentDate >= p.cancelledOn ? `The policy was cancelled on ${fmtDate(p.cancelledOn)}` : `${fmtDate(c.incidentDate)} is outside the term ${fmtDate(p.inception)} – ${fmtDate(p.renewal)}` });
  out.push({ key: "section", label: `Section on the policy: ${SECTIONS[c.section].label}`, result: cov?.included ? "Matches" : "Check", detail: cov?.included ? `Included${cov.limit ? ` · limit ${money(cov.limit)}` : " · up to market value"} · excess ${money(cov.excess)}` : `Not included on this policy${p.vehicle ? ` (${p.vehicle.cover})` : p.home ? ` (${p.home.cover}${p.home.accidentalDamage ? "" : ", no accidental damage add-on"})` : ""}` });
  if (p.vehicle) {
    const reg = c.vehicleReg;
    out.push({ key: "risk", label: "Vehicle matches the policy", result: !reg ? "Missing" : normReg(reg) === normReg(p.vehicle.reg) ? "Matches" : "Check", detail: !reg ? "No registration given yet" : normReg(reg) === normReg(p.vehicle.reg) ? `${p.vehicle.reg} · ${p.vehicle.make} ${p.vehicle.model}` : `Claim says ${reg}; the policy covers ${p.vehicle.reg}` });
    if (c.type === "motor_collision") {
      const ok = c.driver && p.vehicle.drivers.some((dr) => dr.toLowerCase() === c.driver!.toLowerCase());
      out.push({ key: "driver", label: "Driver is named on the policy", result: !c.driver ? "Missing" : ok ? "Matches" : "Check", detail: !c.driver ? "Driver not recorded" : ok ? `${c.driver} is a named driver` : `${c.driver} isn't on the policy (named: ${p.vehicle.drivers.join(", ")})` });
    }
  } else if (p.home) {
    const pc = p.home.address.postcode.toUpperCase();
    const at = c.location.toUpperCase().includes(pc) || !c.location.trim() || /\b(home|house|flat|kitchen|bathroom|bedroom|loft|garden|roof)\b/i.test(c.location);
    out.push({ key: "risk", label: "Loss at the insured address", result: at ? "Matches" : "Check", detail: at ? `${p.home.address.line1}, ${p.home.address.postcode}` : `Location given: ${c.location}` });
  } else if (p.travel) {
    const far = /\b(usa|united states|america|canada|mexico|thailand|india|japan|australia|dubai|egypt|morocco|caribbean|bali|vietnam)\b/i.test(`${c.location} ${c.description}`);
    const regionOk = p.travel.region === "Worldwide" || !far;
    const tripOk = p.travel.cover === "Annual multi-trip" || (p.travel.tripFrom && p.travel.tripTo && ((c.type === "travel_cancellation" && c.incidentDate <= p.travel.tripFrom) || (c.incidentDate >= p.travel.tripFrom && c.incidentDate <= p.travel.tripTo)));
    out.push({ key: "risk", label: `Trip within cover (${p.travel.region})`, result: regionOk && tripOk ? "Matches" : "Check", detail: !regionOk ? `Destination looks outside ${p.travel.region}` : !tripOk ? "Incident date is outside the insured trip dates" : `${p.travel.cover} · ${p.travel.region}` });
  }
  const amount = s.decisions.find((d) => d.id === c.decisionId)?.assessed ?? c.estimate;
  if (cov?.included) {
    out.push({ key: "limit", label: "Amount within the section limit", result: amount === null ? "Missing" : cov.limit === null || amount <= cov.limit ? "Matches" : "Check", detail: amount === null ? "No amount yet" : cov.limit === null ? `${gbp(amount)} · covered up to market value` : amount <= cov.limit ? `${gbp(amount)} of ${money(cov.limit)}` : `${gbp(amount)} is over the ${money(cov.limit)} limit — the limit caps any settlement` });
  }
  const late = daysBetween(c.incidentDate, c.reportedAt.slice(0, 10));
  out.push({ key: "notified", label: `Reported within ${s.settings.lateNotificationDays} days`, result: late <= s.settings.lateNotificationDays ? "Matches" : "Check", detail: late <= 0 ? "Reported the same day" : `Reported ${late} day${late === 1 ? "" : "s"} after the incident` });
  const req = c.checklist.filter((i) => i.required);
  const missing = req.filter((i) => i.status === "Outstanding");
  out.push({ key: "evidence", label: "Required evidence received", result: missing.length ? "Missing" : "Matches", detail: missing.length ? `${req.length - missing.length} of ${req.length} — outstanding: ${missing.map((m) => m.label.toLowerCase()).join("; ")}` : `${req.length} of ${req.length} received or waived` });
  return out;
}

/* ── Review flags (configured anomaly rules; never a fraud finding) ── */

export type FlagCandidate = Pick<ReviewFlag, "rule" | "key" | "label" | "severity" | "weight" | "explanation" | "evidence">;

const fv = (d: DocumentRec, key: string) => fieldValue(d, key) ?? ocrOf(d).match(new RegExp(`${key === "invoice_number" ? "Invoice number" : "x^"}: ([A-Z0-9-]+)`))?.[1] ?? null;

export function detectFlags(s: S, claimId: string): FlagCandidate[] {
  const c = s.claims.find((x) => x.id === claimId)!;
  const p = policyOf(s, c.policyId);
  const out: FlagCandidate[] = [];
  const add = (rule: FlagRule, key: string, explanation: string, evidence: FlagCandidate["evidence"] = []) => out.push({ rule, key: `${rule}:${key}`, label: FLAG_RULES[rule].label, severity: FLAG_RULES[rule].severity, weight: FLAG_RULES[rule].weight, explanation, evidence });
  const docs = claimDocs(s, c.id);

  for (const d of docs.filter((x) => x.kind === "Repair invoice" && x.extraction)) {
    const num = fv(d, "invoice_number");
    if (num) {
      const clash = s.documents.filter((o) => o.claimId !== c.id && !o.deletedAt && o.kind === "Repair invoice" && fv(o, "invoice_number") === num);
      for (const o of clash) {
        const oc = s.claims.find((x) => x.id === o.claimId);
        if (!oc) continue;
        const same = oc.customerId === c.customerId;
        add("duplicate_invoice", `${num}:${oc.ref}`, `Invoice ${num} from ${fieldValue(d, "supplier") ?? "the repairer"} also appears on ${oc.ref} (${same ? "the same customer" : "a different customer"}, reported ${fmtDate(oc.reportedAt)}). It may be a reused or reissued number — it needs checking with the repairer before any payment.`, [{ label: `${d.ref} on this claim`, docId: d.id }, { label: `${o.ref} on ${oc.ref}`, claimId: oc.id, docId: o.id }]);
      }
    }
    const inv = dateOf(fieldValue(d, "invoice_date"));
    if (inv && inv < c.incidentDate) add("invoice_before_incident", d.ref, `${d.ref} is dated ${fmtDate(inv)}, before the incident on ${fmtDate(c.incidentDate)}.`, [{ label: d.ref, docId: d.id }]);
    const net = moneyOf(fieldValue(d, "net"));
    const vat = moneyOf(fieldValue(d, "vat"));
    const total = moneyOf(fieldValue(d, "total"));
    if (net !== null && vat !== null && total !== null && Math.abs(net + vat - total) > 0.01) add("invoice_arithmetic", d.ref, `On ${d.ref}, net ${gbp(net)} + VAT ${gbp(vat)} = ${gbp(net + vat)}, but the total reads ${gbp(total)}.`, [{ label: d.ref, docId: d.id }]);
    if (total !== null && c.estimate !== null && c.estimate > total * 1.2) add("amount_above_invoice", d.ref, `The customer estimated ${gbp(c.estimate)}; the invoice total is ${gbp(total)}.`, [{ label: d.ref, docId: d.id }]);
  }
  if (p.vehicle) {
    for (const d of docs.filter((x) => (x.kind === "Repair invoice" || x.kind === "Repair estimate" || x.kind === "Incident report") && x.extraction)) {
      const reg = fieldValue(d, "vehicle_reg");
      if (reg && normReg(reg) !== normReg(p.vehicle.reg) && /^[A-Z]{2}\d{2}[A-Z]{3}$/.test(normReg(reg))) add("details_mismatch", `${d.ref}:reg`, `${d.ref} shows registration ${reg}; the policy covers ${p.vehicle.reg}.`, [{ label: d.ref, docId: d.id }]);
    }
  }
  for (const d of docs.filter((x) => x.kind === "Photo" && x.photo)) {
    const taken = d.photo!.taken.slice(0, 10);
    if (taken < c.incidentDate) add("photo_before_incident", d.ref, `${d.ref} was taken on ${fmtDate(taken)} (from the photo's metadata), before the incident on ${fmtDate(c.incidentDate)}.`, [{ label: d.ref, docId: d.id }]);
  }
  const sinceStart = daysBetween(p.firstIncepted, c.incidentDate);
  if (sinceStart >= 0 && sinceStart < s.settings.earlyClaimDays) add("early_claim", c.ref, `The incident happened ${sinceStart} day${sinceStart === 1 ? "" : "s"} after the customer first took out the policy (${fmtDate(p.firstIncepted)}).`);
  const prior = s.claims.filter((o) => o.id !== c.id && o.customerId === c.customerId && o.status !== "Withdrawn" && daysBetween(o.reportedAt, c.reportedAt) <= 365 && daysBetween(o.reportedAt, c.reportedAt) >= 0);
  if (prior.length >= 2) add("claim_frequency", c.ref, `${prior.length} other claims from this customer in the 12 months before this one: ${prior.map((o) => o.ref).join(", ")}.`, prior.map((o) => ({ label: o.ref, claimId: o.id })));
  const late = daysBetween(c.incidentDate, c.reportedAt.slice(0, 10));
  if (late > s.settings.lateNotificationDays) add("late_notification", c.ref, `Reported ${late} days after the incident (the policy asks for notice as soon as reasonably possible).`);
  for (const pay of s.payments.filter((x) => x.claimId === c.id && x.payeeType === "Customer" && x.status !== "Cancelled")) {
    const other = s.payments.find((o) => o.claimId !== c.id && o.payeeType === "Customer" && o.account === pay.account && o.sortCode === pay.sortCode && s.claims.find((x) => x.id === o.claimId)?.customerId !== c.customerId);
    if (other) {
      const oc = s.claims.find((x) => x.id === other.claimId)!;
      add("shared_bank_account", `${pay.account}:${oc.ref}`, `The account on ${pay.ref} (${pay.sortCode}, ${pay.account}) was also used to pay a different customer on ${oc.ref}.`, [{ label: oc.ref, claimId: oc.id }]);
    }
  }
  return out;
}

export function flagScore(s: Pick<S, "flags" | "settings">, claimId: string) {
  const live = s.flags.filter((f) => f.claimId === claimId && (f.status === "Open" || f.status === "Referred") && !f.deletedAt);
  const score = live.reduce((a, f) => a + f.weight, 0);
  const band = score >= s.settings.referralScore ? "High" : score >= 20 ? "Medium" : "Low";
  return { score, band, referral: score >= s.settings.referralScore, open: live.filter((f) => f.status === "Open").length };
}

/* ── SLA clocks ── */

export type SlaState = "On track" | "Due soon" | "Breached" | "Met" | "Missed";
export interface Milestone {
  key: "acknowledge" | "first_contact" | "decision" | "payment";
  label: string;
  due: string;
  done: string | null;
  state: SlaState;
}

/** "Due soon" once less than a third of the window is left (never more than two days ahead). */
const msState = (start: string, due: string, done: string | null, now: Date): SlaState => {
  if (done) return done <= due ? "Met" : "Missed";
  const left = new Date(due).getTime() - now.getTime();
  const window = new Date(due).getTime() - new Date(start).getTime();
  return left < 0 ? "Breached" : left < Math.min(2 * DAY, window / 3) ? "Due soon" : "On track";
};

export function decisionDue(c: Claim, st: Settings, now: Date): string {
  const paused = c.pausedDays + (c.pausedSince ? Math.max(0, (now.getTime() - new Date(c.pausedSince).getTime()) / DAY) : 0);
  return new Date(new Date(c.reportedAt).getTime() + (st.decisionDays[c.complexity] + paused) * DAY).toISOString();
}

export function milestones(s: Pick<S, "settings" | "decisions" | "payments" | "approvals">, c: Claim, now: Date): Milestone[] {
  const st = s.settings;
  const dec = s.decisions.find((d) => d.id === c.decisionId);
  const out: (Milestone & { start: string })[] = [
    { start: c.reportedAt, key: "acknowledge", label: "Acknowledge", due: new Date(new Date(c.reportedAt).getTime() + st.acknowledgeHours * 3_600_000).toISOString(), done: c.acknowledgedAt, state: "On track" },
    { start: c.reportedAt, key: "first_contact", label: "First contact", due: new Date(new Date(c.reportedAt).getTime() + st.firstContactDays * DAY).toISOString(), done: c.firstContactAt, state: "On track" },
    { start: c.reportedAt, key: "decision", label: "Decision", due: decisionDue(c, st, now), done: dec?.decidedAt ?? (c.status === "Withdrawn" ? c.closedAt : null), state: "On track" },
  ];
  for (const p of s.payments.filter((x) => x.claimId === c.id && (x.status === "Approved" || x.status === "Released"))) {
    const ap = s.approvals.find((a) => a.id === p.approvalId);
    if (ap?.decidedAt) out.push({ start: ap.decidedAt, key: "payment", label: `Payment ${p.ref}`, due: new Date(new Date(ap.decidedAt).getTime() + st.paymentDays * DAY).toISOString(), done: p.releasedAt, state: "On track" });
  }
  return out.map(({ start, ...m }) => ({ ...m, state: msState(start, m.due, m.done, now) }));
}

/** The claim's headline SLA state: the most urgent unfinished milestone. */
export function claimSla(s: Pick<S, "settings" | "decisions" | "payments" | "approvals">, c: Claim, now: Date): { state: SlaState; milestone: Milestone | null } {
  const ms = milestones(s, c, now);
  if (!isOpen(c)) return { state: ms.some((m) => m.state === "Missed") ? "Missed" : "Met", milestone: null };
  const order: SlaState[] = ["Breached", "Due soon", "On track"];
  const open = ms.filter((m) => !m.done).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.due.localeCompare(b.due));
  return open.length ? { state: open[0].state, milestone: open[0] } : { state: "Met", milestone: null };
}

export const caseAgeDays = (c: Claim, now: Date) => Math.max(0, Math.floor(((c.closedAt ? new Date(c.closedAt) : now).getTime() - new Date(c.reportedAt).getTime()) / DAY));

/* ── Evidence requests ── */

export const evidenceOverdue = (e: { status: string; dueAt: string }, now: Date) => e.status === "Open" && new Date(e.dueAt).getTime() < now.getTime();

/* ── Settlement and authority ── */

/** settlement = min(assessed, limit) − excess, never below zero. Declines settle at zero. */
export function settlement(outcome: Outcome, assessed: number, limit: number | null, excess: number) {
  if (outcome === "Decline") return { capped: 0, settlement: 0 };
  const capped = limit === null ? assessed : Math.min(assessed, limit);
  return { capped: round2(capped), settlement: round2(Math.max(0, capped - excess)) };
}

/** Why this person can't approve this payment (four-eyes and authority limits), or null. */
export function approvalBlock(u: User, p: PaymentDraft): string | null {
  if (p.createdBy === u.id) return "You drafted this payment — a different person must approve it";
  if (u.authority <= 0) return "Your role doesn't carry payment authority";
  if (p.amount > u.authority) return `${gbp(p.amount)} is over your approval authority of ${money(u.authority)} — it needs a claims manager`;
  return null;
}

/** What still stands in the way of recording a decision. */
export function decisionBlockers(s: S, c: Claim, outcome: Outcome): string[] {
  const out: string[] = [];
  const openEv = s.evidence.filter((e) => e.claimId === c.id && e.status === "Open");
  if (openEv.length && outcome !== "Decline") out.push(`${openEv.length} evidence request${openEv.length === 1 ? " is" : "s are"} still open (${openEv[0].label})`);
  const openFlags = s.flags.filter((f) => f.claimId === c.id && f.status === "Open");
  if (openFlags.length) out.push(`${openFlags.length} review flag${openFlags.length === 1 ? " needs" : "s need"} reviewing (${openFlags[0].label.toLowerCase()})`);
  if (s.flags.some((f) => f.claimId === c.id && f.status === "Referred")) out.push("The claim is referred for investigation — wait for the outcome");
  const unreviewed = claimDocs(s, c.id).filter((d) => d.extraction && !d.extraction.reviewedAt);
  if (unreviewed.length) out.push(`${unreviewed.length} document${unreviewed.length === 1 ? " has" : "s have"} extracted data waiting for review (${unreviewed[0].ref})`);
  if (outcome !== "Decline") {
    const missing = c.checklist.filter((i) => i.required && i.status === "Outstanding");
    if (missing.length) out.push(`Required evidence outstanding: ${missing.map((m) => m.label.toLowerCase()).join("; ")}`);
  }
  if (c.decisionId && s.decisions.find((d) => d.id === c.decisionId)?.status !== "Returned") out.push("A decision is already recorded");
  return out;
}

/* ── Next steps (the only actions the case summary may recommend) ── */

export interface NextStep {
  id: string;
  label: string;
  why: string;
}

export function nextSteps(s: S, c: Claim, now: Date): NextStep[] {
  if (!isOpen(c)) return [];
  const out: NextStep[] = [];
  if (!c.handlerId) out.push({ id: "assign", label: "Assign a handler", why: "Nobody owns the case yet" });
  if (!c.acknowledgedAt) out.push({ id: "acknowledge", label: "Acknowledge the claim", why: `Acknowledgement is due within ${s.settings.acknowledgeHours} hours` });
  const docs = claimDocs(s, c.id);
  const unread = docs.filter((d) => d.readable && d.kind !== "Photo" && !d.extraction);
  if (unread.length) out.push({ id: "extract_documents", label: "Extract the new documents", why: `${unread.length} document${unread.length === 1 ? "" : "s"} not read yet (${unread[0].ref})` });
  const unreviewed = docs.filter((d) => d.extraction && !d.extraction.reviewedAt);
  if (unreviewed.length) out.push({ id: "review_extraction", label: "Check the extracted fields", why: `${unreviewed.length} document${unreviewed.length === 1 ? "" : "s"} waiting for review` });
  const openFlags = s.flags.filter((f) => f.claimId === c.id && f.status === "Open");
  if (openFlags.length) out.push({ id: "review_flags", label: "Review the flags", why: `${openFlags.length} open: ${openFlags.map((f) => f.label.toLowerCase()).join("; ")}` });
  const missing = c.checklist.filter((i) => i.required && i.status === "Outstanding" && !s.evidence.some((e) => e.claimId === c.id && e.item === i.key && e.status === "Open"));
  if (missing.length) out.push({ id: "request_evidence", label: "Request the missing evidence", why: missing.map((m) => m.label).join("; ") });
  const overdue = s.evidence.filter((e) => e.claimId === c.id && evidenceOverdue(e, now));
  if (overdue.length) out.push({ id: "chase_evidence", label: "Chase overdue evidence", why: `${overdue[0].label} was due ${fmtDate(overdue[0].dueAt)}` });
  const dec = s.decisions.find((d) => d.id === c.decisionId);
  if ((!dec || dec.status === "Returned") && !out.some((o) => ["review_flags", "review_extraction", "request_evidence", "extract_documents"].includes(o.id)) && !s.evidence.some((e) => e.claimId === c.id && e.status === "Open")) out.push({ id: "record_decision", label: "Record a decision", why: "The evidence and checks are complete" });
  if (dec && dec.outcome !== "Decline" && dec.settlement > 0 && !s.payments.some((p) => p.claimId === c.id && p.status !== "Cancelled" && p.status !== "Rejected")) out.push({ id: "draft_payment", label: "Draft the settlement payment", why: `${gbp(dec.settlement)} agreed` });
  if (s.payments.some((p) => p.claimId === c.id && p.status === "Pending approval")) out.push({ id: "await_approval", label: "Wait for payment approval", why: "A payment is with an approver" });
  if (dec?.status === "Pending review") out.push({ id: "await_review", label: "Wait for the compliance review", why: "The decline is being reviewed before the customer is told" });
  if (s.payments.some((p) => p.claimId === c.id && p.status === "Released") && !s.payments.some((p) => p.claimId === c.id && (p.status === "Pending approval" || p.status === "Approved"))) out.push({ id: "close", label: "Close the claim", why: "Settlement paid" });
  return out;
}

/* ── First notice parsing (rules used by the intake assistant and its fallback) ── */

export interface FnolParse {
  type: ClaimType | null;
  product: Product | null;
  incidentDate: string | null;
  dateError: string | null;
  incidentTime: string | null;
  location: string;
  thirdParty: ThirdParty | null;
  injuries: boolean | null;
  policeRef: string | null;
  estimate: number | null;
  vehicleReg: string | null;
  emergency: boolean;
  matched: string[];
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const TYPE_ORDER: ClaimType[] = ["motor_theft", "windscreen", "motor_collision", "home_theft", "escape_of_water", "storm", "home_accidental", "travel_medical", "travel_cancellation", "baggage"];

export function parseIncidentDate(text: string, now: Date): { date: string | null; error: string | null } {
  const t = text.toLowerCase();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let d: Date | null = null;
  let m: RegExpMatchArray | null;
  if (/\b(today|this (morning|afternoon|evening)|earlier today|tonight)\b/.test(t)) d = today;
  else if (/\b(yesterday|last night)\b/.test(t)) d = addDays(today, -1);
  else if ((m = t.match(/\b(\d+|a|one|two|three|four|five|six) (days?|weeks?) ago\b/))) {
    const nums: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const n = nums[m[1]] ?? Number(m[1]);
    d = addDays(today, -n * (m[2].startsWith("week") ? 7 : 1));
  } else if ((m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?(?: of)? (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:,? (\d{4}))?\b/)) || (m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?\b/))) {
    const [day, mon] = /^\d/.test(m[1]) ? [Number(m[1]), m[2]] : [Number(m[2]), m[1]];
    const year = m[3] ? Number(m[3]) : now.getFullYear();
    d = new Date(year, MONTHS.indexOf(mon), day);
    if (!m[3] && d > today) d = new Date(year - 1, MONTHS.indexOf(mon), day);
  } else if ((m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
    const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : now.getFullYear();
    d = new Date(year, Number(m[2]) - 1, Number(m[1]));
  } else if ((m = t.match(/\b(?:last|on|this past) (monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/)) || (m = t.match(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/))) {
    const target = WEEKDAYS.findIndex((w) => w.toLowerCase() === m![1]);
    let back = (today.getDay() - target + 7) % 7;
    if (back === 0) back = 7;
    d = addDays(today, -back);
  }
  if (!d || Number.isNaN(d.getTime())) return { date: null, error: null };
  if (d > today) return { date: null, error: "The incident date can't be in the future" };
  if (daysBetween(d, today) > 730) return { date: null, error: "That date is more than two years ago — please check it" };
  return { date: isoDate(d), error: null };
}

export function parseFnol(text: string, now: Date, products: Product[] = ["Motor", "Home", "Travel"]): FnolParse {
  const matched: string[] = [];
  let type: ClaimType | null = null;
  for (const k of TYPE_ORDER) {
    const def = CLAIM_TYPES[k];
    if (!products.includes(def.product)) continue;
    const m = text.match(def.words);
    if (m) {
      type = k;
      matched.push(m[0]);
      break;
    }
  }
  const { date, error } = parseIncidentDate(text, now);
  let time: string | null = null;
  const t1 = text.match(/\b(\d{1,2})[:.](\d{2})\s*(am|pm)?\b/i);
  const t2 = t1 ? null : text.match(/\b(\d{1,2})\s*(am|pm)\b/i);
  if (t1 || t2) {
    let h = Number((t1 ?? t2)![1]);
    const mins = t1 ? Number(t1[2]) : 0;
    const ap = ((t1 ? t1[3] : t2![2]) ?? "").toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (h < 24 && mins < 60) time = `${String(h).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
  }
  const loc = text.match(/\b(?:on|at|near|in|outside) (?:the )?((?:[A-Z][\w'’-]*\s)+(?:Road|Street|Lane|Avenue|Way|Drive|Hill|Park|Roundabout|Car Park|Station|Airport|Centre|Square|Parade|Row)(?:,? (?:in )?[A-Z][a-z]+)?)/);
  const regs = [...text.toUpperCase().matchAll(/\b([A-Z]{2}\d{2} ?[A-Z]{3})\b/g)].map((m) => m[1]);
  const otherReg = text.match(/\b(?:other|their|his|her|the van'?s?|the car'?s?) (?:reg(?:istration)?|number plate)(?: (?:was|is|number))?:? ([A-Z]{2}\d{2} ?[A-Z]{3})\b/i)?.[1]?.toUpperCase() ?? null;
  const myReg = text.match(/\b(?:my|our) (?:car|van|vehicle)(?:'s)? (?:reg(?:istration)?|number plate)?(?: is| was)?:? ?\(?([A-Z]{2}\d{2} ?[A-Z]{3})\b/i)?.[1]?.toUpperCase() ?? null;
  const name = text.match(/\b(?:other driver|driver)(?: was| is|,| called| named)? ([A-Z][a-z]+ [A-Z][a-z]+)\b/)?.[1] ?? null;
  const insurer = text.match(/\binsured (?:with|by) ([A-Z][\w&]*(?: [A-Z][\w&]*)*)/)?.[1] ?? null;
  const tpInvolved = /\b(other driver|another (car|van|vehicle|driver)|a (van|car|lorry|bus|taxi) (hit|drove|went|reversed)|third party|their insur|hit me|into the back of me|into the back of my)\b/i.test(text);
  const third: ThirdParty | null = tpInvolved || otherReg || name ? { name: name ?? "", reg: otherReg ?? regs.find((r) => r !== myReg) ?? "", insurer: insurer ?? "" } : null;
  let injuries: boolean | null = null;
  if (/\b(no ?one|nobody|noone) (was |got )?(hurt|injured)|\bno injur|\bwasn'?t hurt|\bweren'?t hurt|\bunhurt\b|\bnot hurt\b/i.test(text)) injuries = false;
  else if (/\b(hurt|injur(ed|y|ies)|whiplash|ambulance|bleeding|a&e|broke (my|his|her) )/i.test(text) && type !== "travel_medical") injuries = true;
  const police = text.match(/\b(?:crime|police|incident) (?:ref(?:erence)?|number|no\.?)(?: is| was)?:? ?([A-Z0-9][A-Z0-9/-]{4,})/i)?.[1] ?? null;
  const est = text.match(/£\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?\s?(k)?/i);
  const estimate = est ? Number(est[1].replace(/,/g, "")) * (est[3] ? 1000 : 1) + (est[2] ? Number(est[2]) / 100 : 0) : null;
  const emergency = /\b(still (on fire|burning|flooding)|(is|it's) on fire|(there'?s|there is) a fire|fire (in|at) (my|the) \w+ (right )?now|flames|smell(s|ing)? gas|gas leak|someone (is )?(badly |seriously )?(hurt|injured) (now|right now)|trapped|unconscious|not breathing|water (is )?(still )?pouring)\b/i.test(text);
  return {
    type,
    product: type ? CLAIM_TYPES[type].product : null,
    incidentDate: date,
    dateError: error,
    incidentTime: time,
    location: loc ? loc[1].trim() : "",
    thirdParty: third,
    injuries,
    policeRef: police,
    estimate,
    vehicleReg: myReg,
    emergency,
    matched,
  };
}

/** Questions the first-notice assistant still needs answered. */
export function missingFor(p: FnolParse, hasPolicy: boolean): string[] {
  const out: string[] = [];
  if (!p.type) out.push("What happened — for example a collision, a leak, a burglary or a problem abroad?");
  if (!hasPolicy && p.type) out.push("Which policy is this about?");
  if (!p.incidentDate) out.push("When did it happen?");
  if (p.type && !p.location && p.product !== "Home") out.push("Where did it happen?");
  if (p.type === "motor_collision" && !p.thirdParty) out.push("Was another vehicle involved? If so, their registration and the driver's name.");
  if (p.type === "motor_collision" && p.injuries === null) out.push("Was anyone hurt?");
  if ((p.type === "home_theft" || p.type === "motor_theft" || p.type === "baggage") && !p.policeRef) out.push("Have you reported it to the police? Please give the crime reference.");
  return out;
}

export const complexityFor = (type: ClaimType, estimate: number | null, injuries: boolean, st: Settings): Complexity => {
  if (injuries) return "Complex";
  const base = CLAIM_TYPES[type].complexity;
  if (base === "Fast track" && estimate !== null && estimate > st.fastTrackLimit) return "Standard";
  if (base === "Standard" && estimate !== null && estimate <= st.fastTrackLimit / 2) return "Fast track";
  return base;
};

/** Claims routing: least-loaded handler for the line of business. */
export function routeHandler(s: S, product: Product): User | null {
  const hs = s.users.filter((u) => u.role === "handler" && u.lines.includes(product) && !u.deletedAt);
  if (!hs.length) return null;
  const load = (u: User) => s.claims.filter((c) => c.handlerId === u.id && isOpen(c)).length;
  return [...hs].sort((a, b) => load(a) - load(b) || a.name.localeCompare(b.name))[0];
}

export const sectionLabel = (k: keyof typeof SECTIONS) => SECTIONS[k].label;
export { daysBetween };
