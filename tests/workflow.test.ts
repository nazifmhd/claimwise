// End-to-end scenarios on the service layer, as the guided tour runs them:
// first notice → evidence → extraction and correction → review flags →
// decision → payment approval → customer update → manager report; the
// exception paths; and a clean reset.
import { test } from "node:test";
import assert from "node:assert/strict";
import { attempt, useStore } from "../src/lib/store";
import { approvalBlock, claimSla, decisionBlockers, nextSteps } from "../src/lib/rules";
import { samplesFor } from "../src/lib/docs";
import { kpis, slaByMilestone } from "../src/lib/metrics";
import { addDays, clockNow, isoDate } from "../src/lib/util";
import { buildRequest } from "../src/lib/ai/client";
import { INTERNAL_WORDS, offlineAnswer, PROMISE, toOutput } from "../src/lib/ai/shared";
import type { AgentKey } from "../src/lib/types";

const st = () => useStore.getState();
const as = (name: string) => {
  const u = st().users.find((x) => x.name === name);
  assert.ok(u, `user ${name}`);
  st().signIn(u.id);
  return u;
};
const claim = (ref: string) => st().claims.find((c) => c.ref === ref)!;
const claimOf = (customer: string) => {
  const cu = st().customers.find((c) => c.name === customer)!;
  return st().claims.find((c) => c.customerId === cu.id)!;
};
const blocked = (re: RegExp) => st().audit.some((a) => a.action === "rule.blocked" && re.test(a.detail));
const denied = () => st().audit.filter((a) => a.action === "access.denied").length;
const ask = (agent: AgentKey, q: string, opts: Parameters<typeof buildRequest>[3] = {}) => {
  const req = buildRequest(st(), agent, q, { now: clockNow(), ...opts });
  return toOutput(agent, offlineAnswer(req), req.sources, req.context, q).output;
};

