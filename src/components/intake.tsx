"use client";

import { useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FileCheck2, PhoneCall, Send } from "lucide-react";
import { attempt, useStore, type ClaimInput } from "@/lib/store";
import { CLAIM_TYPES, typesFor } from "@/lib/catalog";
import { claimablePolicies, riskLine } from "@/lib/rules";
import { gbp, isoDate, nowIso, clockNow } from "@/lib/util";
import type { AgentOutput, Claim, ClaimType, Policy } from "@/lib/types";
import { Assistant } from "./assistant";
import { Button, Callout, Card, cx, done, Field, Input, Select, Textarea } from "./ui";

interface Draft {
  policyId: string;
  type: ClaimType | "";
  incidentDate: string;
  incidentTime: string;
  location: string;
  description: string;
  estimate: string;
  injuries: boolean;
  policeRef: string;
  tpName: string;
  tpReg: string;
  tpInsurer: string;
  driver: string;
  vehicleReg: string;
}

const empty = (policyId: string): Draft => ({ policyId, type: "", incidentDate: "", incidentTime: "", location: "", description: "", estimate: "", injuries: false, policeRef: "", tpName: "", tpReg: "", tpInsurer: "", driver: "", vehicleReg: "" });

/**
 * First notice of loss: the First Notice Assistant on the left asks the questions and drafts the claim;
 * the person checks and edits the draft on the right before anything is submitted.
 */
