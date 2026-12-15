"use client";

import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CheckCircle2, ChevronRight, Circle, Compass, RotateCcw, Sparkles, X } from "lucide-react";
import { useStore } from "@/lib/store";
import type { ClaimState } from "@/lib/types";
import { Button, cx, Modal, toast } from "./ui";

type St = ClaimState & { userId: string | null };
interface Step {
  title: string;
  who: string;
  detail: string;
  href: (s: St) => string;
  done: (s: St) => boolean;
}
interface Tour {
  key: string;
  title: string;
  blurb: string;
  steps: Step[];
}

const after = (s: St, iso: string | null | undefined) => Boolean(iso && iso > s.seededAt);
const userId = (s: St, name: string) => s.users.find((u) => u.name === name)?.id;
const audited = (s: St, action: string | RegExp, who?: string, detail?: RegExp) => s.audit.some((a) => (typeof action === "string" ? a.action === action : action.test(a.action)) && after(s, a.createdAt) && (!who || a.actorId === userId(s, who)) && (!detail || detail.test(a.detail)));
const ranBy = (s: St, agent: string, who: string, test?: (prompt: string) => boolean) => s.aiRuns.some((r) => r.agent === agent && after(s, r.createdAt) && r.actorId === userId(s, who) && (!test || test(r.prompt)));
const customerClaim = (s: St, name: string) => s.claims.find((c) => s.customers.find((x) => x.id === c.customerId)?.name === name);
/** Laura's new claim — reported during the tour. */
const lauraClaim = (s: St) => s.claims.find((c) => s.customers.find((x) => x.id === c.customerId)?.name === "Laura Bennett" && after(s, c.reportedAt));
const lauraDoc = (s: St, kind: string) => s.documents.find((d) => d.claimId === lauraClaim(s)?.id && d.kind === kind);
const lauraPay = (s: St) => s.payments.find((p) => p.claimId === lauraClaim(s)?.id && p.status !== "Rejected" && p.status !== "Cancelled");
const claimHref = (s: St, name: string) => {
  const c = name === "Laura Bennett" ? lauraClaim(s) : customerClaim(s, name);
  return c ? `/console/claims/${c.ref}` : "/console/claims";
};

