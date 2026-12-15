"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ArrowUp, BookOpen, Bot, Check, ChevronDown, ClipboardCopy, FileSearch, Hand, ListChecks, ShieldAlert, ShieldCheck, Sparkles, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { create } from "zustand";
import { AGENTS } from "@/lib/ai/agents";
import { runAgent, type AgentOpts } from "@/lib/ai/client";
import type { AgentResponse } from "@/lib/ai/shared";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import type { AgentKey, AgentOutput } from "@/lib/types";
import { Badge, Button, cx, done, StatusBadge, Textarea, toast } from "./ui";

/* Is the model configured on the server? (Fetched once.) */
const useAiStatus = create<{ live: boolean | null; load: () => void }>((set, get) => ({
  live: null,
  load: () => {
    if (get().live !== null) return;
    set({ live: false });
    fetch("/api/ai")
      .then((r) => r.json())
      .then((d: { live: boolean }) => set({ live: d.live }))
      .catch(() => set({ live: false }));
  },
}));

export function AiStatusBadge() {
  const { live, load } = useAiStatus();
  useEffect(load, [load]);
  if (live === null) return null;
  return (
    <span className={cx("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[0.72rem] font-semibold whitespace-nowrap ring-1 ring-inset", live ? "bg-mint-soft text-mint ring-mint/20" : "bg-slate-soft text-slate ring-slate/15")} title={live ? "AI assistants are online" : "AI assistants are answering from the rules engine"}>
      <span className={cx("h-1.5 w-1.5 rounded-full", live ? "dot-live bg-mint" : "bg-slate")} />
      {live ? "AI online" : "AI rules engine"}
    </span>
  );
}

export function AiMeta({ response, runId, quiet }: { response: AgentResponse; runId: string; quiet?: boolean }) {
  const [trace, setTrace] = useState(false);
  const run = useStore((s) => s.aiRuns.find((r) => r.id === runId));
  const setFeedback = useStore((s) => s.setRunFeedback);
  const m = response.meta;
  const o = response.output;
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line-2 pt-2.5">
        {!quiet && <Badge tone={o.confidence === "high" ? "mint" : o.confidence === "medium" ? "amber" : "rose"}>{o.confidence === "high" ? "High" : o.confidence === "medium" ? "Medium" : "Low"} confidence</Badge>}
        {m.mode === "live" ? <Badge tone="brand">AI · {(m.latencyMs / 1000).toFixed(1)} s</Badge> : <Badge tone="slate">Rules engine</Badge>}
        {m.validation === "repaired" && <Badge tone="amber">Guard applied</Badge>}
        {run?.approval === "pending" && <Badge tone="violet">Awaiting approval</Badge>}
        {run?.approval === "approved" && <Badge tone="mint">Approved</Badge>}
        {run?.approval === "dismissed" && <Badge tone="neutral">Dismissed</Badge>}
        <div className="ml-auto flex items-center gap-1">
          <button onClick={() => setFeedback(runId, "up")} aria-label="Helpful" className={cx("rounded-md p-1.5 transition hover:bg-paper-2", run?.feedback === "up" ? "text-mint" : "text-ink-3")}>
            <ThumbsUp className="h-3.5 w-3.5" />
          </button>
          <button onClick={() => setFeedback(runId, "down")} aria-label="Not helpful" className={cx("rounded-md p-1.5 transition hover:bg-paper-2", run?.feedback === "down" ? "text-rose" : "text-ink-3")}>
            <ThumbsDown className="h-3.5 w-3.5" />
          </button>
          {!quiet && (
            <button onClick={() => setTrace(!trace)} className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[0.72rem] font-semibold text-ink-3 hover:bg-paper-2" aria-expanded={trace}>
              Trace <ChevronDown className={cx("h-3 w-3 transition", trace && "rotate-180")} />
            </button>
          )}
        </div>
      </div>
      {trace && (
        <dl className="animate-fade mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-lg bg-paper-2 p-2.5 font-mono text-[0.7rem] text-ink-2">
          <dt className="text-ink-3">trace_id</dt>
          <dd className="truncate">{m.traceId}</dd>
          <dt className="text-ink-3">model</dt>
          <dd>{m.model}</dd>
          <dt className="text-ink-3">tools</dt>
          <dd className="truncate">{run?.tools.join(", ") || "—"}</dd>
          <dt className="text-ink-3">latency</dt>
          <dd>{m.latencyMs} ms</dd>
          <dt className="text-ink-3">tokens in / out</dt>
          <dd>
            {m.tokensIn} / {m.tokensOut}
          </dd>
          <dt className="text-ink-3">est. cost</dt>
          <dd>${m.costUsd.toFixed(4)}</dd>
          <dt className="text-ink-3">validation</dt>
          <dd>{m.validation}</dd>
          {m.reason && (
            <>
              <dt className="text-ink-3">note</dt>
              <dd>{m.reason}</dd>
            </>
          )}
        </dl>
      )}
    </>
  );
}