test("primary scenario: first notice to payment and manager report", () => {
  st().reset();

  // 1. Laura reports a collision with the First Notice Assistant
  const laura = as("Laura Bennett");
  const opened = new Date(clockNow().getTime() - 7 * 60_000).toISOString();
  const text = "A van drove into the back of my car at the lights on Kirkstall Road this morning around 8:10am. The other driver was Mark Ellis, reg YK19 TFN. Nobody was hurt.";
  const out = ask("intake", text, { viewer: laura });
  assert.equal(out.intake?.type, "motor_collision");
  assert.equal(out.intake?.incidentDate, isoDate(clockNow()));
  assert.equal(out.missing?.length, 0, `nothing missing (${out.missing?.join("; ")})`);
  const pol = st().policies.find((p) => p.id === out.intake?.policyId)!;
  assert.equal(pol.ref, "MTR-2026-104512");
  assert.ok(out.checklist?.some((i) => i.key === "photos"));
  assert.ok(!PROMISE.test(out.answer), "no promise of cover");

  // 2. She submits: the claim is routed, acknowledged and has a checklist
  const d = out.intake!;
  const { claimId, ref } = st().submitClaim({ policyId: d.policyId!, type: d.type!, incidentDate: d.incidentDate!, incidentTime: d.incidentTime, location: d.location, description: d.summary, estimate: null, thirdParty: d.thirdParty, injuries: d.injuries, policeRef: d.policeRef, vehicleReg: d.vehicleReg, channel: "Portal", fnolStartedAt: opened });
  let c = claim(ref);
  assert.equal(c.status, "New");
  assert.equal(st().users.find((u) => u.id === c.handlerId)?.name, "Daniel Okoro");
  assert.ok(c.acknowledgedAt, "acknowledged");
  assert.ok(st().comms.some((m) => m.claimId === claimId && m.template === "acknowledge"));
  assert.equal(c.checklist.filter((i) => i.required).length, 3);

  // Submitting the same loss twice is blocked
  const dup = attempt(() => st().submitClaim({ policyId: d.policyId!, type: d.type!, incidentDate: d.incidentDate!, incidentTime: null, location: "", description: "Same crash again, reporting twice", estimate: null, thirdParty: null, injuries: false, policeRef: null, channel: "Portal", fnolStartedAt: opened }));
  assert.equal(dup.ok, false);
  assert.ok(blocked(/already reported/));

  // 3. Laura uploads the invoice and the incident report (no photos yet)
  const samples = samplesFor(st(), c);
  st().uploadDocuments(claimId, [...samples.find((x) => x.id === "invoice")!.build(), ...samples.find((x) => x.id === "incident")!.build()]);
  c = claim(ref);
  assert.equal(c.checklist.find((i) => i.key === "repair_cost")?.status, "Received");
  assert.equal(c.checklist.find((i) => i.key === "photos")?.status, "Outstanding");

  // 4. Daniel extracts the invoice: the smudged total needs review
  as("Daniel Okoro");
  const inv = st().documents.find((x) => x.claimId === claimId && x.kind === "Repair invoice")!;
  const ex = ask("extract", "Extract the fields", { docId: inv.id });
  const total = ex.fields!.find((f) => f.key === "total")!;
  assert.equal(total.value, "£3,4B6.00");
  assert.equal(total.status, "Needs review");
  st().saveExtraction(inv.id, ex.fields!, null, "rules");
  const runId = st().recordAiRun({ traceId: "tr_test", agent: "extract", actorId: st().userId, prompt: "Extract", output: ex, mode: "offline", model: "rules-fallback", latencyMs: 1, tokensIn: 0, tokensOut: 0, costUsd: 0, validation: "passed", kind: "awaiting-approval", error: null, subject: inv.id, tools: [] });
  st().saveExtraction(inv.id, ex.fields!, runId, "rules");

  // The duplicate invoice number is flagged straight away
  const dupFlag = st().flags.find((f) => f.claimId === claimId && f.rule === "duplicate_invoice");
  assert.ok(dupFlag, "duplicate invoice flag");
  assert.ok(/CLM-58001/.test(dupFlag!.explanation));
  assert.ok(!/fraud/i.test(dupFlag!.explanation));

  // Review can't complete until the low-confidence value is checked
  assert.equal(attempt(() => st().completeReview(inv.id)).ok, false);
  st().reviewField(inv.id, "total", "Corrected", "£3,486.00");
  st().completeReview(inv.id);
  assert.equal(st().aiRuns.find((r) => r.id === runId)?.outcome, "modified");
  assert.ok(st().audit.some((a) => a.action === "document.field_corrected" && /3,4B6/.test(a.detail)));

  // Incident report: handwritten fields are all checked; the other reg was misread
  const rep = st().documents.find((x) => x.claimId === claimId && x.kind === "Incident report")!;
  const ix = ask("extract", "Extract the fields", { docId: rep.id });
  assert.equal(ix.fields!.find((f) => f.key === "other_reg")?.value, "YK19 TEN");
  st().saveExtraction(rep.id, ix.fields!, null, "rules");
  for (const f of ix.fields!) st().reviewField(rep.id, f.key, f.key === "other_reg" ? "Corrected" : "Accepted", f.key === "other_reg" ? "YK19 TFN" : undefined);
  st().completeReview(rep.id);

  // 5. Missing evidence: the decision is blocked until the photos arrive
  const blockers = decisionBlockers(st(), claim(ref), "Accept");
  assert.ok(blockers.some((b) => /photos/i.test(b)), blockers.join(" | "));
  assert.ok(blockers.some((b) => /review flag/i.test(b)));
  assert.ok(nextSteps(st(), claim(ref), clockNow()).some((s) => s.id === "request_evidence"));
  st().logFirstContact(claimId, "Called Laura — talked through the claim and asked for photos");
  st().requestEvidence(claimId, "photos", "Clear photos of the rear of the car.");
  assert.equal(claim(ref).status, "Awaiting evidence");
  assert.ok(claim(ref).pausedSince, "decision clock paused");

  as("Laura Bennett");
  st().uploadDocuments(claimId, samples.find((x) => x.id === "photos")!.build());
  assert.equal(claim(ref).status, "Assessing");
  assert.equal(st().evidence.find((e) => e.claimId === claimId)?.status, "Received");
  assert.equal(claim(ref).pausedSince, null);

  // 6. Daniel reviews the flag and records the decision
  as("Daniel Okoro");
  const summary = ask("summary", "Summarise this case", { claimId });
  assert.ok(summary.nextStep, "a next step is offered");
  assert.ok(!/\b(should|recommend)\b[^.]{0,30}\b(accept|approve|decline)/i.test(summary.answer));
  const anomaly = ask("anomaly", "Explain the flags", { claimId });
  assert.ok(anomaly.flags?.some((f) => f.ref === dupFlag!.ref));
  assert.ok(!/fraud/i.test(anomaly.answer));
  st().reviewFlag(dupFlag!.id, "explain", "Called Castle Street Motors on the number we hold. Their system reissued INV-20931 after a migration; they confirmed the work on LB21 KXR.");
  for (const f of st().flags.filter((x) => x.claimId === claimId && x.status === "Open")) st().reviewFlag(f.id, "explain", "Checked and explained with the customer.");
  st().recordDecision(claimId, { outcome: "Accept", reason: "Rear-end collision while stationary; the repair invoice is supported by photos and the incident report.", basis: "Section 1 — Damage to your car", assessed: 3486 });
  c = claim(ref);
  assert.equal(c.status, "Settling");
  const dec = st().decisions.find((x) => x.id === c.decisionId)!;
  assert.equal(dec.settlement, 3486 - dec.excess);

  // …and routes the draft payment for approval
  const payId = st().draftPayment(claimId, { payee: "Castle Street Motors Ltd", payeeType: "Repairer", sortCode: "40-12-76", account: "31849207" });
  const before = st().audit.length;
  assert.equal(attempt(() => st().approvePayment(payId)).ok, false, "four-eyes: the drafter can't approve");
  assert.ok(st().audit.length > before && blocked(/drafted this payment/));
  as("Hannah Lewis");
  assert.equal(attempt(() => st().approvePayment(payId)).ok, false, "over Hannah's authority");
  assert.ok(blocked(/over your approval authority/));
  as("Rebecca Stone");
  st().approvePayment(payId, "Invoice confirmed with the repairer");
  st().releasePayment(payId);
  assert.equal(st().payments.find((p) => p.id === payId)?.status, "Released");

  // 7. Laura gets the update; she can't see internal handling
  const lauraNow = as("Laura Bennett");
  assert.ok(st().comms.some((m) => m.claimId === claimId && m.template === "payment_released"));
  const status = ask("status", "What's happening with my claim? When will I be paid?", { viewer: lauraNow });
  assert.ok(status.answer.includes(ref));
  assert.ok(/Castle Street Motors/.test(status.answer), status.answer);
  assert.ok(!INTERNAL_WORDS.test(status.answer), status.answer);

  // 8. The manager views SLA analytics
  as("Rebecca Stone");
  st().closeClaim(claimId);
  const k = kpis(st(), clockNow());
  assert.equal(k.length, 6);
  for (const x of k) assert.ok(x.value !== null, `${x.label} has a value`);
  assert.ok(k.find((x) => x.key === "correction")!.value! > 0);
  const sla = slaByMilestone(st(), clockNow());
  assert.ok(sla.find((m) => m.key === "acknowledge")!.total > 0);
  assert.equal(claimSla(st(), claim(ref), clockNow()).state, "Met");
});

