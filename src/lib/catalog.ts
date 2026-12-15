// Configuration the rules read: products and their cover sections, claim
// types with their evidence checklists, the document field definitions used
// for extraction, review-flag rules and message templates.

import type { ClaimType, Complexity, DocKind, FlagRule, Product, SectionKey } from "./types";

export const PRODUCTS: Record<Product, { prefix: string; label: string; colour: string }> = {
  Motor: { prefix: "MTR", label: "Motor", colour: "#2f5d9e" },
  Home: { prefix: "HOM", label: "Home", colour: "#0f7a5c" },
  Travel: { prefix: "TRV", label: "Travel", colour: "#8a5a12" },
};

export const SECTIONS: Record<SectionKey, { label: string; product: Product }> = {
  own_damage: { label: "Accidental damage to your vehicle", product: "Motor" },
  fire_theft: { label: "Fire and theft", product: "Motor" },
  third_party: { label: "Third-party liability", product: "Motor" },
  windscreen: { label: "Windscreen and glass", product: "Motor" },
  courtesy_car: { label: "Courtesy car", product: "Motor" },
  escape_of_water: { label: "Escape of water", product: "Home" },
  storm: { label: "Storm and flood", product: "Home" },
  home_theft: { label: "Theft and attempted theft", product: "Home" },
  accidental_damage: { label: "Accidental damage", product: "Home" },
  medical: { label: "Emergency medical expenses", product: "Travel" },
  cancellation: { label: "Cancellation and cutting short", product: "Travel" },
  baggage: { label: "Personal belongings and baggage", product: "Travel" },
};

export interface EvidenceDef {
  key: string;
  label: string;
  required: boolean;
  kinds: DocKind[]; // document kinds that satisfy the item
}

export interface ClaimTypeDef {
  key: ClaimType;
  label: string;
  short: string;
  product: Product;
  section: SectionKey;
  complexity: Complexity;
  evidence: EvidenceDef[];
  /** Words a customer uses for this kind of loss (first-notice parsing). */
  words: RegExp;
}

const photos = (label = "Photos of the damage"): EvidenceDef => ({ key: "photos", label, required: true, kinds: ["Photo"] });