interface Turn {
  role: "user" | "assistant";
  text: string;
  response?: AgentResponse;
  runId?: string;
}

const BUSY: Record<AgentKey, string> = {
  intake: "Reading what happened…",
  extract: "Reading the document…",
  summary: "Reading the case file…",
  anomaly: "Checking the review flags…",
  status: "Looking up your claims…",
};

export type AssistantOpts = Omit<AgentOpts, "viewer" | "history"> & { publicView?: boolean };

export function Assistant({ agent, opts = {}, title, subtitle, starters, className, placeholder, compactIntro, resetKey, onApplied, onAnswer, footnote, autoAsk }: { agent: AgentKey; opts?: AssistantOpts; title?: string; subtitle?: string; starters?: string[]; className?: string; placeholder?: string; compactIntro?: boolean; resetKey?: string; onApplied?: (result: unknown) => void; onAnswer?: (o: AgentOutput, runId: string, question: string) => void; footnote?: string; autoAsk?: string | null }) {
  const def = AGENTS[agent];
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const viewer = useMe();

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [turns, busy]);
  useEffect(() => setTurns([]), [resetKey]);
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (autoAsk && asked.current !== autoAsk) {
      asked.current = autoAsk;
      void ask(autoAsk);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAsk]);

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setQ("");
    const history = turns.slice(-6).map((t) => ({ role: t.role, content: t.text.slice(0, 2000) }));
    setTurns((t) => [...t, { role: "user", text }]);
    setBusy(true);
    try {
      const { runId, response } = await runAgent(agent, text, { ...opts, viewer, history });
      setTurns((t) => [...t, { role: "assistant", text: response.output.answer, response, runId }]);
      onAnswer?.(response.output, runId, text);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cx("flex min-h-0 flex-col", className)}>
      <div className="flex items-start justify-between gap-3 border-b border-line-2 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-white shadow-lift">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-ink">{title ?? def.name}</p>
            <p className="truncate text-[0.74rem] text-ink-3">{subtitle ?? def.short}</p>
          </div>
        </div>
        {!opts.publicView && <AiStatusBadge />}
      </div>

      <div ref={scroller} className="scroll-thin min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
        {turns.length === 0 && !busy && (
          <div className="animate-fade">
            {!compactIntro && (
              <div className="rounded-xl bg-paper-2 p-3.5 text-[0.8rem] text-ink-2">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <ShieldCheck className="h-4 w-4 text-mint" /> What this assistant uses
                </p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                  {def.data.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
                <p className="mt-1.5 text-ink-3">
                  Never: {def.never[0].charAt(0).toLowerCase() + def.never[0].slice(1)}. Hands off to: {def.handoff}.
                </p>
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {(starters ?? def.starters).map((s) => (
                <button key={s} onClick={() => ask(s)} className="rounded-full border border-line bg-raised px-3 py-1.5 text-left text-[0.8rem] font-medium text-ink-2 transition hover:border-brand hover:text-brand">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t, i) =>
          t.role === "user" ? (
            <div key={i} className="animate-rise flex justify-end">
              <p className="max-w-[85%] rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-sm text-white">{t.text}</p>
            </div>
          ) : (
            <AnswerCard key={i} response={t.response!} runId={t.runId!} agent={agent} opts={opts} onApplied={onApplied} />
          ),
        )}

        {busy && <Thinking text={BUSY[agent]} />}
      </div>

      <form
        className="border-t border-line-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(q);
        }}
      >
        <div className="relative">
          <Textarea
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void ask(q);
              }
            }}
            placeholder={placeholder ?? `Ask the ${def.name}…`}
            className="min-h-0 resize-none pr-12"
            rows={2}
            maxLength={1000}
            aria-label={`Ask the ${def.name}`}
          />
          <Button type="submit" size="icon" className="absolute right-2 bottom-2 h-8 w-8" disabled={!q.trim() || busy} aria-label="Send">
            <ArrowUp className="h-4 w-4" />
          </Button>
        </div>
        <p className="mt-1.5 text-[0.68rem] text-ink-3">{footnote ?? (def.approval ? "The assistant prepares; nothing changes until a person checks and confirms it." : "Answers come only from the claim record. People make every decision.")}</p>
      </form>
    </div>
  );
}