export function ClaimIntake({ customerId, channel, onSubmitted, staff }: { customerId: string; channel: Claim["channel"]; onSubmitted: (r: { claimId: string; ref: string }) => void; staff?: boolean }) {
  const s = useStore();
  const policies = useMemo(() => claimablePolicies(s, customerId), [s, customerId]);
  const cust = s.customers.find((c) => c.id === customerId)!;
  const [d, setD] = useState<Draft>(() => empty(policies.length === 1 ? policies[0].id : ""));
  const [runId, setRunId] = useState<string | null>(null);
  const [filled, setFilled] = useState<Set<keyof Draft>>(new Set());
  const [errors, setErrors] = useState<string[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [handoff, setHandoff] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(nowIso());
  const pol: Policy | undefined = policies.find((p) => p.id === d.policyId);
  const types = pol ? typesFor(pol.product) : [];
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const apply = (o: AgentOutput, id: string) => {
    setRunId(id);
    setMissing(o.missing ?? []);
    setHandoff(o.handoff.needed ? o.handoff.reason : null);
    const x = o.intake;
    if (!x) return;
    const next: Partial<Draft> = {};
    if (x.policyId && policies.some((p) => p.id === x.policyId)) next.policyId = x.policyId;
    if (x.type) next.type = x.type;
    if (x.incidentDate) next.incidentDate = x.incidentDate;
    if (x.incidentTime) next.incidentTime = x.incidentTime;
    if (x.location) next.location = x.location;
    if (x.summary) next.description = x.summary;
    if (x.estimate !== null) next.estimate = String(x.estimate);
    next.injuries = x.injuries;
    if (x.policeRef) next.policeRef = x.policeRef;
    if (x.thirdParty) Object.assign(next, { tpName: x.thirdParty.name, tpReg: x.thirdParty.reg, tpInsurer: x.thirdParty.insurer });
    if (x.vehicleReg) next.vehicleReg = x.vehicleReg;
    const polNow = policies.find((p) => p.id === (next.policyId ?? d.policyId));
    if (polNow?.vehicle && !d.driver) next.driver = staff ? "" : cust.name;
    setD((cur) => ({ ...cur, ...next }));
    setFilled(new Set(Object.keys(next) as (keyof Draft)[]));
  };

  const submit = () => {
    const errs: string[] = [];
    if (!d.policyId) errs.push("Choose the policy");
    if (!d.type) errs.push("Choose what happened");
    if (!d.incidentDate) errs.push("Give the date it happened");
    if (d.incidentDate && d.incidentDate > isoDate(clockNow())) errs.push("The date can't be in the future");
    if (d.description.trim().length < 10) errs.push("Describe what happened in a sentence or two");
    if (d.estimate && !(Number(d.estimate) >= 0)) errs.push("The estimate must be an amount in pounds");
    setErrors(errs);
    if (errs.length) return;
    const input: ClaimInput = {
      policyId: d.policyId,
      type: d.type as ClaimType,
      incidentDate: d.incidentDate,
      incidentTime: d.incidentTime || null,
      location: d.location.trim(),
      description: d.description.trim(),
      estimate: d.estimate ? Number(d.estimate) : null,
      thirdParty: d.tpName || d.tpReg ? { name: d.tpName.trim(), reg: d.tpReg.trim().toUpperCase(), insurer: d.tpInsurer.trim() } : null,
      injuries: d.injuries,
      policeRef: d.policeRef.trim() || null,
      driver: pol?.vehicle ? d.driver.trim() || null : null,
      vehicleReg: pol?.vehicle ? (d.vehicleReg.trim() || pol.vehicle.reg).toUpperCase() : null,
      channel,
      fnolStartedAt: started.current,
      intakeRunId: runId,
    };
    setBusy(true);
    const r = attempt(() => useStore.getState().submitClaim(input));
    setBusy(false);
    if (done(r, `Claim ${r.ok ? r.value.ref : ""} submitted`)) onSubmitted(r.value);
  };

  const hl = (k: keyof Draft) => (filled.has(k) ? "ring-2 ring-accent/25 bg-accent-soft/40" : "");
  const motor = pol?.product === "Motor";

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.05fr]">
      <Assistant
        agent="intake"
        opts={{ customerId, policyId: d.policyId || null }}
        title="First Notice Assistant"
        subtitle={staff ? `Taking the details for ${cust.name}` : "Tell us what happened in your own words"}
        placeholder={staff ? "Type what the customer tells you…" : "e.g. A van drove into the back of my car at the lights this morning…"}
        starters={staff ? ["Customer's car was hit from behind at a junction yesterday, no injuries", "Water leaking through the kitchen ceiling from the bathroom since Monday"] : ["A van drove into the back of my car at the lights on Kirkstall Road this morning. The other driver was Mark Ellis, reg YK19 TFN. Nobody was hurt.", "Water is coming through my kitchen ceiling from the bathroom"]}
        onAnswer={(o, id) => apply(o, id)}
        footnote="The assistant collects the details and lists the evidence we'll need. It doesn't decide whether a claim is covered — a claims handler does."
        className="min-h-[34rem]"
      />

      <Card className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[1.02rem] font-semibold text-ink">Your claim</h2>
            <p className="mt-0.5 text-[0.8rem] text-ink-3">{runId ? "Filled in from the conversation — check every detail before you submit." : "Fill this in directly, or let the assistant fill it as you talk."}</p>
          </div>
          {runId && (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[0.7rem] font-semibold text-accent">
              <FileCheck2 className="h-3.5 w-3.5" /> Draft from assistant
            </span>
          )}
        </div>

        {handoff && (
          <Callout tone="rose" icon={<PhoneCall className="h-4 w-4" />} title="Please speak to us" className="mt-4">
            {handoff} Call {s.settings.contactPhone}. If anyone is hurt or in danger, call 999 first.
          </Callout>
        )}

        <form
          noValidate
          className="mt-4 grid gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label="Policy" required>
            {(id) => (
              <Select id={id} value={d.policyId} onChange={(e) => setD((x) => ({ ...x, policyId: e.target.value, type: "" }))} className={hl("policyId")}>
                <option value="">Choose a policy…</option>
                {policies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.ref} · {p.product} · {riskLine(p)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Field label="What happened" required>
              {(id) => (
                <Select id={id} value={d.type} onChange={(e) => set("type", e.target.value as ClaimType)} disabled={!pol} className={hl("type")}>
                  <option value="">{pol ? "Choose…" : "Choose a policy first"}</option>
                  {types.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div className="grid grid-cols-[1fr_7rem] gap-2">
              <Field label="Date" required>
                {(id) => <Input id={id} type="date" max={isoDate(clockNow())} value={d.incidentDate} onChange={(e) => set("incidentDate", e.target.value)} className={hl("incidentDate")} />}
              </Field>
              <Field label="Time">
                {(id) => <Input id={id} type="time" value={d.incidentTime} onChange={(e) => set("incidentTime", e.target.value)} className={hl("incidentTime")} />}
              </Field>
            </div>
          </div>
          <Field label="Where">
            {(id) => <Input id={id} value={d.location} onChange={(e) => set("location", e.target.value)} placeholder={motor ? "Road and town" : "Room, address or destination"} className={hl("location")} />}
          </Field>
          <Field label="Describe what happened" required>
            {(id) => <Textarea id={id} rows={3} value={d.description} onChange={(e) => set("description", e.target.value)} className={hl("description")} />}
          </Field>
          {motor && (
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Who was driving">
                {(id) => <Input id={id} value={d.driver} onChange={(e) => set("driver", e.target.value)} placeholder={pol?.vehicle?.drivers[0]} />}
              </Field>
              <Field label="Your vehicle">
                {(id) => <Input id={id} value={d.vehicleReg} onChange={(e) => set("vehicleReg", e.target.value)} placeholder={pol?.vehicle?.reg} className={hl("vehicleReg")} />}
              </Field>
            </div>
          )}
          {(motor || d.tpName) && (
            <fieldset className="rounded-xl border border-line-2 bg-raised p-3">
              <legend className="px-1 text-[0.74rem] font-semibold text-ink-3">Other party (if any)</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                <Input aria-label="Other party name" placeholder="Name" value={d.tpName} onChange={(e) => set("tpName", e.target.value)} className={hl("tpName")} />
                <Input aria-label="Other party registration" placeholder="Registration" value={d.tpReg} onChange={(e) => set("tpReg", e.target.value)} className={hl("tpReg")} />
                <Input aria-label="Other party insurer" placeholder="Insurer (if known)" value={d.tpInsurer} onChange={(e) => set("tpInsurer", e.target.value)} />
              </div>
            </fieldset>
          )}
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Field label="Rough cost, if you know it" hint="Pounds">
              {(id) => <Input id={id} inputMode="decimal" value={d.estimate} onChange={(e) => set("estimate", e.target.value.replace(/[^0-9.]/g, ""))} placeholder="e.g. 1200" className={hl("estimate")} />}
            </Field>
            <Field label="Police reference">
              {(id) => <Input id={id} value={d.policeRef} onChange={(e) => set("policeRef", e.target.value)} placeholder="If reported" className={hl("policeRef")} />}
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[0.86rem] text-ink-2">
            <input type="checkbox" checked={d.injuries} onChange={(e) => set("injuries", e.target.checked)} className="h-4 w-4 accent-[var(--color-brand)]" />
            Someone was injured
          </label>

          {d.type && (
            <div className="rounded-xl border border-line-2 bg-paper p-3">
              <p className="text-[0.76rem] font-semibold text-ink-2">We&apos;ll ask for</p>
              <ul className="mt-1.5 grid gap-1 text-[0.8rem] text-ink-2">
                {CLAIM_TYPES[d.type].evidence.map((e) => (
                  <li key={e.key} className="flex items-center gap-1.5">
                    <CheckCircle2 className={cx("h-3.5 w-3.5", e.required ? "text-accent" : "text-ink-3")} />
                    {e.label}
                    {!e.required && <span className="text-ink-3">(if you have it)</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {missing.length > 0 && <p className="text-[0.78rem] text-ink-3">Still to confirm: {missing.join(", ")}</p>}
          {errors.length > 0 && (
            <Callout tone="amber" icon={<AlertTriangle className="h-4 w-4" />} title="A few things to finish">
              <ul className="list-disc pl-4">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </Callout>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-2 pt-3.5">
            <p className="text-[0.74rem] text-ink-3">{d.estimate && Number(d.estimate) > 0 ? `Estimate ${gbp(Number(d.estimate), 0)} · ` : ""}Submitting doesn&apos;t mean the claim is accepted.</p>
            <Button type="submit" loading={busy} icon={<Send className="h-4 w-4" />}>
              Submit claim
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
