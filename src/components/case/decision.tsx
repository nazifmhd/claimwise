"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Banknote, Calculator, Lock, Scale, ShieldCheck } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { approvalBlock, claimDocs, coverageOf, customerOf, decisionBlockers, isOpen, settlement, userName } from "@/lib/rules";
import { SECTIONS } from "@/lib/catalog";
import { fieldValue, moneyOf } from "@/lib/docs";
import { fmtDateTime, gbp, mask, money, parseBank } from "@/lib/util";
import type { Claim, Outcome, PaymentDraft } from "@/lib/types";
import { Badge, Button, Callout, Card, CardHeader, cx, done, Field, Input, Select, StatusBadge, Textarea } from "@/components/ui";

const OUTCOMES: { value: Outcome; label: string; hint: string }[] = [
  { value: "Accept", label: "Accept", hint: "Pay the assessed loss, less the excess" },
  { value: "Partial", label: "Partly accept", hint: "Pay part — explain what's excluded" },
  { value: "Decline", label: "Decline", hint: "Goes to compliance before the customer is told" },
];

export function DecisionTab({ claim: c }: { claim: Claim }) {
  const s = useStore();
  const me = useMe()!;
  const dec = s.decisions.find((d) => d.id === c.decisionId);
  const cov = coverageOf(s, c.policyId, c.section);
  const payments = s.payments.filter((p) => p.claimId === c.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const decisions = s.decisions.filter((d) => d.claimId === c.id).sort((a, b) => b.decidedAt.localeCompare(a.decidedAt));
  const canRecord = can(me, "decisions.record") && isOpen(c) && (!dec || dec.status === "Returned");
  const canDraft = can(me, "payments.draft") && dec && dec.status === "Recorded" && dec.outcome !== "Decline" && dec.settlement > 0 && !payments.some((p) => ["Draft", "Pending approval", "Approved", "Released"].includes(p.status));

  return (
    <div className="grid gap-5 xl:grid-cols-[1.25fr_1fr]">
      <div className="grid content-start gap-5">
        {canRecord ? <DecisionForm claim={c} /> : null}
        {decisions.map((d) => (
          <Card key={d.id}>
            <CardHeader title={`Decision: ${OUTCOMES.find((o) => o.value === d.outcome)!.label.toLowerCase()}`} icon={<Scale className="h-4 w-4" />} subtitle={`Recorded by ${userName(s, d.decidedBy)} · ${fmtDateTime(d.decidedAt)}`} action={<StatusBadge status={d.status} />} />
            <div className="grid gap-4 px-5 py-4">
              <div>
                <p className="text-[0.72rem] font-bold tracking-wide text-ink-3 uppercase">Reason (shown to the customer)</p>
                <p className="mt-1 text-[0.88rem] text-ink">{d.reason}</p>
              </div>
              <div>
                <p className="text-[0.72rem] font-bold tracking-wide text-ink-3 uppercase">Policy basis</p>
                <p className="mt-1 text-[0.84rem] text-ink-2">{d.basis}</p>
              </div>
              {d.outcome !== "Decline" && <SettlementTable assessed={d.assessed} limit={d.limit} excess={d.excess} outcome={d.outcome} />}
              {d.reviewedAt && (
                <Callout tone={d.status === "Approved" ? "mint" : "amber"} title={d.status === "Approved" ? `Approved by ${userName(s, d.reviewerId)}` : `Returned by ${userName(s, d.reviewerId)}`}>
                  {d.reviewNote ?? "No note"} · {fmtDateTime(d.reviewedAt)}
                </Callout>
              )}
              {d.status === "Pending review" && (
                <Callout tone="accent" icon={<ShieldCheck className="h-4 w-4" />} title="With compliance">
                  A compliance reviewer checks every decline before the customer is told.{" "}
                  {can(me, "decisions.review") && (
                    <Link className="font-semibold underline" href="/console/review?tab=decisions">
                      Open the review queue
                    </Link>
                  )}
                </Callout>
              )}
            </div>
          </Card>
        ))}
        {!canRecord && decisions.length === 0 && (
          <Card className="p-6 text-center text-[0.86rem] text-ink-3">{isOpen(c) ? "No decision yet. Claims handlers record decisions once the evidence and checks are complete." : "This claim closed without a decision."}</Card>
        )}
      </div>

      <div className="grid content-start gap-5">
        <Card>
          <CardHeader title="Cover on this section" icon={<Lock className="h-4 w-4" />} subtitle={SECTIONS[c.section].label} />
          <dl className="grid grid-cols-3 gap-2 px-5 py-4 text-center">
            <div className="rounded-xl bg-paper p-2.5">
              <dt className="text-[0.68rem] text-ink-3">Included</dt>
              <dd className="mt-0.5 font-semibold text-ink">{cov?.included ? "Yes" : "No"}</dd>
            </div>
            <div className="rounded-xl bg-paper p-2.5">
              <dt className="text-[0.68rem] text-ink-3">Limit</dt>
              <dd className="mt-0.5 font-semibold text-ink">{cov?.limit ? money(cov.limit) : "Market value"}</dd>
            </div>
            <div className="rounded-xl bg-paper p-2.5">
              <dt className="text-[0.68rem] text-ink-3">Excess</dt>
              <dd className="mt-0.5 font-semibold text-ink">{money(cov?.excess ?? 0)}</dd>
            </div>
          </dl>
        </Card>

        {canDraft && <PaymentForm claim={c} amount={dec!.settlement} />}

        <Card>
          <CardHeader title="Payments" icon={<Banknote className="h-4 w-4" />} subtitle="Four-eyes: the person who drafts a payment can't approve it" />
          {payments.length === 0 ? (
            <p className="px-5 py-6 text-center text-[0.82rem] text-ink-3">No payments on this claim.</p>
          ) : (
            <ul className="divide-y divide-line-2">
              {payments.map((p) => (
                <PaymentRow key={p.id} p={p} />
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function SettlementTable({ assessed, limit, excess, outcome }: { assessed: number; limit: number | null; excess: number; outcome: Outcome }) {
  const calc = settlement(outcome, assessed, limit, excess);
  return (
    <table className="w-full text-[0.84rem]">
      <tbody className="divide-y divide-line-2">
        <tr>
          <td className="py-1.5 text-ink-3">Assessed loss</td>
          <td className="py-1.5 text-right tabular-nums">{gbp(assessed)}</td>
        </tr>
        {limit !== null && assessed > limit && (
          <tr>
            <td className="py-1.5 text-ink-3">Capped at the section limit</td>
            <td className="py-1.5 text-right tabular-nums">{gbp(calc.capped)}</td>
          </tr>
        )}
        <tr>
          <td className="py-1.5 text-ink-3">Less excess</td>
          <td className="py-1.5 text-right tabular-nums">− {gbp(excess)}</td>
        </tr>
        <tr className="font-semibold text-ink">
          <td className="py-2">Settlement</td>
          <td className="py-2 text-right text-[1.05rem] tabular-nums">{gbp(calc.settlement)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function DecisionForm({ claim: c }: { claim: Claim }) {
  const s = useStore();
  const cov = coverageOf(s, c.policyId, c.section);
  const docs = claimDocs(s, c.id).filter((d) => d.extraction?.reviewedAt);
  const documented = useMemo(() => {
    for (const d of docs) {
      const v = moneyOf(fieldValue(d, "total") ?? fieldValue(d, "charge"));
      if (v) return { amount: v, from: `${d.ref} ${d.kind.toLowerCase()}` };
    }
    return null;
  }, [docs]);
  const [outcome, setOutcome] = useState<Outcome>("Accept");
  const [assessed, setAssessed] = useState(documented ? String(documented.amount) : "");
  const [basis, setBasis] = useState(`Section: ${SECTIONS[c.section].label}`);
  const [reason, setReason] = useState("");
  const blockers = decisionBlockers(s, c, outcome);
  const amount = Number(assessed) || 0;
  const calc = settlement(outcome, amount, cov?.limit ?? null, cov?.excess ?? 0);

  return (
    <Card>
      <CardHeader title="Record the decision" icon={<Scale className="h-4 w-4" />} subtitle="Your decision, recorded with its reason and the policy wording it relies on" />
      <form
        noValidate
        className="grid gap-4 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          done(attempt(() => useStore.getState().recordDecision(c.id, { outcome, reason, basis, assessed: amount })), outcome === "Decline" ? "Decline sent to compliance review" : "Decision recorded");
        }}
      >
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Outcome">
          {OUTCOMES.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={outcome === o.value}
              onClick={() => setOutcome(o.value)}
              className={cx("rounded-xl border p-3 text-left transition", outcome === o.value ? (o.value === "Decline" ? "border-rose bg-rose-soft" : "border-brand bg-brand-tint") : "border-line hover:border-brand/40")}
            >
              <span className="block text-[0.88rem] font-semibold text-ink">{o.label}</span>
              <span className="block text-[0.72rem] text-ink-3">{o.hint}</span>
            </button>
          ))}
        </div>
        {outcome !== "Decline" && (
          <div className="grid gap-4 sm:grid-cols-[1fr_1.1fr]">
            <Field label="Assessed loss (£)" required hint={documented ? `Checked figure from ${documented.from}: ${gbp(documented.amount)}` : "From the checked invoice or estimate"}>
              {(id) => <Input id={id} inputMode="decimal" value={assessed} onChange={(e) => setAssessed(e.target.value.replace(/[^0-9.]/g, ""))} />}
            </Field>
            <div className="rounded-xl border border-line-2 bg-paper px-3 py-2">
              <p className="flex items-center gap-1 text-[0.72rem] font-bold tracking-wide text-ink-3 uppercase">
                <Calculator className="h-3.5 w-3.5" /> Calculated by the rules
              </p>
              <SettlementTable assessed={amount} limit={cov?.limit ?? null} excess={cov?.excess ?? 0} outcome={outcome} />
              {calc.settlement === 0 && amount > 0 && <p className="text-[0.72rem] text-amber">Below the excess — the claim closes with nothing to pay.</p>}
            </div>
          </div>
        )}
        <Field label="Policy basis" required hint="The section or wording the decision relies on">
          {(id) => <Input id={id} value={basis} onChange={(e) => setBasis(e.target.value)} />}
        </Field>
        <Field label="Reason, in plain words" required hint="The customer sees this">
          {(id) => <Textarea id={id} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={outcome === "Decline" ? "e.g. Your policy's storm cover doesn't include fences, gates or hedges (section 4, exclusion c)." : "e.g. The repair costs on the Castle Street Motors invoice are covered under accidental damage."} />}
        </Field>
        {blockers.length > 0 && (
          <Callout tone="amber" icon={<AlertTriangle className="h-4 w-4" />} title="Before you can record this decision">
            <ul className="list-disc pl-4">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </Callout>
        )}
        <div className="flex justify-end">
          <Button type="submit" disabled={blockers.length > 0} variant={outcome === "Decline" ? "danger" : "primary"}>
            {outcome === "Decline" ? "Send decline for review" : "Record decision"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function PaymentForm({ claim: c, amount }: { claim: Claim; amount: number }) {
  const s = useStore();
  const me = useMe()!;
  const cust = customerOf(s, c.customerId);
  const invoice = claimDocs(s, c.id).find((d) => d.extraction?.reviewedAt && fieldValue(d, "bank"));
  const bank = invoice ? parseBank(fieldValue(invoice, "bank")!) : null;
  const repairer = invoice ? fieldValue(invoice, "supplier") : null;
  const [type, setType] = useState<PaymentDraft["payeeType"]>(repairer ? "Repairer" : "Customer");
  const [payee, setPayee] = useState(repairer ?? cust.name);
  const [sort, setSort] = useState(bank?.sortCode ?? "");
  const [acct, setAcct] = useState(bank?.account ?? "");
  const over = amount > me.authority;

  return (
    <Card className="ring-1 ring-brand/25">
      <CardHeader title="Draft the settlement payment" icon={<Banknote className="h-4 w-4" />} subtitle={`${gbp(amount)} from the recorded decision`} />
      <form
        noValidate
        className="grid gap-3 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          done(attempt(() => useStore.getState().draftPayment(c.id, { payee, payeeType: type, sortCode: sort, account: acct })), "Payment drafted — it's waiting for approval");
        }}
      >
        <Field label="Pay">
          {(id) => (
            <Select
              id={id}
              value={type}
              onChange={(e) => {
                const t = e.target.value as PaymentDraft["payeeType"];
                setType(t);
                if (t === "Customer") {
                  setPayee(cust.name);
                  setSort("");
                  setAcct("");
                } else if (repairer) {
                  setPayee(repairer);
                  setSort(bank?.sortCode ?? "");
                  setAcct(bank?.account ?? "");
                }
              }}
            >
              <option value="Repairer">The repairer</option>
              <option value="Customer">The customer</option>
              <option value="Supplier">A supplier</option>
            </Select>
          )}
        </Field>
        <Field label="Payee name" required>
          {(id) => <Input id={id} value={payee} onChange={(e) => setPayee(e.target.value)} />}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Sort code" required>
            {(id) => <Input id={id} value={sort} onChange={(e) => setSort(e.target.value)} placeholder="12-34-56" className="font-mono" />}
          </Field>
          <Field label="Account number" required>
            {(id) => <Input id={id} value={acct} onChange={(e) => setAcct(e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="8 digits" className="font-mono" />}
          </Field>
        </div>
        {invoice && type === "Repairer" && <p className="text-[0.72rem] text-ink-3">Bank details from the checked invoice {invoice.ref}. Confirm them with the repairer on a number we already hold.</p>}
        <Callout tone={over ? "amber" : "brand"} title={over ? "Routes to a claims manager" : "Routes for a second approver"}>
          {over ? `${gbp(amount)} is over your ${money(me.authority)} authority.` : "You can't approve a payment you drafted."} Open review flags block approval.
        </Callout>
        <div className="flex justify-end">
          <Button type="submit">Send for approval</Button>
        </div>
      </form>
    </Card>
  );
}

function PaymentRow({ p }: { p: PaymentDraft }) {
  const s = useStore();
  const me = useMe()!;
  const why = approvalBlock(me, p);
  return (
    <li className="px-5 py-3">
      <div className="flex items-center gap-2">
        <span className="font-mono text-[0.8rem] font-semibold text-ink">{p.ref}</span>
        <StatusBadge status={p.status} />
        {p.status === "Released" && <StatusBadge status={p.recon} />}
        <span className="ml-auto text-[0.95rem] font-semibold text-ink tabular-nums">{gbp(p.amount)}</span>
      </div>
      <p className="mt-0.5 text-[0.76rem] text-ink-3">
        To {p.payee} ({p.payeeType.toLowerCase()}) · {p.sortCode} · {mask(p.account)} · drafted by {userName(s, p.createdBy)}
        {p.bankRef ? ` · bank ref ${p.bankRef}` : ""}
      </p>
      {p.status === "Pending approval" && can(me, "payments.approve") && (
        <div className="mt-2 flex items-center gap-2">
          {why ? <Badge tone="slate">{why}</Badge> : null}
          <Link href="/console/payments" className="ml-auto inline-flex items-center gap-1 text-[0.78rem] font-semibold text-brand hover:underline">
            Approvals <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}
    </li>
  );
}
