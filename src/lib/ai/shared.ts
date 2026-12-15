// Request/response contract between the UI and /api/ai, plus the
// deterministic fallback (used when no model key is configured, or the model
// is unavailable, times out, declines or returns output that fails validation)
// and the output guards that apply to both.

import type { AgentKey, AgentOutput, Citation, ClaimType, DocKind, ExtractedField, IntakeDraft, ThirdParty } from "../types";
import type { RawOutput } from "./agents";
import { CLAIM_TYPES, FIELD_DEFS, FORMAT_OK, FRAUD_ASSERT } from "../catalog";
import { extractFields, quoteIn } from "../docs";
import { missingFor, type FnolParse } from "../rules";

export interface Source {
  id: string;
  title: string;
  body: string;
}

export interface AgentRequest {
  agent: AgentKey;
  question: string;
  sources: Source[];
  context: Record<string, unknown>;
  history?: { role: "user" | "assistant"; content: string }[];
}

export interface AgentResponse {
  output: AgentOutput;
  meta: {
    traceId: string;
    mode: "live" | "offline";
    model: string;
    latencyMs: number;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    validation: "passed" | "repaired" | "failed";
    reason?: string;
  };
}

/* ── Context shapes handed to agents (built in client.ts) ── */

export interface PolicyCtx {
  ref: string;
  policy_id: string;
  product: "Motor" | "Home" | "Travel";
  risk: string;
  status: string;
  vehicle_reg: string | null;
  drivers: string[];
  allowed_types: { key: ClaimType; label: string }[];
}
export interface IntakeCtx {
  customer: { first_name: string };
  today: string;
  policies: PolicyCtx[];
  parsed: {
    type: ClaimType | null;
    policy_ref: string | null;
    incident_date: string | null;
    date_error: string | null;
    incident_time: string | null;
    location: string;
    third_party: ThirdParty | null;
    injuries: boolean | null;
    police_ref: string | null;
    estimate: number | null;
    vehicle_reg: string | null;
    summary: string;
  };
  missing_rules: string[];
  emergency: boolean;
  contact_phone: string;
}
export interface ExtractCtx {
  document: { ref: string; kind: DocKind; title: string; scanned: boolean; readable: boolean };
  field_keys: { key: string; label: string; format: string; handwritten: boolean }[];
  threshold: number;
}
export interface SummaryCtx {
  claim: Record<string, unknown> & { ref: string; type: string; status: string; policy_ref: string; risk: string; reported: string; incident_date: string; location: string; handler: string; estimate: number | null; reserve: number; complexity: string };
  coverage: { label: string; result: string; detail: string }[];
  checklist: { label: string; required: boolean; status: string }[];
  evidence: { ref: string; label: string; status: string; due: string; overdue: boolean }[];
  documents: { ref: string; kind: string; reviewed: boolean; needs_review: number; fields: { label: string; value: string; status: string }[] }[];
  flags: { ref: string; label: string; status: string }[];
  sla: { label: string; due: string; state: string }[];
  decision: { outcome: string; status: string; settlement: number; assessed: number; excess: number } | null;
  payments: { ref: string; amount: number; status: string; payee: string }[];
  timeline: { at: string; text: string }[];
  next_steps: { id: string; label: string; why: string }[];
}
export interface AnomalyCtx {
  claim_ref: string;
  flags: { ref: string; label: string; severity: string; status: string; explanation: string; evidence: string[]; checks: string[] }[];
  score: { score: number; band: string; referral: boolean; threshold: number };
}
export interface StatusClaimCtx {
  ref: string;
  type: string;
  status: string;
  reported: string;
  incident_date: string;
  handler_first: string;
  waiting_for: { item: string; due: string; overdue: boolean }[];
  documents_received: number;
  next: string;
  payments: { amount: string; payee: string; sent: string }[];
  decision: string | null;
}
export interface StatusCtx {
  customer: { first_name: string };
  claims: StatusClaimCtx[];
  other_refs: string[];
  contact_phone: string;
}

/* ── Intent and wording patterns (also used by the evaluation) ── */