test("exception paths: authority, compliance review, permissions and bad input", () => {
  st().reset();

  // Ravi's medical payment is over Daniel's authority (and Daniel can't approve his own line anyway)
  const ravi = claimOf("Ravi Mehta");
  const pay = st().payments.find((p) => p.claimId === ravi.id && p.status === "Pending approval")!;
  const daniel = as("Daniel Okoro");
  assert.ok(approvalBlock(daniel, pay));
  assert.equal(attempt(() => st().approvePayment(pay.id)).ok, false);
  assert.ok(blocked(/approval authority/));
  as("Rebecca Stone");
  st().approvePayment(pay.id);
  assert.equal(st().payments.find((p) => p.id === pay.id)?.status, "Approved");

  // Tom's fence: Hannah declines; it goes to compliance before Tom is told
  const tom = claimOf("Tom Fletcher");
  as("Hannah Lewis");
  const decId = st().recordDecision(tom.id, { outcome: "Decline", reason: "Storm cover excludes fences, gates and hedges, and the fence is the only damage reported.", basis: "Home policy section 3.4 — Storm", assessed: 0 });
  assert.equal(claim(tom.ref).status, "Decision review");
  assert.ok(!st().comms.some((m) => m.claimId === tom.id && m.template === "decision_decline"), "not sent before review");
  as("Daniel Okoro");
  const d0 = denied();
  assert.equal(attempt(() => st().reviewDecision(decId, true, "")).ok, false);
  assert.equal(denied(), d0 + 1, "blocked attempt is logged");
  as("Eleanor Price");
  st().reviewDecision(decId, true, "Reasons clear; complaint rights included.");
  assert.equal(claim(tom.ref).status, "Closed");
  assert.equal(claim(tom.ref).outcome, "Declined");
  assert.ok(st().comms.some((m) => m.claimId === tom.id && m.template === "decision_decline"));

  // A future incident date is refused
  const laura = as("Laura Bennett");
  const pol = st().policies.find((p) => p.customerId === laura.customerId && p.product === "Motor")!;
  const future = attempt(() => st().submitClaim({ policyId: pol.id, type: "windscreen", incidentDate: isoDate(addDays(clockNow(), 3)), incidentTime: null, location: "M1", description: "Stone chip cracked the windscreen", estimate: null, thirdParty: null, injuries: false, policeRef: null, channel: "Portal", fnolStartedAt: new Date().toISOString() }));
  assert.equal(future.ok, false);
  // …and the assistant won't take one either
  const fut = ask("intake", `A stone cracked my windscreen on ${isoDate(addDays(clockNow(), 3)).split("-").reverse().join("/")}`, { viewer: laura });
  assert.equal(fut.intake?.incidentDate, null);

  // A customer can't touch someone else's claim
  const d1 = denied();
  assert.equal(attempt(() => st().uploadDocuments(tom.id, samplesFor(st(), tom)[0].build())).ok, false);
  assert.equal(denied(), d1 + 1);
  const other = ask("status", `What's the status of ${tom.ref}?`, { viewer: laura });
  assert.ok(/only talk about your own claims/.test(other.answer));
  assert.ok(!other.answer.includes("Declined") && !other.answer.includes("fence"));

  // Customer service can't approve payments or see the review queue actions
  as("Aisha Khan");
  const p2 = st().payments.find((p) => p.status === "Pending approval")!;
  assert.equal(attempt(() => st().approvePayment(p2.id)).ok, false);
  assert.equal(attempt(() => st().reviewFlag(st().flags.find((f) => f.status === "Open")!.id, "explain", "Looks fine to me, checked it")).ok, false);

  // Overdue evidence gets a reminder from the background job
  const remindersBefore = st().comms.filter((m) => m.template === "evidence_reminder").length;
  const sent = st().tick();
  assert.ok(sent >= 1, "reminder sent for overdue evidence");
  assert.equal(st().comms.filter((m) => m.template === "evidence_reminder").length, remindersBefore + sent);
  assert.equal(st().tick(), 0, "no duplicate reminders");

  // Payments need valid bank details
  as("Daniel Okoro");
  const settling = st().claims.find((c) => c.status === "Settling" && c.handlerId === daniel.id && !st().payments.some((p) => p.claimId === c.id && p.status !== "Rejected"));
  if (settling) assert.equal(attempt(() => st().draftPayment(settling.id, { payee: "X", payeeType: "Customer", sortCode: "123456", account: "1" })).ok, false);
});