export function Thinking({ text }: { text: string }) {
  return (
    <div className="animate-fade flex items-center gap-2.5 rounded-xl border border-line-2 bg-raised p-3.5">
      <Bot className="h-4 w-4 text-brand" />
      <div className="flex-1 space-y-2">
        <p className="text-[0.78rem] font-semibold text-ink-3">{text}</p>
        <div className="skeleton h-2.5 w-4/5" />
        <div className="skeleton h-2.5 w-3/5" />
      </div>
    </div>
  );
}

export function AnswerCard({ response, runId, agent, opts, onApplied }: { response: AgentResponse; runId: string; agent: AgentKey; opts?: AssistantOpts; onApplied?: (result: unknown) => void }) {
  const o = response.output;
  return (
    <div className="animate-rise rounded-xl border border-line bg-raised p-3.5 shadow-card">
      <AnswerText text={o.answer} />
      <AgentExtras agent={agent} output={o} runId={runId} opts={opts} onApplied={onApplied} />
      {o.handoff.needed && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber/25 bg-amber-soft px-3 py-2 text-[0.8rem]">
          <Hand className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
          <p className="text-ink-2">
            <span className="font-semibold text-ink">Passed to {o.handoff.to?.toLowerCase()}.</span> {o.handoff.reason}
          </p>
        </div>
      )}
      {o.citations.length > 0 && !opts?.publicView && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {o.citations.map((c) => (
            <span key={c.id} className="inline-flex items-center gap-1 rounded-md bg-brand-tint px-2 py-1 text-[0.72rem] font-semibold text-brand ring-1 ring-brand/15" title={c.id}>
              <BookOpen className="h-3 w-3" /> {c.title}
            </span>
          ))}
        </div>
      )}
      <AiMeta response={response} runId={runId} quiet={opts?.publicView} />
    </div>
  );
}

export function AnswerText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cx("prose-answer text-sm leading-relaxed text-ink", className)}>
      {text.split(/\n{2,}/).map((para, i) => (
        <Para key={i} text={para} />
      ))}
    </div>
  );
}

/** Action cards for each agent's structured output. Every change is a person's decision. */
function AgentExtras({ agent, output, runId, opts, onApplied }: { agent: AgentKey; output: AgentOutput; runId: string; opts?: AssistantOpts; onApplied?: (result: unknown) => void }) {
  if (agent === "intake" && output.checklist?.length) return <IntakeChecklist output={output} />;
  if (agent === "extract" && output.fields?.length) return <FieldsCard output={output} runId={runId} opts={opts} onApplied={onApplied} />;
  if (agent === "summary" && (output.keyFacts?.length || output.nextStep)) return <SummaryCard output={output} />;
  if (agent === "anomaly" && output.flags?.length) return <FlagsCard output={output} />;
  if (agent === "status" && output.claims?.length) return <ClaimChips output={output} />;
  return null;
}

