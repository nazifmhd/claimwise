"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { BadgeCheck, Banknote, CheckCircle2, Download, Landmark, Send, ShieldCheck, XCircle } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { approvalBlock, customerOf, typeLabel, userName } from "@/lib/rules";
import { download, fmtDate, fmtDateTime, gbp, mask, money, toCsv } from "@/lib/util";
import type { PaymentDraft } from "@/lib/types";
import { Badge, Button, Callout, Card, done, EmptyState, Field, Modal, PageHeader, Stat, StatusBadge, Table, Tabs, Td, Textarea, Th, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";

type Tab = "approvals" | "all" | "reconciliation";

export default function PaymentsPage() {
  return (
    <Guard perm="payments.view" what="payments">
      <Suspense>
        <Payments />
      </Suspense>
    </Guard>
  );
}

function Payments() {
  const s = useStore();
  const me = useMe()!;
  const now = useNow(60_000);
  const params = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>((params.get("tab") as Tab) ?? "approvals");
  const [reject, setReject] = useState<PaymentDraft | null>(null);
  const [exception, setException] = useState<PaymentDraft | null>(null);
  const claimOf = (id: string) => s.claims.find((c) => c.id === id)!;
  const pending = s.payments.filter((p) => p.status === "Pending approval").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const approved = s.payments.filter((p) => p.status === "Approved");
  const released = s.payments.filter((p) => p.status === "Released").sort((a, b) => (b.releasedAt ?? "").localeCompare(a.releasedAt ?? ""));
  const all = [...s.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const month = now.toISOString().slice(0, 7);
  const paidMonth = released.filter((p) => p.releasedAt?.startsWith(month)).reduce((a, p) => a + p.amount, 0);
  const unrec = released.filter((p) => p.recon === "Unreconciled");
  const exceptions = released.filter((p) => p.recon === "Exception");

  const approve = (p: PaymentDraft) => done(attempt(() => useStore.getState().approvePayment(p.id)), `${p.ref} approved`);
  const release = (p: PaymentDraft) => done(attempt(() => useStore.getState().releasePayment(p.id)), `${p.ref} released — the customer has been told`);

  const exportFile = () => {
    const rows = (tab === "reconciliation" ? released : all).map((p) => {
      const c = claimOf(p.claimId);
      return { Payment: p.ref, Claim: c.ref, Customer: customerOf(s, c.customerId).name, Payee: p.payee, Type: p.payeeType, "Sort code": p.sortCode, Account: mask(p.account), Amount: p.amount, Status: p.status, Released: p.releasedAt?.slice(0, 10) ?? "", "Bank ref": p.bankRef ?? "", Reconciliation: p.recon, Drafted: userName(s, p.createdBy), Approved: userName(s, s.approvals.find((a) => a.id === p.approvalId)?.decidedBy, "") };
    });
    download(`payments-${tab}-${month}.csv`, toCsv(rows));
    useStore.getState().log("payment.export", "payment", `${me.name} exported ${rows.length} payments (${tab})`);
  };

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        eyebrow="Claims"
        title="Payments"
        description="Settlement payments with four-eyes approval, authority limits and reconciliation against the bank file."
        actions={
          <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={exportFile}>
            Export
          </Button>
        }
      />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Awaiting approval" value={pending.length} hint={gbp(pending.reduce((a, p) => a + p.amount, 0), 0)} tone="amber" icon={<ShieldCheck className="h-4 w-4" />} />
        <Stat label="Approved, to release" value={approved.length} hint={gbp(approved.reduce((a, p) => a + p.amount, 0), 0)} tone="brand" icon={<Send className="h-4 w-4" />} />
        <Stat label="Paid this month" value={gbp(paidMonth, 0)} hint={`${released.filter((p) => p.releasedAt?.startsWith(month)).length} payments`} tone="mint" icon={<Banknote className="h-4 w-4" />} />
        <Stat label="To reconcile" value={unrec.length} hint={exceptions.length ? `${exceptions.length} exception${exceptions.length === 1 ? "" : "s"}` : "No exceptions"} tone={exceptions.length ? "rose" : "violet"} icon={<Landmark className="h-4 w-4" />} />
      </div>

      <Tabs
        value={tab}
        onChange={(t) => {
          setTab(t);
          router.replace(`/console/payments?tab=${t}`);
        }}
        className="mb-5"
        items={[
          { value: "approvals", label: <>Approvals <span className="ml-1 text-ink-3">{pending.length + approved.length}</span></> },
          { value: "reconciliation", label: <>Reconciliation <span className="ml-1 text-ink-3">{unrec.length}</span></> },
          { value: "all", label: "All payments" },
        ]}
      />

      {tab === "approvals" && (
        <div className="grid gap-4">
          <Callout tone="brand" icon={<ShieldCheck className="h-4 w-4" />} title="Approval rules">
            The person who drafted a payment can&apos;t approve it. Handlers approve up to {money(s.users.find((u) => u.role === "handler")?.authority ?? 0)}; claims managers up to {money(s.users.find((u) => u.role === "manager")?.authority ?? 0)}. A claim with open review flags can&apos;t be paid.
            {me.authority > 0 ? ` Your authority: ${money(me.authority)}.` : ""}
          </Callout>
          {pending.length + approved.length === 0 ? (
            <Card>
              <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title="Nothing waiting" body="Every payment has been approved and released." />
            </Card>
          ) : (
            [...pending, ...approved].map((p) => {
              const c = claimOf(p.claimId);
              const cust = customerOf(s, c.customerId);
              const dec = s.decisions.find((d) => d.id === c.decisionId);
              const why = p.status === "Pending approval" ? approvalBlock(me, p) : null;
              const flags = s.flags.filter((f) => f.claimId === c.id && f.status === "Open").length;
              return (
                <Card key={p.id} className="p-5">
                  <div className="flex flex-wrap items-start gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[0.9rem] font-semibold text-ink">{p.ref}</span>
                        <StatusBadge status={p.status} />
                        {flags > 0 && <Badge tone="amber">{flags} open flag{flags === 1 ? "" : "s"}</Badge>}
                      </div>
                      <p className="mt-0.5 text-[0.8rem] text-ink-3">
                        <Link href={`/console/claims/${c.ref}?tab=decision`} className="font-mono font-semibold text-brand hover:underline">
                          {c.ref}
                        </Link>{" "}
                        · {cust.name} · {typeLabel(c.type)} · drafted by {userName(s, p.createdBy)} {fmtDate(p.createdAt)}
                      </p>
                    </div>
                    <p className="text-[1.4rem] font-semibold text-ink tabular-nums">{gbp(p.amount)}</p>
                  </div>
                  <div className="mt-3 grid gap-3 text-[0.8rem] sm:grid-cols-3">
                    <div className="rounded-xl bg-paper p-3">
                      <p className="text-[0.68rem] font-bold tracking-wide text-ink-3 uppercase">Payee</p>
                      <p className="mt-0.5 font-semibold text-ink">{p.payee}</p>
                      <p className="font-mono text-ink-3">
                        {p.sortCode} · {mask(p.account)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-paper p-3">
                      <p className="text-[0.68rem] font-bold tracking-wide text-ink-3 uppercase">Calculation</p>
                      <p className="mt-0.5 text-ink-2">
                        {gbp(p.breakdown.assessed)} assessed{p.breakdown.limit !== null && p.breakdown.assessed > p.breakdown.limit ? `, capped at ${money(p.breakdown.limit)}` : ""} − {gbp(p.breakdown.excess, 0)} excess
                      </p>
                    </div>
                    <div className="rounded-xl bg-paper p-3">
                      <p className="text-[0.68rem] font-bold tracking-wide text-ink-3 uppercase">Decision</p>
                      <p className="mt-0.5 line-clamp-2 text-ink-2">{dec ? `${dec.outcome} by ${userName(s, dec.decidedBy)} — ${dec.reason}` : "—"}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                    {why && <span className="mr-auto text-[0.76rem] text-amber">{why}</span>}
                    {p.status === "Pending approval" && can(me, "payments.approve") && (
                      <>
                        <Button variant="ghost" size="sm" icon={<XCircle className="h-3.5 w-3.5" />} onClick={() => setReject(p)}>
                          Reject
                        </Button>
                        <Button size="sm" variant={why ? "secondary" : "primary"} icon={<BadgeCheck className="h-3.5 w-3.5" />} onClick={() => approve(p)}>
                          Approve
                        </Button>
                      </>
                    )}
                    {p.status === "Approved" &&
                      (can(me, "payments.reconcile") ? (
                        <Button size="sm" icon={<Send className="h-3.5 w-3.5" />} onClick={() => release(p)}>
                          Release payment
                        </Button>
                      ) : (
                        <span className="text-[0.76rem] text-ink-3">Approved by {userName(s, s.approvals.find((a) => a.id === p.approvalId)?.decidedBy)} — finance releases it</span>
                      ))}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {tab === "reconciliation" && (
        <Card>
          <div className="border-b border-line-2 px-5 py-3 text-[0.8rem] text-ink-3">Match each released payment to the bank statement line with the same reference and amount. Anything that doesn&apos;t match is an exception for finance to resolve.</div>
          {released.length === 0 ? (
            <EmptyState title="No released payments" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Payment</Th>
                  <Th>Payee</Th>
                  <Th>Released</Th>
                  <Th>Bank ref</Th>
                  <Th className="text-right">Amount</Th>
                  <Th>Status</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {released.map((p) => (
                  <tr key={p.id}>
                    <Td>
                      <span className="font-mono text-[0.8rem] font-semibold text-ink">{p.ref}</span>
                      <span className="block text-[0.72rem] text-ink-3">{claimOf(p.claimId).ref}</span>
                    </Td>
                    <Td className="text-[0.82rem]">{p.payee}</Td>
                    <Td className="text-[0.78rem] text-ink-3">{fmtDateTime(p.releasedAt)}</Td>
                    <Td className="font-mono text-[0.78rem]">{p.bankRef}</Td>
                    <Td className="text-right tabular-nums">{gbp(p.amount)}</Td>
                    <Td>
                      <StatusBadge status={p.recon} />
                      {p.reconNote && <span className="block max-w-[14rem] truncate text-[0.7rem] text-ink-3">{p.reconNote}</span>}
                    </Td>
                    <Td className="text-right">
                      {p.recon === "Unreconciled" && can(me, "payments.reconcile") && (
                        <span className="flex justify-end gap-1.5">
                          <Button size="sm" variant="ghost" onClick={() => setException(p)}>
                            Exception
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => done(attempt(() => useStore.getState().reconcilePayment(p.id, "Matched")), `${p.ref} matched`)}>
                            Match
                          </Button>
                        </span>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {tab === "all" && (
        <Card>
          <Table>
            <thead>
              <tr>
                <Th>Payment</Th>
                <Th>Claim</Th>
                <Th>Payee</Th>
                <Th>Drafted</Th>
                <Th>Approved</Th>
                <Th className="text-right">Amount</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {all.map((p) => {
                const c = claimOf(p.claimId);
                const ap = s.approvals.find((a) => a.id === p.approvalId);
                return (
                  <tr key={p.id} className="transition hover:bg-paper">
                    <Td className="font-mono text-[0.8rem] font-semibold">{p.ref}</Td>
                    <Td>
                      <Link href={`/console/claims/${c.ref}?tab=decision`} className="font-mono text-[0.8rem] text-brand hover:underline">
                        {c.ref}
                      </Link>
                    </Td>
                    <Td className="text-[0.82rem]">{p.payee}</Td>
                    <Td className="text-[0.78rem] text-ink-3">
                      {userName(s, p.createdBy)} · {fmtDate(p.createdAt)}
                    </Td>
                    <Td className="text-[0.78rem] text-ink-3">{ap?.decidedBy ? `${userName(s, ap.decidedBy)} · ${fmtDate(ap.decidedAt)}` : "—"}</Td>
                    <Td className="text-right tabular-nums">{gbp(p.amount)}</Td>
                    <Td>
                      <StatusBadge status={p.status} />
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
      )}

      <NoteModal
        open={Boolean(reject)}
        onClose={() => setReject(null)}
        title={`Reject ${reject?.ref ?? ""}`}
        label="Why it's rejected"
        action="Reject"
        onSave={(n) => done(attempt(() => useStore.getState().rejectPayment(reject!.id, n)), "Payment rejected — the handler can draft a corrected one")}
      />
      <NoteModal
        open={Boolean(exception)}
        onClose={() => setException(null)}
        title={`Reconciliation exception — ${exception?.ref ?? ""}`}
        label="What doesn't match"
        action="Record exception"
        onSave={(n) => done(attempt(() => useStore.getState().reconcilePayment(exception!.id, "Exception", n)), "Exception recorded")}
      />
    </div>
  );
}

function NoteModal({ open, onClose, title, label, action, onSave }: { open: boolean; onClose: () => void; title: string; label: string; action: string; onSave: (note: string) => boolean }) {
  const [note, setNote] = useState("");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (onSave(note)) {
                setNote("");
                onClose();
              }
            }}
          >
            {action}
          </Button>
        </>
      }
    >
      <Field label={label} required>
        {(fid) => <Textarea id={fid} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
    </Modal>
  );
}
