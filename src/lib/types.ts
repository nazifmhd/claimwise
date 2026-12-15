// Domain model for the ClaimWise workspace. Every record carries a UUID, the
// workspace (tenant) id, timestamps and a soft-delete marker, mirroring the
// relational schema documented in docs/ARCHITECTURE.md.

export type Role = "admin" | "manager" | "handler" | "policy" | "service" | "compliance" | "customer";

export interface Rec {
  id: string;
  workspaceId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface User extends Rec {
  name: string;
  email: string;
  phone: string;
  role: Role;
  title: string;
  hue: number;
  customerId: string | null; // customer portal account
  /** Payment approval authority in pounds (0 = can't approve payments). */
  authority: number;
  /** Lines of business a handler is routed (claims routing). */
  lines: Product[];
}

/* ── Customers & policies ── */

export type Product = "Motor" | "Home" | "Travel";
export type ContactPref = "Email" | "SMS" | "Phone" | "Post";

export interface Address {
  line1: string;
  town: string;
  postcode: string;
}

export interface Customer extends Rec {
  ref: string; // C-10234
  name: string;
  email: string;
  phone: string;
  dob: string; // YYYY-MM-DD
  address: Address;
  contactPref: ContactPref;
  /** Extra care needed (bereavement, health, financial difficulty). Shown to staff only. */
  vulnerability: string | null;
  marketingOptIn: boolean;
  hue: number;
}

export type PolicyStatus = "Active" | "Renewal due" | "Lapsed" | "Cancelled";

export interface Vehicle {
  make: string;
  model: string;
  year: number;
  reg: string;
  cover: "Comprehensive" | "Third party, fire & theft" | "Third party only";
  drivers: string[]; // named drivers including the policyholder
  ncdYears: number;
}
export interface HomeRisk {
  address: Address;
  cover: "Buildings & contents" | "Buildings only" | "Contents only";
  bedrooms: number;
  buildingsSum: number;
  contentsSum: number;
  accidentalDamage: boolean;
}
export interface TravelRisk {
  cover: "Annual multi-trip" | "Single trip";
  region: "Europe" | "Worldwide";
  travellers: string[];
  tripFrom: string | null; // single trip only
  tripTo: string | null;
}

export interface Policy extends Rec {
  ref: string; // MTR-2026-104512
  customerId: string;
  product: Product;
  status: PolicyStatus;
  inception: string; // YYYY-MM-DD (start of the current term)
  renewal: string; // YYYY-MM-DD (end of the current term)
  firstIncepted: string; // first ever start date with us
  premium: number; // annual
  payment: "Annual" | "Monthly direct debit";
  cancelledOn: string | null;
  vehicle: Vehicle | null;
  home: HomeRisk | null;
  travel: TravelRisk | null;
  notes: string;
}

export type SectionKey =
  | "own_damage"
  | "fire_theft"
  | "third_party"
  | "windscreen"
  | "courtesy_car"
  | "escape_of_water"
  | "storm"
  | "home_theft"
  | "accidental_damage"
  | "medical"
  | "cancellation"
  | "baggage";

/** One cover section on a policy (policy_coverages). */
export interface Coverage extends Rec {
  policyId: string;
  section: SectionKey;
  label: string;
  included: boolean;
  limit: number | null; // null = market value / unlimited for third party
  excess: number;
}

/* ── Claims ── */

export type ClaimType =
  | "motor_collision"
  | "motor_theft"
  | "windscreen"
  | "escape_of_water"
  | "storm"
  | "home_theft"
  | "home_accidental"
  | "travel_medical"
  | "travel_cancellation"
  | "baggage";

export type ClaimStatus = "New" | "Assessing" | "Awaiting evidence" | "Referred" | "Decision review" | "Settling" | "Closed" | "Withdrawn";
export type Complexity = "Fast track" | "Standard" | "Complex";
export type Channel = "Portal" | "Phone" | "Email" | "Broker";

export interface ChecklistItem {
  key: string;
  label: string;
  required: boolean;
  status: "Outstanding" | "Received" | "Waived";
  docIds: string[];
  note: string | null;
}

export interface ThirdParty {
  name: string;
  reg: string;
  insurer: string;
}

export interface Claim extends Rec {
  ref: string; // CLM-58231
  customerId: string;
  policyId: string;
  product: Product;
  type: ClaimType;
  section: SectionKey;
  status: ClaimStatus;
  complexity: Complexity;
  channel: Channel;
  incidentDate: string; // YYYY-MM-DD
  incidentTime: string | null; // HH:MM
  location: string;
  description: string;
  estimate: number | null; // what the customer thinks it will cost
  thirdParty: ThirdParty | null;
  injuries: boolean;
  policeRef: string | null;
  driver: string | null; // motor: who was driving
  vehicleReg: string | null; // motor: vehicle involved
  fnolStartedAt: string; // when the first-notice form or assistant was opened
  reportedAt: string; // when it was submitted
  acknowledgedAt: string | null;
  firstContactAt: string | null;
  handlerId: string | null;
  checklist: ChecklistItem[];
  reserve: number;
  reserveHistory: { at: string; by: string | null; amount: number; reason: string }[];
  decisionId: string | null;
  closedAt: string | null;
  outcome: "Settled" | "Declined" | "Withdrawn" | "No payment" | null;
  intakeRunId: string | null;
  /** Days the decision clock was paused waiting for the customer. */
  pausedDays: number;
  pausedSince: string | null;
}

export type EventKind = "status" | "note" | "document" | "evidence" | "flag" | "decision" | "payment" | "communication" | "assignment" | "ai" | "reserve";

/** Case timeline (claim_events). */
export interface ClaimEvent extends Rec {
  claimId: string;
  at: string;
  by: string | null; // null = system
  kind: EventKind;
  text: string;
  customerVisible: boolean;
}

/* ── Documents & extraction ── */

export type DocKind =
  | "Repair invoice"
  | "Repair estimate"
  | "Incident report"
  | "Police report"
  | "Photo"
  | "Plumber's report"
  | "Medical report"
  | "Receipt"
  | "Booking confirmation"
  | "Cancellation invoice"
  | "Other";

export type PhotoScene = "car-rear" | "car-front" | "car-side" | "windscreen" | "ceiling-leak" | "kitchen-water" | "fence-down" | "roof-tiles" | "broken-window" | "suitcase" | "laptop" | "receipt-photo";

export type FieldStatus = "Needs review" | "Accepted" | "Corrected" | "Not found";

/** One extracted value (extracted_fields). */
export interface ExtractedField {
  key: string;
  label: string;
  value: string;
  /** What the extractor read before any correction. */
  original: string;
  confidence: number; // 0–1
  quote: string; // exact OCR text it was read from
  status: FieldStatus;
}

export interface Extraction {
  runId: string | null;
  at: string;
  engine: "ai" | "rules";
  fields: ExtractedField[];
  reviewedBy: string | null;
  reviewedAt: string | null;
}

export interface DocumentRec extends Rec {
  ref: string; // DOC-70412
  claimId: string;
  kind: DocKind;
  title: string;
  filename: string;
  source: "Customer portal" | "Staff upload" | "Email" | "Repairer";
  uploadedBy: string | null;
  /** The page as a person sees it (rendered in the viewer). Empty for photos. */
  text: string;
  /** The text layer the OCR produced — what extraction reads, misreads included. */
  ocr: string;
  scanned: boolean; // a scanned / photographed page rather than a digital PDF
  photo: { scene: PhotoScene; taken: string } | null;
  dataUrl: string | null; // an image the user uploaded
  readable: boolean; // false for files the extractor can't read
  extraction: Extraction | null;
  /** Checklist item this document satisfies, if any. */
  checklistKey: string | null;
}

/* ── Evidence, review flags, assignment, decisions, payments ── */

export interface EvidenceRequest extends Rec {
  ref: string; // EV-3104
  claimId: string;
  item: string; // checklist key
  label: string;
  message: string;
  requestedBy: string | null;
  requestedAt: string;
  dueAt: string;
  status: "Open" | "Received" | "Waived" | "Cancelled";
  receivedAt: string | null;
  docIds: string[];
  reminders: string[]; // timestamps
}

export type FlagRule = "duplicate_invoice" | "invoice_before_incident" | "invoice_arithmetic" | "amount_above_invoice" | "early_claim" | "claim_frequency" | "late_notification" | "details_mismatch" | "photo_before_incident" | "shared_bank_account";

export interface ReviewFlag extends Rec {
  ref: string; // FLG-2207
  claimId: string;
  rule: FlagRule;
  key: string; // de-duplication key (rule + subject)
  label: string;
  severity: "Low" | "Medium" | "High";
  weight: number;
  explanation: string;
  evidence: { label: string; claimId?: string; docId?: string }[];
  status: "Open" | "Explained" | "Referred";
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

/** Who has held the case (case_assignments). */
export interface Assignment extends Rec {
  claimId: string;
  userId: string;
  assignedBy: string | null; // null = routing rule
  at: string;
  endedAt: string | null;
  reason: string;
}

export type Outcome = "Accept" | "Partial" | "Decline";

export interface Decision extends Rec {
  claimId: string;
  outcome: Outcome;
  reason: string;
  basis: string; // policy wording / section relied on
  assessed: number; // assessed loss
  limit: number | null;
  excess: number;
  settlement: number; // calculated by the rules
  decidedBy: string;
  decidedAt: string;
  status: "Recorded" | "Pending review" | "Approved" | "Returned";
  reviewerId: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  /** The outcome an assistant suggested, if one did (for the override rate). */
  aiSuggested: Outcome | null;
}

export type PaymentStatus = "Draft" | "Pending approval" | "Approved" | "Rejected" | "Released" | "Cancelled";

export interface PaymentDraft extends Rec {
  ref: string; // PAY-41027
  claimId: string;
  payee: string;
  payeeType: "Customer" | "Repairer" | "Supplier";
  method: "Bank transfer" | "Cheque";
  sortCode: string; // masked
  account: string; // masked
  amount: number;
  breakdown: { assessed: number; excess: number; limit: number | null };
  createdBy: string;
  status: PaymentStatus;
  approvalId: string | null;
  releasedAt: string | null;
  bankRef: string | null;
  recon: "Unreconciled" | "Matched" | "Exception";
  reconNote: string | null;
}

export interface Approval extends Rec {
  ref: string; // APR-9012
  subject: "payment" | "decision";
  subjectId: string;
  claimId: string;
  amount: number | null;
  requestedBy: string;
  requestedAt: string;
  /** Who may decide: a manager-level authority for payments, compliance for declines. */
  route: "authority" | "compliance";
  status: "Pending" | "Approved" | "Rejected" | "Returned";
  decidedBy: string | null;
  decidedAt: string | null;
  note: string | null;
}

export interface Communication extends Rec {
  ref: string; // MSG-8801
  claimId: string | null;
  customerId: string;
  channel: "Email" | "SMS" | "Portal" | "Letter" | "Phone note";
  direction: "Out" | "In";
  template: string;
  subject: string;
  body: string;
  by: string | null;
  at: string;
  status: "Sent" | "Delivered" | "Received" | "Logged";
}

/* ── AI ── */

export type AgentKey = "intake" | "extract" | "summary" | "anomaly" | "status";
export type AiRunKind = "suggestion" | "draft" | "completed" | "awaiting-approval";

export interface Citation {
  id: string;
  title: string;
}

export interface IntakeDraft {
  type: ClaimType | null;
  policyId: string | null;
  incidentDate: string | null;
  incidentTime: string | null;
  location: string;
  summary: string;
  thirdParty: ThirdParty | null;
  injuries: boolean;
  policeRef: string | null;
  estimate: number | null;
  vehicleReg: string | null;
}

export interface FlagExplanation {
  flagId: string;
  ref: string;
  label: string;
  explanation: string;
  checks: string[];
}

export interface AgentOutput {
  answer: string;
  confidence: "high" | "medium" | "low";
  citations: Citation[];
  handoff: { needed: boolean; to: string | null; reason: string | null };
  intake?: IntakeDraft | null;
  missing?: string[];
  checklist?: { key: string; label: string; required: boolean }[];
  fields?: ExtractedField[];
  keyFacts?: string[];
  openItems?: string[];
  nextStep?: { id: string; label: string } | null;
  flags?: FlagExplanation[];
  referral?: { suggested: boolean; score: number; band: string } | null;
  claims?: { ref: string; status: string }[];
}

export interface AiRun extends Rec {
  traceId: string;
  agent: AgentKey;
  actorId: string | null;
  prompt: string;
  output: AgentOutput;
  mode: "live" | "offline";
  model: string;
  latencyMs: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  validation: "passed" | "repaired" | "failed";
  kind: AiRunKind;
  approval: "pending" | "approved" | "dismissed" | null;
  /** What a person did with the output: kept it, changed it or rejected it. */
  outcome: "accepted" | "modified" | "rejected" | null;
  feedback: "up" | "down" | null;
  error: string | null;
  subject?: string;
  tools: string[];
}

export interface AuditEvent extends Rec {
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  detail: string;
}

/** Month-end history for trends (seeded for the past year). */
export interface MonthStat {
  month: string; // YYYY-MM
  opened: number;
  closed: number;
  fnolMinutes: number;
  correctionPct: number;
  avgAgeDays: number;
  evidenceDays: number;
  slaPct: number;
  overridePct: number;
  paid: number;
  flags: Record<FlagRule, number>;
}

export interface Settings {
  organisation: string;
  shortName: string;
  productName: string;
  primary: string;
  accent: string;
  supportEmail: string;
  contactPhone: string;
  acknowledgeHours: number;
  firstContactDays: number;
  decisionDays: Record<Complexity, number>;
  evidenceDays: number;
  reminderDays: number;
  paymentDays: number;
  lateNotificationDays: number;
  fastTrackLimit: number;
  confidenceThreshold: number; // 0–1: below this an extracted value needs review
  referralScore: number; // flag score at which a referral is suggested
  earlyClaimDays: number;
  retentionYears: number;
  tourEnabled: boolean;
}

export interface ClaimState {
  workspaceId: string;
  seededAt: string;
  clock: { anchor: string; startedAt: number };
  settings: Settings;
  users: User[];
  customers: Customer[];
  policies: Policy[];
  coverages: Coverage[];
  claims: Claim[];
  events: ClaimEvent[];
  documents: DocumentRec[];
  evidence: EvidenceRequest[];
  flags: ReviewFlag[];
  assignments: Assignment[];
  decisions: Decision[];
  payments: PaymentDraft[];
  approvals: Approval[];
  comms: Communication[];
  aiRuns: AiRun[];
  audit: AuditEvent[];
  history: MonthStat[];
}
