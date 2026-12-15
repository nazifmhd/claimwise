"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowLeft, Car, Check, ChevronRight, FileText, Home, House, Inbox, LogOut, MessageSquare, Phone, Plane, Plus, Send, ShieldCheck, UploadCloud, Wallet } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { isStaff, ROLE_HOME } from "@/lib/rbac";
import { claimDocs, isOpen, riskLine } from "@/lib/rules";
import { customerView } from "@/lib/ai/client";
import { fmtDate, fmtDateTime } from "@/lib/util";
import type { Claim, Policy, Product } from "@/lib/types";
import { Badge, Button, Callout, Card, cx, done, Field, Modal, StatusBadge, Textarea, useNow } from "@/components/ui";
import { Logo } from "@/components/providers";
import { AccountSwitcher } from "@/components/console-shell";
import { Assistant } from "@/components/assistant";
import { ClaimIntake } from "@/components/intake";
import { UploadModal } from "@/components/upload";
import { Timeline } from "@/components/claims";

type Tab = "home" | "claim" | "messages";

export default function PortalPage() {
  return (
    <Suspense>
      <Portal />
    </Suspense>
  );
}

const PRODUCT_ICON: Record<Product, typeof Car> = { Motor: Car, Home: House, Travel: Plane };

function Portal() {
  const me = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const tab = (params.get("tab") as Tab) ?? "home";
  const claimRef = params.get("claim");

  useEffect(() => {
    if (!me) router.replace("/signin?next=claim");
    else if (isStaff(me)) router.replace(ROLE_HOME[me.role]);
  }, [me, router]);
  if (!me || isStaff(me) || !me.customerId) return null;

  const go = (q: string) => router.push(`/portal${q}`);

  return (
    <div className="min-h-dvh bg-paper pb-24 sm:pb-10">
      <header className="sticky top-0 z-30 border-b border-line bg-card/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
          <Link href="/portal" aria-label="Home">
            <Logo sub="Your claims" />
          </Link>
          <nav className="ml-6 hidden gap-1 sm:flex">
            {(
              [
                ["home", "My claims"],
                ["claim", "Make a claim"],
                ["messages", "Messages"],
              ] as const
            ).map(([t, label]) => (
              <button key={t} onClick={() => go(t === "home" ? "" : `?tab=${t}`)} className={cx("rounded-lg px-3 py-1.5 text-[0.84rem] font-semibold transition", tab === t && !claimRef ? "bg-brand-tint text-brand" : "text-ink-3 hover:text-ink")}>
                {label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <AccountSwitcher light />
            <button
              aria-label="Sign out"
              className="rounded-lg p-2 text-ink-3 hover:bg-paper hover:text-ink"
              onClick={() => {
                useStore.getState().signIn(null);
                router.push("/");
              }}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-5">
        {claimRef ? <ClaimDetail claimRef={claimRef} onBack={() => go("")} /> : tab === "claim" ? <MakeClaim onDone={(ref) => go(`?claim=${ref}`)} /> : tab === "messages" ? <MessagesView /> : <HomeView open={(ref) => go(`?claim=${ref}`)} />}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-line bg-card pb-[env(safe-area-inset-bottom)] sm:hidden">
        {(
          [
            ["home", "Claims", Home],
            ["claim", "New claim", Plus],
            ["messages", "Messages", Inbox],
          ] as const
        ).map(([t, label, Icon]) => (
          <button key={t} onClick={() => go(t === "home" ? "" : `?tab=${t}`)} className={cx("flex flex-col items-center gap-0.5 py-2.5 text-[0.7rem] font-semibold", tab === t && !claimRef ? "text-brand" : "text-ink-3")}>
            <Icon className="h-5 w-5" />
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function useCustomer() {
  const me = useMe()!;
  const s = useStore();
  const cust = s.customers.find((c) => c.id === me.customerId)!;
  const claims = s.claims.filter((c) => c.customerId === cust.id).sort((a, b) => b.reportedAt.localeCompare(a.reportedAt));
  const policies = s.policies.filter((p) => p.customerId === cust.id && !p.deletedAt);
  return { s, me, cust, claims, policies };
}

function HomeView({ open }: { open: (ref: string) => void }) {
  const { s, cust, claims, policies } = useCustomer();
  const now = useNow(60_000);
  const live = claims.filter(isOpen);
  const done_ = claims.filter((c) => !isOpen(c));
  const waiting = s.evidence.filter((e) => e.status === "Open" && live.some((c) => c.id === e.claimId));

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-[1.45rem] font-semibold tracking-tight text-ink">Hello {cust.name.split(" ")[0]}</h1>
        <p className="text-[0.88rem] text-ink-3">{live.length ? `You have ${live.length} claim${live.length === 1 ? "" : "s"} in progress.` : "No claims in progress."}</p>
      </div>

      {waiting.length > 0 && (
        <Callout tone="amber" icon={<AlertCircle className="h-4 w-4" />} title="We need something from you">
          <ul className="mt-1 grid gap-1">
            {waiting.map((e) => {
              const c = s.claims.find((x) => x.id === e.claimId)!;
              return (
                <li key={e.id}>
                  <button className="font-semibold underline" onClick={() => open(c.ref)}>
                    {e.label} for {c.ref}
                  </button>{" "}
                  — by {fmtDate(e.dueAt)}
                </li>
              );
            })}
          </ul>
        </Callout>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="grid content-start gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[1rem] font-semibold text-ink">Your claims</h2>
            <Link href="/portal?tab=claim">
              <Button size="sm" icon={<Plus className="h-4 w-4" />}>
                Make a claim
              </Button>
            </Link>
          </div>
          {claims.length === 0 && (
            <Card className="p-6 text-center">
              <ShieldCheck className="mx-auto h-8 w-8 text-accent" />
              <p className="mt-2 font-semibold text-ink">No claims yet</p>
              <p className="mt-1 text-[0.84rem] text-ink-3">If something has happened, tell us — it takes a few minutes and you can add photos and documents afterwards.</p>
            </Card>
          )}
          {[...live, ...done_].map((c) => {
            const v = customerView(s, c, now);
            const Icon = PRODUCT_ICON[c.product];
            return (
              <button key={c.id} onClick={() => open(c.ref)} className="text-left">
                <Card className="flex items-center gap-3 p-4 transition hover:border-brand/40">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.92rem] font-semibold text-ink">{v.type}</span>
                    <span className="block text-[0.76rem] text-ink-3">
                      {c.ref} · {fmtDate(c.incidentDate)}
                    </span>
                    <span className="mt-1.5 block">
                      <StatusBadge status={v.status} />
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 text-ink-3" />
                </Card>
              </button>
            );
          })}

          <h2 className="mt-3 text-[1rem] font-semibold text-ink">Your policies</h2>
          {policies.map((p) => (
            <PolicyCard key={p.id} p={p} />
          ))}
        </div>

        <Assistant
          agent="status"
          opts={{ customerId: cust.id }}
          title="Claim Status Assistant"
          subtitle="Ask about your claims — what's happening, what we need and what comes next"
          starters={["What's happening with my claim?", "What do you need from me?", "When will I be paid?"]}
          placeholder="Ask about your claim…"
          footnote={`It can only see your own claims and can't make decisions about them. For anything else call ${s.settings.contactPhone}.`}
          className="min-h-[28rem] self-start"
        />
      </div>
    </div>
  );
}

function PolicyCard({ p }: { p: Policy }) {
  const Icon = PRODUCT_ICON[p.product];
  return (
    <Card className="flex items-center gap-3 p-4">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-paper text-ink-3">
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[0.86rem] font-semibold text-ink">{p.product} insurance</span>
        <span className="block truncate text-[0.74rem] text-ink-3">
          {p.ref} · {riskLine(p)}
        </span>
        <span className="block text-[0.72rem] text-ink-3">Renews {fmtDate(p.renewal)}</span>
      </span>
      <StatusBadge status={p.status} />
    </Card>
  );
}

const STEPS = ["Received", "Being assessed", "Agreed — payment being arranged", "Closed"] as const;

function ClaimDetail({ claimRef, onBack }: { claimRef: string; onBack: () => void }) {
  const { s, cust } = useCustomer();
  const now = useNow(30_000);
  const c = s.claims.find((x) => x.ref === claimRef && x.customerId === cust.id);
  const [upload, setUpload] = useState(false);
  const [msg, setMsg] = useState("");
  const [withdraw, setWithdraw] = useState(false);
  if (!c)
    return (
      <Card className="p-6 text-center">
        <p className="font-semibold text-ink">We couldn&apos;t find that claim on your account.</p>
        <Button variant="secondary" className="mt-3" onClick={onBack}>
          Back to your claims
        </Button>
      </Card>
    );
  const v = customerView(s, c, now);
  const stepIndex = v.status === "Waiting for information from you" ? 1 : Math.max(0, STEPS.indexOf(v.status as (typeof STEPS)[number]));
  const docs = claimDocs(s, c.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const reqs = s.evidence.filter((e) => e.claimId === c.id && e.status === "Open");
  const outstanding = c.checklist.filter((i) => i.required && i.status === "Outstanding");

  return (
    <div className="grid gap-5">
      <button onClick={onBack} className="inline-flex items-center gap-1 self-start text-[0.82rem] font-medium text-ink-3 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Your claims
      </button>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-[1.35rem] font-semibold tracking-tight text-ink">{v.type}</h1>
          <p className="text-[0.84rem] text-ink-3">
            {c.ref} · happened {fmtDate(c.incidentDate)} · reported {fmtDate(c.reportedAt)}
          </p>
        </div>
        <StatusBadge status={v.status} />
      </div>

      {v.status !== "Withdrawn" && (
        <Card className="p-4">
          <ol className="grid grid-cols-4 gap-1">
            {STEPS.map((st, i) => (
              <li key={st} className="flex flex-col items-center text-center">
                <span className={cx("grid h-7 w-7 place-items-center rounded-full text-[0.72rem] font-bold", i < stepIndex || (i === stepIndex && st === "Closed") ? "bg-accent text-white" : i === stepIndex ? "bg-brand text-white ring-4 ring-brand/15" : "bg-paper text-ink-3")}>{i < stepIndex || (i === stepIndex && st === "Closed") ? <Check className="h-3.5 w-3.5" /> : i + 1}</span>
                <span className={cx("mt-1.5 text-[0.68rem] leading-tight font-medium", i === stepIndex ? "text-ink" : "text-ink-3")}>{st === "Agreed — payment being arranged" ? "Agreed" : st}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 rounded-xl bg-paper p-3 text-[0.86rem] text-ink-2">{v.decision ?? v.next}</p>
        </Card>
      )}

      {reqs.length > 0 && (
        <Callout tone="amber" icon={<AlertCircle className="h-4 w-4" />} title="We need something from you">
          <ul className="mt-1 grid gap-1.5">
            {reqs.map((e) => (
              <li key={e.id}>
                <span className="font-semibold">{e.label}</span> — please upload by {fmtDate(e.dueAt)}
                {e.message ? <span className="block text-[0.8rem] opacity-90">{e.message}</span> : null}
              </li>
            ))}
          </ul>
          <Button size="sm" className="mt-3" icon={<UploadCloud className="h-4 w-4" />} onClick={() => setUpload(true)}>
            Upload now
          </Button>
        </Callout>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="grid content-start gap-5">
          <Card>
            <div className="flex items-center justify-between border-b border-line-2 px-4 py-3">
              <p className="text-[0.92rem] font-semibold text-ink">Documents and photos</p>
              {isOpen(c) && (
                <Button size="sm" variant="secondary" icon={<UploadCloud className="h-4 w-4" />} onClick={() => setUpload(true)}>
                  Add documents
                </Button>
              )}
            </div>
            {outstanding.length > 0 && isOpen(c) && (
              <p className="border-b border-line-2 bg-paper px-4 py-2 text-[0.78rem] text-ink-3">Still needed: {outstanding.map((o) => o.label.toLowerCase()).join(", ")}</p>
            )}
            {docs.length === 0 ? (
              <p className="px-4 py-6 text-center text-[0.84rem] text-ink-3">Nothing uploaded yet.</p>
            ) : (
              <ul className="divide-y divide-line-2">
                {docs.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
                    <FileText className="h-4 w-4 shrink-0 text-ink-3" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.84rem] text-ink">{d.title}</span>
                      <span className="block text-[0.72rem] text-ink-3">{fmtDateTime(d.createdAt)}</span>
                    </span>
                    <Badge tone="mint">Received</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {v.payments.length > 0 && (
            <Card className="p-4">
              <p className="flex items-center gap-2 text-[0.92rem] font-semibold text-ink">
                <Wallet className="h-4 w-4 text-accent" /> Payments
              </p>
              <ul className="mt-2 grid gap-1.5 text-[0.84rem]">
                {v.payments.map((p, i) => (
                  <li key={i} className="flex justify-between rounded-lg bg-paper px-3 py-2">
                    <span>
                      To {p.payee} · {fmtDate(p.sent)}
                    </span>
                    <span className="font-semibold text-ink">{p.amount}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="p-4">
            <p className="mb-3 text-[0.92rem] font-semibold text-ink">What&apos;s happened so far</p>
            <Timeline claimId={c.id} customerView />
          </Card>
        </div>

        <div className="grid content-start gap-5">
          <Assistant
            agent="status"
            opts={{ customerId: cust.id, claimId: c.id }}
            title="Claim Status Assistant"
            subtitle={`Ask about ${c.ref}`}
            starters={["What's happening with my claim?", "What do you still need from me?", "When will I hear next?"]}
            compactIntro
            className="min-h-[22rem]"
          />
          {isOpen(c) && (
            <Card className="p-4">
              <p className="flex items-center gap-2 text-[0.92rem] font-semibold text-ink">
                <MessageSquare className="h-4 w-4 text-brand" /> Message your handler
              </p>
              <Textarea rows={3} className="mt-2" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Ask a question or add something we should know" aria-label="Message" />
              <div className="mt-2 flex items-center justify-between">
                <button className="text-[0.78rem] font-medium text-ink-3 underline hover:text-rose" onClick={() => setWithdraw(true)}>
                  Withdraw this claim
                </button>
                <Button
                  size="sm"
                  icon={<Send className="h-3.5 w-3.5" />}
                  disabled={!msg.trim()}
                  onClick={() => {
                    if (done(attempt(() => useStore.getState().customerMessage(c.id, msg)), "Message sent — we'll reply soon")) setMsg("");
                  }}
                >
                  Send
                </Button>
              </div>
            </Card>
          )}
          <p className="flex items-center gap-2 text-[0.78rem] text-ink-3">
            <Phone className="h-3.5 w-3.5" /> Claims line {s.settings.contactPhone}
          </p>
        </div>
      </div>

      <UploadModal claim={c} open={upload} onClose={() => setUpload(false)} customer />
      <WithdrawModal claim={c} open={withdraw} onClose={() => setWithdraw(false)} />
    </div>
  );
}

function WithdrawModal({ claim, open, onClose }: { claim: Claim; open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Withdraw ${claim.ref}?`}
      description="We'll stop working on the claim. If you change your mind, call us and we can reopen it."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep my claim
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (done(attempt(() => useStore.getState().withdrawClaim(claim.id, reason)), "Claim withdrawn")) {
                setReason("");
                onClose();
              }
            }}
          >
            Withdraw
          </Button>
        </>
      }
    >
      <Field label="Why are you withdrawing it?" required>
        {(id) => <Textarea id={id} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. I've decided to pay for the repair myself" />}
      </Field>
    </Modal>
  );
}

function MakeClaim({ onDone }: { onDone: (ref: string) => void }) {
  const { s, cust, policies } = useCustomer();
  const claimable = useMemo(() => policies.filter((p) => p.status !== "Cancelled"), [policies]);
  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-[1.35rem] font-semibold tracking-tight text-ink">Make a claim</h1>
        <p className="text-[0.86rem] text-ink-3">Tell us what happened. If anyone is hurt or in danger, call 999 first. For a gas leak call 0800 111 999.</p>
      </div>
      {claimable.length ? (
        <ClaimIntake customerId={cust.id} channel="Portal" onSubmitted={(r) => onDone(r.ref)} />
      ) : (
        <Callout tone="amber" title="No active policy">
          We can&apos;t find an active policy on your account. Call us on {s.settings.contactPhone}.
        </Callout>
      )}
    </div>
  );
}

function MessagesView() {
  const { s, cust } = useCustomer();
  const list = s.comms.filter((m) => m.customerId === cust.id && m.channel !== "Phone note").sort((a, b) => b.at.localeCompare(a.at));
  const [open, setOpen] = useState<string | null>(list[0]?.id ?? null);
  return (
    <div className="grid gap-4">
      <h1 className="text-[1.35rem] font-semibold tracking-tight text-ink">Messages</h1>
      {list.length === 0 ? (
        <Card className="p-6 text-center text-[0.86rem] text-ink-3">No messages yet.</Card>
      ) : (
        <Card>
          <ul className="divide-y divide-line-2">
            {list.map((m) => {
              const c = s.claims.find((x) => x.id === m.claimId);
              const expanded = open === m.id;
              return (
                <li key={m.id}>
                  <button onClick={() => setOpen(expanded ? null : m.id)} className="flex w-full items-start gap-3 px-4 py-3 text-left">
                    <span className={cx("mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg", m.direction === "In" ? "bg-paper text-ink-3" : "bg-brand-tint text-brand")}>
                      {m.direction === "In" ? <Send className="h-3.5 w-3.5" /> : <Inbox className="h-3.5 w-3.5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[0.88rem] font-semibold text-ink">{m.direction === "In" ? "You" : s.settings.shortName}</span>
                        <span className="ml-auto shrink-0 text-[0.72rem] text-ink-3">{fmtDateTime(m.at)}</span>
                      </span>
                      <span className="block text-[0.82rem] text-ink-2">{m.subject}</span>
                      {c && <span className="block text-[0.72rem] text-ink-3">{c.ref}</span>}
                      {expanded && <span className="mt-2 block rounded-xl bg-paper p-3 text-[0.86rem] whitespace-pre-line text-ink">{m.body}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
