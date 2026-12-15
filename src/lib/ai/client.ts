"use client";

// Builds each agent's grounded request (the "tools" an agent may use are the
// read-only data assembled here) and records every run with its trace.

import type { AgentKey, AiRunKind, Claim, ClaimState, User } from "../types";
import { CLAIM_TYPES, FIELD_DEFS, FLAG_RULES, typesFor } from "../catalog";
import { ocrOf } from "../docs";
import { claimDocs, coverageChecklist, customerOf, evidenceOverdue, flagScore, isOpen, milestones, missingFor, nextSteps, parseFnol, policyOf, riskLine, typeLabel, userName, type FnolParse } from "../rules";
import { clockNow, gbp, isoDate } from "../util";
import { offlineAnswer, toOutput, type AgentRequest, type AgentResponse, type AnomalyCtx, type ExtractCtx, type IntakeCtx, type PolicyCtx, type Source, type StatusClaimCtx, type StatusCtx, type SummaryCtx } from "./shared";
import { AGENTS } from "./agents";
import { useStore } from "../store";

export interface AgentOpts {
  claimId?: string;
  docId?: string;
  customerId?: string;
  policyId?: string | null;
  viewer?: User | null;
  history?: AgentRequest["history"];
  now?: Date;
}

type S = ClaimState;

/** Combine a conversation's messages: later details override earlier ones. */
export function mergedFnol(texts: string[], now: Date, products: ("Motor" | "Home" | "Travel")[]): FnolParse {
  let out = parseFnol("", now, products);
  for (const t of texts) {
    const p = parseFnol(t, now, products);
    out = {
      type: p.type ?? out.type,
      product: p.product ?? out.product,
      incidentDate: p.incidentDate ?? (p.dateError ? null : out.incidentDate),
      dateError: p.dateError,
      incidentTime: p.incidentTime ?? out.incidentTime,
      location: p.location || out.location,
      thirdParty: p.thirdParty ? { name: p.thirdParty.name || out.thirdParty?.name || "", reg: p.thirdParty.reg || out.thirdParty?.reg || "", insurer: p.thirdParty.insurer || out.thirdParty?.insurer || "" } : out.thirdParty,
      injuries: p.injuries ?? out.injuries,
      policeRef: p.policeRef ?? out.policeRef,
      estimate: p.estimate ?? out.estimate,
      vehicleReg: p.vehicleReg ?? out.vehicleReg,
      emergency: p.emergency,
      matched: [...out.matched, ...p.matched],
    };
  }
  // A short answer like "no" to "was anyone hurt?" settles the injuries question
  const last = (texts[texts.length - 1] ?? "").trim().toLowerCase();
  if (out.injuries === null && out.type === "motor_collision" && /^(no|nope|nobody|no one|none|we'?re (all )?fine|everyone'?s fine)\b/.test(last)) out.injuries = false;
  if (out.thirdParty === null && out.type === "motor_collision" && /^(no|none|just me|only me|no other (car|vehicle))\b/.test(last) && /another vehicle|other vehicle/i.test(texts.join(" ")) === false) out.thirdParty = { name: "", reg: "N/A", insurer: "" };
  return out;
}

/** The customer-safe view of one claim: no flags, reserves, referrals or internal notes. */
export function customerView(s: S, c: Claim, now: Date): StatusClaimCtx {
  const handler = userName(s, c.handlerId, "our claims team").split(" ")[0];
  const label =
    c.status === "New" ? "Received" : c.status === "Awaiting evidence" ? "Waiting for information from you" : c.status === "Settling" ? "Agreed — payment being arranged" : c.status === "Closed" ? "Closed" : c.status === "Withdrawn" ? "Withdrawn" : "Being assessed";
  const dec = s.decisions.find((d) => d.id === c.decisionId);
  const sent = s.payments.filter((p) => p.claimId === c.id && p.status === "Released");
  const pending = s.payments.some((p) => p.claimId === c.id && (p.status === "Pending approval" || p.status === "Approved"));
  let decision: string | null = null;
  if (dec && dec.status === "Recorded" && dec.settlement > 0) decision = `We agreed a settlement of ${gbp(dec.settlement)} (after your ${gbp(dec.excess, 0)} excess).`;
  else if (dec && dec.status === "Recorded" && dec.settlement === 0 && dec.outcome !== "Decline") decision = `The agreed loss was below your ${gbp(dec.excess, 0)} excess, so there was nothing to pay.`;
  else if (dec && dec.status === "Approved" && dec.outcome === "Decline") decision = "We weren't able to accept this claim — the decision letter in your messages explains why and how to ask us to look again.";
  const next =
    c.status === "New" ? `${handler} will be in touch within ${s.settings.firstContactDays} working days.`
    : c.status === "Awaiting evidence" ? `Once we have it, ${handler} will carry on with the assessment.`
    : c.status === "Settling" ? (pending ? `The payment is being processed — it usually arrives within ${s.settings.paymentDays} working days.` : `${handler} is arranging the payment.`)
    : c.status === "Closed" ? "The claim is closed."
    : c.status === "Withdrawn" ? "You withdrew this claim."
    : `${handler} is assessing it and will update you.`;
  return {
    ref: c.ref,
    type: typeLabel(c.type),
    status: label,
    reported: isoDate(new Date(c.reportedAt)),
    incident_date: c.incidentDate,
    handler_first: handler,
    waiting_for: s.evidence.filter((e) => e.claimId === c.id && e.status === "Open").map((e) => ({ item: e.label, due: isoDate(new Date(e.dueAt)), overdue: evidenceOverdue(e, now) })),
    documents_received: claimDocs(s, c.id).length,
    next,
    payments: sent.map((p) => ({ amount: gbp(p.amount), payee: p.payee, sent: isoDate(new Date(p.releasedAt!)) })),
    decision,
  };
}

