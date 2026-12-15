// Evidence documents: the page a person sees, the OCR text layer the
// extractor reads (misreads included), rules-based extraction with a
// confidence per field, and the sample files customers and staff can upload.

import type { Claim, ClaimState, Customer, DocKind, DocumentRec, ExtractedField, PhotoScene, Policy } from "./types";
import { FIELD_DEFS, FORMAT_OK } from "./catalog";
import { addDays, clockNow, fmtDate, gbp, hash, isoDate } from "./util";

export interface DocContent {
  kind: DocKind;
  title: string;
  filename: string;
  text: string;
  ocr: string;
  scanned: boolean;
  photo: { scene: PhotoScene; taken: string } | null;
  checklistKey: string | null;
}

const d = (iso: string) => fmtDate(iso, { day: "numeric", month: "short", year: "numeric" });
const slash = (iso: string) => {
  const [y, m, dd] = iso.slice(0, 10).split("-");
  return `${dd}/${m}/${y}`;
};
const pad = (label: string, amount: string, w = 46) => `${label}${" ".repeat(Math.max(2, w - label.length - amount.length))}${amount}`;
const exif = (iso: string) => iso.slice(0, 16).replace(/-/g, ":").replace("T", " ");

/* ── Generators ── */

export interface InvoiceSpec {
  supplier: string;
  address: string;
  vatReg: string;
  number: string;
  date: string; // YYYY-MM-DD
  customer: string;
  claimRef: string;
  subject: { vehicle?: string; reg?: string; property?: string };
  lines: [string, number][];
  sortCode: string;
  account: string;
  /** OCR replacements: [true text, misread text] */
  misreads?: [string, string][];
}

export function invoiceDoc(s: InvoiceSpec, checklistKey = "repair_cost"): DocContent {
  const net = s.lines.reduce((a, [, v]) => a + v, 0);
  const vat = Math.round(net * 0.2 * 100) / 100;
  const total = net + vat;
  const text = [
    s.supplier.toUpperCase(),
    s.address,
    `VAT reg. ${s.vatReg}`,
    "",
    "TAX INVOICE",
    `Invoice number: ${s.number}`,
    `Invoice date: ${d(s.date)}`,
    `Customer: ${s.customer}`,
    s.subject.reg ? `Vehicle: ${s.subject.vehicle}, reg ${s.subject.reg}` : `Property: ${s.subject.property}`,
    `Insurer claim ref: ${s.claimRef}`,
    "",
    pad("Description", "Amount"),
    ...s.lines.map(([l, v]) => pad(l, gbp(v))),
    pad("                         Net", gbp(net)),
    pad("                         VAT @ 20%", gbp(vat)),
    pad("                         Total due", gbp(total)),
    "",
    `Payment to: ${s.supplier} · Sort code ${s.sortCode} · Account ${s.account}`,
    "Thank you for your business.",
  ].join("\n");
  let ocr = text;
  for (const [a, b] of s.misreads ?? []) ocr = ocr.replace(a, b);
  return { kind: "Repair invoice", title: `Invoice ${s.number} — ${s.supplier}`, filename: `${s.number.toLowerCase()}.pdf`, text, ocr, scanned: false, photo: null, checklistKey };
}

export function estimateDoc(s: { supplier: string; address: string; number: string; date: string; subject: { vehicle?: string; reg?: string; property?: string }; lines: [string, number][]; misreads?: [string, string][] }, checklistKey = "repair_cost"): DocContent {
  const net = s.lines.reduce((a, [, v]) => a + v, 0);
  const total = Math.round(net * 1.2 * 100) / 100;
  const text = [
    s.supplier.toUpperCase(),
    s.address,
    "",
    "REPAIR ESTIMATE",
    `Estimate number: ${s.number}`,
    `Date: ${d(s.date)}`,
    s.subject.reg ? `Vehicle: ${s.subject.vehicle}, reg ${s.subject.reg}` : `Property: ${s.subject.property}`,
    "",
    ...s.lines.map(([l, v]) => pad(l, gbp(v))),
    pad("Estimated total (inc VAT)", gbp(total)),
    "",
    "Valid for 30 days. Subject to inspection once work starts.",
  ].join("\n");
  let ocr = text;
  for (const [a, b] of s.misreads ?? []) ocr = ocr.replace(a, b);
  return { kind: "Repair estimate", title: `Estimate ${s.number} — ${s.supplier}`, filename: `estimate-${s.number.toLowerCase()}.pdf`, text, ocr, scanned: false, photo: null, checklistKey };
}