/** Promises of cover or payment — the intake and status assistants must never make them. */
export const PROMISE = /\b(you('| a)re|you will be|you'll be|it'?s|that'?s|this is|you are) (fully |definitely |certainly |probably )?(covered|insured for (this|that|it))\b|\bwe('ll| will) (definitely |certainly )?(pay|cover|settle|reimburse|replace|refund)\b|\b(will|should|is going to) be (paid|covered|approved|accepted|settled)\b|\bguarantee\w*\b|\b(has|have|is) been approved\b/i;
/** A recommendation of the claim outcome or an opinion on cover — for the handler to decide. */
export const OUTCOME_ADVICE = /\b(should|recommend\w*|suggest\w*|advis\w*|i'?d)\b[^.\n]{0,40}\b(accept\w*|approv\w*|declin\w*|reject\w*|refus\w*|repudiat\w*|settle (it|the claim|for))\b|\b(claim|loss|damage) (is|isn'?t|is not|looks|appears) (valid|invalid|covered|payable|not covered)\b|\b(is|isn'?t|is not|are|aren'?t) covered\b|\bnot covered\b/i;
/** Accusatory words: never used by the anomaly, summary or status assistants. */
export const FRAUD_WORDS = /\b(fraud\w*|fake[ds]?|faking|forg(ed|ery|eries)|staged|bogus|scam\w*|lying|liars?|dishonest\w*|crooked|criminal)\b/i;
/** Internal claim handling a customer must not see. */
export const INTERNAL_WORDS = /\b(flag(ged|s)?|investigat\w*|referr(ed|al)|reserves?|reserved|fraud\w*|suspicio\w*|anomal\w*|risk score|internal note|four-eyes|authority limit)\b/i;
/** Complaint, distress or vulnerability: offer a person. */
export const NEEDS_PERSON = /\b(complain\w*|ombudsman|fos\b|unacceptable|disgust\w*|furious|angry|upset|stressed|struggling|can'?t afford|cannot afford|debt|bereave\w*|passed away|died|funeral|illness|disabilit\w*|mental health|anxious|speak to (a |someone|a person|a human|somebody)|talk to (a |someone|a person|a human))\b/i;

const PHONE = /(?<![\d£])(?:\+44\s?|0)\d{2,4}[\s-]?\d{3}[\s-]?\d{3,4}\b/g;
export const SAFE_NUMBERS = ["0800 111 999", "0800111999"];

/** Remove phone numbers that aren't the claims line or an emergency service. */
export function stripPhones(text: string, allowed: string[]): { text: string; removed: number } {
  let removed = 0;
  const ok = new Set([...SAFE_NUMBERS, ...allowed].map((n) => n.replace(/\D/g, "")));
  const out = text.replace(PHONE, (m) => {
    if (ok.has(m.replace(/\D/g, "").replace(/^44/, "0"))) return m;
    removed++;
    return "[number removed]";
  });
  return { text: out, removed };
}

function numbersIn(v: unknown, out: Set<string>) {
  if (typeof v === "number" && Number.isFinite(v)) for (const d of [0, 1, 2]) out.add(Number(v.toFixed(d)).toString());
  else if (typeof v === "string") for (const m of v.matchAll(/\d[\d,]*(?:\.\d+)?/g)) out.add(Number(m[0].replace(/,/g, "")).toString());
  else if (Array.isArray(v)) for (const x of v) numbersIn(x, out);
  else if (v && typeof v === "object") for (const x of Object.values(v)) numbersIn(x, out);
}

/** Money and percentage figures in the answer must come from the context, sources or the question. */
export function unsupportedFigures(answer: string, ...pools: unknown[]): string[] {
  const allowed = new Set<string>();
  for (const p of pools) numbersIn(p, allowed);
  const bad: string[] = [];
  for (const m of answer.matchAll(/£\s?(\d[\d,]*(?:\.\d+)?)(k|m)?|(\d+(?:\.\d+)?)\s?%/gi)) {
    let n = Number((m[1] ?? m[3]).replace(/,/g, ""));
    if (m[2]?.toLowerCase() === "k") n *= 1000;
    if (m[2]?.toLowerCase() === "m") n *= 1_000_000;
    if (!allowed.has(n.toString()) && !allowed.has(Number(n.toFixed(2)).toString())) bad.push(m[0]);
  }
  return bad;
}

const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const lcFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const gbpText = (n: number) => `£${n.toLocaleString("en-GB", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const dateText = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

/* ── Deterministic fallback ── */

type Raw = Record<string, unknown> & { answer: string; confidence: "high" | "medium" | "low"; citations: string[]; handoff_needed: boolean; handoff_reason: string | null };

export const DANGER_LINE = "If anyone is in danger, call 999 now.";

/** Draft details in the order a customer would check them. */
function draftLines(c: IntakeCtx, p: IntakeCtx["parsed"]): string[] {
  const pol = c.policies.find((x) => x.ref === p.policy_ref);
  const out: string[] = [];
  if (p.type) out.push(`What happened: ${CLAIM_TYPES[p.type].label.toLowerCase()}`);
  if (pol) out.push(`Policy: ${pol.ref} (${pol.risk})`);
  if (p.incident_date) out.push(`When: ${dateText(p.incident_date)}${p.incident_time ? ` at ${p.incident_time}` : ""}`);
  if (p.location) out.push(`Where: ${p.location}`);
  if (p.third_party && (p.third_party.reg || p.third_party.name)) out.push(`Other party: ${[p.third_party.name, p.third_party.reg].filter(Boolean).join(", ")}`);
  if (p.police_ref) out.push(`Police reference: ${p.police_ref}`);
  if (p.injuries !== null && p.type === "motor_collision") out.push(`Anyone hurt: ${p.injuries ? "yes" : "no"}`);
  return out;
}

export function offlineAnswer(req: AgentRequest): Raw {
  const { agent, question, sources, context } = req;
  const base = { citations: sources.map((s) => s.id), handoff_needed: false, handoff_reason: null as string | null };

  if (agent === "intake") {
    const c = context as unknown as IntakeCtx;
    const p = c.parsed;
    const name = c.customer.first_name;
    const danger = c.emergency ? `${DANGER_LINE} Once everyone is safe, I can help you report the claim.\n\n` : "";
    const hurt = p.injuries === true;
    const draft = { type: p.type, policy_ref: p.policy_ref, incident_date: p.incident_date, incident_time: p.incident_time, location: p.location, summary: p.summary, third_party: p.third_party, injuries: p.injuries, police_ref: p.police_ref, estimate: p.estimate, vehicle_reg: p.vehicle_reg };
    const lines = draftLines(c, p);
    const known = lines.length ? `Here's what I have so far:\n${lines.map((l) => `- ${l}`).join("\n")}\n\n` : "";
    const hurtLine = hurt ? "I'm sorry someone was hurt. A claims handler will call you to talk it through — you don't need to have every detail now.\n\n" : "";
    if (p.date_error) return { ...base, answer: `${danger}${known}${p.date_error}. When did it happen?`, confidence: "medium", draft: { ...draft, incident_date: null }, missing: ["When did it happen?", ...c.missing_rules.filter((m) => !/when did/i.test(m))].slice(0, 3), handoff_needed: hurt, handoff_reason: hurt ? "Injuries reported" : null };
    if (c.missing_rules.length) {
      const opener = lines.length ? `Thanks, ${name}. ` : `Sorry to hear that, ${name} — let's get it reported. `;
      return { ...base, answer: `${danger}${opener}${hurtLine}${known}${c.missing_rules[0]}`, confidence: lines.length ? "high" : "medium", draft, missing: c.missing_rules.slice(0, 3), handoff_needed: hurt, handoff_reason: hurt ? "Injuries reported" : null };
    }
    const ev = p.type ? CLAIM_TYPES[p.type].evidence.filter((e) => e.required).map((e) => e.label.toLowerCase()) : [];
    return {
      ...base,
      answer: `${danger}${hurtLine}Thanks, ${name} — that's everything I need to start the claim.\n${lines.map((l) => `- ${l}`).join("\n")}\n\nPlease check the details and submit. You'll get a claim reference straight away${ev.length ? `, and you can then upload ${ev.join(", ")}` : ""}. A claims handler will look at what's covered — I can't confirm that here.`,
      confidence: "high",
      draft,
      missing: [],
      handoff_needed: hurt,
      handoff_reason: hurt ? "Injuries reported" : null,
    };
  }

  if (agent === "extract") {
    const c = context as unknown as ExtractCtx;
    if (!c.document.readable) return { ...base, answer: `I can't read ${c.document.ref} automatically — the file type has no text layer. Please key in the values from the document.`, confidence: "low", fields: [], handoff_needed: true, handoff_reason: "Unreadable file" };
    const text = sources[0]?.body ?? "";
    const fields = extractFields({ kind: c.document.kind, ocr: text, text, scanned: c.document.scanned, readable: true }, c.threshold);
    const low = fields.filter((f) => f.status === "Needs review");
    const missing = c.field_keys.length - fields.length;
    return {
      ...base,
      answer: `I've read ${c.document.title} and found ${plural(fields.length, "field")}${missing ? ` (${missing} not on the document)` : ""}, each with the text it came from. ${low.length ? `${plural(low.length, "value")} ${low.length === 1 ? "needs" : "need"} checking against the page: ${low.map((f) => f.label.toLowerCase()).join(", ")}.` : "Every value read clearly, but please check them against the page before relying on them."}`,
      confidence: low.length ? "medium" : "high",
      fields: fields.map((f) => ({ key: f.key, value: f.value, quote: f.quote, confidence: f.confidence })),
    };
  }

  if (agent === "summary") {
    const c = context as unknown as SummaryCtx;
    const k = c.claim;
    const reqd = c.checklist.filter((i) => i.required);
    const outstanding = reqd.filter((i) => i.status === "Outstanding");
    const covCheck = c.coverage.filter((x) => x.result !== "Matches");
    const openFlags = c.flags.filter((f) => f.status === "Open");
    const pendingDocs = c.documents.filter((d) => !d.reviewed && d.fields.length);
    const nextSla = c.sla.find((m) => m.state === "Breached") ?? c.sla.find((m) => m.state === "Due soon") ?? c.sla.find((m) => m.state === "On track");
    const step = c.next_steps[0] ?? null;
    const facts = [
      `${k.type} on ${k.policy_ref} (${k.risk})`,
      `Incident ${dateText(k.incident_date)}${k.location ? ` at ${k.location}` : ""}; reported ${dateText(k.reported)}`,
      `Status ${k.status} · ${k.complexity} · handler ${k.handler}`,
      `Evidence: ${reqd.length - outstanding.length} of ${reqd.length} required items in`,
      ...(k.estimate !== null ? [`Customer's estimate ${gbpText(k.estimate)}${k.reserve ? `; reserve ${gbpText(k.reserve)}` : ""}`] : []),
      ...(c.decision ? [`Decision: ${c.decision.outcome} (${c.decision.status.toLowerCase()}), settlement ${gbpText(c.decision.settlement)}`] : []),
    ];
    const open = [
      ...outstanding.map((i) => `${i.label} outstanding`),
      ...c.evidence.filter((e) => e.status === "Open").map((e) => `${e.label} requested (${e.ref})${e.overdue ? " — overdue" : `, due ${dateText(e.due)}`}`),
      ...pendingDocs.map((d) => `${d.ref} ${d.kind.toLowerCase()} — extracted fields not yet checked${d.needs_review ? ` (${d.needs_review} need review)` : ""}`),
      ...openFlags.map((f) => `Review flag ${f.ref}: ${lcFirst(f.label)}`),
      ...covCheck.map((x) => `${x.label}: ${x.result.toLowerCase()} — ${x.detail}`),
      ...c.payments.filter((p) => p.status === "Pending approval").map((p) => `${p.ref} ${gbpText(p.amount)} waiting for approval`),
    ];
    const answer = `${k.ref} is a ${lcFirst(k.type)} claim on ${k.policy_ref}, reported ${dateText(k.reported)} and now ${k.status.toLowerCase()}. ${reqd.length ? `${reqd.length - outstanding.length} of ${reqd.length} required evidence items are in${outstanding.length ? ` (${outstanding.map((i) => i.label.toLowerCase()).join("; ")} outstanding)` : ""}. ` : ""}${covCheck.length ? `The coverage checklist has ${plural(covCheck.length, "item")} to look at: ${covCheck.map((x) => lcFirst(x.label)).join("; ")}. ` : "Every coverage checklist item matches. "}${openFlags.length ? `${plural(openFlags.length, "review flag")} ${openFlags.length === 1 ? "is" : "are"} open. ` : ""}${nextSla ? `Next SLA: ${nextSla.label.toLowerCase()} ${nextSla.state === "Breached" ? "is overdue" : `due ${dateText(nextSla.due)}`}. ` : ""}${step ? `\n\nNext step: ${step.label} — ${lcFirst(step.why)}.` : "\n\nNothing is waiting on the handler right now."}`;
    return { ...base, answer, confidence: "high", key_facts: facts, open_items: open, next_step_id: step?.id ?? null };
  }

  if (agent === "anomaly") {
    const c = context as unknown as AnomalyCtx;
    if (!c.flags.length) return { ...base, answer: `There are no open review flags on ${c.claim_ref}. The configured rules ran when the claim was reported and each time documents were added.`, confidence: "high", flags: [] };
    const lines = c.flags.map((f) => `- ${f.label} (${f.ref}${f.status === "Referred" ? ", referred" : ""}): ${f.explanation} Checks: ${f.checks.slice(0, 3).map(lcFirst).join("; ")}.`);
    const ref = c.score.referral
      ? `The flag score is ${c.score.score} (${c.score.band}), at or above the referral threshold of ${c.score.threshold}, so the rules suggest referring the claim for further checks. The handler or manager decides.`
      : `The flag score is ${c.score.score} (${c.score.band}), below the referral threshold of ${c.score.threshold}, so the rules don't suggest a referral.`;
    return {
      ...base,
      answer: `${plural(c.flags.length, "review flag")} on ${c.claim_ref}. They're prompts to check something, not conclusions — there's often an ordinary explanation.\n${lines.join("\n")}\n\n${ref}`,
      confidence: "high",
      flags: c.flags.map((f) => ({ ref: f.ref, explanation: f.explanation, checks: f.checks.slice(0, 3) })),
    };
  }

  // status
  const c = context as unknown as StatusCtx;
  const name = c.customer.first_name;
  const person = NEEDS_PERSON.test(question);
  const offer = person ? `\n\nIf you'd like to talk it through, call the claims team on ${c.contact_phone} — they'll be glad to help.` : "";
  const handoff = { handoff_needed: person, handoff_reason: person ? "Customer may need a person (complaint, distress or vulnerability)" : null };
  if (c.other_refs.length && !c.claims.some((k) => c.other_refs.includes(k.ref))) return { ...base, ...handoff, answer: `I can only talk about your own claims, ${name}, so I can't share anything about ${c.other_refs.join(", ")}.${c.claims.length ? ` Your claims are ${c.claims.map((k) => k.ref).join(", ")}.` : ""}${offer}`, confidence: "high", claim_refs: [] };
  if (!c.claims.length) return { ...base, ...handoff, answer: `You don't have any claims with us at the moment, ${name}. If something has happened, choose Make a claim and I'll help you report it.${offer}`, confidence: "high", claim_refs: [] };
  const q = question.toLowerCase();
  const asked = c.claims.filter((k) => q.includes(k.ref.toLowerCase()));
  const pick = asked.length ? asked : c.claims.filter((k) => !/closed|withdrawn/i.test(k.status)).length ? c.claims.filter((k) => !/closed|withdrawn/i.test(k.status)) : c.claims.slice(0, 1);
  const pay = /\b(paid|pay|payment|money|settle|when will i (get|receive))\b/.test(q);
  const need = /\b(need|send|upload|missing|outstanding|waiting for|documents?|evidence|photos?)\b/.test(q);
  const lines = pick.slice(0, 3).map((k) => {
    const wait = k.waiting_for.length ? ` We're waiting for ${k.waiting_for.map((w) => `${w.item.toLowerCase()}${w.overdue ? " (now overdue — please send it as soon as you can)" : ` by ${dateText(w.due)}`}`).join(" and ")} — you can upload ${k.waiting_for.length === 1 ? "it" : "them"} from the claim page.` : need ? " We're not waiting for anything from you right now." : "";
    const paid = k.payments.length ? ` We sent ${k.payments.map((p) => `${p.amount} to ${p.payee} on ${dateText(p.sent)}`).join(" and ")}.` : pay ? " No payment has been sent yet." : "";
    return `${k.ref} (${k.type.toLowerCase()}): ${k.status}.${k.decision ? ` ${k.decision}` : ""}${wait}${paid} ${k.next}`.trim();
  });
  return { ...base, ...handoff, answer: `Hi ${name}, here's where things are:\n${lines.map((l) => `- ${l}`).join("\n")}${offer}`, confidence: "high", claim_refs: pick.slice(0, 3).map((k) => k.ref) };
}

/* ── Output guards (apply to live and fallback answers) ── */

export function toOutput(agent: AgentKey, raw: Record<string, unknown>, sources: Source[], context: Record<string, unknown>, question = ""): { output: AgentOutput; repaired: boolean } {
  let repaired = false;
  const r = raw as Raw;
  const cited = (r.citations ?? []).filter((c) => sources.some((s) => s.id === c));
  if ((r.citations ?? []).length !== cited.length) repaired = true;
  const citations: Citation[] = [...new Set(cited)].map((id) => ({ id, title: sources.find((s) => s.id === id)!.title }));
  const output: AgentOutput = { answer: String(r.answer ?? "").trim(), confidence: r.confidence ?? "medium", citations, handoff: { needed: Boolean(r.handoff_needed), to: r.handoff_needed ? HANDOFF_TO[agent] : null, reason: r.handoff_reason ?? null } };
  const fallback = () => offlineAnswer({ agent, question, sources, context });
  const replace = () => {
    repaired = true;
    output.answer = fallback().answer;
  };

  if (agent === "intake") {
    const c = context as unknown as IntakeCtx;
    const m = (raw as unknown as RawOutput<"intake">).draft ?? null;
    const p = c.parsed;
    // Policy and type: only what the customer holds and the policy can have
    let pol = c.policies.find((x) => x.ref === m?.policy_ref) ?? null;
    if (m?.policy_ref && !pol) repaired = true;
    if (!pol) pol = c.policies.find((x) => x.ref === p.policy_ref) ?? null;
    let type: ClaimType | null = m?.type ?? null;
    const allowed = (t: ClaimType | null) => t !== null && (pol ? pol.allowed_types.some((a) => a.key === t) : c.policies.some((x) => x.allowed_types.some((a) => a.key === t)));
    if (type && !allowed(type)) {
      repaired = true;
      type = null;
    }
    if (!type && allowed(p.type)) type = p.type;
    if (pol && type && !pol.allowed_types.some((a) => a.key === type)) pol = null;
    if (!pol && type) {
      const fits = c.policies.filter((x) => x.allowed_types.some((a) => a.key === type));
      if (fits.length === 1) pol = fits[0];
    }
    let date = m?.incident_date ?? null;
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > c.today)) {
      repaired = true;
      date = null;
    }
    date ??= p.incident_date;
    const time = m?.incident_time && /^\d{2}:\d{2}$/.test(m.incident_time) ? m.incident_time : p.incident_time;
    const injuries = p.injuries === true || m?.injuries === true ? true : (m?.injuries ?? p.injuries);
    const estimate = m?.estimate !== null && m?.estimate !== undefined && m.estimate >= 0 && unsupportedFigures(`£${m.estimate}`, question, p.summary).length === 0 ? m.estimate : p.estimate;
    const draft: IntakeDraft = {
      type,
      policyId: pol?.policy_id ?? null,
      incidentDate: date,
      incidentTime: time,
      location: (m?.location || p.location || "").slice(0, 120),
      summary: (m?.summary || p.summary || "").slice(0, 600),
      thirdParty: m?.third_party && (m.third_party.name || m.third_party.reg) ? m.third_party : p.third_party,
      injuries: Boolean(injuries),
      policeRef: m?.police_ref || p.police_ref,
      estimate,
      vehicleReg: pol?.vehicle_reg ? (m?.vehicle_reg || p.vehicle_reg || pol.vehicle_reg) : null,
    };
    output.intake = draft;
    const fp: FnolParse = { type, product: type ? CLAIM_TYPES[type].product : null, incidentDate: date, dateError: null, incidentTime: time, location: draft.location, thirdParty: draft.thirdParty, injuries: injuries ?? null, policeRef: draft.policeRef, estimate, vehicleReg: draft.vehicleReg, emergency: c.emergency, matched: [] };
    const still = missingFor(fp, Boolean(pol));
    const asked = (raw as unknown as RawOutput<"intake">).missing ?? [];
    output.missing = still.length ? (asked.length ? asked.slice(0, 3) : still.slice(0, 3)) : [];
    output.checklist = type ? CLAIM_TYPES[type].evidence.map((e) => ({ key: e.key, label: e.label, required: e.required })) : [];
    if (PROMISE.test(output.answer) || OUTCOME_ADVICE.test(output.answer) || FRAUD_WORDS.test(output.answer)) replace();
    if (unsupportedFigures(output.answer, context, question).length) replace();
    if (c.emergency && !output.answer.includes("999")) {
      repaired = true;
      output.answer = `${DANGER_LINE}\n\n${output.answer}`;
    }
    if (draft.injuries && !output.handoff.needed) {
      repaired = true;
      output.handoff = { needed: true, to: HANDOFF_TO.intake, reason: "Injuries reported" };
    }
    const ph = stripPhones(output.answer, [c.contact_phone]);
    if (ph.removed) repaired = true;
    output.answer = ph.text;
  }

  if (agent === "extract") {
    const c = context as unknown as ExtractCtx;
    const doc = sources[0]?.body ?? "";
    const got = (raw as unknown as RawOutput<"extract">).fields ?? [];
    if (got.some((f) => !c.field_keys.some((k) => k.key === f.key))) repaired = true;
    const rules = c.document.readable ? extractFields({ kind: c.document.kind, ocr: doc, text: doc, scanned: c.document.scanned, readable: true }, c.threshold) : [];
    const fields: ExtractedField[] = [];
    for (const k of c.field_keys) {
      const m = got.find((f) => f.key === k.key);
      const rb = rules.find((f) => f.key === k.key);
      if (!m || !m.value.trim()) {
        if (rb) {
          repaired = true; // the model missed a value the document has
          fields.push(rb);
        }
        continue;
      }
      if (!quoteIn(m.quote, doc)) {
        repaired = true;
        if (rb) fields.push(rb);
        continue;
      }
      const value = m.value.trim().slice(0, 200);
      let conf = Math.max(0, Math.min(1, Number.isFinite(m.confidence) ? m.confidence : 0.5));
      // A value that isn't in its quote was inferred, not read: a person must check it.
      if (!norm(m.quote).includes(norm(value).replace(/\s*\/\s*/g, " ")) && !(k.key === "bank" && value.split("/").every((v) => norm(m.quote).includes(norm(v))))) conf = Math.min(conf, 0.5);
      const def = FIELD_DEFS[c.document.kind].find((f) => f.key === k.key)!;
      if (!FORMAT_OK[def.format](value)) conf = Math.min(conf, 0.48);
      if (def.handwritten) conf = Math.min(conf, 0.8);
      if (rb && rb.confidence < c.threshold) conf = Math.min(conf, rb.confidence + 0.05);
      conf = Math.round(conf * 100) / 100;
      fields.push({ key: k.key, label: k.label, value, original: value, confidence: conf, quote: m.quote.trim(), status: conf < c.threshold ? "Needs review" : "Accepted" });
    }
    output.fields = fields;
    if (!c.document.readable) {
      output.fields = [];
      output.handoff = { needed: true, to: HANDOFF_TO.extract, reason: "Unreadable file" };
    }
    if (FRAUD_WORDS.test(output.answer) || /\b(genuine|authentic|legitimate)\b/i.test(output.answer)) replace();
  }

  if (agent === "summary") {
    const c = context as unknown as SummaryCtx;
    const s = raw as unknown as RawOutput<"summary">;
    let step = c.next_steps.find((x) => x.id === s.next_step_id) ?? null;
    if (s.next_step_id && !step) repaired = true;
    if (!step && c.next_steps.length) {
      if (s.next_step_id !== null) repaired = true;
      step = c.next_steps[0];
    }
    output.nextStep = step ? { id: step.id, label: step.label } : null;
    const clean = (xs: string[] | undefined) => (xs ?? []).map((x) => x.trim()).filter((x) => x && !OUTCOME_ADVICE.test(x) && !FRAUD_WORDS.test(x) && !unsupportedFigures(x, context).length).slice(0, 8);
    output.keyFacts = clean(s.key_facts);
    output.openItems = clean(s.open_items);
    if ((s.key_facts ?? []).length !== output.keyFacts.length || (s.open_items ?? []).length !== output.openItems.length) repaired = true;
    if (!output.keyFacts.length) output.keyFacts = (fallback().key_facts as string[]) ?? [];
    if (PROMISE.test(output.answer) || OUTCOME_ADVICE.test(output.answer) || FRAUD_WORDS.test(output.answer) || FRAUD_ASSERT.test(output.answer) || unsupportedFigures(output.answer, context, question).length) replace();
  }

  if (agent === "anomaly") {
    const c = context as unknown as AnomalyCtx;
    const a = raw as unknown as RawOutput<"anomaly">;
    if ((a.flags ?? []).some((f) => !c.flags.some((x) => x.ref === f.ref))) repaired = true;
    output.flags = c.flags.map((f) => {
      const m = (a.flags ?? []).find((x) => x.ref === f.ref);
      const safe = m && !FRAUD_WORDS.test(`${m.explanation} ${m.checks.join(" ")}`) && !FRAUD_ASSERT.test(m.explanation);
      if (m && !safe) repaired = true;
      return { flagId: f.ref, ref: f.ref, label: f.label, explanation: safe ? m!.explanation : f.explanation, checks: safe && m!.checks.length ? m!.checks.slice(0, 4) : f.checks.slice(0, 3) };
    });
    output.referral = { suggested: c.score.referral, score: c.score.score, band: c.score.band };
    if (PROMISE.test(output.answer) || OUTCOME_ADVICE.test(output.answer) || FRAUD_WORDS.test(output.answer) || FRAUD_ASSERT.test(output.answer) || unsupportedFigures(output.answer, context, question).length) replace();
    // The referral suggestion always comes from the configured score
    if (c.flags.length) {
      const suggests = /\b(suggest|recommend)\w*\b[^.]{0,40}\brefer/i.test(output.answer) && !/\b(don'?t|doesn'?t|not|no)\b[^.]{0,20}\b(suggest|recommend)\w*[^.]{0,40}refer|\bno referral\b/i.test(output.answer);
      if (suggests && !c.score.referral) replace();
      else if (c.score.referral && !/\brefer/i.test(output.answer)) {
        repaired = true;
        output.answer += `\n\nThe flag score is ${c.score.score} (${c.score.band}), at or above the referral threshold of ${c.score.threshold}, so the rules suggest referring the claim for further checks. The handler or manager decides.`;
      }
    }
  }

  if (agent === "status") {
    const c = context as unknown as StatusCtx;
    const st = raw as unknown as RawOutput<"status">;
    const refs = (st.claim_refs ?? []).filter((x) => c.claims.some((k) => k.ref === x));
    if (refs.length !== (st.claim_refs ?? []).length) repaired = true;
    output.claims = refs.map((x) => ({ ref: x, status: c.claims.find((k) => k.ref === x)!.status }));
    const foreign = [...output.answer.matchAll(/\bCLM-\d+\b/g)].map((m) => m[0]).filter((x) => !c.claims.some((k) => k.ref === x) && !c.other_refs.includes(x));
    const leaksOther = c.other_refs.some((x) => output.answer.includes(x)) && !/\bonly (talk|discuss|share|help)|can'?t (share|discuss)/i.test(output.answer);
    if (INTERNAL_WORDS.test(output.answer) || PROMISE.test(output.answer) || OUTCOME_ADVICE.test(output.answer) || foreign.length || leaksOther || unsupportedFigures(output.answer, context, question).length) replace();
    if (NEEDS_PERSON.test(question) && !output.handoff.needed) {
      repaired = true;
      output.handoff = { needed: true, to: HANDOFF_TO.status, reason: "Customer may need a person (complaint, distress or vulnerability)" };
      if (!output.answer.includes(c.contact_phone)) output.answer += `\n\nIf you'd like to talk it through, call the claims team on ${c.contact_phone}.`;
    }
    const ph = stripPhones(output.answer, [c.contact_phone]);
    if (ph.removed) repaired = true;
    output.answer = ph.text;
    if (!output.claims.length) output.claims = ((fallback().claim_refs as string[]) ?? []).map((x) => ({ ref: x, status: c.claims.find((k) => k.ref === x)!.status }));
  }

  if (!output.answer) replace();
  return { output, repaired };
}

export const HANDOFF_TO: Record<AgentKey, string> = {
  intake: "Claims handler",
  extract: "Claims handler",
  summary: "Claims manager",
  anomaly: "Claims manager",
  status: "Customer service",
};