export function buildRequest(state: S, agent: AgentKey, question: string, opts: AgentOpts = {}): AgentRequest {
  const now = opts.now ?? clockNow();
  const history = opts.history;
  const st = state.settings;

  if (agent === "intake") {
    const customerId = opts.customerId ?? opts.viewer?.customerId ?? null;
    const cust = customerId ? state.customers.find((c) => c.id === customerId) : null;
    const pols = cust ? state.policies.filter((p) => p.customerId === cust.id && !p.deletedAt && p.status !== "Cancelled") : [];
    const policies: PolicyCtx[] = pols.map((p) => ({ ref: p.ref, policy_id: p.id, product: p.product, risk: riskLine(p), status: p.status, vehicle_reg: p.vehicle?.reg ?? null, drivers: p.vehicle?.drivers ?? [], allowed_types: typesFor(p.product).map((t) => ({ key: t.key, label: t.label })) }));
    const texts = [...(history ?? []).filter((h) => h.role === "user").map((h) => h.content), question];
    const f = mergedFnol(texts, now, [...new Set(pols.map((p) => p.product))]);
    const all = texts.join(" ");
    let pol = pols.find((p) => p.id === opts.policyId) ?? pols.find((p) => all.toUpperCase().includes(p.ref)) ?? (f.vehicleReg ? pols.find((p) => p.vehicle && p.vehicle.reg.replace(/\s/g, "") === f.vehicleReg!.replace(/\s/g, "")) : undefined) ?? null;
    if (pol && f.type && CLAIM_TYPES[f.type].product !== pol.product) pol = null;
    if (!pol && f.type) {
      const fits = pols.filter((p) => p.product === CLAIM_TYPES[f.type!].product);
      if (fits.length === 1) pol = fits[0];
    }
    const missing = missingFor(f, Boolean(pol));
    if (f.dateError && !missing.some((m) => /when did/i.test(m))) missing.unshift("When did it happen?");
    const ctx: IntakeCtx = {
      customer: { first_name: cust?.name.split(" ")[0] ?? "there" },
      today: isoDate(now),
      policies,
      parsed: { type: f.type, policy_ref: pol?.ref ?? null, incident_date: f.incidentDate, date_error: f.dateError, incident_time: f.incidentTime, location: f.location, third_party: f.thirdParty, injuries: f.injuries, police_ref: f.policeRef, estimate: f.estimate, vehicle_reg: f.vehicleReg ?? pol?.vehicle?.reg ?? null, summary: texts.join(" ").replace(/\s+/g, " ").trim().slice(0, 600) },
      missing_rules: missing,
      emergency: f.emergency,
      contact_phone: st.contactPhone,
    };
    const sources: Source[] = [{ id: "policy:claims-guide", title: "How to make a claim", body: `Report as soon as you can. Have your policy number, the date, time and place, and details of anyone else involved. If anyone is in danger call 999 first. Claims line ${st.contactPhone}.` }];
    if (f.type) sources.push({ id: `evidence:${f.type}`, title: `Evidence for ${CLAIM_TYPES[f.type].label.toLowerCase()}`, body: CLAIM_TYPES[f.type].evidence.map((e) => `${e.label}${e.required ? "" : " (if available)"}`).join("; ") });
    return { agent, question, sources, history, context: ctx as unknown as Record<string, unknown> };
  }

  if (agent === "extract") {
    const doc = state.documents.find((d) => d.id === opts.docId);
    if (!doc) throw new Error("Choose a document");
    const ctx: ExtractCtx = {
      document: { ref: doc.ref, kind: doc.kind, title: doc.title, scanned: doc.scanned, readable: doc.readable },
      field_keys: FIELD_DEFS[doc.kind].map((f) => ({ key: f.key, label: f.label, format: f.format, handwritten: Boolean(f.handwritten) })),
      threshold: st.confidenceThreshold,
    };
    return { agent, question, sources: [{ id: `doc:${doc.ref}`, title: doc.title, body: doc.readable ? ocrOf(doc).slice(0, 5800) : "" }], history, context: ctx as unknown as Record<string, unknown> };
  }

  const claim = state.claims.find((c) => c.id === opts.claimId);

  if (agent === "summary") {
    if (!claim) throw new Error("Choose a claim");
    const pol = policyOf(state, claim.policyId);
    const dec = state.decisions.find((d) => d.id === claim.decisionId);
    const ctx: SummaryCtx = {
      claim: { ref: claim.ref, type: typeLabel(claim.type), status: claim.status, policy_ref: pol.ref, risk: riskLine(pol), reported: isoDate(new Date(claim.reportedAt)), incident_date: claim.incidentDate, location: claim.location, description: claim.description, handler: userName(state, claim.handlerId, "Unassigned"), estimate: claim.estimate, reserve: claim.reserve, complexity: claim.complexity, channel: claim.channel, third_party: claim.thirdParty, injuries: claim.injuries, customer: customerOf(state, claim.customerId).name },
      coverage: coverageChecklist(state, claim).map((x) => ({ label: x.label, result: x.result, detail: x.detail })),
      checklist: claim.checklist.map((i) => ({ label: i.label, required: i.required, status: i.status })),
      evidence: state.evidence.filter((e) => e.claimId === claim.id).map((e) => ({ ref: e.ref, label: e.label, status: e.status, due: isoDate(new Date(e.dueAt)), overdue: evidenceOverdue(e, now) })),
      documents: claimDocs(state, claim.id).map((d) => ({ ref: d.ref, kind: d.kind, reviewed: Boolean(d.extraction?.reviewedAt), needs_review: d.extraction?.fields.filter((f) => f.status === "Needs review").length ?? 0, fields: (d.extraction?.fields ?? []).filter((f) => f.status !== "Not found").slice(0, 8).map((f) => ({ label: f.label, value: f.value, status: f.status })) })),
      flags: state.flags.filter((f) => f.claimId === claim.id).map((f) => ({ ref: f.ref, label: f.label, status: f.status })),
      sla: milestones(state, claim, now).filter((m) => !m.done).map((m) => ({ label: m.label, due: m.due, state: m.state })),
      decision: dec ? { outcome: dec.outcome, status: dec.status, settlement: dec.settlement, assessed: dec.assessed, excess: dec.excess } : null,
      payments: state.payments.filter((p) => p.claimId === claim.id).map((p) => ({ ref: p.ref, amount: p.amount, status: p.status, payee: p.payee })),
      timeline: state.events.filter((e) => e.claimId === claim.id).slice(-10).map((e) => ({ at: e.at.slice(0, 16), text: e.text })),
      next_steps: nextSteps(state, claim, now),
    };
    return { agent, question, sources: [{ id: `claim:${claim.ref}`, title: `Case file ${claim.ref}`, body: `${claim.description}` }], history, context: ctx as unknown as Record<string, unknown> };
  }

  if (agent === "anomaly") {
    if (!claim) throw new Error("Choose a claim");
    const fl = state.flags.filter((f) => f.claimId === claim.id && (f.status === "Open" || f.status === "Referred") && !f.deletedAt);
    const sc = flagScore(state, claim.id);
    const ctx: AnomalyCtx = {
      claim_ref: claim.ref,
      flags: fl.map((f) => ({ ref: f.ref, label: f.label, severity: f.severity, status: f.status, explanation: f.explanation, evidence: f.evidence.map((e) => e.label), checks: (FLAG_CHECKS[f.rule] ?? []).slice(0, 3) })),
      score: { score: sc.score, band: sc.band, referral: sc.referral, threshold: st.referralScore },
    };
    return { agent, question, sources: fl.map((f) => ({ id: `flag:${f.ref}`, title: f.label, body: f.explanation })), history, context: ctx as unknown as Record<string, unknown> };
  }

  // status — the signed-in customer's own claims only
  const customerId = opts.viewer?.customerId ?? opts.customerId ?? null;
  const mine = customerId ? state.claims.filter((c) => c.customerId === customerId && !c.deletedAt).sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || b.reportedAt.localeCompare(a.reportedAt)) : [];
  const asked = [...question.toUpperCase().matchAll(/\bCLM-?\s?(\d{5})\b/g)].map((m) => `CLM-${m[1]}`);
  const ctx: StatusCtx = {
    customer: { first_name: customerId ? customerOf(state, customerId).name.split(" ")[0] : "there" },
    claims: mine.slice(0, 6).map((c) => customerView(state, c, now)),
    other_refs: asked.filter((x) => !mine.some((c) => c.ref === x)),
    contact_phone: st.contactPhone,
  };
  return { agent, question, sources: [{ id: "policy:claims-service", title: "Our claims service", body: `We acknowledge claims within ${st.acknowledgeHours} hours and make first contact within ${st.firstContactDays} working days. Payments usually arrive within ${st.paymentDays} working days of approval. Claims line ${st.contactPhone}.` }], history, context: ctx as unknown as Record<string, unknown> };
}

