"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, Flag, ListChecks, Search, ShieldAlert } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { flagScore, userName } from "@/lib/rules";
import { FLAG_RULES } from "@/lib/catalog";
import { fmtDateTime, relTime } from "@/lib/util";
import type { Claim, ReviewFlag } from "@/lib/types";
import { Button, Callout, Card, CardHeader, cx, done, EmptyState, Field, Modal, Progress, StatusBadge, Textarea } from "@/components/ui";
import { Assistant } from "@/components/assistant";

export function Flags({ claim: c, openDoc }: { claim: Claim; openDoc: (ref: string) => void }) {
  const s = useStore();
  const me = useMe()!;
  const flags = s.flags.filter((f) => f.claimId === c.id && !f.deletedAt).sort((a, b) => (a.status === "Open" ? 0 : 1) - (b.status === "Open" ? 0 : 1) || b.weight - a.weight);
  const score = flagScore(s, c.id);
  const [review, setReview] = useState<{ flag: ReviewFlag; action: "explain" | "refer" } | null>(null);
  const [closeOpen, setCloseOpen] = useState(false);
  const canReview = can(me, "flags.review");

  return (
    <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
      <div className="grid content-start gap-5">
        <Callout tone="brand" icon={<ShieldAlert className="h-4 w-4" />} title="Review flags are prompts to check, not findings">
          Each flag comes from a configured rule and shows the evidence that triggered it. Most have an innocent explanation — record what you checked. Only refer a claim when the checks can&apos;t resolve it.
        </Callout>

        {c.status === "Referred" && (
          <Card className="border-violet/40">
            <div className="flex flex-wrap items-center gap-3 px-5 py-4">
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-violet-soft text-violet">
                <Search className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[0.9rem] font-semibold text-ink">Referred for further checks</p>
                <p className="text-[0.78rem] text-ink-3">Decisions and payments are on hold until the outcome is recorded.</p>
              </div>
              {canReview && (
                <Button variant="secondary" onClick={() => setCloseOpen(true)}>
                  Record the outcome
                </Button>
              )}
            </div>
          </Card>
        )}

        {flags.length === 0 ? (
          <Card>
            <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title="No flags on this claim" body="The rules run whenever documents, extraction or payment details change." />
          </Card>
        ) : (
          flags.map((f) => (
            <Card key={f.id} className={cx(f.status === "Open" && "ring-1 ring-amber/30")}>
              <div className="flex flex-wrap items-start gap-3 px-5 pt-4">
                <span className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-lg", f.status === "Open" ? "bg-amber-soft text-amber" : "bg-paper text-ink-3")}>
                  <Flag className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[0.95rem] font-semibold text-ink">{f.label}</p>
                  <p className="text-[0.74rem] text-ink-3">
                    {f.ref} · raised {relTime(f.createdAt)} · weight {f.weight}
                  </p>
                </div>
                <StatusBadge status={f.severity} />
                <StatusBadge status={f.status} />
              </div>
              <div className="px-5 pt-3 pb-4">
                <p className="text-[0.86rem] leading-relaxed text-ink-2">{f.explanation}</p>
                {f.evidence.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {f.evidence.map((e, i) => {
                      const other = e.claimId ? s.claims.find((x) => x.id === e.claimId) : null;
                      const doc = e.docId ? s.documents.find((x) => x.id === e.docId) : null;
                      const cls = "inline-flex items-center rounded-full border border-line bg-raised px-2.5 py-1 text-[0.72rem] font-medium text-ink-2 transition hover:border-brand/40 hover:text-brand";
                      if (other && other.id !== c.id)
                        return (
                          <li key={i}>
                            <Link className={cls} href={`/console/claims/${other.ref}`}>
                              {e.label}
                            </Link>
                          </li>
                        );
                      if (doc && doc.claimId === c.id)
                        return (
                          <li key={i}>
                            <button className={cls} onClick={() => openDoc(doc.ref)}>
                              {e.label}
                            </button>
                          </li>
                        );
                      return (
                        <li key={i} className={cls}>
                          {e.label}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <div className="mt-3 rounded-xl bg-paper p-3">
                  <p className="flex items-center gap-1.5 text-[0.72rem] font-bold tracking-wide text-ink-3 uppercase">
                    <ListChecks className="h-3.5 w-3.5" /> Checks to make
                  </p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[0.8rem] text-ink-2">
                    {FLAG_RULES[f.rule].checks.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
                {f.status !== "Open" ? (
                  <p className="mt-3 text-[0.78rem] text-ink-3">
                    <span className="font-semibold text-ink-2">{f.status === "Referred" ? "Referred" : "Reviewed"} by {userName(s, f.reviewedBy)}</span> · {fmtDateTime(f.reviewedAt)} — {f.reviewNote}
                  </p>
                ) : (
                  canReview && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => setReview({ flag: f, action: "explain" })}>
                        Record what I checked
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setReview({ flag: f, action: "refer" })}>
                        Refer for investigation
                      </Button>
                    </div>
                  )
                )}
              </div>
            </Card>
          ))
        )}
      </div>

      <div className="grid content-start gap-5">
        <Card>
          <CardHeader title="Referral score" subtitle={`Open and referred flag weights · referral suggested at ${s.settings.referralScore}`} />
          <div className="px-5 py-4">
            <div className="flex items-end justify-between">
              <p className="text-[1.6rem] font-semibold text-ink tabular-nums">{score.score}</p>
              <StatusBadge status={score.band} />
            </div>
            <Progress className="mt-2" value={Math.min(100, (score.score / Math.max(1, s.settings.referralScore)) * 100)} tone={score.referral ? "rose" : score.band === "Medium" ? "amber" : "mint"} />
            <p className="mt-2 text-[0.76rem] text-ink-3">{score.referral ? "The score is at the referral level — a person decides whether to refer after checking." : "Below the referral level."}</p>
          </div>
        </Card>
        <Assistant
          agent="anomaly"
          opts={{ claimId: c.id }}
          title="Anomaly Review Assistant"
          subtitle="Explains each flag from its evidence and lists what to check. It never decides that a claim is fraudulent."
          starters={["Explain the flags on this claim", "What should I check first?"]}
          compactIntro
          className="min-h-[24rem]"
        />
      </div>

      <ReviewModal review={review} onClose={() => setReview(null)} />
      <CloseReferralModal claim={c} open={closeOpen} onClose={() => setCloseOpen(false)} />
    </div>
  );
}

function ReviewModal({ review, onClose }: { review: { flag: ReviewFlag; action: "explain" | "refer" } | null; onClose: () => void }) {
  const [note, setNote] = useState("");
  const refer = review?.action === "refer";
  return (
    <Modal
      open={Boolean(review)}
      onClose={onClose}
      title={refer ? "Refer for investigation" : "Record what you checked"}
      description={review ? `${review.flag.ref} · ${review.flag.label}` : ""}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={refer ? "danger" : "primary"}
            onClick={() => {
              if (done(attempt(() => useStore.getState().reviewFlag(review!.flag.id, review!.action, note)), refer ? "Referred — the claim is on hold" : "Flag reviewed")) {
                setNote("");
                onClose();
              }
            }}
          >
            {refer ? "Refer" : "Save"}
          </Button>
        </>
      }
    >
      <Field label={refer ? "Why the checks can't resolve it" : "What you checked and found"} required>
        {(id) => <Textarea id={id} rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder={refer ? "e.g. Repairer won't confirm the invoice; needs an inspection" : "e.g. Called Castle Street Motors on our number — INV-20931 was reissued for this repair; the earlier claim used a different invoice"} />}
      </Field>
    </Modal>
  );
}

function CloseReferralModal({ claim, open, onClose }: { claim: Claim; open: boolean; onClose: () => void }) {
  const [note, setNote] = useState("");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record the outcome of the checks"
      description={`${claim.ref} goes back to assessment. The handler then decides the claim as normal.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (done(attempt(() => useStore.getState().closeReferral(claim.id, note)), "Referral closed — back to assessment")) {
                setNote("");
                onClose();
              }
            }}
          >
            Return to assessment
          </Button>
        </>
      }
    >
      <Field label="Outcome" required>
        {(id) => <Textarea id={id} rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Inspection found the damage is recent; the photo date was the phone's clock" />}
      </Field>
    </Modal>
  );
}
