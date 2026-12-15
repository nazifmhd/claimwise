"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bot, Download, Eye, FileClock, ShieldAlert } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { ROLE_LABEL } from "@/lib/rbac";
import { clockNow, download, fmtDateTime, isoDate, toCsv } from "@/lib/util";
import type { AuditEvent } from "@/lib/types";
import { Avatar, Badge, Button, Card, EmptyState, PageHeader, SearchInput, Select, Stat, Table, Tabs, Td, Th } from "@/components/ui";
import { Guard } from "@/components/console-shell";

type View = "all" | "access" | "blocked";

export default function AuditPage() {
  return (
    <Guard perm="audit.view" what="the audit log">
      <Audit />
    </Guard>
  );
}

const isBlocked = (a: AuditEvent) => a.action === "access.denied" || a.action === "rule.blocked";

function Audit() {
  const s = useStore();
  const me = useMe()!;
  const [view, setView] = useState<View>("all");
  const [q, setQ] = useState("");
  const [actor, setActor] = useState("");
  const [area, setArea] = useState("");
  const [limit, setLimit] = useState(100);
  const logged = useRef(false);
  useEffect(() => {
    if (logged.current) return;
    logged.current = true;
    useStore.getState().log("audit.view", "audit", `${me.name} opened the audit and access history`);
  }, [me.name]);

  const areas = useMemo(() => [...new Set(s.audit.map((a) => a.action.split(".")[0]))].sort(), [s.audit]);
  const sorted = useMemo(() => [...s.audit].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [s.audit]);
  const rows = sorted.filter(
    (a) =>
      (view === "all" || (view === "access" ? a.action === "record.view" : isBlocked(a))) &&
      (!actor || a.actorId === actor) &&
      (!area || a.action.startsWith(area + ".")) &&
      (!q.trim() || `${a.action} ${a.detail}`.toLowerCase().includes(q.toLowerCase())),
  );
  const views = s.audit.filter((a) => a.action === "record.view");
  const blockedCount = s.audit.filter(isBlocked).length;
  const today = isoDate(clockNow());

  const recordLink = (a: AuditEvent) => {
    if (!a.entityId) return null;
    if (a.entity === "claim") {
      const c = s.claims.find((x) => x.id === a.entityId);
      return c ? `/console/claims/${c.ref}` : null;
    }
    if (a.entity === "customer") {
      const c = s.customers.find((x) => x.id === a.entityId);
      return c ? `/console/customers/${c.ref}` : null;
    }
    if (a.entity === "policy") {
      const p = s.policies.find((x) => x.id === a.entityId);
      return p ? `/console/policies?policy=${p.ref}` : null;
    }
    return null;
  };

  const exportCsv = () => {
    download(`audit-${view}-${today}.csv`, toCsv(rows.map((a) => ({ at: a.createdAt, actor: s.users.find((u) => u.id === a.actorId)?.name ?? "System", role: s.users.find((u) => u.id === a.actorId)?.role ?? "", action: a.action, entity: a.entity, entity_id: a.entityId ?? "", detail: a.detail }))));
    useStore.getState().log("audit.export", "audit", `${rows.length} audit entries exported (${view})`);
  };

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        eyebrow="Oversight"
        title="Audit & access"
        description="Every change, approval, AI action and blocked attempt — and who opened which claim, customer or policy. Entries can't be edited or deleted."
        actions={
          <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={exportCsv}>
            Export CSV
          </Button>
        }
      />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Entries" value={s.audit.length} hint={`${s.audit.filter((a) => a.createdAt.startsWith(today)).length} today`} icon={<FileClock className="h-4 w-4" />} />
        <Stat label="Record views" value={views.length} hint={`${new Set(views.map((v) => v.actorId)).size} people`} tone="sky" icon={<Eye className="h-4 w-4" />} />
        <Stat label="Blocked attempts" value={blockedCount} hint="Permissions and business rules" tone="rose" icon={<ShieldAlert className="h-4 w-4" />} />
        <Stat label="AI actions" value={s.audit.filter((a) => a.action.startsWith("ai.")).length} hint="Runs, approvals and feedback" tone="violet" icon={<Bot className="h-4 w-4" />} />
      </div>
      <Card>
        <div className="flex flex-col gap-3 border-b border-line-2 p-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Tabs
              value={view}
              onChange={(v) => {
                setView(v);
                setLimit(100);
              }}
              items={[
                { value: "all", label: "All activity" },
                { value: "access", label: "Record access", count: views.length },
                { value: "blocked", label: "Blocked", count: blockedCount },
              ]}
            />
            <Select aria-label="User" value={actor} onChange={(e) => setActor(e.target.value)} className="w-auto">
              <option value="">All users</option>
              {s.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
            {view === "all" && (
              <Select aria-label="Area" value={area} onChange={(e) => setArea(e.target.value)} className="w-auto">
                <option value="">All areas</option>
                {areas.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            )}
          </div>
          <SearchInput value={q} onChange={setQ} placeholder="Search action or detail" />
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={<FileClock className="h-5 w-5" />} title="No entries match" />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>When</Th>
                  <Th>User</Th>
                  <Th>Action</Th>
                  <Th>Detail</Th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((a) => {
                  const u = s.users.find((x) => x.id === a.actorId);
                  const href = recordLink(a);
                  return (
                    <tr key={a.id}>
                      <Td className="text-[0.78rem] whitespace-nowrap">{fmtDateTime(a.createdAt)}</Td>
                      <Td>
                        {u ? (
                          <span className="flex items-center gap-2">
                            <Avatar name={u.name} hue={u.hue} size={24} />
                            <span>
                              <span className="block text-[0.8rem] font-medium text-ink">{u.name}</span>
                              <span className="block text-[0.68rem] text-ink-3">{ROLE_LABEL[u.role]}</span>
                            </span>
                          </span>
                        ) : (
                          <span className="text-[0.78rem] text-ink-3">System</span>
                        )}
                      </Td>
                      <Td>
                        <Badge tone={isBlocked(a) ? "rose" : a.action === "record.view" ? "sky" : a.action.startsWith("ai.") ? "violet" : /approv|released|reconcil/.test(a.action) ? "mint" : "slate"} className="font-mono">
                          {a.action}
                        </Badge>
                      </Td>
                      <Td className="text-[0.8rem] text-ink-2">
                        {href ? (
                          <Link href={href} className="hover:text-brand hover:underline">
                            {a.detail}
                          </Link>
                        ) : (
                          a.detail
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            {rows.length > limit && (
              <div className="border-t border-line-2 p-3 text-center">
                <Button size="sm" variant="ghost" onClick={() => setLimit((l) => l + 100)}>
                  Show more ({rows.length - limit} remaining)
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