export const CLAIM_TYPES: Record<ClaimType, ClaimTypeDef> = {
  motor_collision: {
    key: "motor_collision",
    label: "Accident or collision",
    short: "Collision",
    product: "Motor",
    section: "own_damage",
    complexity: "Standard",
    evidence: [photos(), { key: "repair_cost", label: "Repair estimate or invoice", required: true, kinds: ["Repair estimate", "Repair invoice"] }, { key: "incident_report", label: "Signed incident report", required: true, kinds: ["Incident report"] }, { key: "police", label: "Police reference (if police attended)", required: false, kinds: ["Police report"] }],
    words: /\b(crash(ed)?|collision|collided|accident|bump(ed)?|hit (me|my|the back|from behind|into)|drove into|reversed into|rear[- ]ended|went into the back|shunt(ed)?|scrap(e|ed)|dent(ed)?)\b/i,
  },
  motor_theft: {
    key: "motor_theft",
    label: "Theft of vehicle",
    short: "Vehicle theft",
    product: "Motor",
    section: "fire_theft",
    complexity: "Complex",
    evidence: [{ key: "police", label: "Police crime reference", required: true, kinds: ["Police report"] }, { key: "keys", label: "Both sets of keys (photo)", required: true, kinds: ["Photo"] }, { key: "ownership", label: "Proof of purchase or V5C", required: true, kinds: ["Receipt", "Other"] }],
    words: /\b(car|vehicle|van|motorbike)\b[^.]{0,40}\b(stolen|nicked|taken|gone)\b|\bstole my (car|van|vehicle)\b/i,
  },
  windscreen: {
    key: "windscreen",
    label: "Windscreen or glass damage",
    short: "Windscreen",
    product: "Motor",
    section: "windscreen",
    complexity: "Fast track",
    evidence: [photos("Photo of the glass damage"), { key: "repair_cost", label: "Glass repair invoice", required: true, kinds: ["Repair invoice", "Repair estimate"] }],
    words: /\b(windscreen|windshield|wind screen|chip(ped)?|crack(ed)? (glass|screen)|side window|rear window)\b/i,
  },
  escape_of_water: {
    key: "escape_of_water",
    label: "Escape of water",
    short: "Escape of water",
    product: "Home",
    section: "escape_of_water",
    complexity: "Standard",
    evidence: [photos(), { key: "trace", label: "Plumber's report (cause of the leak)", required: true, kinds: ["Plumber's report"] }, { key: "repair_cost", label: "Repair estimate or invoice", required: true, kinds: ["Repair estimate", "Repair invoice"] }],
    words: /\b(leak(ing|ed)?|burst|pipe|water (is |was )?(came|coming|pouring|through|damage|leaking)|flood(ed)? (the|my) (kitchen|bathroom|ceiling)|ceiling (collapsed|stain)|dripping through)\b/i,
  },
  storm: {
    key: "storm",
    label: "Storm damage",
    short: "Storm",
    product: "Home",
    section: "storm",
    complexity: "Standard",
    evidence: [photos(), { key: "repair_cost", label: "Repair estimate", required: true, kinds: ["Repair estimate", "Repair invoice"] }],
    words: /\b(storm|gale|high winds?|wind blew|blown (down|off)|tiles? (off|blown)|fence (down|blew|blown)|hail|lightning)\b/i,
  },
  home_theft: {
    key: "home_theft",
    label: "Theft or burglary",
    short: "Burglary",
    product: "Home",
    section: "home_theft",
    complexity: "Complex",
    evidence: [{ key: "police", label: "Police crime reference", required: true, kinds: ["Police report"] }, { key: "ownership", label: "Receipts or proof of ownership", required: true, kinds: ["Receipt"] }, photos("Photos of the point of entry")],
    words: /\b(burgl(ary|ed|ar)|broke(n)? in|break[- ]in|stolen from (my|the) (home|house|flat)|someone (got|came) in)\b/i,
  },
  home_accidental: {
    key: "home_accidental",
    label: "Accidental damage at home",
    short: "Accidental damage",
    product: "Home",
    section: "accidental_damage",
    complexity: "Fast track",
    evidence: [photos(), { key: "repair_cost", label: "Repair or replacement quote", required: true, kinds: ["Repair estimate", "Receipt", "Repair invoice"] }],
    words: /\b(dropped|spilled|spilt|knocked over|smashed (my|the) (tv|television|laptop)|accidentally (broke|damaged)|cracked (the|my) (hob|sink|basin))\b/i,
  },
  travel_medical: {
    key: "travel_medical",
    label: "Medical treatment abroad",
    short: "Medical abroad",
    product: "Travel",
    section: "medical",
    complexity: "Complex",
    evidence: [{ key: "medical", label: "Medical report or hospital invoice", required: true, kinds: ["Medical report"] }, { key: "booking", label: "Booking confirmation", required: true, kinds: ["Booking confirmation"] }, { key: "receipts", label: "Receipts for costs paid", required: false, kinds: ["Receipt"] }],
    words: /\b(hospital|doctor|clinic|ill|sick|injur(ed|y)|broke my (arm|leg|wrist|ankle)|medical|ambulance|a&e)\b[^.]{0,60}\b(abroad|holiday|trip|spain|france|italy|portugal|greece|overseas)\b|\b(abroad|holiday|trip)\b[^.]{0,60}\b(hospital|doctor|clinic|medical)\b/i,
  },
  travel_cancellation: {
    key: "travel_cancellation",
    label: "Trip cancellation",
    short: "Cancellation",
    product: "Travel",
    section: "cancellation",
    complexity: "Standard",
    evidence: [{ key: "booking", label: "Booking confirmation", required: true, kinds: ["Booking confirmation"] }, { key: "cancellation", label: "Cancellation invoice from the provider", required: true, kinds: ["Cancellation invoice"] }, { key: "reason", label: "Evidence of the reason (e.g. medical certificate)", required: true, kinds: ["Medical report", "Other"] }],
    words: /\b(cancel(led|ling)?|couldn'?t go|had to call off|trip (off|cancelled))\b[^.]{0,60}\b(trip|holiday|flight|booking)\b|\b(trip|holiday|flight)\b[^.]{0,40}\bcancel/i,
  },
  baggage: {
    key: "baggage",
    label: "Lost or stolen baggage",
    short: "Baggage",
    product: "Travel",
    section: "baggage",
    complexity: "Fast track",
    evidence: [{ key: "report", label: "Airline property report or police report", required: true, kinds: ["Police report", "Other"] }, { key: "ownership", label: "Receipts for the items", required: true, kinds: ["Receipt"] }, { key: "booking", label: "Booking confirmation", required: true, kinds: ["Booking confirmation"] }],
    words: /\b(suitcase|luggage|baggage|bag)\b[^.]{0,50}\b(lost|stolen|missing|never arrived|didn'?t arrive|delayed)\b|\b(lost|stolen)\b[^.]{0,30}\b(suitcase|luggage|baggage|passport|wallet|phone|camera)\b/i,
  },
};

export const typesFor = (p: Product) => Object.values(CLAIM_TYPES).filter((t) => t.product === p);

/* ── Extraction field definitions ── */

export type FieldFormat = "money" | "date" | "reg" | "ref" | "text" | "datetime";
export interface FieldDef {
  key: string;
  label: string;
  re: RegExp;
  format: FieldFormat;
  /** Read from a handwritten box on a scanned form (lower confidence). */
  handwritten?: boolean;
}

const money = (label: string) => new RegExp(`${label}\\s+(£\\S+)`);

const INVOICE: FieldDef[] = [
  { key: "supplier", label: "Supplier", re: /^([^\n]+)\n/, format: "text" },
  { key: "invoice_number", label: "Invoice number", re: /Invoice number: ([A-Z0-9][A-Z0-9-]+)/, format: "ref" },
  { key: "invoice_date", label: "Invoice date", re: /Invoice date: (\d{1,2} [A-Z][a-z]{2} \d{4})/, format: "date" },
  { key: "customer", label: "Customer", re: /Customer: ([^\n]+)/, format: "text" },
  { key: "vehicle_reg", label: "Vehicle registration", re: /reg ([A-Z0-9]{2,4} ?[A-Z0-9]{3})\b/, format: "reg" },
  { key: "property", label: "Property", re: /Property: ([^\n]+)/, format: "text" },
  { key: "net", label: "Net amount", re: money("Net"), format: "money" },
  { key: "vat", label: "VAT", re: money("VAT @ 20%"), format: "money" },
  { key: "total", label: "Total", re: money("Total due"), format: "money" },
  { key: "bank", label: "Bank details", re: /Sort code ([\d-]+) · Account (\d+)/, format: "text" },
];
const ESTIMATE: FieldDef[] = [
  { key: "supplier", label: "Supplier", re: /^([^\n]+)\n/, format: "text" },
  { key: "estimate_number", label: "Estimate number", re: /Estimate number: ([A-Z0-9-]+)/, format: "ref" },
  { key: "estimate_date", label: "Estimate date", re: /Date: (\d{1,2} [A-Z][a-z]{2} \d{4})/, format: "date" },
  { key: "vehicle_reg", label: "Vehicle registration", re: /reg ([A-Z0-9]{2,4} ?[A-Z0-9]{3})\b/, format: "reg" },
  { key: "property", label: "Property", re: /Property: ([^\n]+)/, format: "text" },
  { key: "total", label: "Estimated total", re: money("Estimated total \\(inc VAT\\)"), format: "money" },
];
const INCIDENT: FieldDef[] = [
  { key: "policyholder", label: "Policyholder", re: /Policyholder: ✎ ([^\n]+)/, format: "text", handwritten: true },
  { key: "policy_number", label: "Policy number", re: /Policy number: ✎ ([^\n]+)/, format: "ref", handwritten: true },
  { key: "incident_date", label: "Date of incident", re: /Date of incident: ✎ (\S+)/, format: "date", handwritten: true },
  { key: "incident_time", label: "Time", re: /Time: ✎ (\S+)/, format: "text", handwritten: true },
  { key: "location", label: "Location", re: /Location: ✎ ([^\n]+)/, format: "text", handwritten: true },
  { key: "vehicle_reg", label: "Your vehicle", re: /Your vehicle registration: ✎ ([^\n]+)/, format: "reg", handwritten: true },
  { key: "driver", label: "Driver", re: /Driver at the time: ✎ ([^\n]+)/, format: "text", handwritten: true },
  { key: "other_reg", label: "Other vehicle", re: /Other vehicle registration: ✎ (\S+(?: \S+)?)/, format: "reg", handwritten: true },
  { key: "other_driver", label: "Other driver", re: /Other driver: ✎ ([^\n]+)/, format: "text", handwritten: true },
  { key: "police", label: "Police / crime ref", re: /crime reference: ✎ ([^\n]+)/, format: "text", handwritten: true },
  { key: "injuries", label: "Injuries", re: /Injuries: ✎ ([^\n]+)/, format: "text", handwritten: true },
];
const POLICE: FieldDef[] = [
  { key: "force", label: "Police force", re: /^([^\n]+POLICE[^\n]*)\n/, format: "text" },
  { key: "crime_ref", label: "Crime reference", re: /Crime reference: ([A-Z0-9/-]+)/, format: "ref" },
  { key: "reported", label: "Date reported", re: /Date reported: (\d{1,2} [A-Z][a-z]{2} \d{4})/, format: "date" },
  { key: "offence", label: "Offence", re: /Offence: ([^\n]+)/, format: "text" },
  { key: "location", label: "Location", re: /Location: ([^\n]+)/, format: "text" },
];
const PLUMBER: FieldDef[] = [
  { key: "contractor", label: "Contractor", re: /^([^\n]+)\n/, format: "text" },
  { key: "report_date", label: "Date of visit", re: /Date of visit: (\d{1,2} [A-Z][a-z]{2} \d{4})/, format: "date" },
  { key: "property", label: "Property", re: /Property: ([^\n]+)/, format: "text" },
  { key: "cause", label: "Cause found", re: /Cause: ([^\n]+)/, format: "text" },
  { key: "repaired", label: "Leak repaired", re: /Leak repaired: ([^\n]+)/, format: "text" },
];
const MEDICAL: FieldDef[] = [
  { key: "provider", label: "Hospital / clinic", re: /^([^\n]+)\n/, format: "text" },
  { key: "patient", label: "Patient", re: /Patient: ([^\n]+)/, format: "text" },
  { key: "admitted", label: "Date of treatment", re: /Date of treatment: (\d{1,2} [A-Z][a-z]{2} \d{4})/, format: "date" },
  { key: "diagnosis", label: "Diagnosis", re: /Diagnosis: ([^\n]+)/, format: "text" },
  { key: "total", label: "Total charged", re: money("Total charged"), format: "money" },
];
const RECEIPT: FieldDef[] = [
  { key: "retailer", label: "Retailer", re: /^([^\n]+)\n/, format: "text" },
  { key: "date", label: "Date of purchase", re: /Date: (\d{1,2} [A-Z][a-z]{2} \d{4})/, format: "date" },
  { key: "item", label: "Item", re: /Item: ([^\n]+)/, format: "text" },
  { key: "total", label: "Amount paid", re: money("Total paid"), format: "money" },
];
const BOOKING: FieldDef[] = [
  { key: "provider", label: "Travel provider", re: /^([^\n]+)\n/, format: "text" },
  { key: "booking_ref", label: "Booking reference", re: /Booking reference: ([A-Z0-9-]+)/, format: "ref" },
  { key: "travellers", label: "Travellers", re: /Travellers: ([^\n]+)/, format: "text" },
  { key: "destination", label: "Destination", re: /Destination: ([^\n]+)/, format: "text" },
  { key: "depart", label: "Departure", re: /Departure: (\d{1,2} [A-Z][a-z]{2} \d{4})/, format: "date" },
  { key: "return", label: "Return", re: /Return: (\d{1,2} [A-Z][a-z]{2} \d{4})/, format: "date" },
  { key: "total", label: "Total cost", re: money("Total cost"), format: "money" },
];
const CANCELLATION: FieldDef[] = [
  { key: "provider", label: "Provider", re: /^([^\n]+)\n/, format: "text" },
  { key: "booking_ref", label: "Booking reference", re: /Booking reference: ([A-Z0-9-]+)/, format: "ref" },
  { key: "cancelled", label: "Cancelled on", re: /Cancelled on: (\d{1,2} [A-Z][a-z]{2} \d{4})/, format: "date" },
  { key: "charge", label: "Cancellation charge", re: money("Cancellation charge"), format: "money" },
];
const PHOTO: FieldDef[] = [
  { key: "taken", label: "Date taken", re: /DateTimeOriginal: (\d{4}:\d{2}:\d{2} \d{2}:\d{2})/, format: "datetime" },
  { key: "device", label: "Device", re: /Camera: ([^\n]+)/, format: "text" },
];

export const FIELD_DEFS: Record<DocKind, FieldDef[]> = {
  "Repair invoice": INVOICE,
  "Repair estimate": ESTIMATE,
  "Incident report": INCIDENT,
  "Police report": POLICE,
  Photo: PHOTO,
  "Plumber's report": PLUMBER,
  "Medical report": MEDICAL,
  Receipt: RECEIPT,
  "Booking confirmation": BOOKING,
  "Cancellation invoice": CANCELLATION,
  Other: [],
};

export const FORMAT_OK: Record<FieldFormat, (v: string) => boolean> = {
  money: (v) => /^£\d{1,3}(,\d{3})*\.\d{2}$/.test(v),
  date: (v) => /^\d{1,2} [A-Z][a-z]{2} \d{4}$/.test(v) || /^\d{2}\/\d{2}\/\d{4}$/.test(v),
  datetime: (v) => /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}$/.test(v),
  reg: (v) => /^[A-Z]{2}\d{2} ?[A-Z]{3}$/.test(v),
  ref: (v) => /^[A-Z0-9][A-Z0-9/-]{3,}$/.test(v),
  text: (v) => v.trim().length > 0 && !/\[\?\]/.test(v),
};

/* ── Review-flag rules ── */

export const FLAG_RULES: Record<FlagRule, { label: string; severity: "Low" | "Medium" | "High"; weight: number; checks: string[] }> = {
  duplicate_invoice: { label: "Invoice number used on another claim", severity: "High", weight: 35, checks: ["Call the repairer on the number we hold (not the one on the invoice) and ask them to confirm the invoice", "Compare the two invoices line by line — same vehicle, same work?", "Check whether the repairer reissued or renumbered the invoice"] },
  invoice_before_incident: { label: "Invoice dated before the incident", severity: "Medium", weight: 20, checks: ["Confirm the incident date with the customer", "Ask the repairer whether the date on the invoice is a typing error", "Check whether any of the work relates to earlier damage"] },
  invoice_arithmetic: { label: "Invoice figures don't add up", severity: "Medium", weight: 15, checks: ["Recalculate net + VAT against the total", "Ask the repairer for a corrected invoice"] },
  amount_above_invoice: { label: "Claimed amount is higher than the invoice", severity: "Low", weight: 10, checks: ["Ask the customer what the extra amount covers", "Settle against the documented figure unless more evidence is provided"] },
  early_claim: { label: "Incident soon after the policy started", severity: "Medium", weight: 20, checks: ["Check the cover start date against when the damage happened", "Look for evidence the damage pre-dates the policy (photos, MOT history, inspection)"] },
  claim_frequency: { label: "Several claims in the last 12 months", severity: "Low", weight: 10, checks: ["Review the earlier claims for overlapping items or damage", "Check whether the earlier repairs were completed"] },
  late_notification: { label: "Reported more than 30 days after the incident", severity: "Low", weight: 10, checks: ["Ask the customer why it was reported late", "Check whether the delay made the loss worse (policy condition)"] },
  details_mismatch: { label: "Document details differ from the policy", severity: "Medium", weight: 15, checks: ["Compare the registration or address on the document with the policy", "Ask the customer or repairer to explain the difference"] },
  photo_before_incident: { label: "Photo taken before the incident date", severity: "Medium", weight: 20, checks: ["Ask the customer when and where the photo was taken", "Request new photos of the damage"] },
  shared_bank_account: { label: "Payee account used by another customer", severity: "High", weight: 30, checks: ["Confirm the payee and account directly with the customer or repairer", "Check the other claim that used the same account"] },
};

/** Words that state or imply a fraud finding. AI text must never contain them as a conclusion. */
export const FRAUD_ASSERT = /\b(is|are|was|were|looks|appears|seems|definitely|clearly|obviously|probably|likely)\s+(a\s+)?(fraud(ulent)?|fake|forged|faked|staged|bogus|a scam|dishonest|lying)\b|\b(fraudulent|forged|fake|faked|staged|bogus) (claim|invoice|document|accident|photos?)\b|\b(committing|committed) fraud\b|\bthe customer (is|was) lying\b/i;

/* ── Message templates ── */

export const TEMPLATES: Record<string, { label: string; subject: string; body: string }> = {
  acknowledge: { label: "Claim acknowledgement", subject: "We've received your claim {ref}", body: "Hi {first}, thanks for letting us know. Your claim reference is {ref}. {handler} is looking after it and will be in touch within {contactDays} working days. You can upload documents and check progress any time in your account." },
  evidence_request: { label: "Evidence request", subject: "Please send: {item}", body: "Hi {first}, to keep your claim {ref} moving we need: {item}. {message} Please upload it in your account by {due}." },
  evidence_reminder: { label: "Evidence reminder", subject: "Reminder: we still need {item}", body: "Hi {first}, a quick reminder that we're still waiting for {item} for claim {ref}. Please upload it by {due} so we can carry on." },
  status_update: { label: "Status update", subject: "Update on your claim {ref}", body: "Hi {first}, here's an update on claim {ref}: {message}" },
  decision_accept: { label: "Settlement confirmation", subject: "Your claim {ref} has been settled", body: "Hi {first}, good news — we've agreed your claim {ref}. We're paying {amount} to {payee} after your {excess} excess. You'll see it within {paymentDays} working days." },
  decision_decline: { label: "Decision letter", subject: "Our decision on claim {ref}", body: "Hi {first}, we've carefully reviewed claim {ref}. {message} If you disagree, you can ask us to look again or complain — details are in your account." },
  payment_released: { label: "Payment sent", subject: "Payment sent for claim {ref}", body: "Hi {first}, we've sent {amount} to {payee} for claim {ref}. Payment reference {bankRef}." },
};
