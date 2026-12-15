// Deterministic starting data for Halden Mutual. Every restore rebuilds the
// same customers, policies, claims, documents and history relative to the
// workspace clock (09:15 today), so the same story can be shown again.

import type { AiRun, Approval, Assignment, AuditEvent, Claim, ClaimEvent, ClaimState, ClaimStatus, ClaimType, Communication, ContactPref, Coverage, Customer, Decision, DocumentRec, EventKind, EvidenceRequest, ExtractedField, FlagRule, MonthStat, Outcome, PaymentDraft, Policy, Product, ReviewFlag, SectionKey, Settings, User } from "./types";
import { CLAIM_TYPES, FLAG_RULES, PRODUCTS, SECTIONS } from "./catalog";
import { bookingDoc, cancellationDoc, estimateDoc, extractFields, GARAGE, incidentReportDoc, invoiceDoc, medicalDoc, photoDoc, plumberDoc, policeDoc, receiptDoc, type DocContent } from "./docs";
import { complexityFor, detectFlags, settlement } from "./rules";
import { addDays, addMonths, isoDate, rng, round2, uuid, type Rng } from "./util";

export const STATE_VERSION = 1;
export const PASSWORD = "ClaimWise2026";
export const ORG_DOMAIN = "haldenmutual.co.uk";

export const DEFAULT_SETTINGS: Settings = {
  organisation: "Halden Mutual Insurance",
  shortName: "Halden Mutual",
  productName: "ClaimWise",
  primary: "#16325c",
  accent: "#0e7a5a",
  supportEmail: `claims@${ORG_DOMAIN}`,
  contactPhone: "0113 496 0700",
  acknowledgeHours: 24,
  firstContactDays: 2,
  decisionDays: { "Fast track": 5, Standard: 15, Complex: 30 },
  evidenceDays: 14,
  reminderDays: 7,
  paymentDays: 5,
  lateNotificationDays: 30,
  fastTrackLimit: 1500,
  confidenceThreshold: 0.85,
  referralScore: 40,
  earlyClaimDays: 30,
  retentionYears: 6,
  tourEnabled: true,
};

const FIRST = ["Oliver", "Amelia", "Harry", "Isla", "Jack", "Ava", "George", "Mia", "Noah", "Grace", "Leo", "Freya", "Arthur", "Evie", "Oscar", "Poppy", "Charlie", "Ella", "Henry", "Ruby", "Alfie", "Sophie", "Theo", "Lily", "Joshua", "Chloe", "Samuel", "Imogen", "Ethan", "Holly", "Mohammed", "Zara", "Daniel", "Niamh", "Lewis", "Hannah", "Adam", "Rosie", "Aaron", "Megan", "Kieran", "Abigail", "Callum", "Erin", "Nathan", "Jasmine", "Owen", "Phoebe", "Rhys", "Anna", "Marcus", "Keira", "Liam", "Eleanor", "Dominic", "Bethany"];
const LAST = ["Walker", "Robinson", "Wood", "Thompson", "Wright", "Hughes", "Green", "Hall", "Clarke", "Jackson", "Lee", "Harris", "Martin", "Cooper", "Ward", "Turner", "Hill", "Moore", "Lewis", "Parker", "Atkinson", "Shaw", "Holmes", "Barker", "Hussain", "Ahmed", "Patel", "Kaur", "Nowak", "Dixon", "Marsden", "Sutcliffe", "Brook", "Haigh", "Ackroyd", "Firth", "Lister", "Booth", "Pickles", "Rhodes", "Mellor", "Crowther"];
const TOWNS: [string, string][] = [
  ["Leeds", "LS6"], ["Leeds", "LS8"], ["Leeds", "LS17"], ["Horsforth", "LS18"], ["Pudsey", "LS28"], ["Otley", "LS21"], ["Wetherby", "LS22"], ["Harrogate", "HG1"], ["Harrogate", "HG2"], ["Wakefield", "WF1"], ["Wakefield", "WF2"], ["Bradford", "BD9"], ["Shipley", "BD18"], ["Ilkley", "LS29"], ["York", "YO24"], ["York", "YO31"],
];
const STREETS = ["Oakwood Lane", "Victoria Road", "Moorland Avenue", "Kirkgate", "Church Street", "Grange Park Drive", "Ash Grove", "Westfield Road", "Station Road", "Beech Crescent", "Highfield Lane", "Park View", "Mill Lane", "Cardigan Road", "St Margaret's Road", "Rosedale Close", "Woodhouse Street", "Valley Drive", "The Green", "Sandmoor Avenue"];
const CARS: [string, string][] = [["Ford", "Puma"], ["Vauxhall", "Corsa"], ["Volkswagen", "Golf"], ["Toyota", "Yaris"], ["Kia", "Sportage"], ["Nissan", "Qashqai"], ["BMW", "1 Series"], ["Audi", "A3"], ["Hyundai", "Tucson"], ["Skoda", "Octavia"], ["Mini", "Cooper"], ["Tesla", "Model 3"], ["Peugeot", "208"], ["Honda", "Jazz"]];
const GARAGES = [
  { supplier: "Kirkstall Bodyworks Ltd", address: "2 Bridge Road, Leeds LS5 3BW", vatReg: "GB 199 2048 31", sortCode: "30-91-14", account: "50182231" },
  { supplier: "Ridings Accident Repair Centre", address: "Unit 12, Wakefield Europort, WF10 5NP", vatReg: "GB 412 8820 07", sortCode: "20-33-58", account: "71104529" },
  { supplier: "Harrogate Motor Body Repairs", address: "Hookstone Park, Harrogate HG2 7DB", vatReg: "GB 377 1102 64", sortCode: "40-28-19", account: "11893370" },
];
const VEHICLE_REG_LETTERS = "ABCDEFGHJKLMNOPRSTUVWXY";

function reg(r: Rng): string {
  const L = () => VEHICLE_REG_LETTERS[r.int(0, VEHICLE_REG_LETTERS.length - 1)];
  const age = r.pick(["19", "20", "21", "22", "23", "69", "70", "71", "72", "73", "24", "74"]);
  return `${L()}${L()}${age} ${L()}${L()}${L()}`;
}

