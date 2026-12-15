"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ArrowRight, Flag, Scale, Search } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { customerOf, flagScore, typeLabel, userName } from "@/lib/rules";
import { fmtDateTime, relTime } from "@/lib/util";
import type { Decision } from "@/lib/types";
import { Button, Callout, Card, cx, done, EmptyState, Field, Modal, PageHeader, StatusBadge, Table, Tabs, Td, Textarea, Th } from "@/components/ui";
import { Guard } from "@/components/console-shell";

type Tab = "flags" | "decisions" | "referred";

export default function ReviewPage() {
  return (
    <Guard perm="flags.view" what="the review queue">
      <Suspense>
        <Review />
      </Suspense>
    </Guard>
  );
}

function Review() {
  const s = useStore();
  const me = useMe()!;
  const params = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>((params.get("tab") as Tab) ?? (me.role === "compliance" ? "decisions" : "flags"));
  const [reviewing, setReviewing] = useState<{ d: Decision; approve: boolean } | null>(null);
  const flags = s.flags.filter((f) => f.status === "Open").sort((a, b) => b.weight - a.weight || b.createdAt.localeCompare(a.createdAt));
  const pendingDecisions = s.decisions.filter((d) => d.status === "Pending review");
  const reviewedDecisions = s.decisions.filter((d) => d.reviewedAt).sort((a, b) => b.reviewedAt!.localeCompare(a.reviewedAt!)).slice(0, 12);
  const referred = s.claims.filter((c) => c.status === "Referred");
  const claimOf = (id: string) => s.claims.find((c) => c.id === id)!;

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader eyebrow="Claims" title="Review queue" description="Rule-based flags to check, declines waiting for compliance sign-off, and claims referred for investigation." />
      <Tabs
        value={tab}
        onChange={(t) => {
          setTab(t);
          router.replace(`/console/review?tab=${t}`);
        }}
        className="mb-5"
        items={[
          { value: "flags", label: <>Open flags <span className="ml-1 text-ink-3">{flags.length}</span></> },
          { value: "decisions", label: <>Decisions to review <span className="ml-1 text-ink-3">{pendingDecisions.length}</span></> },
          { value: "referred", label: <>Referred <span className="ml-1 text-ink-3">{referred.length}</span></> },
        ]}
      />

      {tab === "flags" && (
        <Card>
          {flags.length === 0 ? (
            <EmptyState icon={<Flag className="h-5 w-5" />} title="No open flags" body="Every flag has been reviewed." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Flag</Th>
                  <Th>Claim</Th>
                  <Th>Severity</Th>
                  <Th>Handler</Th>
                  <Th>Raised</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {flags.map((f) => {
                  const c = claimOf(f.claimId);
                  return (
                    <tr key={f.id} className="transition hover:bg-paper">
                      <Td>
                        <span className="block font-semibold text-ink">{f.label}</span>
                        <span className="block max-w-[34rem] truncate text-[0.74rem] text-ink-3">{f.explanation}</span>
                      </Td>
                      <Td>
                        <span className="font-mono text-[0.8rem] font-semibold text-ink">{c.ref}</span>
                        <span className="block text-[0.72rem] text-ink-3">
                          {customerOf(s, c.customerId).name} · {typeLabel(c.type)}
                        </span>
                      </Td>
                      <Td>
                        <StatusBadge status={f.severity} />
                      </Td>
                      <Td className="text-[0.8rem]">{userName(s, c.handlerId, "Unassigned")}</Td>
                      <Td className="text-[0.78rem] text-ink-3">{relTime(f.createdAt)}</Td>
                      <Td className="text-right">
                        <Link href={`/console/claims/${c.ref}?tab=flags`}>
                          <Button size="sm" variant="secondary">
                            Review <ArrowRight className="h-3.5 w-3.5" />
                          </Button>
                        </Link>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {tab === "decisions" && (
        <div className="grid gap-5">
          <Callout tone="brand" icon={<Scale className="h-4 w-4" />} title="Every decline is checked before the customer is told">
            Check that the reason is clear, the policy wording supports it and the customer was treated fairly. You can&apos;t review a decision you recorded.
          </Callout>
          {pendingDecisions.length === 0 ? (
            <Card>
              <EmptyState title="Nothing waiting for review" />
            </Card>
          ) : (
            pendingDecisions.map((d) => {
              const c = claimOf(d.claimId);
              const cust = customerOf(s, c.customerId);
              const own = d.decidedBy === me.id;
              return (
                <Card key={d.id} className="p-5">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[0.95rem] font-semibold text-ink">
                        Decline · <Link href={`/console/claims/${c.ref}?tab=decision`} className="font-mono text-brand hover:underline">{c.ref}</Link>
                      </p>
                      <p className="text-[0.76rem] text-ink-3">
                        {cust.name} · {typeLabel(c.type)} · recorded by {userName(s, d.decidedBy)} {relTime(d.decidedAt)}
                        {cust.vulnerability ? " · extra care needed" : ""}
                      </p>
                    </div>
                    <StatusBadge status="Pending review" />
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl bg-paper p-3">
                      <p className="text-[0.7rem] font-bold tracking-wide text-ink-3 uppercase">Reason the customer will read</p>
                      <p className="mt-1 text-[0.86rem] text-ink">{d.reason}</p>
                    </div>
                    <div className="rounded-xl bg-paper p-3">
                      <p className="text-[0.7rem] font-bold tracking-wide text-ink-3 uppercase">Policy basis</p>
                      <p className="mt-1 text-[0.86rem] text-ink">{d.basis}</p>
                      <p className="mt-2 text-[0.74rem] text-ink-3">{c.description}</p>
                    </div>
                  </div>
                  {can(me, "decisions.review") && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {own && <span className="text-[0.76rem] text-ink-3">You recorded this decision — another reviewer must check it.</span>}
                      <span className="ml-auto flex gap-2">
                        <Button variant="secondary" disabled={own} onClick={() => setReviewing({ d, approve: false })}>
                          Return with a note
                        </Button>
                        <Button disabled={own} onClick={() => setReviewing({ d, approve: true })}>
                          Approve and send letter
                        </Button>
                      </span>
                    </div>
                  )}
                </Card>
              );
            })
          )}
          {reviewedDecisions.length > 0 && (
            <Card>
              <p className="border-b border-line-2 px-5 py-3 text-[0.86rem] font-semibold text-ink">Recently reviewed</p>
              <ul className="divide-y divide-line-2">
                {reviewedDecisions.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-[0.82rem]">
                    <span className="font-mono font-semibold text-ink">{claimOf(d.claimId).ref}</span>
                    <StatusBadge status={d.outcome} />
                    <StatusBadge status={d.status} />
                    <span className="min-w-0 flex-1 truncate text-ink-3">{d.reviewNote ?? d.reason}</span>
                    <span className="text-[0.74rem] text-ink-3">
                      {userName(s, d.reviewerId)} · {fmtDateTime(d.reviewedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      {tab === "referred" && (
        <Card>
          {referred.length === 0 ? (
            <EmptyState icon={<Search className="h-5 w-5" />} title="No claims referred" />
          ) : (
            <ul className="divide-y divide-line-2">
              {referred.map((c) => {
                const sc = flagScore(s, c.id);
                const fl = s.flags.filter((f) => f.claimId === c.id && f.status === "Referred");
                return (
                  <li key={c.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-ink">
                        <span className="font-mono">{c.ref}</span> · {customerOf(s, c.customerId).name}
                      </p>
                      <p className="text-[0.76rem] text-ink-3">
                        {typeLabel(c.type)} · {fl.map((f) => f.label.toLowerCase()).join("; ") || "referred"} · handler {userName(s, c.handlerId, "unassigned")}
                      </p>
                      {fl[0]?.reviewNote && <p className="mt-1 text-[0.78rem] text-ink-2">“{fl[0].reviewNote}”</p>}
                    </div>
                    <span className={cx("rounded-full px-2.5 py-1 text-[0.74rem] font-semibold", sc.referral ? "bg-rose-soft text-rose" : "bg-amber-soft text-amber")}>Score {sc.score}</span>
                    <Link href={`/console/claims/${c.ref}?tab=flags`}>
                      <Button size="sm" variant="secondary">
                        Open <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      <ReviewModal r={reviewing} onClose={() => setReviewing(null)} />
    </div>
  );
}

function ReviewModal({ r, onClose }: { r: { d: Decision; approve: boolean } | null; onClose: () => void }) {
  const [note, setNote] = useState("");
  return (
    <Modal
      open={Boolean(r)}
      onClose={onClose}
      title={r?.approve ? "Approve the decline" : "Return the decision"}
      description={r?.approve ? "The claim closes and the decision letter goes to the customer by email, with how to complain." : "The claim goes back to the handler with your note."}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (done(attempt(() => useStore.getState().reviewDecision(r!.d.id, r!.approve, note)), r!.approve ? "Approved — decision letter sent" : "Returned to the handler")) {
                setNote("");
                onClose();
              }
            }}
          >
            {r?.approve ? "Approve" : "Return"}
          </Button>
        </>
      }
    >
      <Field label={r?.approve ? "Review note (optional)" : "What needs to change"} required={!r?.approve}>
        {(id) => <Textarea id={id} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={r?.approve ? "e.g. Exclusion applies; reason is clear" : "e.g. Quote the exclusion wording in the reason"} />}
      </Field>
    </Modal>
  );
}