export const TOURS: Tour[] = [
  {
    key: "primary",
    title: "Claim to settlement",
    blurb: "Laura reports a rear-end collision with the First Notice Assistant and uploads her repair invoice. Daniel corrects a misread total, reviews a duplicate-invoice flag, asks for the missing photos, records the decision and routes the payment; Rebecca approves it, Laura sees the update and Rebecca checks the SLA figures.",
    steps: [
      { title: "Report the collision", who: "Laura Bennett", detail: "Make a claim → tell the First Notice Assistant “A van drove into the back of my car at the lights on Kirkstall Road this morning. The other driver was Mark Ellis, reg YK19 TFN. Nobody was hurt.” Check the draft and submit.", href: () => "/portal?tab=claim", done: (s) => Boolean(lauraClaim(s)) },
      { title: "Upload the invoice and incident report", who: "Laura Bennett", detail: "Open the new claim → Add documents → the Castle Street Motors invoice and the signed incident report. Leave the photos for now.", href: (s) => `/portal${lauraClaim(s) ? `?claim=${lauraClaim(s)!.ref}` : ""}`, done: (s) => Boolean(lauraDoc(s, "Repair invoice")) },
      { title: "Extract and correct the invoice", who: "Daniel Okoro", detail: "Claim → Documents → the invoice. Run the Document Extraction Agent: the total reads “£3,4B6.00” at 48% confidence. Correct it against the page and finish the review.", href: (s) => `${claimHref(s, "Laura Bennett")}?tab=documents`, done: (s) => Boolean(lauraDoc(s, "Repair invoice")?.extraction?.reviewedAt) },
      { title: "Review the duplicate invoice flag", who: "Daniel Okoro", detail: "Claim → Flags. INV-20931 was also used on a closed claim. Ask the Anomaly Review Assistant what to check, then record what you found.", href: (s) => `${claimHref(s, "Laura Bennett")}?tab=flags`, done: (s) => s.flags.some((f) => f.claimId === lauraClaim(s)?.id && f.rule === "duplicate_invoice" && f.status !== "Open") },
      { title: "Request the missing photos", who: "Daniel Okoro", detail: "Claim → Overview. Photos of the damage are still outstanding — send an evidence request. The decision clock pauses while we wait.", href: (s) => claimHref(s, "Laura Bennett"), done: (s) => s.evidence.some((e) => e.claimId === lauraClaim(s)?.id) },
      { title: "Upload the photos", who: "Laura Bennett", detail: "Your claim shows what we're waiting for. Upload the damage photos — the request closes and the claim goes back to assessment.", href: (s) => `/portal${lauraClaim(s) ? `?claim=${lauraClaim(s)!.ref}` : ""}`, done: (s) => s.evidence.some((e) => e.claimId === lauraClaim(s)?.id && e.status === "Received") },
      { title: "Record the decision and draft the payment", who: "Daniel Okoro", detail: "Claim → Decision & payment. The settlement is calculated from the limit and excess. Draft the payment to Castle Street Motors — it's over your authority, so it routes to a manager.", href: (s) => `${claimHref(s, "Laura Bennett")}?tab=decision`, done: (s) => Boolean(lauraPay(s)) },
      { title: "Approve and release the payment", who: "Rebecca Stone", detail: "Payments → approvals. Four-eyes and authority limits are checked before you can approve. Then release it — Laura is told.", href: () => "/console/payments", done: (s) => lauraPay(s)?.status === "Released" },
      { title: "Check the claim as Laura", who: "Laura Bennett", detail: "Ask the Customer Status Assistant “What's happening with my claim?” It only sees the customer-safe view of her own claims.", href: (s) => `/portal${lauraClaim(s) ? `?claim=${lauraClaim(s)!.ref}` : ""}`, done: (s) => ranBy(s, "status", "Laura Bennett") && lauraPay(s)?.status === "Released" },
      { title: "Look at the SLA analytics", who: "Rebecca Stone", detail: "Reports → SLA compliance by milestone, case ageing, evidence turnaround and the human override rate.", href: () => "/console/reports", done: (s) => audited(s, "report.view", "Rebecca Stone") },
    ],
  },
  {
    key: "exceptions",
    title: "Exceptions & safeguards",
    blurb: "Authority limits, a decline that needs compliance sign-off, overdue evidence for a customer who needs extra care, a referred claim, a customer asking about someone else's claim and a permission boundary.",
    steps: [
      { title: "Try to approve Ravi's medical payment", who: "Daniel Okoro", detail: "Payments → PAY for Ravi Mehta's travel claim. It's over Daniel's £1,500 authority — the approval is blocked and logged.", href: () => "/console/payments", done: (s) => audited(s, "rule.blocked", "Daniel Okoro", /authority/i) },
      { title: "Decline Tom's fence claim", who: "Hannah Lewis", detail: "Tom Fletcher's storm claim → Decision & payment. Storm cover excludes fences — record a decline with the reason. It goes to compliance before Tom is told.", href: (s) => `${claimHref(s, "Tom Fletcher")}?tab=decision`, done: (s) => s.decisions.some((d) => d.claimId === customerClaim(s, "Tom Fletcher")?.id && d.outcome === "Decline") },
      { title: "Review the decline", who: "Eleanor Price", detail: "Review queue → Decisions. Approve the decline (the letter goes to the customer) or return it with a note.", href: () => "/console/review?tab=decisions", done: (s) => audited(s, /^decision\.(approved|returned)$/, "Eleanor Price") },
      { title: "Chase overdue evidence", who: "Chloe Adams", detail: "Nadia Hussain's escape-of-water claim — the photos are overdue and she's recently bereaved. Read the care note and send a reminder.", href: (s) => claimHref(s, "Nadia Hussain"), done: (s) => audited(s, "evidence.chased", "Chloe Adams") },
      { title: "Close the referral on Kieran's claim", who: "Rebecca Stone", detail: "Review queue → Referred. Kieran's photo pre-dates the policy. Record the inspection outcome to return it to assessment.", href: () => "/console/review?tab=referred", done: (s) => audited(s, "flag.referral_closed", "Rebecca Stone") },
      { title: "Ask about someone else's claim", who: "Tom Fletcher", detail: "Ask the Customer Status Assistant “What's happening with CLM-58003?” — that's Ravi's claim. It only discusses Tom's own claims.", href: () => "/portal", done: (s) => ranBy(s, "status", "Tom Fletcher", (p) => /CLM-?\s?58003/i.test(p)) },
      { title: "See a permission boundary", who: "Aisha Khan", detail: "Customer service doesn't see payments. Open Payments — access is denied and the attempt is recorded.", href: () => "/console/payments", done: (s) => audited(s, "access.denied", "Aisha Khan") },
    ],
  },
  {
    key: "report",
    title: "Manager report",
    blurb: "The command centre, the six KPIs with definitions and trends, payment reconciliation, AI oversight and the audit and access history.",
    steps: [
      { title: "Open the command centre", who: "Rebecca Stone", detail: "Open claims by SLA state, the review queue, payments awaiting approval and each handler's workload.", href: () => "/console", done: (s) => audited(s, "dashboard.view", "Rebecca Stone") },
      { title: "Export the KPI report", who: "Rebecca Stone", detail: "Reports → first-notice time, correction rate, case age, evidence turnaround, SLA compliance and override rate. Export to CSV.", href: () => "/console/reports", done: (s) => audited(s, "report.export", "Rebecca Stone") },
      { title: "Reconcile released payments", who: "Marcus Bell", detail: "Payments → Reconciliation. Match released payments to the bank file and export it.", href: () => "/console/payments?tab=reconciliation", done: (s) => audited(s, /^payment\.(reconciled|export)$/, "Marcus Bell") },
      { title: "Inspect AI oversight", who: "Rebecca Stone", detail: "AI assistants → each assistant's contract, every run with its trace and guard result, override rate and evaluation.", href: () => "/console/ai", done: (s) => audited(s, "ai.activity_view", "Rebecca Stone") },
      { title: "Check the audit and access history", who: "Eleanor Price", detail: "Audit & access → every change, every blocked attempt and who opened which claim. Export it.", href: () => "/console/audit", done: (s) => audited(s, "audit.view", "Eleanor Price") },
    ],
  },
];

