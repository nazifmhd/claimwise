"use client";

import Link from "next/link";
import { useState } from "react";
import { Inbox, Mail, MessageSquare, Phone, ScrollText, Smartphone } from "lucide-react";
import { useStore } from "@/lib/store";
import { customerOf, userName } from "@/lib/rules";
import { TEMPLATES } from "@/lib/catalog";
import { fmtDateTime, relTime } from "@/lib/util";
import type { Communication } from "@/lib/types";
import { Guard } from "@/components/console-shell";
import { Badge, Card, cx, EmptyState, PageHeader, SearchInput, Tabs } from "@/components/ui";

type Filter = "all" | "in" | "out" | "reminders";

export default function MessagesPage() {
  return (
    <Guard perm="comms.view" what="messages">
      <Messages />
    </Guard>
  );
}

const ICON: Record<Communication["channel"], typeof Mail> = { Email: Mail, SMS: Smartphone, Portal: MessageSquare, Letter: ScrollText, "Phone note": Phone };

function Messages() {
  const s = useStore();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const match = (m: Communication) => (filter === "all" ? true : filter === "in" ? m.direction === "In" : filter === "out" ? m.direction === "Out" : m.template === "evidence_reminder");
  const list = s.comms
    .filter(match)
    .filter((m) => !q.trim() || `${m.subject} ${m.body} ${customerOf(s, m.customerId).name} ${s.claims.find((c) => c.id === m.claimId)?.ref ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 200);
  const current = list.find((m) => m.id === sel) ?? list[0] ?? null;
  const count = (f: Filter) => s.comms.filter((m) => (f === "in" ? m.direction === "In" : f === "out" ? m.direction === "Out" : m.template === "evidence_reminder")).length;

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader eyebrow="Customers" title="Messages" description="Every acknowledgement, evidence request, reminder, update and decision sent to customers, and what they sent back." />
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Tabs
          value={filter}
          onChange={setFilter}
          items={[
            { value: "all", label: "All", count: s.comms.length },
            { value: "in", label: "From customers", count: count("in") },
            { value: "out", label: "Sent", count: count("out") },
            { value: "reminders", label: "Reminders", count: count("reminders") },
          ]}
        />
        <div className="w-full md:w-72">
          <SearchInput value={q} onChange={setQ} placeholder="Customer, claim or text…" />
        </div>
      </div>
      {list.length === 0 ? (
        <Card>
          <EmptyState icon={<Inbox className="h-5 w-5" />} title="No messages" body="Nothing matches this filter." />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[25rem_minmax(0,1fr)]">
          <Card className="overflow-hidden">
            <ul className="scroll-thin max-h-[70vh] divide-y divide-line-2 overflow-y-auto">
              {list.map((m) => {
                const Icon = ICON[m.channel];
                const cust = customerOf(s, m.customerId);
                return (
                  <li key={m.id}>
                    <button onClick={() => setSel(m.id)} className={cx("flex w-full gap-3 px-4 py-3 text-left transition", current?.id === m.id ? "bg-brand-tint" : "hover:bg-paper")}>
                      <span className={cx("mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg", m.direction === "In" ? "bg-sky-soft text-sky" : "bg-paper text-ink-3")}>
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[0.84rem] font-semibold text-ink">{cust.name}</span>
                          <span className="ml-auto shrink-0 text-[0.68rem] text-ink-3">{relTime(m.at)}</span>
                        </span>
                        <span className="block truncate text-[0.78rem] text-ink-2">{m.subject}</span>
                        <span className="block truncate text-[0.72rem] text-ink-3">{m.body}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
          {current && <Detail m={current} />}
        </div>
      )}
    </div>
  );
}

function Detail({ m }: { m: Communication }) {
  const s = useStore();
  const cust = customerOf(s, m.customerId);
  const claim = s.claims.find((c) => c.id === m.claimId);
  return (
    <Card className="self-start p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={m.direction === "In" ? "sky" : "brand"}>{m.direction === "In" ? "From customer" : m.channel}</Badge>
        {m.template && TEMPLATES[m.template] && <Badge tone="neutral">{TEMPLATES[m.template].label}</Badge>}
        <span className="ml-auto text-[0.75rem] text-ink-3">
          {m.ref} · {fmtDateTime(m.at)}
        </span>
      </div>
      <h2 className="mt-3 text-[1.1rem] font-semibold text-ink">{m.subject}</h2>
      <p className="mt-1 text-[0.8rem] text-ink-3">
        {m.direction === "In" ? `From ${cust.name}` : `To ${cust.name} (${m.channel === "SMS" ? cust.phone : m.channel === "Email" ? cust.email : m.channel.toLowerCase()}) · sent by ${userName(s, m.by)}`}
      </p>
      <div className="mt-4 rounded-xl border border-line-2 bg-paper p-4 text-[0.88rem] leading-relaxed whitespace-pre-line text-ink">{m.body}</div>
      <div className="mt-4 flex flex-wrap gap-3 text-[0.8rem]">
        <Link href={`/console/customers/${cust.ref}`} className="font-semibold text-brand hover:underline">
          {cust.name} →
        </Link>
        {claim && (
          <Link href={`/console/claims/${claim.ref}?tab=messages`} className="font-semibold text-brand hover:underline">
            {claim.ref} messages →
          </Link>
        )}
      </div>
    </Card>
  );
}