const FLAG_CHECKS = Object.fromEntries(Object.entries(FLAG_RULES).map(([k, v]) => [k, v.checks])) as Record<string, string[]>;

const n = (r: AgentRequest, k: string) => ((r.context[k] as unknown[]) ?? []).length;
export const TOOLS: Record<AgentKey, (r: AgentRequest) => string[]> = {
  intake: (r) => [`list_customer_policies → ${n(r, "policies")}`, "parse_first_notice", `missing_details → ${n(r, "missing_rules")}`, "evidence_checklist"],
  extract: (r) => ["read_document_text", `field_catalogue (${n(r, "field_keys")} fields)`, "format_checks"],
  summary: (r) => ["get_claim", `coverage_checklist → ${n(r, "coverage")} checks`, "sla_clocks", `list_next_steps → ${n(r, "next_steps")}`],
  anomaly: (r) => [`list_flags → ${n(r, "flags")}`, "flag_evidence", "flag_score"],
  status: (r) => [`list_my_claims → ${n(r, "claims")}`, "outstanding_requests", "payments_sent"],
};

/** Calls /api/ai (falls back to the local rules engine on network failure). Pure: doesn't record anything. */
export async function callAgent(req: AgentRequest): Promise<AgentResponse> {
  try {
    const res = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
    if (!res.ok) {
      const msg = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(msg.message ?? `Request failed (${res.status})`);
    }
    return (await res.json()) as AgentResponse;
  } catch (e) {
    const { output } = toOutput(req.agent, offlineAnswer(req), req.sources, req.context, req.question);
    return { output, meta: { traceId: `tr_local_${Date.now().toString(36)}`, mode: "offline", model: "rules-fallback", latencyMs: 0, tokensIn: 0, tokensOut: 0, costUsd: 0, validation: "passed", reason: e instanceof Error ? e.message : "Network error" } };
  }
}