export function createSeed(now: Date): ClaimState {
  const r = rng(20260505);
  const ws = "ws_halden_" + uuid(r).slice(0, 8);
  const anchor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 15);
  const today = isoDate(anchor);
  const T = anchor.getTime();
  const ago = (days: number, mins?: number) => {
    const d = addDays(anchor, -days);
    if (mins !== undefined) {
      d.setHours(0, 0, 0, 0);
      d.setMinutes(mins);
    }
    return d.toISOString();
  };
  const at = (iso: string, addMins: number) => new Date(new Date(iso).getTime() + addMins * 60_000).toISOString();
  const clampNow = (iso: string) => (new Date(iso).getTime() > T ? new Date(T - 25 * 60_000).toISOString() : iso);
  const rec = (createdAt: string) => ({ id: uuid(r), workspaceId: ws, createdAt, updatedAt: createdAt, deletedAt: null });
  const settings = { ...DEFAULT_SETTINGS };

  /* ── Staff and portal users ── */
  const users: User[] = [];
  const mkUser = (name: string, role: User["role"], title: string, hue: number, extra: Partial<User> = {}) => {
    const u: User = { ...rec(ago(500)), name, email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@${ORG_DOMAIN}`, phone: `0113 496 0${700 + users.length}`, role, title, hue, customerId: null, authority: 0, lines: [], ...extra };
    users.push(u);
    return u;
  };
  const marcus = mkUser("Marcus Bell", "admin", "Head of claims operations", 214);
  const rebecca = mkUser("Rebecca Stone", "manager", "Claims manager", 160, { authority: 25_000, lines: ["Motor", "Home", "Travel"] });
  const daniel = mkUser("Daniel Okoro", "handler", "Claims handler · motor", 28, { authority: 1_500, lines: ["Motor"] });
  const hannah = mkUser("Hannah Lewis", "handler", "Claims handler · home & travel", 330, { authority: 1_500, lines: ["Home", "Travel"] });
  const chloe = mkUser("Chloe Adams", "handler", "Claims handler · home & travel", 270, { authority: 1_500, lines: ["Home", "Travel"] });
  const graham = mkUser("Graham Shaw", "policy", "Policy servicing officer", 95, {});
  const aisha = mkUser("Aisha Khan", "service", "Customer service adviser", 190, {});
  const eleanor = mkUser("Eleanor Price", "compliance", "Compliance reviewer", 0, {});
  const handlers = [daniel, hannah, chloe];
  const handlerFor = (p: Product) => (p === "Motor" ? daniel : r.chance(0.55) ? hannah : chloe);

  /* ── Customers and policies ── */
  const customers: Customer[] = [];
  const policies: Policy[] = [];
  const coverages: Coverage[] = [];
  const usedNames = new Set<string>();
  const phone = (i: number) => `07700 900${String(100 + i).padStart(3, "0")}`;
  const mkCustomer = (name: string, town: [string, string], extra: Partial<Customer> = {}) => {
    usedNames.add(name);
    const i = customers.length;
    const pc = `${town[1]} ${r.int(1, 9)}${VEHICLE_REG_LETTERS[r.int(0, 20)]}${VEHICLE_REG_LETTERS[r.int(0, 20)]}`;
    const c: Customer = {
      ...rec(ago(r.int(400, 2600))),
      ref: `C-${10001 + i}`,
      name,
      email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`,
      phone: phone(i),
      dob: isoDate(new Date(r.int(1952, 2002), r.int(0, 11), r.int(1, 28))),
      address: { line1: `${r.int(2, 148)} ${r.pick(STREETS)}`, town: town[0], postcode: pc },
      contactPref: r.pick<ContactPref>(["Email", "Email", "Email", "SMS", "SMS", "Phone", "Post"]),
      vulnerability: null,
      marketingOptIn: r.chance(0.4),
      hue: (i * 47) % 360,
      ...extra,
    };
    customers.push(c);
    return c;
  };
  const addCoverage = (p: Policy, section: SectionKey, included: boolean, limit: number | null, excess: number) => coverages.push({ ...rec(p.createdAt), policyId: p.id, section, label: SECTIONS[section].label, included, limit, excess });
  let polSeq = 104500;
  const mkPolicy = (c: Customer, product: Product, opts: { monthsIn?: number; years?: number; status?: Policy["status"]; cover?: string; reg?: string; car?: [string, string]; drivers?: string[]; ad?: boolean; region?: "Europe" | "Worldwide" } = {}) => {
    const monthsIn = opts.monthsIn ?? r.int(0, 11);
    const inception = isoDate(addMonths(anchor, -monthsIn));
    const renewal = isoDate(addDays(addMonths(inception, 12), -1));
    const years = opts.years ?? r.int(0, 6);
    const p: Policy = {
      ...rec(ago(30 * monthsIn + 365 * years)),
      ref: `${PRODUCTS[product].prefix}-${new Date(inception).getFullYear()}-${++polSeq + r.int(0, 9) * 10}`,
      customerId: c.id,
      product,
      status: opts.status ?? (renewal <= isoDate(addDays(anchor, 30)) ? "Renewal due" : "Active"),
      inception,
      renewal,
      firstIncepted: isoDate(addMonths(inception, -12 * years)),
      premium: 0,
      payment: r.chance(0.6) ? "Monthly direct debit" : "Annual",
      cancelledOn: null,
      vehicle: null,
      home: null,
      travel: null,
      notes: "",
    };
    if (product === "Motor") {
      const car = opts.car ?? r.pick(CARS);
      const cover = (opts.cover as NonNullable<Policy["vehicle"]>["cover"]) ?? (r.chance(0.86) ? "Comprehensive" : r.chance(0.6) ? "Third party, fire & theft" : "Third party only");
      p.vehicle = { make: car[0], model: car[1], year: r.int(2014, 2024), reg: opts.reg ?? reg(r), cover, drivers: opts.drivers ?? [c.name, ...(r.chance(0.35) ? [`${r.pick(FIRST)} ${c.name.split(" ")[1]}`] : [])], ncdYears: r.int(0, 9) };
      p.premium = r.int(380, 1150);
      const xs = r.pick([250, 250, 350, 500]);
      addCoverage(p, "own_damage", cover === "Comprehensive", null, xs);
      addCoverage(p, "fire_theft", cover !== "Third party only", null, xs);
      addCoverage(p, "third_party", true, null, 0);
      addCoverage(p, "windscreen", cover === "Comprehensive", null, r.pick([95, 115]));
      addCoverage(p, "courtesy_car", cover === "Comprehensive", null, 0);
    } else if (product === "Home") {
      const cover = (opts.cover as NonNullable<Policy["home"]>["cover"]) ?? (r.chance(0.8) ? "Buildings & contents" : r.chance(0.5) ? "Contents only" : "Buildings only");
      const beds = r.int(2, 5);
      const ad = opts.ad ?? r.chance(0.45);
      p.home = { address: c.address, cover, bedrooms: beds, buildingsSum: cover === "Contents only" ? 0 : 180_000 + beds * 60_000, contentsSum: cover === "Buildings only" ? 0 : 30_000 + beds * 10_000, accidentalDamage: ad };
      p.premium = r.int(220, 690);
      const b = cover !== "Contents only";
      const k = cover !== "Buildings only";
      addCoverage(p, "escape_of_water", true, b ? p.home.buildingsSum : p.home.contentsSum, 350);
      addCoverage(p, "storm", true, b ? p.home.buildingsSum : p.home.contentsSum, 250);
      addCoverage(p, "home_theft", k, k ? p.home.contentsSum : null, 100);
      addCoverage(p, "accidental_damage", ad, 5_000, 100);
    } else {
      p.travel = { cover: "Annual multi-trip", region: opts.region ?? (r.chance(0.7) ? "Europe" : "Worldwide"), travellers: [c.name], tripFrom: null, tripTo: null };
      p.premium = p.travel.region === "Europe" ? r.int(45, 95) : r.int(110, 210);
      addCoverage(p, "medical", true, 5_000_000, 100);
      addCoverage(p, "cancellation", true, 5_000, 100);
      addCoverage(p, "baggage", true, 2_000, 75);
    }
    p.premium = round2(p.premium + 0.99);
    policies.push(p);
    return p;
  };

  // Named customers in the scenarios
  const laura = mkCustomer("Laura Bennett", ["Leeds", "LS6"], { address: { line1: "27 Cardigan Road", town: "Leeds", postcode: "LS6 3AG" }, email: "laura.bennett@example.com", contactPref: "SMS" });
  const lauraMotor = mkPolicy(laura, "Motor", { monthsIn: 5, years: 3, cover: "Comprehensive", reg: "LB21 KXR", car: ["Ford", "Puma"], drivers: ["Laura Bennett", "Chris Bennett"] });
  lauraMotor.ref = "MTR-2026-104512";
  const lauraHome = mkPolicy(laura, "Home", { monthsIn: 8, years: 2, cover: "Contents only", ad: false });
  const james = mkCustomer("James Whitfield", ["Leeds", "LS17"]);
  const jamesMotor = mkPolicy(james, "Motor", { monthsIn: 7, years: 4, cover: "Comprehensive", car: ["Volkswagen", "Golf"] });
  const tom = mkCustomer("Tom Fletcher", ["Otley", "LS21"], { email: "tom.fletcher@example.com", contactPref: "Email" });
  const tomHome = mkPolicy(tom, "Home", { monthsIn: 3, years: 5, cover: "Buildings & contents", ad: true });
  const ravi = mkCustomer("Ravi Mehta", ["Harrogate", "HG1"], { email: "ravi.mehta@example.com", contactPref: "Email" });
  const raviTravel = mkPolicy(ravi, "Travel", { monthsIn: 4, years: 1, region: "Europe" });
  mkPolicy(ravi, "Motor", { monthsIn: 9, years: 6, cover: "Comprehensive" });
  const nadia = mkCustomer("Nadia Hussain", ["Bradford", "BD9"], { vulnerability: "Recently bereaved — prefers calls in the afternoon" });
  const nadiaHome = mkPolicy(nadia, "Home", { monthsIn: 6, years: 8, cover: "Buildings & contents" });
  const kieran = mkCustomer("Kieran Dixon", ["Wakefield", "WF2"]);
  const kieranMotor = mkPolicy(kieran, "Motor", { monthsIn: 1, years: 0, cover: "Comprehensive" });
  const sophieP = mkCustomer("Sophie Marsden", ["Harrogate", "HG2"]);
  const sophieHome = mkPolicy(sophieP, "Home", { monthsIn: 10, years: 3, cover: "Buildings & contents", ad: true });

  // Everyone else
  while (customers.length < 62) {
    const name = `${r.pick(FIRST)} ${r.pick(LAST)}`;
    if (usedNames.has(name)) continue;
    const c = mkCustomer(name, r.pick(TOWNS));
    const roll = r.next();
    mkPolicy(c, roll < 0.5 ? "Motor" : roll < 0.85 ? "Home" : "Travel");
    if (r.chance(0.32)) mkPolicy(c, r.chance(0.5) ? "Home" : r.chance(0.5) ? "Travel" : "Motor");
  }
  // A few lapsed or cancelled policies so filters have something to show
  policies.filter((p) => !["Laura Bennett", "James Whitfield", "Tom Fletcher", "Ravi Mehta", "Nadia Hussain", "Kieran Dixon", "Sophie Marsden"].includes(customers.find((c) => c.id === p.customerId)!.name)).slice(10, 14).forEach((p, i) => {
    if (i < 2) {
      p.status = "Cancelled";
      p.cancelledOn = isoDate(addDays(anchor, -r.int(20, 90)));
      p.notes = i === 0 ? "Cancelled at customer's request — vehicle sold" : "Cancelled for non-payment after two missed direct debits";
    } else {
      p.status = "Lapsed";
      p.renewal = isoDate(addDays(anchor, -r.int(5, 40)));
      p.notes = "Renewal invitation sent; no response";
    }
  });

  /* ── Claims ── */
  const claims: Claim[] = [];
  const events: ClaimEvent[] = [];
  const documents: DocumentRec[] = [];
  const evidence: EvidenceRequest[] = [];
  const flags: ReviewFlag[] = [];
  const assignments: Assignment[] = [];
  const decisions: Decision[] = [];
  const payments: PaymentDraft[] = [];
  const approvals: Approval[] = [];
  const comms: Communication[] = [];
  const aiRuns: AiRun[] = [];
  const audit: AuditEvent[] = [];

  const ev = (c: Claim, atIso: string, kind: EventKind, text: string, by: string | null, customerVisible = false) => events.push({ ...rec(atIso), claimId: c.id, at: atIso, by, kind, text, customerVisible });
  const msg = (c: Claim | null, cust: Customer, atIso: string, template: string, subject: string, body: string, by: string | null, channel: Communication["channel"] = cust.contactPref === "SMS" ? "SMS" : "Email", direction: Communication["direction"] = "Out") =>
    comms.push({ ...rec(atIso), ref: `MSG-${88001 + comms.length}`, claimId: c?.id ?? null, customerId: cust.id, channel, direction, template, subject, body, by, at: atIso, status: direction === "In" ? "Received" : "Delivered" });

  let claimSeq = 58000;
  let docSeq = 70000;
  const addDoc = (c: Claim, content: DocContent, uploadedAt: string, opts: { by?: string | null; source?: DocumentRec["source"]; extract?: "none" | "pending" | "reviewed"; reviewer?: string; corrections?: Record<string, string>; keepOcr?: boolean } = {}) => {
    const d: DocumentRec = {
      ...rec(uploadedAt),
      ref: `DOC-${++docSeq}`,
      claimId: c.id,
      kind: content.kind,
      title: content.title,
      filename: content.filename,
      source: opts.source ?? "Customer portal",
      uploadedBy: opts.by ?? null,
      text: content.text,
      ocr: opts.keepOcr && content.ocr !== content.text ? content.ocr : "",
      scanned: content.scanned,
      photo: content.photo,
      dataUrl: null,
      readable: true,
      extraction: null,
      checklistKey: content.checklistKey,
    };
    const mode = opts.extract ?? "reviewed";
    if (mode !== "none" && d.kind !== "Other") {
      const fields: ExtractedField[] = extractFields(d, settings.confidenceThreshold).map((f) => {
        if (mode !== "reviewed") return f;
        const fix = opts.corrections?.[f.key];
        if (fix) return { ...f, value: fix, status: "Corrected" as const };
        // Typical OCR slips a handler fixed while checking the page
        const misread = f.value.replace(/8/, "B").replace(/0(?=\d)/, "O");
        if (d.kind !== "Photo" && misread !== f.value && r.chance(0.16)) return { ...f, original: misread, confidence: 0.61, status: "Corrected" as const };
        return { ...f, status: "Accepted" as const };
      });
      const x = at(uploadedAt, r.int(30, 600));
      d.extraction = { runId: null, at: clampNow(x), engine: "ai", fields, reviewedBy: mode === "reviewed" ? (opts.reviewer ?? c.handlerId) : null, reviewedAt: mode === "reviewed" ? clampNow(at(x, r.int(10, 240))) : null };
    }
    documents.push(d);
    const item = c.checklist.find((i) => i.key === content.checklistKey) ?? c.checklist.find((i) => i.status === "Outstanding" && CLAIM_TYPES[c.type].evidence.find((e) => e.key === i.key)?.kinds.includes(d.kind));
    if (item) {
      item.status = "Received";
      item.docIds.push(d.id);
    }
    ev(c, uploadedAt, "document", `${d.title} uploaded (${d.ref})`, opts.by ?? null, true);
    return d;
  };

  /** Evidence for a claim with varied amounts. Returns the documents and the documented loss. */
  function docsFor(c: Claim, cust: Customer, pol: Policy, n: number): { docs: DocContent[]; amount: number } {
    const after = (k: number) => {
      const x = isoDate(addDays(c.incidentDate, k));
      return x > today ? today : x;
    };
    const taken = (mins: number) => at(`${c.incidentDate}T${c.incidentTime ?? "12:00"}:00`, mins);
    const addr = `${pol.home?.address.line1 ?? cust.address.line1}, ${cust.address.town} ${cust.address.postcode}`;
    const k = (lo: number, hi: number) => r.int(lo, hi) * 5;
    switch (c.type) {
      case "motor_collision": {
        const g = r.pick(GARAGES);
        const lines: [string, number][] = [[r.pick(["Front bumper — supply and paint", "Rear bumper — supply and paint", "Nearside door — repair and refinish", "Offside wing — replace"]), k(60, 180)], [r.pick(["Headlamp unit — supply & fit", "Tail lamp — supply & fit", "Mirror assembly — supply & fit"]), k(30, 90)], ["Paint and materials", k(40, 90)], [`Labour ${r.int(4, 12)} hrs @ £50.00`, 0]];
        lines[3][1] = Number(lines[3][0].match(/(\d+) hrs/)![1]) * 50;
        const inv = invoiceDoc({ ...g, number: `INV-${21000 + n}`, date: after(r.int(4, 9)), customer: cust.name, claimRef: c.ref, subject: { vehicle: `${pol.vehicle!.make} ${pol.vehicle!.model}`, reg: pol.vehicle!.reg }, lines });
        const total = round2(lines.reduce((a, [, v]) => a + v, 0) * 1.2);
        return { amount: total, docs: [photoDoc(r.pick(["car-front", "car-rear", "car-side"]), taken(15)), inv, incidentReportDoc({ holder: cust.name, policyRef: pol.ref, date: c.incidentDate, time: c.incidentTime ?? "12:00", location: c.location, reg: pol.vehicle!.reg, driver: c.driver ?? cust.name, otherReg: c.thirdParty?.reg ?? "N/A", otherDriver: c.thirdParty?.name || "N/A", police: c.policeRef ?? "No", injuries: "None", what: c.description.slice(0, 70), signed: after(1) })] };
      }
      case "windscreen": {
        const amt = r.pick([395, 445, 515]);
        return { amount: round2(amt * 1.2), docs: [photoDoc("windscreen", taken(20)), invoiceDoc({ supplier: "ClearView Auto Glass Ltd", address: "88 Roundhay Road, Leeds LS8 5AQ", vatReg: "GB 301 4471 22", number: `CV-${7100 + n}`, date: after(2), customer: cust.name, claimRef: c.ref, subject: { vehicle: `${pol.vehicle!.make} ${pol.vehicle!.model}`, reg: pol.vehicle!.reg }, lines: [["Windscreen — supply and fit", amt]], sortCode: "20-45-77", account: "60418823" })] };
      }
      case "escape_of_water": {
        const lines: [string, number][] = [["Remove and replace ceiling plasterboard", k(100, 220)], ["Redecorate affected rooms", k(80, 200)], ["Replace flooring", k(60, 260)]];
        return { amount: round2(lines.reduce((a, [, v]) => a + v, 0) * 1.2), docs: [photoDoc("ceiling-leak", taken(30)), plumberDoc({ contractor: "Aire Valley Plumbing", date: after(1), property: addr, cause: r.pick(["Failed compression joint on the bath waste pipe", "Split flexible hose under the kitchen sink", "Corroded washing machine valve", "Burst pipe in the loft after freezing"]), repaired: "Yes — on the day of the visit" }), estimateDoc({ supplier: "Moorside Builders", address: "14 Station Parade, Horsforth LS18 5BH", number: `MB-${3300 + n}`, date: after(3), subject: { property: addr }, lines })] };
      }
      case "storm": {
        const lines: [string, number][] = [[r.pick(["Replace roof tiles and battens", "Re-bed ridge tiles", "Replace garden fence panels (6)"]), k(80, 200)], ["Scaffold tower hire", 180]];
        return { amount: round2(lines.reduce((a, [, v]) => a + v, 0) * 1.2), docs: [photoDoc(r.pick(["roof-tiles", "fence-down"]), taken(60)), estimateDoc({ supplier: "Moorside Builders", address: "14 Station Parade, Horsforth LS18 5BH", number: `MB-${3300 + n}`, date: after(2), subject: { property: addr }, lines })] };
      }
      case "home_theft": {
        const amt = r.pick([649, 899, 1099, 1349]);
        return { amount: amt, docs: [policeDoc({ force: "West Yorkshire Police", ref: `13/${80000 + n}/26`, date: c.incidentDate, offence: "Burglary — dwelling", location: addr, officer: `PC ${r.int(1000, 6999)} ${r.pick(LAST)}` }), receiptDoc({ retailer: r.pick(["Currys", "John Lewis", "Argos"]), date: isoDate(addDays(anchor, -r.int(200, 900))), item: r.pick(["Laptop 14-inch", "Television 55-inch", "Games console", "Tablet 11-inch"]), total: amt }), photoDoc("broken-window", taken(40))] };
      }
      case "home_accidental": {
        const amt = r.pick([329, 449, 649, 799]);
        return { amount: amt, docs: [photoDoc("laptop", taken(10)), receiptDoc({ retailer: r.pick(["Currys", "John Lewis", "AO.com"]), date: after(1), item: r.pick(["Replacement television", "Replacement laptop", "Replacement hob glass"]), total: amt }, "repair_cost")] };
      }
      case "travel_medical": {
        const amt = r.pick([840, 1420, 2280, 3150]);
        return { amount: amt, docs: [medicalDoc({ provider: r.pick(["Hospital Costa del Sol", "Clínica San Roque", "Hospital de Faro"]), patient: cust.name, date: c.incidentDate, diagnosis: r.pick(["Fractured wrist", "Gastroenteritis with dehydration", "Sprained ankle", "Chest infection"]), total: amt }), bookingDoc({ provider: "Sunway Holidays", ref: `SW${400000 + n}`, travellers: cust.name, destination: r.pick(["Málaga, Spain", "Faro, Portugal", "Crete, Greece"]), depart: isoDate(addDays(c.incidentDate, -3)), ret: isoDate(addDays(c.incidentDate, 4)), total: r.int(700, 1600) })] };
      }
      case "travel_cancellation": {
        const amt = r.pick([640, 980, 1168, 1520]);
        const ref = `SW${400000 + n}`;
        return { amount: amt, docs: [bookingDoc({ provider: "Sunway Holidays", ref, travellers: cust.name, destination: "Lisbon, Portugal", depart: isoDate(addDays(c.incidentDate, 14)), ret: isoDate(addDays(c.incidentDate, 21)), total: amt + 240 }), cancellationDoc({ provider: "Sunway Holidays", ref, date: c.incidentDate, charge: amt }), medicalDoc({ provider: "Headingley Medical Practice", patient: cust.name, date: c.incidentDate, diagnosis: "Advised not to travel", total: 35, currencyNote: "Fee for the certificate." }, "reason")] };
      }
      case "baggage": {
        const amt = r.pick([340, 520, 899]);
        return { amount: amt, docs: [policeDoc({ force: "Policía Nacional — Barcelona", ref: `BCN-${20000 + n}`, date: c.incidentDate, offence: "Theft of personal belongings", location: "Barcelona Sants station", officer: `Agente ${r.int(20000, 39999)}` }, "report"), receiptDoc({ retailer: "Wex Photo Video", date: "2024-06-02", item: "Camera and lens", total: amt }), bookingDoc({ provider: "Sunway Holidays", ref: `SW${400000 + n}`, travellers: cust.name, destination: "Barcelona, Spain", depart: isoDate(addDays(c.incidentDate, -2)), ret: isoDate(addDays(c.incidentDate, 3)), total: r.int(500, 900) })] };
      }
      default: {
        return { amount: r.int(4000, 9000), docs: [policeDoc({ force: "West Yorkshire Police", ref: `13/${81000 + n}/26`, date: c.incidentDate, offence: "Theft of motor vehicle", location: c.location || cust.address.town, officer: `PC ${r.int(1000, 6999)} ${r.pick(LAST)}` }), photoDoc("receipt-photo", taken(60 * 20), 1, "keys")] };
      }
    }
  }

  const DESCRIPTIONS: Record<ClaimType, string[]> = {
    motor_collision: ["Another car pulled out of a junction and hit my front bumper.", "Reversing out of a parking space a car behind me hit my rear door.", "I was hit from behind in slow traffic on the ring road.", "A van clipped my wing mirror and side panel on a narrow road."],
    motor_theft: ["My car was stolen from outside my house overnight."],
    windscreen: ["A stone hit the windscreen on the motorway and it has cracked across.", "Chip in the windscreen has spread into a crack."],
    escape_of_water: ["Water came through the kitchen ceiling from the bathroom above.", "A pipe burst in the loft and water came through the landing ceiling.", "The washing machine valve leaked and the kitchen floor is ruined."],
    storm: ["High winds blew tiles off the roof and rain came in.", "The storm blew down part of the garden fence."],
    home_theft: ["Someone broke in through the back window and took a laptop.", "Burglary while we were away — television taken."],
    home_accidental: ["I knocked the television off the stand and the screen cracked.", "Dropped a pan on the glass hob and it shattered."],
    travel_medical: ["I fell on holiday and was treated at the local hospital.", "Became ill on holiday and needed hospital treatment."],
    travel_cancellation: ["Had to cancel our holiday after an operation — the GP advised not to travel."],
    baggage: ["My bag with a camera was stolen at the station."],
  };
  const LOCATIONS: Record<Product, string[]> = { Motor: ["Kirkstall Road, Leeds", "A64 York Road, Leeds", "Otley Road, Headingley", "Wakefield Road, Bradford", "Skipton Road, Harrogate", "M621 near junction 2", "Ring Road, Seacroft", "Sainsbury's car park, Moortown"], Home: ["Home — insured address"], Travel: ["Málaga, Spain", "Faro, Portugal", "Barcelona, Spain", "Lisbon, Portugal", "Crete, Greece"] };

  interface Spec {
    cust: Customer;
    pol: Policy;
    type: ClaimType;
    daysAgo: number;
    status: ClaimStatus;
    outcome?: Outcome;
    handler?: User | null;
    channel?: Claim["channel"];
    incidentGap?: number;
    description?: string;
    location?: string;
    estimate?: number | null;
    noDocs?: boolean;
  }

  function build(sp: Spec): Claim {
    const n = ++claimSeq - 58000;
    const reportedAt = ago(sp.daysAgo, r.int(8 * 60 + 5, 18 * 60));
    const reported = new Date(reportedAt);
    const rep = reported.getTime() > T ? new Date(T - r.int(20, 90) * 60_000) : reported;
    const repIso = rep.toISOString();
    const incidentDate = isoDate(addDays(rep, -(sp.incidentGap ?? r.int(0, 5))));
    const def = CLAIM_TYPES[sp.type];
    const third = sp.type === "motor_collision" && r.chance(0.7) ? { name: `${r.pick(FIRST)} ${r.pick(LAST)}`, reg: reg(r), insurer: r.pick(["Aviva", "Admiral", "Direct Line", "LV=", "Churchill"]) } : null;
    const c: Claim = {
      ...rec(repIso),
      ref: `CLM-${claimSeq}`,
      customerId: sp.cust.id,
      policyId: sp.pol.id,
      product: sp.pol.product,
      type: sp.type,
      section: def.section,
      status: sp.status,
      complexity: "Standard",
      channel: sp.channel ?? r.pick<Claim["channel"]>(["Portal", "Portal", "Portal", "Phone", "Phone", "Email"]),
      incidentDate,
      incidentTime: `${String(r.int(7, 20)).padStart(2, "0")}:${r.pick(["05", "15", "20", "30", "40", "50"])}`,
      location: sp.location ?? r.pick(LOCATIONS[sp.pol.product]),
      description: sp.description ?? r.pick(DESCRIPTIONS[sp.type]),
      estimate: sp.estimate === undefined ? null : sp.estimate,
      thirdParty: third,
      injuries: false,
      policeRef: null,
      driver: sp.pol.vehicle ? sp.pol.vehicle.drivers[0] : null,
      vehicleReg: sp.pol.vehicle?.reg ?? null,
      fnolStartedAt: at(repIso, -r.int(5, 19)),
      reportedAt: repIso,
      acknowledgedAt: null,
      firstContactAt: null,
      handlerId: null,
      checklist: def.evidence.map((e) => ({ key: e.key, label: e.label, required: e.required, status: "Outstanding", docIds: [], note: null })),
      reserve: 0,
      reserveHistory: [],
      decisionId: null,
      closedAt: null,
      outcome: null,
      intakeRunId: null,
      pausedDays: 0,
      pausedSince: null,
    };
    if (sp.pol.home && !sp.location) c.location = `${sp.pol.home.address.line1}, ${sp.pol.home.address.postcode}`;
    claims.push(c);
    const { docs, amount } = docsFor(c, sp.cust, sp.pol, n);
    if (c.estimate === null) c.estimate = Math.round((amount * (0.9 + r.next() * 0.25)) / 10) * 10;
    c.complexity = complexityFor(sp.type, c.estimate, false, settings);
    if ((sp.type === "home_theft" || sp.type === "motor_theft" || sp.type === "baggage") && docs[0].kind === "Police report") c.policeRef = docs[0].text.match(/Crime reference: (\S+)/)?.[1] ?? null;
    ev(c, repIso, "status", `Claim reported by ${c.channel === "Phone" ? "phone" : c.channel === "Email" ? "email" : "the customer online"}`, c.channel === "Phone" ? aisha.id : null, true);

    const handler = sp.handler === undefined ? handlerFor(c.product) : sp.handler;
    const ageMins = (T - rep.getTime()) / 60_000;
    if (handler) {
      c.handlerId = handler.id;
      assignments.push({ ...rec(at(repIso, 2)), claimId: c.id, userId: handler.id, assignedBy: null, at: at(repIso, 2), endedAt: null, reason: `Routed to ${c.product.toLowerCase()} claims` });
      ev(c, at(repIso, 2), "assignment", `Assigned to ${handler.name}`, null);
    }
    const ackLate = sp.status === "New" && ageMins > 26 * 60;
    if (sp.status !== "New" || (!ackLate && ageMins > 60 && r.chance(0.5))) {
      c.acknowledgedAt = clampNow(at(repIso, r.int(8, sp.status === "New" ? 50 : 600)));
      ev(c, c.acknowledgedAt, "communication", "Acknowledgement sent", handler?.id ?? null, true);
      msg(c, sp.cust, c.acknowledgedAt, "acknowledge", `We've received your claim ${c.ref}`, `Hi ${sp.cust.name.split(" ")[0]}, thanks for letting us know. Your claim reference is ${c.ref}. ${handler?.name ?? "Our team"} is looking after it.`, handler?.id ?? null);
    }
    if (sp.status !== "New") {
      const fc = at(repIso, r.int(3 * 60, r.chance(0.12) ? 4 * 24 * 60 : 40 * 60));
      if (new Date(fc).getTime() < T) {
        c.firstContactAt = fc;
        ev(c, fc, "note", `First contact: called ${sp.cust.name.split(" ")[0]} to talk through the claim and next steps`, handler?.id ?? null);
      }
      c.reserve = Math.round((c.estimate ?? amount) / 50) * 50;
      c.reserveHistory.push({ at: at(repIso, 90), by: handler?.id ?? null, amount: c.reserve, reason: "Initial reserve" });
      ev(c, at(repIso, 90), "reserve", `Reserve set at £${c.reserve.toLocaleString("en-GB")}`, handler?.id ?? null);
    }

    // Documents: how much evidence has arrived depends on the stage
    const stageDocs = sp.noDocs ? [] : sp.status === "New" ? docs.slice(0, r.int(0, 1)) : sp.status === "Awaiting evidence" ? docs.slice(1) : docs;
    stageDocs.forEach((dc, i) => {
      const upAt = clampNow(at(repIso, 60 * (2 + i * r.int(3, 30))));
      const mode = sp.status === "New" ? "none" : sp.status === "Assessing" && i === stageDocs.length - 1 && r.chance(0.5) ? (r.chance(0.5) ? "none" : "pending") : "reviewed";
      addDoc(c, dc, upAt, { by: null, extract: mode, source: dc.kind === "Repair invoice" ? r.pick(["Customer portal", "Repairer", "Email"]) : "Customer portal" });
    });

    if (sp.status === "Awaiting evidence") {
      const item = c.checklist.find((i) => i.required && i.status === "Outstanding");
      if (item) {
        const overdue = r.chance(0.4);
        const reqAt = ago(overdue ? r.int(16, 21) : r.int(2, 9), r.int(9 * 60, 16 * 60));
        const e: EvidenceRequest = { ...rec(reqAt), ref: `EV-${3101 + evidence.length}`, claimId: c.id, item: item.key, label: item.label, message: "Clear photos from a few angles, showing the whole of the damaged area.", requestedBy: handler?.id ?? null, requestedAt: reqAt, dueAt: addDays(reqAt, settings.evidenceDays).toISOString(), status: "Open", receivedAt: null, docIds: [], reminders: overdue ? [addDays(reqAt, settings.reminderDays).toISOString()] : [] };
        evidence.push(e);
        c.pausedSince = reqAt;
        ev(c, reqAt, "evidence", `Requested: ${item.label} (${e.ref}), due ${isoDate(new Date(e.dueAt))}`, handler?.id ?? null, true);
        msg(c, sp.cust, reqAt, "evidence_request", `Please send: ${item.label}`, `Hi ${sp.cust.name.split(" ")[0]}, to keep your claim ${c.ref} moving we need: ${item.label.toLowerCase()}. Please upload it in your account.`, handler?.id ?? null);
        for (const rm of e.reminders) msg(c, sp.cust, rm, "evidence_reminder", `Reminder: we still need ${item.label.toLowerCase()}`, `Hi ${sp.cust.name.split(" ")[0]}, a quick reminder that we're still waiting for ${item.label.toLowerCase()} for claim ${c.ref}.`, null);
      }
    } else if (sp.status !== "New" && r.chance(0.55) && stageDocs.length) {
      // An earlier request that has since been answered (evidence turnaround history)
      const d = documents.filter((x) => x.claimId === c.id).slice(-1)[0];
      const reqAt = at(repIso, 60 * r.int(20, 30));
      const recv = clampNow(at(reqAt, 60 * 24 * r.int(2, 8) + r.int(0, 600)));
      if (recv > reqAt) {
        d.createdAt = d.updatedAt = recv;
        const de = events.find((x) => x.claimId === c.id && x.kind === "document" && x.text.includes(d.ref));
        if (de) de.at = de.createdAt = recv;
        if (d.extraction) {
          d.extraction.at = clampNow(at(recv, 40));
          if (d.extraction.reviewedAt) d.extraction.reviewedAt = clampNow(at(recv, 120));
        }
        const item = c.checklist.find((i) => i.docIds.includes(d.id));
        const e: EvidenceRequest = { ...rec(reqAt), ref: `EV-${3101 + evidence.length}`, claimId: c.id, item: item?.key ?? "other", label: item?.label ?? d.kind, message: "Please upload this so we can assess the claim.", requestedBy: handler?.id ?? null, requestedAt: reqAt, dueAt: addDays(reqAt, settings.evidenceDays).toISOString(), status: "Received", receivedAt: d.createdAt, docIds: [d.id], reminders: [] };
        evidence.push(e);
        c.pausedDays += Math.max(0, (new Date(d.createdAt).getTime() - new Date(reqAt).getTime()) / 86_400_000);
        ev(c, reqAt, "evidence", `Requested: ${e.label} (${e.ref})`, handler?.id ?? null, true);
        ev(c, d.createdAt, "evidence", `Received: ${e.label}`, null, true);
      }
    }

    // Decisions and payments
    const decide = (outcome: Outcome, when: string, status: Decision["status"]) => {
      const cov = coverages.find((x) => x.policyId === sp.pol.id && x.section === c.section)!;
      const assessed = outcome === "Partial" ? round2(amount * 0.7) : amount;
      const calc = settlement(outcome, assessed, cov.limit, cov.excess);
      const dec: Decision = { ...rec(when), claimId: c.id, outcome, reason: outcome === "Accept" ? "Loss is covered under the section and the evidence supports the amount claimed." : outcome === "Partial" ? "Part of the work relates to wear and tear, which the policy doesn't cover; the remainder is accepted." : "The damage isn't covered under the policy wording for this section.", basis: `${SECTIONS[c.section].label} — policy wording section ${r.int(2, 6)}.${r.int(1, 8)}`, assessed, limit: cov.limit, excess: cov.excess, settlement: calc.settlement, decidedBy: handler?.id ?? rebecca.id, decidedAt: when, status, reviewerId: null, reviewNote: null, reviewedAt: null, aiSuggested: null };
      decisions.push(dec);
      c.decisionId = dec.id;
      ev(c, when, "decision", `Decision recorded: ${outcome === "Partial" ? "partly accepted" : outcome === "Accept" ? "accepted" : "declined"}${calc.settlement ? ` — settlement £${calc.settlement.toLocaleString("en-GB", { minimumFractionDigits: 2 })}` : ""}`, dec.decidedBy, status !== "Pending review");
      return dec;
    };
    const pay = (dec: Decision, when: string, stage: "pending" | "approved" | "released") => {
      const repairer = sp.type === "motor_collision" || sp.type === "windscreen";
      const inv = documents.find((x) => x.claimId === c.id && x.kind === "Repair invoice");
      const bank = inv?.text.match(/Sort code ([\d-]+) · Account (\d+)/);
      const big = dec.settlement > handler!.authority;
      const p: PaymentDraft = { ...rec(when), ref: `PAY-${41001 + payments.length}`, claimId: c.id, payee: repairer && inv ? (inv.text.split("\n")[0].replace(/\bLTD\b/, "Ltd").replace(/\b([A-Z])([A-Z]+)\b/g, (_, a: string, b: string) => a + b.toLowerCase())) : sp.cust.name, payeeType: repairer && inv ? "Repairer" : "Customer", method: "Bank transfer", sortCode: bank ? bank[1] : `${r.int(10, 89)}-${r.int(10, 99)}-${r.int(10, 99)}`, account: bank ? bank[2] : String(r.int(10_000_000, 99_999_999)), amount: dec.settlement, breakdown: { assessed: dec.assessed, excess: dec.excess, limit: dec.limit }, createdBy: dec.decidedBy, status: stage === "pending" ? "Pending approval" : stage === "approved" ? "Approved" : "Released", approvalId: null, releasedAt: null, bankRef: null, recon: "Unreconciled", reconNote: null };
      const approver = big || dec.decidedBy !== daniel.id ? (big || dec.decidedBy === rebecca.id ? rebecca : daniel) : hannah;
      const a: Approval = { ...rec(when), ref: `APR-${9001 + approvals.length}`, subject: "payment", subjectId: p.id, claimId: c.id, amount: p.amount, requestedBy: dec.decidedBy, requestedAt: when, route: "authority", status: stage === "pending" ? "Pending" : "Approved", decidedBy: stage === "pending" ? null : (approver.id === dec.decidedBy ? rebecca.id : approver.id), decidedAt: stage === "pending" ? null : clampNow(at(when, r.int(60, 60 * 30))), note: null };
      p.approvalId = a.id;
      approvals.push(a);
      payments.push(p);
      ev(c, when, "payment", `Payment ${p.ref} of £${p.amount.toLocaleString("en-GB", { minimumFractionDigits: 2 })} to ${p.payee} sent for approval`, dec.decidedBy);
      if (a.decidedAt) ev(c, a.decidedAt, "payment", `${p.ref} approved by ${users.find((u) => u.id === a.decidedBy)!.name}`, a.decidedBy);
      if (stage === "released") {
        p.releasedAt = clampNow(at(a.decidedAt!, r.chance(0.1) ? 60 * 24 * 7 : r.int(60, 60 * 40)));
        p.bankRef = `HM${String(r.int(100000, 999999))}`;
        const daysSince = (T - new Date(p.releasedAt).getTime()) / 86_400_000;
        p.recon = daysSince > 3 ? (r.chance(0.94) ? "Matched" : "Exception") : "Unreconciled";
        if (p.recon === "Exception") p.reconNote = "Bank returned the payment — account closed";
        ev(c, p.releasedAt, "payment", `Payment of £${p.amount.toLocaleString("en-GB", { minimumFractionDigits: 2 })} sent to ${p.payee}`, null, true);
        msg(c, sp.cust, p.releasedAt, "payment_released", `Payment sent for claim ${c.ref}`, `Hi ${sp.cust.name.split(" ")[0]}, we've sent £${p.amount.toLocaleString("en-GB", { minimumFractionDigits: 2 })} to ${p.payee} for claim ${c.ref}. Payment reference ${p.bankRef}.`, null);
      }
      return p;
    };

    const decAt = clampNow(at(repIso, 60 * 24 * Math.max(1, Math.min(sp.daysAgo - 1, r.int(2, settings.decisionDays[c.complexity] + (r.chance(0.12) ? 3 : -1))))));
    if (sp.status === "Closed") {
      const outcome = sp.outcome ?? "Accept";
      if (outcome === "Decline") {
        const dec = decide("Decline", decAt, "Approved");
        dec.reviewerId = eleanor.id;
        dec.reviewedAt = at(decAt, 60 * 20);
        dec.reviewNote = "Reasons are clear and refer to the wording. Complaint rights included.";
        c.closedAt = clampNow(at(decAt, 60 * 22));
        c.outcome = "Declined";
        msg(c, sp.cust, c.closedAt, "decision_decline", `Our decision on claim ${c.ref}`, `Hi ${sp.cust.name.split(" ")[0]}, we've carefully reviewed claim ${c.ref}. ${dec.reason}`, handler?.id ?? null, "Email");
      } else {
        const dec = decide(outcome, decAt, "Recorded");
        if (dec.settlement > 0) {
          const p = pay(dec, at(decAt, 30), "released");
          c.closedAt = clampNow(at(p.releasedAt!, 60 * r.int(2, 48)));
          c.outcome = "Settled";
        } else {
          c.closedAt = clampNow(at(decAt, 60));
          c.outcome = "No payment";
        }
      }
      ev(c, c.closedAt!, "status", `Claim closed — ${c.outcome?.toLowerCase()}`, handler?.id ?? null, true);
      c.reserve = 0;
      if (c.reserveHistory.length) c.reserveHistory.push({ at: c.closedAt!, by: handler?.id ?? null, amount: 0, reason: "Released on closure" });
    } else if (sp.status === "Withdrawn") {
      c.closedAt = clampNow(at(repIso, 60 * 24 * r.int(2, 9)));
      c.outcome = "Withdrawn";
      c.reserve = 0;
      if (c.reserveHistory.length) c.reserveHistory.push({ at: c.closedAt, by: handler?.id ?? null, amount: 0, reason: "Released — claim withdrawn" });
      ev(c, c.closedAt, "status", "Claim withdrawn by the customer", handler?.id ?? null, true);
    } else if (sp.status === "Settling") {
      const dec = decide("Accept", decAt, "Recorded");
      pay(dec, at(decAt, 25), r.chance(0.7) ? "pending" : "approved");
    } else if (sp.status === "Decision review") {
      decide("Decline", decAt, "Pending review");
      const dec = decisions[decisions.length - 1];
      approvals.push({ ...rec(decAt), ref: `APR-${9001 + approvals.length}`, subject: "decision", subjectId: dec.id, claimId: c.id, amount: null, requestedBy: dec.decidedBy, requestedAt: decAt, route: "compliance", status: "Pending", decidedBy: null, decidedAt: null, note: null });
    }
    return c;
  }

  // Scenario claims
  const jamesClaim = build({ cust: james, pol: jamesMotor, type: "motor_collision", daysAgo: 24, status: "Closed", handler: daniel, channel: "Portal", description: "A car pulled out of a side road and hit my rear quarter.", location: "Stanningley Road, Leeds", noDocs: true });
  {
    const inv = invoiceDoc({ ...GARAGE, number: "INV-20931", date: isoDate(addDays(jamesClaim.incidentDate, 5)), customer: james.name, claimRef: jamesClaim.ref, subject: { vehicle: "Volkswagen Golf", reg: jamesMotor.vehicle!.reg }, lines: [["Rear quarter panel — repair and refinish", 980], ["Rear bumper cover — supply", 560], ["Paint and materials", 360], ["Labour 7 hrs @ £50.00", 350]] });
    const repAt = jamesClaim.reportedAt;
    addDoc(jamesClaim, photoDoc("car-side", at(`${jamesClaim.incidentDate}T${jamesClaim.incidentTime}:00`, 14)), at(repAt, 30));
    addDoc(jamesClaim, inv, at(repAt, 60 * 24 * 5), { source: "Repairer" });
    addDoc(jamesClaim, incidentReportDoc({ holder: james.name, policyRef: jamesMotor.ref, date: jamesClaim.incidentDate, time: jamesClaim.incidentTime!, location: jamesClaim.location, reg: jamesMotor.vehicle!.reg, driver: james.name, otherReg: jamesClaim.thirdParty?.reg ?? "N/A", otherDriver: jamesClaim.thirdParty?.name || "N/A", police: "No", injuries: "None", what: "Car pulled out of side road into my rear quarter", signed: isoDate(addDays(jamesClaim.incidentDate, 1)) }), at(repAt, 60 * 26));
    const dec = decisions.find((x) => x.id === jamesClaim.decisionId)!;
    const amount = 2700;
    const calc = settlement("Accept", round2(amount * 1.2), null, dec.excess);
    Object.assign(dec, { assessed: round2(amount * 1.2), settlement: calc.settlement });
    const p = payments.find((x) => x.claimId === jamesClaim.id)!;
    Object.assign(p, { payee: "Castle Street Motors Ltd", payeeType: "Repairer", sortCode: GARAGE.sortCode, account: GARAGE.account, amount: calc.settlement, breakdown: { assessed: dec.assessed, excess: dec.excess, limit: null } });
    approvals.find((a) => a.subjectId === p.id)!.amount = calc.settlement;
    jamesClaim.estimate = 3200;
  }

  const tomClaim = build({ cust: tom, pol: tomHome, type: "storm", daysAgo: 6, status: "Assessing", handler: hannah, channel: "Portal", description: "Storm Darragh blew down six panels of the back garden fence and two posts snapped.", estimate: 1250, noDocs: true, incidentGap: 2 });
  {
    const addr = `${tom.address.line1}, ${tom.address.town} ${tom.address.postcode}`;
    addDoc(tomClaim, photoDoc("fence-down", at(`${tomClaim.incidentDate}T08:20:00`, 0)), at(tomClaim.reportedAt, 20));
    addDoc(tomClaim, estimateDoc({ supplier: "Moorside Builders", address: "14 Station Parade, Horsforth LS18 5BH", number: "MB-3517", date: isoDate(addDays(tomClaim.incidentDate, 3)), subject: { property: addr }, lines: [["Replace fence panels (6) and posts (2)", 860], ["Remove and dispose of damaged panels", 180]] }), at(tomClaim.reportedAt, 60 * 26));
    ev(tomClaim, at(tomClaim.reportedAt, 60 * 30), "note", "Policy wording 3.4: storm cover excludes fences, gates and hedges. Fence is the only damage reported.", hannah.id);
  }

  const raviClaim = build({ cust: ravi, pol: raviTravel, type: "travel_medical", daysAgo: 9, status: "Settling", handler: hannah, channel: "Portal", description: "I slipped on wet steps at the hotel pool in Málaga and broke my wrist. Treated at the local hospital.", location: "Málaga, Spain", incidentGap: 6 });
  {
    const dec = decisions.find((x) => x.id === raviClaim.decisionId)!;
    const p = payments.find((x) => x.claimId === raviClaim.id)!;
    const ap = approvals.find((a) => a.subjectId === p.id)!;
    Object.assign(p, { status: "Pending approval", createdBy: hannah.id });
    Object.assign(ap, { status: "Pending", decidedBy: null, decidedAt: null, requestedBy: hannah.id });
    dec.decidedBy = hannah.id;
    events.splice(events.findIndex((e) => e.claimId === raviClaim.id && /approved by/.test(e.text)) >>> 0, events.some((e) => e.claimId === raviClaim.id && /approved by/.test(e.text)) ? 1 : 0);
  }

  // Overdue evidence on a home claim (vulnerable customer — handle with care)
  build({ cust: nadia, pol: nadiaHome, type: "escape_of_water", daysAgo: 23, status: "Awaiting evidence", handler: chloe, channel: "Phone" });
  // Early claim on a brand-new motor policy, referred for investigation
  const kClaim = build({ cust: kieran, pol: kieranMotor, type: "motor_collision", daysAgo: 12, status: "Referred", handler: daniel, channel: "Portal", description: "Someone reversed into my car in a supermarket car park and drove off.", location: "Sainsbury's car park, Moortown", incidentGap: 1 });
  {
    const ph = documents.find((d) => d.claimId === kClaim.id && d.kind === "Photo");
    if (ph?.photo) ph.photo.taken = at(`${isoDate(addDays(kClaim.incidentDate, -38))}T16:42:00`, 0);
  }
  // A decline waiting for compliance review
  build({ cust: sophieP, pol: sophieHome, type: "home_accidental", daysAgo: 8, status: "Decision review", handler: chloe });

  // Notified weeks after the incident — raises the late-notification flag
  const lateC = customers.filter((c) => policies.some((p) => p.customerId === c.id && p.product === "Home" && p.status === "Active")).slice(12, 13)[0];
  build({ cust: lateC, pol: policies.find((p) => p.customerId === lateC.id && p.product === "Home")!, type: "escape_of_water", daysAgo: 4, status: "Assessing", incidentGap: 41, description: "Found a slow leak under the bath has soaked the floorboards — it looks like it has been going on for weeks." });

  // Unacknowledged new claim that has breached its acknowledgement target
  const newC = customers.filter((c) => policies.some((p) => p.customerId === c.id && p.product === "Home" && p.status === "Active")).slice(8, 9)[0];
  build({ cust: newC, pol: policies.find((p) => p.customerId === newC.id && p.product === "Home")!, type: "escape_of_water", daysAgo: 1.3, status: "New", handler: null, channel: "Email" });

  // Everything else
  const pool = customers.filter((c) => ![laura, james, tom, ravi, nadia, kieran, sophieP].includes(c));
  const plan: { status: ClaimStatus; outcome?: Outcome; days: [number, number] }[] = [
    ...Array.from({ length: 4 }, () => ({ status: "New" as const, days: [0, 0.8] as [number, number] })),
    ...Array.from({ length: 9 }, () => ({ status: "Assessing" as const, days: [2, 16] as [number, number] })),
    ...Array.from({ length: 6 }, () => ({ status: "Awaiting evidence" as const, days: [5, 22] as [number, number] })),
    ...Array.from({ length: 1 }, () => ({ status: "Referred" as const, days: [10, 25] as [number, number] })),
    ...Array.from({ length: 4 }, () => ({ status: "Settling" as const, days: [5, 20] as [number, number] })),
    ...Array.from({ length: 27 }, () => ({ status: "Closed" as const, outcome: "Accept" as const, days: [20, 200] as [number, number] })),
    ...Array.from({ length: 4 }, () => ({ status: "Closed" as const, outcome: "Partial" as const, days: [25, 180] as [number, number] })),
    ...Array.from({ length: 4 }, () => ({ status: "Closed" as const, outcome: "Decline" as const, days: [25, 160] as [number, number] })),
    ...Array.from({ length: 3 }, () => ({ status: "Withdrawn" as const, days: [15, 150] as [number, number] })),
  ];
  plan.forEach((pl, i) => {
    const cust = pool[(i * 7 + 3) % pool.length];
    const pol = policies.find((p) => p.customerId === cust.id && p.status !== "Cancelled")!;
    if (!pol) return;
    const options = Object.values(CLAIM_TYPES).filter((t) => t.product === pol.product && coverages.some((cv) => cv.policyId === pol.id && cv.section === t.section && cv.included) && t.key !== "motor_theft");
    if (!options.length) return;
    const type = r.pick(options).key;
    const days = pl.days[0] + r.next() * (pl.days[1] - pl.days[0]);
    build({ cust, pol, type, daysAgo: days, status: pl.status, outcome: pl.outcome });
  });

  /* ── Review flags from the configured rules ── */
  const draft: ClaimState = { workspaceId: ws, seededAt: anchor.toISOString(), clock: { anchor: anchor.toISOString(), startedAt: Date.now() }, settings, users, customers, policies, coverages, claims, events, documents, evidence, flags, assignments, decisions, payments, approvals, comms, aiRuns, audit, history: [] };
  for (const c of claims) {
    for (const f of detectFlags(draft, c.id)) {
      const open = c.status !== "Closed" && c.status !== "Withdrawn" && c.status !== "Settling" && c.status !== "Decision review";
      const referred = c.id === kClaim.id;
      const rv = open ? null : c.handlerId;
      const flag: ReviewFlag = { ...rec(at(c.reportedAt, 60 * 3)), ref: `FLG-${2201 + flags.length}`, claimId: c.id, ...f, status: referred ? "Referred" : open ? "Open" : "Explained", reviewedBy: referred ? daniel.id : rv, reviewedAt: referred ? at(c.reportedAt, 60 * 30) : open ? null : at(c.reportedAt, 60 * 26), reviewNote: referred ? "Photo metadata pre-dates the policy. Referred to the investigations team for a vehicle inspection." : open ? null : "Checked with the customer and supplier — explained, no concern." };
      flags.push(flag);
      ev(c, flag.createdAt, "flag", `Review flag raised: ${flag.label} (${flag.ref})`, null);
      if (flag.reviewedAt) ev(c, flag.reviewedAt, "flag", `${flag.ref} ${flag.status === "Referred" ? "referred for investigation" : "reviewed — explained"}`, flag.reviewedBy);
    }
  }
  if (!flags.some((f) => f.claimId === kClaim.id)) {
    flags.push({ ...rec(at(kClaim.reportedAt, 180)), ref: `FLG-${2201 + flags.length}`, claimId: kClaim.id, rule: "early_claim", key: `early_claim:${kClaim.ref}`, label: FLAG_RULES.early_claim.label, severity: "Medium", weight: 20, explanation: "The incident happened within a month of the policy starting.", evidence: [], status: "Referred", reviewedBy: daniel.id, reviewedAt: at(kClaim.reportedAt, 60 * 30), reviewNote: "Referred for a vehicle inspection." });
  }

  /* ── Earlier AI activity (for oversight and the override rate) ── */
  const agentsFor: [AiRun["agent"], string][] = [["extract", "Extract the fields from this document"], ["summary", "Summarise this case for me"], ["intake", "Report a claim"], ["anomaly", "Explain the open flags"], ["status", "What's happening with my claim?"]];
  claims.filter((c) => c.reportedAt > ago(40)).forEach((c, i) => {
    const [agent, prompt] = agentsFor[i % agentsFor.length];
    const when = clampNow(at(c.reportedAt, 60 * r.int(1, 40)));
    const decided = agent === "extract" || agent === "intake";
    const outcome: AiRun["outcome"] = decided ? (r.chance(0.24) ? "modified" : "accepted") : agent === "anomaly" && r.chance(0.3) ? "rejected" : null;
    aiRuns.push({ ...rec(when), traceId: `tr_${uuid(r).slice(0, 12)}`, agent, actorId: agent === "intake" || agent === "status" ? null : c.handlerId, prompt, output: { answer: agent === "summary" ? `Case ${c.ref}: ${typeLabelSeed(c.type)}, reported ${isoDate(new Date(c.reportedAt))}.` : agent === "extract" ? "Fields extracted for review." : agent === "intake" ? "Draft claim prepared from the customer's description." : agent === "anomaly" ? "Explained the configured flags; no conclusion drawn." : "Shared the claim's current status.", confidence: "high", citations: [], handoff: { needed: false, to: null, reason: null } }, mode: "live", model: "claude-opus-5-5", latencyMs: r.int(2200, 7400), tokensIn: r.int(1800, 5200), tokensOut: r.int(180, 900), costUsd: 0, validation: r.chance(0.1) ? "repaired" : "passed", kind: decided ? "completed" : "suggestion", approval: decided ? "approved" : null, outcome, feedback: r.chance(0.3) ? (r.chance(0.85) ? "up" : "down") : null, error: null, subject: c.id, tools: [] });
    const last = aiRuns[aiRuns.length - 1];
    last.costUsd = Math.round(((last.tokensIn * 4 + last.tokensOut * 20) / 1_000_000) * 10000) / 10000;
  });

  /* ── Audit (recent sign-ins and record access) ── */
  const staff = [marcus, rebecca, daniel, hannah, chloe, graham, aisha, eleanor];
  for (let i = 0; i < 40; i++) {
    const u = staff[i % staff.length];
    const when = ago(r.int(0, 6), r.int(8 * 60, 17 * 60));
    if (new Date(when).getTime() > T) continue;
    audit.push({ ...rec(when), actorId: u.id, action: "auth.login", entity: "user", entityId: u.id, detail: `${u.name} signed in` });
    const c = r.pick(claims);
    audit.push({ ...rec(at(when, r.int(2, 50))), actorId: u.id, action: "record.view", entity: "claim", entityId: c.id, detail: `${u.name} opened ${c.ref}` });
  }
  audit.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  /* ── Twelve months of history for trends ── */
  const history: MonthStat[] = [];
  for (let i = 12; i >= 1; i--) {
    const m = addMonths(new Date(anchor.getFullYear(), anchor.getMonth(), 1), -i);
    const season = Math.cos(((m.getMonth() + 1) / 12) * Math.PI * 2); // more claims in winter
    const opened = Math.round(118 + season * 22 + r.int(-8, 8));
    const fl = {} as Record<FlagRule, number>;
    (Object.keys(FLAG_RULES) as FlagRule[]).forEach((k) => (fl[k] = Math.max(0, Math.round(FLAG_RULES[k].weight / 6 + r.int(-2, 3) + (k === "duplicate_invoice" && i < 4 ? 2 : 0)))));
    history.push({
      month: isoDate(m).slice(0, 7),
      opened,
      closed: Math.round(opened * (0.9 + r.next() * 0.15)),
      fnolMinutes: Math.round((15.5 - (12 - i) * 0.45 + r.next() * 1.6) * 10) / 10,
      correctionPct: Math.round((13.5 - (12 - i) * 0.35 + r.next() * 2) * 10) / 10,
      avgAgeDays: Math.round((13.8 - (12 - i) * 0.35 + season * 1.2 + r.next() * 1.2) * 10) / 10,
      evidenceDays: Math.round((5.8 - (12 - i) * 0.12 + r.next() * 0.8) * 10) / 10,
      slaPct: Math.round((86 + (12 - i) * 0.6 + r.next() * 2.2) * 10) / 10,
      overridePct: Math.round((19 - (12 - i) * 0.4 + r.next() * 2.5) * 10) / 10,
      paid: Math.round((opened * 1650 + r.int(-20000, 20000)) / 100) * 100,
      flags: fl,
    });
  }

  claims.sort((a, b) => b.reportedAt.localeCompare(a.reportedAt));
  events.sort((a, b) => a.at.localeCompare(b.at));
  comms.sort((a, b) => b.at.localeCompare(a.at));
  aiRuns.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // Portal accounts for customers in the scenarios
  for (const c of [laura, tom, ravi]) users.push({ ...rec(ago(300)), name: c.name, email: c.email, phone: c.phone, role: "customer", title: c === laura ? "Motor and contents policies" : c === tom ? "Home policy" : "Travel and motor policies", hue: c.hue, customerId: c.id, authority: 0, lines: [] });
  void lauraHome;
  void handlers;
  void graham;

  return { ...draft, history, clock: { anchor: anchor.toISOString(), startedAt: Date.now() } };
}

const typeLabelSeed = (t: ClaimType) => CLAIM_TYPES[t].label.toLowerCase();