function IntakeChecklist({ output }: { output: AgentOutput }) {
  return (
    <div className="mt-3 rounded-lg border border-line bg-card p-2.5">
      <p className="flex items-center gap-1.5 text-[0.7rem] font-bold tracking-wide text-ink-3 uppercase">
        <ListChecks className="h-3.5 w-3.5" /> Evidence you&apos;ll be asked for
      </p>
      <ul className="mt-1.5 space-y-1">
        {output.checklist!.map((i) => (
          <li key={i.key} className="flex items-center gap-2 text-[0.8rem] text-ink-2">
            <span className={cx("h-1.5 w-1.5 rounded-full", i.required ? "bg-brand" : "bg-line")} />
            {i.label}
            {!i.required && <span className="text-ink-3">(if you have it)</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function FieldsCard({ output, runId, opts, onApplied }: { output: AgentOutput; runId: string; opts?: AssistantOpts; onApplied?: (result: unknown) => void }) {
  const me = useMe();
  const doc = useStore((s) => s.documents.find((d) => d.id === opts?.docId));
  const run = useStore((s) => s.aiRuns.find((r) => r.id === runId));
  const save = useStore((s) => s.saveExtraction);
  const low = output.fields!.filter((f) => f.status === "Needs review").length;
  return (
    <div className="mt-3 rounded-lg border border-line bg-card">
      <div className="flex items-center justify-between border-b border-line-2 px-3 py-2">
        <p className="flex items-center gap-1.5 text-[0.72rem] font-bold tracking-wide text-ink-3 uppercase">
          <FileSearch className="h-3.5 w-3.5" /> {output.fields!.length} fields
        </p>
        {low > 0 && <Badge tone="amber">{low} to check</Badge>}
      </div>
      <ul className="divide-y divide-line-2">
        {output.fields!.map((f) => (
          <li key={f.key} className="flex items-center gap-3 px-3 py-1.5 text-[0.78rem]">
            <span className="w-28 shrink-0 text-ink-3">{f.label}</span>
            <span className="min-w-0 flex-1 truncate font-mono text-ink">{f.value}</span>
            <span className={cx("tabular w-9 text-right text-[0.7rem] font-semibold", f.status === "Needs review" ? "text-amber" : "text-mint")}>{Math.round(f.confidence * 100)}%</span>
          </li>
        ))}
      </ul>
      {doc && !doc.extraction?.reviewedAt && run?.approval === "pending" && (
        <div className="flex flex-wrap gap-2 border-t border-line-2 p-2.5">
          {can(me, "documents.review") ? (
            <>
              <Button
                size="sm"
                icon={<Check className="h-3.5 w-3.5" />}
                onClick={() => {
                  if (done(attempt(() => save(doc.id, output.fields!, runId, run.mode === "live" ? "ai" : "rules")), "Fields saved — check each one against the page")) onApplied?.(doc.id);
                }}
              >
                Use for review
              </Button>
              <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => done(attempt(() => useStore.getState().resolveRun(runId, "dismissed")), "Extraction dismissed")}>
                Dismiss
              </Button>
            </>
          ) : (
            <p className="text-[0.75rem] text-ink-3">A claims handler checks extracted fields.</p>
          )}
        </div>
      )}
    </div>
  );
}

function SummaryCard({ output }: { output: AgentOutput }) {
  return (
    <div className="mt-3 space-y-2.5">
      {!!output.keyFacts?.length && (
        <div className="rounded-lg border border-line bg-card p-2.5">
          <p className="text-[0.7rem] font-bold tracking-wide text-ink-3 uppercase">Key facts</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[0.8rem] text-ink-2">
            {output.keyFacts.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      {!!output.openItems?.length && (
        <div className="rounded-lg border border-amber/25 bg-amber-soft/60 p-2.5">
          <p className="text-[0.7rem] font-bold tracking-wide text-amber uppercase">Still open</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[0.8rem] text-ink-2">
            {output.openItems.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      {output.nextStep && (
        <p className="flex items-center gap-2 rounded-lg bg-brand-tint px-3 py-2 text-[0.8rem] font-semibold text-brand ring-1 ring-brand/15">
          <ArrowRight className="h-3.5 w-3.5" /> Next step: {output.nextStep.label}
        </p>
      )}
    </div>
  );
}

function FlagsCard({ output }: { output: AgentOutput }) {
  const r = output.referral;
  return (
    <div className="mt-3 space-y-2">
      {output.flags!.map((f) => (
        <div key={f.ref} className="rounded-lg border border-line bg-card p-2.5">
          <p className="flex items-center gap-1.5 text-[0.8rem] font-semibold text-ink">
            <ShieldAlert className="h-3.5 w-3.5 text-amber" /> {f.label} <span className="font-mono text-[0.7rem] text-ink-3">{f.ref}</span>
          </p>
          <p className="mt-1 text-[0.78rem] text-ink-2">{f.explanation}</p>
          <ul className="mt-1.5 space-y-0.5">
            {f.checks.map((c) => (
              <li key={c} className="flex gap-1.5 text-[0.76rem] text-ink-2">
                <Check className="mt-0.5 h-3 w-3 shrink-0 text-mint" /> {c}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {r && (
        <p className={cx("rounded-lg px-3 py-2 text-[0.78rem] font-semibold ring-1", r.suggested ? "bg-violet-soft text-violet ring-violet/20" : "bg-mint-soft text-mint ring-mint/20")}>
          Flag score {r.score} · {r.band} — {r.suggested ? "the rules suggest a referral; a person decides" : "no referral suggested"}
        </p>
      )}
    </div>
  );
}

function ClaimChips({ output }: { output: AgentOutput }) {
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {output.claims!.map((c) => (
        <Link key={c.ref} href={`/portal?claim=${c.ref}`} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 text-[0.75rem] font-semibold text-ink-2 hover:border-brand hover:text-brand">
          <span className="font-mono">{c.ref}</span> <StatusBadge status={c.status} />
        </Link>
      ))}
    </div>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return <span className="rounded-full bg-card px-2.5 py-0.5 text-[0.72rem] font-semibold text-ink-2 ring-1 ring-line">{children}</span>;
}

function DraftBox({ text }: { text: string }) {
  return (
    <div className="mt-3 rounded-lg border border-line bg-card p-2.5">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[0.68rem] font-bold tracking-wide text-ink-3 uppercase">Draft message</span>
        <button
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold text-ink-3 hover:bg-paper-2 hover:text-ink"
          onClick={() => {
            void navigator.clipboard?.writeText(text);
            toast.success("Draft copied");
          }}
        >
          <ClipboardCopy className="h-3 w-3" /> Copy
        </button>
      </div>
      <p className="text-[0.8rem] whitespace-pre-line text-ink-2">{text}</p>
    </div>
  );
}

function Para({ text }: { text: string }) {
  const lines = text.split("\n");
  const bullets = lines.filter((l) => /^\s*[-•*]\s+/.test(l));
  if (bullets.length && bullets.length === lines.filter((l) => l.trim()).length)
    return (
      <ul className="list-disc space-y-0.5 pl-5">
        {bullets.map((b, i) => (
          <li key={i}>{b.replace(/^\s*[-•*]\s+/, "")}</li>
        ))}
      </ul>
    );
  if (bullets.length) {
    const head = lines.filter((l) => !/^\s*[-•*]\s+/.test(l)).join(" ");
    return (
      <>
        {head && <p>{head}</p>}
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          {bullets.map((b, i) => (
            <li key={i}>{b.replace(/^\s*[-•*]\s+/, "")}</li>
          ))}
        </ul>
      </>
    );
  }
  return <p className="whitespace-pre-line">{text}</p>;
}

export function AssistantPanel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("flex flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-card", className)}>{children}</div>;
}