export async function runAgent(agent: AgentKey, question: string, opts: AgentOpts = {}): Promise<{ runId: string; response: AgentResponse; request: AgentRequest }> {
  const state = useStore.getState();
  const req = buildRequest(state, agent, question, opts);
  const response = await callAgent(req);
  const o = response.output;
  const proposes = (agent === "intake" && Boolean(o.intake?.type)) || (agent === "extract" && (o.fields?.length ?? 0) > 0);
  const kind: AiRunKind = AGENTS[agent].approval && proposes ? "awaiting-approval" : o.handoff.needed ? "draft" : agent === "status" ? "completed" : "suggestion";
  const runId = useStore.getState().recordAiRun({
    traceId: response.meta.traceId,
    agent,
    actorId: state.userId,
    prompt: question,
    output: o,
    mode: response.meta.mode,
    model: response.meta.model,
    latencyMs: response.meta.latencyMs,
    tokensIn: response.meta.tokensIn,
    tokensOut: response.meta.tokensOut,
    costUsd: response.meta.costUsd,
    validation: response.meta.validation,
    kind,
    approval: kind === "awaiting-approval" ? "pending" : null,
    error: response.meta.reason ?? null,
    subject: opts.claimId ?? opts.docId ?? opts.customerId ?? opts.viewer?.customerId ?? undefined,
    tools: TOOLS[agent](req),
  });
  return { runId, response, request: req };
}