export function incidentReportDoc(s: { holder: string; policyRef: string; date: string; time: string; location: string; reg: string; driver: string; otherReg: string; otherDriver: string; police: string; injuries: string; what: string; signed: string; misreads?: [string, string][] }): DocContent {
  const text = [
    "HALDEN MUTUAL — MOTOR INCIDENT REPORT",
    "Please complete in BLOCK CAPITALS and sign below",
    "",
    `1. Policyholder: ✎ ${s.holder.toUpperCase()}`,
    `2. Policy number: ✎ ${s.policyRef}`,
    `3. Date of incident: ✎ ${slash(s.date)}`,
    `   Time: ✎ ${s.time}`,
    `4. Location: ✎ ${s.location.toUpperCase()}`,
    `5. Your vehicle registration: ✎ ${s.reg}`,
    `6. Driver at the time: ✎ ${s.driver.toUpperCase()}`,
    `7. Other vehicle registration: ✎ ${s.otherReg}`,
    `   Other driver: ✎ ${s.otherDriver.toUpperCase()}`,
    `8. Police attended / crime reference: ✎ ${s.police.toUpperCase()}`,
    `9. Injuries: ✎ ${s.injuries.toUpperCase()}`,
    `10. What happened: ✎ ${s.what.toUpperCase()}`,
    "",
    `Signed: ✎ ${s.holder}        Date: ✎ ${slash(s.signed)}`,
  ].join("\n");
  let ocr = text;
  for (const [a, b] of s.misreads ?? []) ocr = ocr.replace(a, b);
  return { kind: "Incident report", title: "Motor incident report (signed)", filename: "incident-report-scan.jpg", text, ocr, scanned: true, photo: null, checklistKey: "incident_report" };
}

export function policeDoc(s: { force: string; ref: string; date: string; offence: string; location: string; officer: string }, checklistKey = "police"): DocContent {
  const text = [s.force.toUpperCase(), "Crime report — victim copy", "", `Crime reference: ${s.ref}`, `Date reported: ${d(s.date)}`, `Offence: ${s.offence}`, `Location: ${s.location}`, `Officer in case: ${s.officer}`, "", "Keep this reference for your insurer. It does not confirm the outcome of any investigation."].join("\n");
  return { kind: "Police report", title: `Crime report ${s.ref}`, filename: `crime-report-${s.ref.replace(/\W/g, "").toLowerCase()}.pdf`, text, ocr: text, scanned: false, photo: null, checklistKey };
}

export function plumberDoc(s: { contractor: string; date: string; property: string; cause: string; repaired: string }): DocContent {
  const text = [s.contractor.toUpperCase(), "Trace and access report", "", `Date of visit: ${d(s.date)}`, `Property: ${s.property}`, `Cause: ${s.cause}`, `Leak repaired: ${s.repaired}`, "", "Damage seen: staining to ceiling below, wet plaster, swollen skirting.", "Engineer: signed on behalf of the company"].join("\n");
  return { kind: "Plumber's report", title: `Trace and access report — ${s.contractor}`, filename: "plumber-report.pdf", text, ocr: text, scanned: false, photo: null, checklistKey: "trace" };
}

export function medicalDoc(s: { provider: string; patient: string; date: string; diagnosis: string; total: number; currencyNote?: string }, checklistKey = "medical"): DocContent {
  const text = [s.provider.toUpperCase(), "Medical report and invoice", "", `Patient: ${s.patient}`, `Date of treatment: ${d(s.date)}`, `Diagnosis: ${s.diagnosis}`, "Treatment: examination, X-ray, immobilisation, medication", "", pad("Total charged", gbp(s.total)), s.currencyNote ?? "Charged in euros and converted at the rate on the day of treatment."].join("\n");
  return { kind: "Medical report", title: `Medical report — ${s.provider}`, filename: "medical-report.pdf", text, ocr: text, scanned: false, photo: null, checklistKey };
}