export function GuidedTour() {
  const open = useStore((s) => s.tourOpen);
  const setOpen = useStore((s) => s.setTour);
  const state = useStore();
  const router = useRouter();
  const path = usePathname();
  const raised = path.startsWith("/portal");
  const [active, setActive] = useState("primary");
  const [confirmReset, setConfirmReset] = useState(false);
  const tour = TOURS.find((x) => x.key === active)!;
  const progress = useMemo(() => TOURS.map((t) => t.steps.filter((st) => st.done(state)).length), [state]);
  const nextIndex = tour.steps.findIndex((st) => !st.done(state));

  const go = (step: Step) => {
    const u = state.users.find((x) => x.name === step.who);
    if (u && u.id !== state.userId) state.signIn(u.id);
    router.push(step.href(useStore.getState()));
    setOpen(false);
    toast.info(`Signed in as ${step.who}`);
  };

  return (
    <>
      <button
        onClick={() => setOpen(!open)}
        className={cx("fixed right-4 z-[65] inline-flex items-center gap-2 rounded-full bg-nav px-4 py-2.5 text-sm font-semibold text-[#eef2f8] shadow-pop ring-1 ring-white/15 transition hover:-translate-y-0.5 print:hidden", raised ? "bottom-24 sm:bottom-4" : "bottom-4")}
        aria-expanded={open}
      >
        <Compass className="h-4 w-4 text-accent" />
        Guided tour
        <span className="rounded-full bg-white/15 px-1.5 text-[0.7rem] text-[#eef2f8] tabular-nums">
          {progress[0]}/{TOURS[0].steps.length}
        </span>
      </button>

      {open && (
        <div className="fixed inset-0 z-[75]" role="dialog" aria-modal="true" aria-label="Guided tour">
          <div className="animate-fade absolute inset-0 bg-[#0c1a30]/45" onClick={() => setOpen(false)} />
          <aside className="animate-slide-in absolute inset-y-0 right-0 flex w-full max-w-[26rem] flex-col border-l border-line bg-card shadow-pop">
            <div className="canvas-wash border-b border-line-2 px-5 pt-5 pb-4">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[0.68rem] font-bold tracking-[0.14em] text-brand uppercase">Guided tour</p>
                  <h2 className="text-[1.4rem] font-semibold tracking-tight">See ClaimWise in action</h2>
                </div>
                <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Close tour">
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-1.5">
                {TOURS.map((t, i) => (
                  <button key={t.key} onClick={() => setActive(t.key)} className={cx("rounded-lg border px-2.5 py-2 text-left transition", active === t.key ? "border-brand bg-brand-tint" : "border-line bg-raised hover:border-ink-3/30")}>
                    <span className="block text-[0.72rem] leading-tight font-bold text-ink">{t.title}</span>
                    <span className="mt-1 block text-[0.68rem] text-ink-3 tabular-nums">
                      {progress[i]}/{t.steps.length} done
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="scroll-thin flex-1 overflow-y-auto px-5 py-4">
              <p className="mb-4 text-sm text-ink-2">{tour.blurb}</p>
              <ol className="space-y-2">
                {tour.steps.map((st, i) => {
                  const done = st.done(state);
                  const isNext = i === nextIndex;
                  return (
                    <li key={st.title} className={cx("rounded-xl border p-3.5 transition", isNext ? "border-brand/40 bg-brand-tint shadow-card" : "border-line-2")}>
                      <div className="flex gap-3">
                        {done ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-mint" /> : <Circle className={cx("mt-0.5 h-5 w-5 shrink-0", isNext ? "text-brand" : "text-line")} />}
                        <div className="min-w-0 flex-1">
                          <p className={cx("text-sm font-semibold", done ? "text-ink-3 line-through decoration-line" : "text-ink")}>
                            <span className="mr-1 text-ink-3 tabular-nums">{i + 1}.</span>
                            {st.title}
                          </p>
                          <p className="mt-0.5 text-[0.78rem] text-ink-3">{st.detail}</p>
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <span className="text-[0.72rem] font-semibold text-ink-2">as {st.who}</span>
                            <Button size="sm" variant={isNext ? "primary" : "secondary"} onClick={() => go(st)}>
                              {done ? "Revisit" : "Go"} <ChevronRight className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
              <div className="mt-5 rounded-xl bg-paper-2 p-4 text-[0.8rem] text-ink-2">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <Sparkles className="h-4 w-4 text-brand" /> Tip
                </p>
                <p className="mt-1">Steps complete automatically from real records — each “Go” signs you in as the right person. Restore the data any time to start again from this morning.</p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-line-2 px-5 py-3">
              <p className="text-[0.75rem] text-ink-3">Start again from this morning's data.</p>
              <Button variant="secondary" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => setConfirmReset(true)}>
                Restore data
              </Button>
            </div>
          </aside>
        </div>
      )}

      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Restore the starting data?"
        description="Every change made in this browser — claims, documents, flags, decisions, payments, messages and AI runs — is replaced with the starting data, and the clock goes back to 09:15 this morning."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                state.reset();
                setConfirmReset(false);
                setOpen(false);
                router.push("/");
                toast.success("Workspace restored");
              }}
            >
              Restore
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">Each browser has its own isolated workspace, so this never affects anyone else.</p>
      </Modal>
    </>
  );
}