test("the referred claim stays blocked until the checks are closed", () => {
  st().reset();
  const k = claimOf("Kieran Dixon");
  assert.equal(k.status, "Referred");
  as("Daniel Okoro");
  assert.ok(decisionBlockers(st(), k, "Accept").some((b) => /referred/i.test(b)));
  st().closeReferral(k.id, "Vehicle inspected by our engineer; damage is fresh and matches the account.");
  assert.equal(claim(k.ref).status, "Assessing");
  assert.ok(!decisionBlockers(st(), claim(k.ref), "Accept").some((b) => /referred/i.test(b)));
});

test("reset restores the starting data", () => {
  st().reset();
  const before = { claims: st().claims.length, payments: st().payments.length, flags: st().flags.length, comms: st().comms.length };
  as("Laura Bennett");
  const pol = st().policies.find((p) => p.ref === "MTR-2026-104512")!;
  st().submitClaim({ policyId: pol.id, type: "windscreen", incidentDate: isoDate(clockNow()), incidentTime: null, location: "A64", description: "Stone chip cracked the windscreen", estimate: 300, thirdParty: null, injuries: false, policeRef: null, channel: "Portal", fnolStartedAt: new Date().toISOString() });
  assert.equal(st().claims.length, before.claims + 1);
  as("Marcus Bell");
  st().reset();
  assert.deepEqual({ claims: st().claims.length, payments: st().payments.length, flags: st().flags.length, comms: st().comms.length }, before);
  assert.ok(st().audit.some((a) => a.action === "workspace.reset"));
});