export function receiptDoc(s: { retailer: string; date: string; item: string; total: number }, checklistKey = "ownership"): DocContent {
  const text = [s.retailer.toUpperCase(), "Receipt", "", `Date: ${d(s.date)}`, `Item: ${s.item}`, pad("Total paid", gbp(s.total)), "Paid by card"].join("\n");
  return { kind: "Receipt", title: `Receipt — ${s.item}`, filename: "receipt.pdf", text, ocr: text, scanned: false, photo: null, checklistKey };
}

export function bookingDoc(s: { provider: string; ref: string; travellers: string; destination: string; depart: string; ret: string; total: number }): DocContent {
  const text = [s.provider.toUpperCase(), "Booking confirmation", "", `Booking reference: ${s.ref}`, `Travellers: ${s.travellers}`, `Destination: ${s.destination}`, `Departure: ${d(s.depart)}`, `Return: ${d(s.ret)}`, pad("Total cost", gbp(s.total))].join("\n");
  return { kind: "Booking confirmation", title: `Booking ${s.ref} — ${s.provider}`, filename: `booking-${s.ref.toLowerCase()}.pdf`, text, ocr: text, scanned: false, photo: null, checklistKey: "booking" };
}

export function cancellationDoc(s: { provider: string; ref: string; date: string; charge: number }): DocContent {
  const text = [s.provider.toUpperCase(), "Cancellation invoice", "", `Booking reference: ${s.ref}`, `Cancelled on: ${d(s.date)}`, pad("Cancellation charge", gbp(s.charge)), "Non-refundable under the booking conditions."].join("\n");
  return { kind: "Cancellation invoice", title: `Cancellation invoice ${s.ref}`, filename: "cancellation-invoice.pdf", text, ocr: text, scanned: false, photo: null, checklistKey: "cancellation" };
}

export const SCENE_LABEL: Record<PhotoScene, string> = {
  "car-rear": "Rear of vehicle",
  "car-front": "Front of vehicle",
  "car-side": "Side of vehicle",
  windscreen: "Windscreen",
  "ceiling-leak": "Ceiling below the bathroom",
  "kitchen-water": "Kitchen floor",
  "fence-down": "Garden fence",
  "roof-tiles": "Roof",
  "broken-window": "Point of entry",
  suitcase: "Damaged suitcase",
  laptop: "Damaged laptop",
  "receipt-photo": "Receipt",
};

export function photoDoc(scene: PhotoScene, taken: string, n = 1, checklistKey: string | null = "photos"): DocContent {
  const device = ["Apple iPhone 14", "Samsung Galaxy S23", "Google Pixel 8", "Apple iPhone 13"][hash(scene + taken) % 4];
  const ocr = `EXIF DateTimeOriginal: ${exif(taken)}\nCamera: ${device}\nImage: 4032 × 3024`;
  return { kind: "Photo", title: `Photo — ${SCENE_LABEL[scene]}${n > 1 ? ` (${n})` : ""}`, filename: `IMG_${4000 + (hash(scene + taken + n) % 5000)}.jpg`, text: "", ocr, scanned: false, photo: { scene, taken }, checklistKey };
}

/* ── Extraction (rules engine) ── */

/** The OCR text layer (stored only when it differs from the page). */
export const ocrOf = (doc: Pick<DocumentRec, "ocr" | "text">) => doc.ocr || doc.text;

