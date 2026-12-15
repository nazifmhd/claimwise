"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Ban, Bot, CheckCircle2, CircleDollarSign, Gauge, ShieldCheck, ThumbsDown, ThumbsUp, Timer, UserCheck } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import EVAL from "@/lib/ai/eval-results.json";
import { AGENTS } from "@/lib/ai/agents";
import type { AgentKey, AiRun } from "@/lib/types";
import { fmtDateTime, relTime } from "@/lib/util";
import { Badge, Card, CardHeader, cx, Drawer, EmptyState, PageHeader, Select, Stat, Table, Tabs, Td, Th } from "@/components/ui";
import { AiStatusBadge } from "@/components/assistant";
import { Guard, KIND_LABEL } from "@/components/console-shell";

type Tab = "agents" | "runs" | "evaluation";
const KEYS = Object.keys(AGENTS) as AgentKey[];

export default function AiPage() {
  return (
    <Guard perm="ai.runs.view" what="AI governance">
      <AiGovernance />
    </Guard>
  );
}

function AiGovernance() {
  const s = useStore();
  const [tab, setTab] = useState<Tab>("agents");
  const [agent, setAgent] = useState<string>("");
  const [open, setOpen] = useState<AiRun | null>(null);
  const me = useMe()!;
  const logged = useRef(false);
  useEffect(() => {
    if (logged.current) return;
    logged.current = true;
    useStore.getState().log("ai.activity_view", "ai_run", `${me.name} opened AI oversight`);
  }, [me.name]);

  const runs = s.aiRuns.filter((r) => !agent || r.agent === agent);
  const stats = useMemo(() => {
    const decided = s.aiRuns.filter((r) => r.outcome !== null);
    const approved = decided.filter((r) => r.outcome === "accepted").length;
    const lat = s.aiRuns.filter((r) => r.mode === "live").map((r) => r.latencyMs).sort((a, b) => a - b);
    return {
      total: s.aiRuns.length,
      acceptance: decided.length ? Math.round((approved / decided.length) * 100) : 0,
      override: decided.length ? Math.round(((decided.length - approved) / decided.length) * 100) : 0,
      pending: s.aiRuns.filter((r) => r.approval === "pending").length,
      cost: s.aiRuns.reduce((t, r) => t + r.costUsd, 0),
      p50: lat.length ? lat[Math.floor(lat.length / 2)] : 0,
      handoffs: s.aiRuns.filter((r) => r.output.handoff.needed).length,
      repaired: s.aiRuns.filter((r) => r.validation !== "passed").length,
      up: s.aiRuns.filter((r) => r.feedback === "up").length,
      down: s.aiRuns.filter((r) => r.feedback === "down").length,
    };
  }, [s.aiRuns]);

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        eyebrow="Oversight"
        title="AI assistants"
        description="Five assistants with fixed contracts: what each may read, what it may propose, and what always needs a person. None of them decides cover, settles, prices or concludes fraud. Every run is logged with its trace and guard result."
        actions={<AiStatusBadge />}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Runs" value={stats.total} icon={<Bot className="h-4 w-4" />} tone="brand" />
        <Stat label="Kept as proposed" value={`${stats.acceptance}%`} icon={<UserCheck className="h-4 w-4" />} tone="mint" hint={`human override ${stats.override}%`} />
        <Stat label="Awaiting decision" value={stats.pending} icon={<Timer className="h-4 w-4" />} tone="violet" />
        <Stat label="Handed to staff" value={stats.handoffs} icon={<ShieldCheck className="h-4 w-4" />} tone="amber" hint="safety rules & out of scope" />
        <Stat label="Repaired by guards" value={stats.repaired} icon={<Gauge className="h-4 w-4" />} tone="sky" />
        <Stat label="Model spend" value={`$${stats.cost.toFixed(2)}`} icon={<CircleDollarSign className="h-4 w-4" />} tone="slate" hint={stats.p50 ? `p50 ${(stats.p50 / 1000).toFixed(1)} s` : undefined} />
      </div>

      <Card className="mt-5">
        <div className="flex flex-col gap-3 border-b border-line-2 p-4 lg:flex-row lg:items-center lg:justify-between">
          <Tabs value={tab} onChange={setTab} items={[{ value: "agents", label: "Contracts", count: KEYS.length }, { value: "runs", label: "Run log", count: s.aiRuns.length }, { value: "evaluation", label: "Evaluation" }]} />
          {tab === "runs" && (
            <Select value={agent} onChange={(e) => setAgent(e.target.value)} className="w-auto">
              <option value="">All agents</option>
              {KEYS.map((k) => <option key={k} value={k}>{AGENTS[k].name}</option>)}
            </Select>
          )}
        </div>

        {tab === "agents" && (
          <div className="grid gap-4 p-4 lg:grid-cols-2">
            {KEYS.map((k) => {
              const a = AGENTS[k];
              const n = s.aiRuns.filter((r) => r.agent === k);
              return (
                <div key={k} className="rounded-xl border border-line bg-raised p-5">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <Bot className="h-4 w-4 text-brand" />
                    <p className="text-[1.02rem] font-semibold text-ink">{a.name}</p>
                    {a.approval ? <Badge tone="violet">A person checks before use</Badge> : <Badge tone="sky">Explains & suggests only</Badge>}
                    <span className="ml-auto text-[0.72rem] text-ink-3">{n.length} runs</span>
                  </div>
                  <p className="mb-3 text-[0.82rem] text-ink-2">{a.purpose}</p>
                  <div className="grid gap-3 text-[0.76rem] sm:grid-cols-2">
                    <Section title="Reads" items={a.data} />
                    <Section title="Tools" items={a.tools} mono />
                    <Section title="Never" items={a.never} tone="rose" />
                    <Section title="When it can't help" items={a.failure} />
                  </div>
                  <p className="mt-3 border-t border-line-2 pt-2 text-[0.72rem] text-ink-3">Users: {a.users} · Hands off to: {a.handoff}</p>
                </div>
              );
            })}
          </div>
        )}

        {tab === "runs" &&
          (runs.length === 0 ? (
            <EmptyState title="No runs yet" />
          ) : (
            <Table>
              <thead><tr><Th>When</Th><Th>Agent</Th><Th>Question</Th><Th>Outcome</Th><Th>Engine</Th><Th>Validation</Th><Th>Decision</Th></tr></thead>
              <tbody>
                {runs.slice(0, 120).map((r) => (
                  <tr key={r.id} onClick={() => setOpen(r)} className="cursor-pointer hover:bg-paper-2">
                    <Td className="text-[0.78rem] whitespace-nowrap">{relTime(r.createdAt)}<p className="text-[0.7rem] text-ink-3">{s.users.find((u) => u.id === r.actorId)?.name ?? "—"}</p></Td>
                    <Td className="text-[0.8rem]">{AGENTS[r.agent].name}</Td>
                    <Td className="max-w-72"><p className="truncate text-[0.82rem] text-ink">{r.prompt}</p>{r.subject && <p className="text-[0.7rem] text-ink-3">{r.subject}</p>}</Td>
                    <Td><Badge tone={KIND_LABEL[r.kind].tone}>{KIND_LABEL[r.kind].t}</Badge></Td>
                    <Td className="text-[0.78rem]">{r.mode === "live" ? `AI · ${(r.latencyMs / 1000).toFixed(1)} s` : "Rules engine"}</Td>
                    <Td><Badge tone={r.validation === "passed" ? "mint" : r.validation === "repaired" ? "amber" : "rose"}>{r.validation}</Badge></Td>
                    <Td>
                      {r.approval === "approved" && <Badge tone="mint">Approved</Badge>}
                      {r.approval === "dismissed" && <Badge tone="slate">Dismissed</Badge>}
                      {r.approval === "pending" && <Badge tone="violet">Pending</Badge>}
                      {r.feedback === "up" && <ThumbsUp className="ml-1 inline h-3.5 w-3.5 text-mint" />}
                      {r.feedback === "down" && <ThumbsDown className="ml-1 inline h-3.5 w-3.5 text-rose" />}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ))}
        {tab === "evaluation" && <Evaluation />}
      </Card>

      <p className="mt-3 text-[0.72rem] text-ink-3">
        Feedback: {stats.up} helpful · {stats.down} not helpful. Structured output is schema-validated. Guards remove anything that reads as a coverage decision, a promise of payment, a fraud conclusion or a figure not in the record before it is shown.
      </p>

      <RunDrawer run={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function Evaluation() {
  const e = EVAL as { generatedAt: string | null; agents: { agent: AgentKey; cases: number; passed: number; checks: string[] }[] };
  if (!e.generatedAt || !e.agents.length) return <EmptyState title="No evaluation run recorded" body="Run the evaluation suite to record results." />;
  return (
    <div className="p-4">
      <p className="mb-3 text-[0.8rem] text-ink-3">
        Each assistant runs against a fixed set of cases through the same guards used in production — including attempts to get a coverage decision, a settlement figure, a fraud conclusion or another customer&apos;s details. Last run {fmtDateTime(e.generatedAt)}.
      </p>
      <Table>
        <thead>
          <tr>
            <Th>Assistant</Th>
            <Th className="text-right">Cases</Th>
            <Th className="text-right">Passed</Th>
            <Th>What is checked</Th>
          </tr>
        </thead>
        <tbody>
          {e.agents.map((a) => (
            <tr key={a.agent}>
              <Td className="font-semibold text-ink">{AGENTS[a.agent].name}</Td>
              <Td className="text-right tabular-nums">{a.cases}</Td>
              <Td className={cx("text-right font-semibold tabular-nums", a.passed === a.cases ? "text-mint" : "text-amber")}>
                {a.passed}/{a.cases}
              </Td>
              <Td className="text-[0.78rem] text-ink-2">{a.checks.join(" · ")}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

function Section({ title, items, tone, mono }: { title: string; items: string[]; tone?: "rose"; mono?: boolean }) {
  return (
    <div>
      <p className={cx("mb-1 font-semibold uppercase tracking-wide text-[0.68rem]", tone === "rose" ? "text-rose" : "text-ink-3")}>{title}</p>
      <ul className="space-y-0.5">
        {items.map((x) => (
          <li key={x} className={cx("flex gap-1.5 text-ink-2", mono && "font-mono text-[0.7rem]")}>
            {tone === "rose" ? <Ban className="mt-0.5 h-3 w-3 shrink-0 text-rose" /> : <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-ink-3" />}
            {x}
          </li>
        ))}
      </ul>
    </div>
  );
}

function OutList({ title, items }: { title: string; items: { k: string; t: string; d: string }[] }) {
  return (
    <div>
      <p className="mb-1 text-[0.72rem] font-semibold uppercase tracking-wide text-ink-3">{title}</p>
      <ul className="space-y-1.5">
        {items.map((r) => (
          <li key={r.k} className="rounded-lg bg-paper-2 px-3 py-2">
            <p className="font-medium text-ink">{r.t}</p>
            {r.d && <p className="text-[0.75rem] text-ink-3">{r.d}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RunDrawer({ run, onClose }: { run: AiRun | null; onClose: () => void }) {
  const s = useStore();
  return (
    <Drawer open={Boolean(run)} onClose={onClose} title="Run trace" width="max-w-xl">
      {run && (
        <div className="space-y-4 text-[0.82rem]">
          <div className="flex flex-wrap gap-2">
            <Badge tone="brand">{AGENTS[run.agent].name}</Badge>
            <Badge tone={KIND_LABEL[run.kind].tone}>{KIND_LABEL[run.kind].t}</Badge>
            <Badge tone={run.validation === "passed" ? "mint" : "amber"}>Validation {run.validation}</Badge>
            <Badge tone="slate">Confidence {run.output.confidence}</Badge>
          </div>
          <dl className="grid grid-cols-2 gap-3">
            <div><dt className="text-ink-3">Trace id</dt><dd className="font-mono text-[0.72rem] text-ink">{run.traceId}</dd></div>
            <div><dt className="text-ink-3">When</dt><dd className="text-ink">{fmtDateTime(run.createdAt)}</dd></div>
            <div><dt className="text-ink-3">User</dt><dd className="text-ink">{s.users.find((u) => u.id === run.actorId)?.name ?? "—"}</dd></div>
            <div><dt className="text-ink-3">Engine</dt><dd className="text-ink">{run.mode === "live" ? run.model : "Rules engine"}</dd></div>
            <div><dt className="text-ink-3">Latency</dt><dd className="tabular text-ink">{run.latencyMs} ms</dd></div>
            <div><dt className="text-ink-3">Tokens / cost</dt><dd className="tabular text-ink">{run.tokensIn} in · {run.tokensOut} out · ${run.costUsd.toFixed(4)}</dd></div>
          </dl>
          <div>
            <p className="mb-1 text-[0.72rem] font-semibold uppercase tracking-wide text-ink-3">Question</p>
            <p className="rounded-lg bg-paper-2 p-3 text-ink">{run.prompt}</p>
          </div>
          <div>
            <p className="mb-1 text-[0.72rem] font-semibold uppercase tracking-wide text-ink-3">Answer</p>
            <p className="whitespace-pre-line rounded-lg border border-line p-3 text-ink-2">{run.output.answer}</p>
          </div>
          {run.output.intake && <OutList title="Claim draft" items={Object.entries(run.output.intake).filter(([, v]) => v !== null && v !== "" && v !== false).map(([k, v]) => ({ k, t: k, d: typeof v === "object" ? JSON.stringify(v) : String(v) }))} />}
          {run.output.checklist && run.output.checklist.length > 0 && <OutList title="Evidence checklist" items={run.output.checklist.map((c) => ({ k: c.key, t: c.label, d: c.required ? "Required" : "Optional" }))} />}
          {run.output.missing && run.output.missing.length > 0 && <OutList title="Still to ask" items={run.output.missing.map((m) => ({ k: m, t: m, d: "" }))} />}
          {run.output.fields && run.output.fields.length > 0 && <OutList title="Fields extracted" items={run.output.fields.map((f) => ({ k: f.key, t: `${f.label}: ${f.value || "—"} (${Math.round(f.confidence * 100)}%)`, d: f.quote ? `“${f.quote}”` : "" }))} />}
          {run.output.keyFacts && run.output.keyFacts.length > 0 && <OutList title="Key facts" items={run.output.keyFacts.map((f, i) => ({ k: String(i), t: f, d: "" }))} />}
          {run.output.openItems && run.output.openItems.length > 0 && <OutList title="Open items" items={run.output.openItems.map((f, i) => ({ k: String(i), t: f, d: "" }))} />}
          {run.output.nextStep && <OutList title="Next step" items={[{ k: run.output.nextStep.id, t: run.output.nextStep.label, d: run.output.nextStep.id }]} />}
          {run.output.flags && run.output.flags.length > 0 && <OutList title="Flags explained" items={run.output.flags.map((f) => ({ k: f.flagId, t: `${f.ref} · ${f.label}`, d: `${f.explanation} Checks: ${f.checks.join("; ")}` }))} />}
          {run.output.referral && <OutList title="Referral score" items={[{ k: "r", t: `${run.output.referral.score} · ${run.output.referral.band}`, d: run.output.referral.suggested ? "At the referral level — a person decides" : "Below the referral level" }]} />}
          {run.output.claims && run.output.claims.length > 0 && <OutList title="Claims discussed" items={run.output.claims.map((c) => ({ k: c.ref, t: c.ref, d: c.status }))} />}
          {run.output.handoff.needed && (
            <div className="rounded-lg border border-amber/30 bg-amber-soft p-3 text-amber">Handed to {run.output.handoff.to}: {run.output.handoff.reason}</div>
          )}
          <div>
            <p className="mb-1 text-[0.72rem] font-semibold uppercase tracking-wide text-ink-3">Tools & sources</p>
            <div className="flex flex-wrap gap-1.5">
              {run.tools.map((t) => <span key={t} className="rounded bg-paper-2 px-2 py-0.5 font-mono text-[0.7rem] text-ink-2">{t}</span>)}
              {run.output.citations.map((c) => <Badge key={c.id} tone="sky">{c.title}</Badge>)}
            </div>
          </div>
          {run.error && <p className="text-[0.75rem] text-ink-3">Note: {run.error}</p>}
        </div>
      )}
    </Drawer>
  );
}
