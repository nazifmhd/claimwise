"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Download, FilePlus2, Flag, HeartHandshake } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { caseAgeDays, claimSla, customerOf, isOpen, typeLabel } from "@/lib/rules";
import { download, fmtDate, gbp, toCsv } from "@/lib/util";
import type { ClaimStatus, Product } from "@/lib/types";
import { Avatar, Button, Card, cx, EmptyState, PageHeader, SearchInput, Select, StatusBadge, Table, Tabs, Td, Th, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { SlaBadge } from "@/components/claims";

export default function ClaimsPage() {
  return (
    <Guard perm="claims.view" what="claims">
      <Suspense>
        <ClaimsList />
      </Suspense>
    </Guard>
  );
}

const STATUSES: ClaimStatus[] = ["New", "Assessing", "Awaiting evidence", "Referred", "Decision review", "Settling", "Closed", "Withdrawn"];
type View = "open" | "mine" | "breached" | "closed" | "all";

function ClaimsList() {
  const s = useStore();
  const me = useMe()!;
  const now = useNow(60_000);
  const params = useSearchParams();
  const router = useRouter();
  const [view, setView] = useState<View>((params.get("view") as View) ?? (me.role === "handler" ? "mine" : "open"));
  const [status, setStatus] = useState<string>(params.get("status") ?? "");
  const [product, setProduct] = useState<Product | "">("");
  const [handler, setHandler] = useState("");
  const [q, setQ] = useState("");
  const handlers = s.users.filter((u) => u.role === "handler");

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return s.claims
      .map((c) => ({ c, cust: customerOf(s, c.customerId), sla: claimSla(s, c, now), flags: s.flags.filter((f) => f.claimId === c.id && f.status === "Open").length }))
      .filter(({ c, sla }) => {
        if (view === "open" && !isOpen(c)) return false;
        if (view === "mine" && (c.handlerId !== me.id || !isOpen(c))) return false;
        if (view === "breached" && sla.state !== "Breached") return false;
        if (view === "closed" && isOpen(c)) return false;
        return true;
      })
      .filter(({ c }) => (!status || c.status === status) && (!product || c.product === product) && (!handler || (handler === "none" ? !c.handlerId : c.handlerId === handler)))
      .filter(({ c, cust }) => !term || [c.ref, cust.name, cust.ref, c.description, c.location, c.vehicleReg ?? ""].some((x) => x.toLowerCase().includes(term)))
      .sort((a, b) => {
        const rank = { Breached: 0, "Due soon": 1, "On track": 2, Missed: 3, Met: 4 };
        return rank[a.sla.state] - rank[b.sla.state] || b.c.reportedAt.localeCompare(a.c.reportedAt);
      });
  }, [s, now, view, status, product, handler, q, me.id]);

  const exportCsv = () => {
    download(
      `claims-${fmtDate(now.toISOString(), { year: "numeric", month: "2-digit", day: "2-digit" }).replace(/\//g, "-")}.csv`,
      toCsv(rows.map(({ c, cust, sla }) => ({ Claim: c.ref, Customer: cust.name, Product: c.product, Type: typeLabel(c.type), Status: c.status, SLA: sla.state, Handler: s.users.find((u) => u.id === c.handlerId)?.name ?? "", Reported: c.reportedAt.slice(0, 10), Incident: c.incidentDate, "Age (days)": caseAgeDays(c, now), Reserve: c.reserve }))),
    );
    useStore.getState().log("claims.export", "claim", `${me.name} exported ${rows.length} claims`);
  };

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        eyebrow="Claims"
        title="Claims"
        description="Every claim with its stage, SLA clock and owner. Sorted by urgency."
        actions={
          <>
            <Button variant="secondary" onClick={exportCsv} icon={<Download className="h-4 w-4" />}>
              Export
            </Button>
            {can(me, "claims.create") && (
              <Link href="/console/claims/new">
                <Button icon={<FilePlus2 className="h-4 w-4" />}>New claim</Button>
              </Link>
            )}
          </>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line-2 px-4 py-3">
          <Tabs
            value={view}
            onChange={(v) => {
              setView(v);
              router.replace(`/console/claims?view=${v}`);
            }}
            items={[
              { value: "open", label: "Open" },
              ...(me.role === "handler" || me.role === "manager" ? [{ value: "mine" as View, label: "My claims" }] : []),
              { value: "breached", label: "SLA breached" },
              { value: "closed", label: "Closed" },
              { value: "all", label: "All" },
            ]}
          />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-40">
              <option value="">Any status</option>
              {STATUSES.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </Select>
            <Select aria-label="Product" value={product} onChange={(e) => setProduct(e.target.value as Product | "")} className="w-32">
              <option value="">All products</option>
              <option>Motor</option>
              <option>Home</option>
              <option>Travel</option>
            </Select>
            <Select aria-label="Handler" value={handler} onChange={(e) => setHandler(e.target.value)} className="w-40">
              <option value="">Any handler</option>
              <option value="none">Unassigned</option>
              {handlers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
            <div className="w-64">
              <SearchInput value={q} onChange={setQ} placeholder="Claim, customer, reg…" />
            </div>
          </div>
        </div>
        {rows.length === 0 ? (
          <EmptyState title="No claims match" body="Try another view or clear the filters." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Claim</Th>
                <Th>Customer</Th>
                <Th>Type</Th>
                <Th>Stage</Th>
                <Th>SLA</Th>
                <Th>Handler</Th>
                <Th className="text-right">Age</Th>
                <Th className="text-right">Reserve</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ c, cust, flags }) => {
                const h = s.users.find((u) => u.id === c.handlerId);
                return (
                  <tr key={c.id} className="cursor-pointer transition hover:bg-paper" onClick={() => router.push(`/console/claims/${c.ref}`)}>
                    <Td>
                      <Link href={`/console/claims/${c.ref}`} className="font-mono text-[0.8rem] font-semibold text-brand hover:underline" onClick={(e) => e.stopPropagation()}>
                        {c.ref}
                      </Link>
                      <span className="block text-[0.7rem] text-ink-3">{fmtDate(c.reportedAt)}</span>
                    </Td>
                    <Td>
                      <span className="flex items-center gap-1.5 font-medium text-ink">
                        {cust.name}
                        {cust.vulnerability && <HeartHandshake className="h-3.5 w-3.5 text-violet" aria-label="Extra care needed" />}
                      </span>
                      <span className="block text-[0.7rem] text-ink-3">{cust.ref}</span>
                    </Td>
                    <Td>
                      <span className="text-ink-2">{typeLabel(c.type)}</span>
                      <span className="block text-[0.7rem] text-ink-3">
                        {c.product} · {c.complexity}
                      </span>
                    </Td>
                    <Td>
                      <span className="flex items-center gap-1.5">
                        <StatusBadge status={c.status} />
                        {flags > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[0.7rem] font-semibold text-amber" title={`${flags} open review flag${flags === 1 ? "" : "s"}`}>
                            <Flag className="h-3 w-3" />
                            {flags}
                          </span>
                        )}
                      </span>
                    </Td>
                    <Td>{isOpen(c) ? <SlaBadge claim={c} withLabel /> : <span className="text-[0.75rem] text-ink-3">{c.outcome ?? "—"}</span>}</Td>
                    <Td>
                      {h ? (
                        <span className="flex items-center gap-1.5">
                          <Avatar name={h.name} hue={h.hue} size={22} />
                          <span className="text-[0.8rem] text-ink-2">{h.name}</span>
                        </span>
                      ) : (
                        <span className="text-[0.78rem] font-semibold text-violet">Unassigned</span>
                      )}
                    </Td>
                    <Td className={cx("text-right tabular-nums", caseAgeDays(c, now) > 30 && isOpen(c) && "font-semibold text-amber")}>{caseAgeDays(c, now)} d</Td>
                    <Td className="text-right tabular-nums">{c.reserve ? gbp(c.reserve, 0) : "—"}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        <p className="border-t border-line-2 px-4 py-2.5 text-[0.74rem] text-ink-3">
          {rows.length} claim{rows.length === 1 ? "" : "s"}
        </p>
      </Card>
    </div>
  );
}