/** Reads the OCR text layer field by field. Every value carries the exact text it came from and a confidence. */
export function extractFields(doc: Pick<DocumentRec, "kind" | "ocr" | "text" | "scanned" | "readable">, threshold = 0.85): ExtractedField[] {
  if (!doc.readable) return [];
  return FIELD_DEFS[doc.kind]
    .map((f): ExtractedField | null => {
      const m = ocrOf(doc).match(f.re);
      if (!m) return null;
      let value = (f.key === "bank" ? `${m[1]} / ${m[2]}` : m[1]).trim();
      const uncertain = /\[\?\]/.test(value);
      value = value.replace(/\s*\[\?\]/g, "").trim();
      let confidence = doc.kind === "Photo" ? 0.99 : doc.scanned ? 0.9 : 0.97;
      if (f.handwritten) confidence = 0.78;
      if (!FORMAT_OK[f.format](value)) confidence = 0.48;
      if (uncertain) confidence = Math.min(confidence, 0.42);
      confidence = Math.round((confidence - (hash(f.key + value) % 4) / 100) * 100) / 100;
      return { key: f.key, label: f.label, value, original: value, confidence, quote: m[0].trim(), status: confidence < threshold ? "Needs review" : "Accepted" };
    })
    .filter((x): x is ExtractedField => x !== null);
}

/** Field keys a document kind can have — the extraction agent may return only these. */
export const fieldKeys = (kind: DocKind) => FIELD_DEFS[kind].map((f) => ({ key: f.key, label: f.label, format: f.format }));

const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
export const quoteIn = (quote: string, text: string) => quote.trim().length > 2 && norm(text).includes(norm(quote));

/** A field value as a number of pounds (for money fields). */
export const moneyOf = (v: string | undefined | null) => {
  if (!v || !/^£\d{1,3}(,\d{3})*\.\d{2}$/.test(v.trim())) return null;
  return Number(v.replace(/[£,]/g, ""));
};
/** A field value as YYYY-MM-DD (for "14 Dec 2026" or "14/12/2026"). */
export function dateOf(v: string | undefined | null): string | null {
  if (!v) return null;
  const s = v.trim();
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{4}):(\d{2}):(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const t = new Date(s + " 12:00");
  return Number.isNaN(t.getTime()) || !/^\d{1,2} [A-Z][a-z]{2} \d{4}$/.test(s) ? null : isoDate(t);
}
export const fieldValue = (doc: DocumentRec, key: string) => doc.extraction?.fields.find((f) => f.key === key && f.status !== "Not found")?.value ?? null;

/* ── Sample files (the "choose file" library for uploads) ── */

export interface Sample {
  id: string;
  label: string;
  hint: string;
  build: () => DocContent[];
}

export const GARAGE = { supplier: "Castle Street Motors Ltd", address: "Unit 4, Castle Street Trading Estate, Leeds LS12 1BU", vatReg: "GB 284 1937 60", sortCode: "40-12-76", account: "31849207" };

/** Sample evidence for a claim, shaped by its type and details. */
export function samplesFor(s: Pick<ClaimState, "customers" | "policies">, c: Claim, todayIso?: string): Sample[] {
  const cust = s.customers.find((x) => x.id === c.customerId) as Customer;
  const pol = s.policies.find((x) => x.id === c.policyId) as Policy;
  const today = todayIso ?? isoDate(clockNow());
  const after = (n: number) => {
    const x = isoDate(addDays(c.incidentDate, n));
    return x > today ? today : x;
  };
  // No time given: assume early morning, or an hour before it was reported if that was the same day
  const reportedSameDay = c.reportedAt.slice(0, 10) === c.incidentDate;
  const fallbackTime = reportedSameDay ? new Date(new Date(c.reportedAt).getTime() - 70 * 60_000).toTimeString().slice(0, 5) : "08:40";
  const when = c.incidentTime ?? fallbackTime;
  const takenAt = (mins: number) => new Date(Math.min(new Date(`${c.incidentDate}T${when}:00`).getTime() + mins * 60_000, clockNow().getTime() - 5 * 60_000)).toISOString();
  const v = pol.vehicle;
  const addr = pol.home ? `${pol.home.address.line1}, ${pol.home.address.town} ${pol.home.address.postcode}` : `${cust.address.line1}, ${cust.address.town} ${cust.address.postcode}`;
  const n = Number(c.ref.replace(/\D/g, ""));
  const out: Sample[] = [];
  const photos = (scenes: PhotoScene[], label = "Damage photos") => out.push({ id: "photos", label: `${label} (${scenes.length})`, hint: "JPG · from your phone", build: () => scenes.map((sc, i) => photoDoc(sc, takenAt(12 + i * 3), i + 1)) });

  if (c.type === "motor_collision") {
    out.push({
      id: "invoice",
      label: `Repair invoice — ${GARAGE.supplier}`,
      hint: "PDF · 1 page",
      build: () => [
        invoiceDoc({ ...GARAGE, number: "INV-20931", date: after(6), customer: cust.name, claimRef: c.ref, subject: { vehicle: v ? `${v.make} ${v.model}` : "", reg: c.vehicleReg ?? v?.reg }, lines: [["Rear bumper cover — supply", 612], ["Tailgate panel — repair and refinish", 1140], ["Rear parking sensors (2) — supply & fit", 298], ["Paint and materials", 405], ["Labour 9 hrs @ £50.00", 450]], misreads: [["£3,486.00", "£3,4B6.00"]] }),
      ],
    });
    out.push({
      id: "incident",
      label: "Incident report form (signed scan)",
      hint: "JPG · scanned form",
      build: () => [
        incidentReportDoc({ holder: cust.name, policyRef: pol.ref, date: c.incidentDate, time: when, location: c.location || "Kirkstall Road, Leeds", reg: c.vehicleReg ?? v?.reg ?? "", driver: c.driver ?? cust.name, otherReg: c.thirdParty?.reg ?? "YK19 TFN", otherDriver: c.thirdParty?.name ?? "Mark Ellis", police: c.policeRef ?? "No", injuries: c.injuries ? "Yes" : "None", what: "Stationary at red light, van hit the rear of my car", signed: after(1), misreads: [[`✎ ${c.thirdParty?.reg ?? "YK19 TFN"}`, `✎ ${(c.thirdParty?.reg ?? "YK19 TFN").replace("F", "E")}`]] }),
      ],
    });
    photos(["car-rear", "car-side"]);
  } else if (c.type === "windscreen") {
    out.push({ id: "invoice", label: "Glass repair invoice — ClearView Auto Glass", hint: "PDF · 1 page", build: () => [invoiceDoc({ supplier: "ClearView Auto Glass Ltd", address: "88 Roundhay Road, Leeds LS8 5AQ", vatReg: "GB 301 4471 22", number: `CV-${7100 + (n % 900)}`, date: after(2), customer: cust.name, claimRef: c.ref, subject: { vehicle: v ? `${v.make} ${v.model}` : "", reg: v?.reg }, lines: [["Windscreen — supply and fit", 395], ["ADAS camera recalibration", 120]], sortCode: "20-45-77", account: "60418823" })] });
    photos(["windscreen"], "Glass photo");
  } else if (c.type === "escape_of_water") {
    out.push({ id: "trace", label: "Plumber's trace and access report", hint: "PDF · 1 page", build: () => [plumberDoc({ contractor: "Aire Valley Plumbing", date: after(1), property: addr, cause: "Failed compression joint on the bath waste pipe", repaired: "Yes — joint replaced on the day of the visit" })] });
    out.push({ id: "estimate", label: "Repair estimate — Moorside Builders", hint: "PDF · 1 page", build: () => [estimateDoc({ supplier: "Moorside Builders", address: "14 Station Parade, Horsforth LS18 5BH", number: `MB-${3300 + (n % 600)}`, date: after(3), subject: { property: addr }, lines: [["Remove and replace ceiling plasterboard", 780], ["Redecorate ceiling and walls", 640], ["Replace swollen skirting", 210]] })] });
    photos(["ceiling-leak", "kitchen-water"]);
  } else if (c.type === "storm") {
    out.push({ id: "estimate", label: "Repair estimate — Moorside Builders", hint: "PDF · 1 page", build: () => [estimateDoc({ supplier: "Moorside Builders", address: "14 Station Parade, Horsforth LS18 5BH", number: `MB-${3300 + (n % 600)}`, date: after(2), subject: { property: addr }, lines: [["Replace 14 roof tiles and battens", 520], ["Scaffold tower hire", 180]] })] });
    photos(["roof-tiles", "fence-down"]);
  } else if (c.type === "home_theft") {
    out.push({ id: "police", label: "Police crime report", hint: "PDF", build: () => [policeDoc({ force: "West Yorkshire Police", ref: `13/${String(80000 + (n % 9000))}/26`, date: c.incidentDate, offence: "Burglary — dwelling", location: addr, officer: "PC 4471 Hughes" })] });
    out.push({ id: "receipt", label: "Receipt — laptop", hint: "PDF", build: () => [receiptDoc({ retailer: "Currys", date: "2025-03-14", item: "Laptop 14-inch, 16GB", total: 1099 })] });
    photos(["broken-window"], "Point of entry photos");
  } else if (c.type === "home_accidental") {
    out.push({ id: "receipt", label: "Replacement quote", hint: "PDF", build: () => [receiptDoc({ retailer: "John Lewis", date: after(1), item: "55-inch television (replacement quote)", total: 649 }, "repair_cost")] });
    photos(["laptop"]);
  } else if (c.type === "travel_medical") {
    out.push({ id: "medical", label: "Hospital report and invoice", hint: "PDF", build: () => [medicalDoc({ provider: "Hospital Costa del Sol", patient: cust.name, date: c.incidentDate, diagnosis: "Fractured left wrist", total: 2840 })] });
    out.push({ id: "booking", label: "Booking confirmation", hint: "PDF", build: () => [bookingDoc({ provider: "Sunway Holidays", ref: `SW${400000 + (n % 90000)}`, travellers: cust.name, destination: "Málaga, Spain", depart: isoDate(addDays(c.incidentDate, -3)), ret: isoDate(addDays(c.incidentDate, 4)), total: 1180 })] });
  } else if (c.type === "travel_cancellation") {
    const ref = `SW${400000 + (n % 90000)}`;
    out.push({ id: "booking", label: "Booking confirmation", hint: "PDF", build: () => [bookingDoc({ provider: "Sunway Holidays", ref, travellers: cust.name, destination: "Lisbon, Portugal", depart: isoDate(addDays(c.incidentDate, 12)), ret: isoDate(addDays(c.incidentDate, 19)), total: 1460 })] });
    out.push({ id: "cancel", label: "Cancellation invoice", hint: "PDF", build: () => [cancellationDoc({ provider: "Sunway Holidays", ref, date: c.incidentDate, charge: 1168 })] });
    out.push({ id: "reason", label: "GP certificate", hint: "PDF", build: () => [medicalDoc({ provider: "Headingley Medical Practice", patient: cust.name, date: c.incidentDate, diagnosis: "Advised not to travel (post-operative)", total: 35, currencyNote: "Fee for the certificate." }, "reason")] });
  } else if (c.type === "baggage") {
    out.push({ id: "report", label: "Police report — stolen bag", hint: "PDF", build: () => [policeDoc({ force: "Policía Nacional — Barcelona", ref: `BCN-${20000 + (n % 9000)}`, date: c.incidentDate, offence: "Theft of personal belongings", location: "Barcelona Sants station", officer: "Agente 31877" }, "report")] });
    out.push({ id: "receipt", label: "Receipt — camera", hint: "PDF", build: () => [receiptDoc({ retailer: "Wex Photo Video", date: "2024-06-02", item: "Mirrorless camera with lens", total: 899 })] });
    out.push({ id: "booking", label: "Booking confirmation", hint: "PDF", build: () => [bookingDoc({ provider: "Sunway Holidays", ref: `SW${400000 + (n % 90000)}`, travellers: cust.name, destination: "Barcelona, Spain", depart: isoDate(addDays(c.incidentDate, -2)), ret: isoDate(addDays(c.incidentDate, 3)), total: 820 })] });
  } else if (c.type === "motor_theft") {
    out.push({ id: "police", label: "Police crime report", hint: "PDF", build: () => [policeDoc({ force: "West Yorkshire Police", ref: `13/${String(81000 + (n % 9000))}/26`, date: c.incidentDate, offence: "Theft of motor vehicle", location: c.location || cust.address.town, officer: "PC 2290 Patel" })] });
    out.push({ id: "keys", label: "Photo of both keys", hint: "JPG", build: () => [photoDoc("receipt-photo", takenAt(60 * 20), 1, "keys")] });
  }
  return out;
}
