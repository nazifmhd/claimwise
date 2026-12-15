"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Car, Home, Plane, Plus, X } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { customerOf, isOpen, riskLine, typeLabel } from "@/lib/rules";
import { fmtDate, gbp, money } from "@/lib/util";
import type { Policy, Product } from "@/lib/types";
import { Button, Card, cx, done, Drawer, Input, PageHeader, SearchInput, Select, StatusBadge, Table, Td, Textarea, Th } from "@/components/ui";
import { Guard } from "@/components/console-shell";

export default function PoliciesPage() {
  return (
    <Guard perm="customers.view" what="policies">
      <Suspense>
        <Policies />
      </Suspense>
    </Guard>
  );
}

const ICON: Record<Product, typeof Car> = { Motor: Car, Home, Travel: Plane };

function Policies() {
  const s = useStore();
  const params = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [product, setProduct] = useState<Product | "">("");
  const [status, setStatus] = useState("");
  const selected = s.policies.find((p) => p.ref === params.get("policy"));
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return s.policies
      .filter((p) => !p.deletedAt && (!product || p.product === product) && (!status || p.status === status))
      .filter((p) => !t || [p.ref, customerOf(s, p.customerId).name, p.vehicle?.reg ?? "", p.home?.address.postcode ?? ""].some((x) => x.toLowerCase().includes(t)))
      .sort((a, b) => a.renewal.localeCompare(b.renewal));
  }, [s, q, product, status]);

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader eyebrow="Customers" title="Policies" description="Policy schedules, cover sections, limits and excesses — the source the coverage checklist compares claims against." />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line-2 px-4 py-3">
          <div className="w-72">
            <SearchInput value={q} onChange={setQ} placeholder="Policy, customer, reg or postcode" />
          </div>
          <Select aria-label="Product" value={product} onChange={(e) => setProduct(e.target.value as Product | "")} className="w-36">
            <option value="">All products</option>
            <option>Motor</option>
            <option>Home</option>
            <option>Travel</option>
          </Select>
          <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-40">
            <option value="">Any status</option>
            <option>Active</option>
            <option>Renewal due</option>
            <option>Lapsed</option>
            <option>Cancelled</option>
          </Select>
          <span className="ml-auto text-[0.76rem] text-ink-3">{rows.length} policies</span>
        </div>
        <Table>
          <thead>
            <tr>
              <Th>Policy</Th>
              <Th>Customer</Th>
              <Th>Risk</Th>
              <Th>Term</Th>
              <Th className="text-right">Premium</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const Icon = ICON[p.product];
              return (
                <tr key={p.id} className={cx("cursor-pointer transition hover:bg-paper", selected?.id === p.id && "bg-brand-tint")} onClick={() => router.replace(`/console/policies?policy=${p.ref}`)}>
                  <Td>
                    <span className="flex items-center gap-2">
                      <Icon className="h-4 w-4 text-ink-3" />
                      <span className="font-mono text-[0.8rem] font-semibold text-ink">{p.ref}</span>
                    </span>
                  </Td>
                  <Td className="text-[0.84rem]">{customerOf(s, p.customerId).name}</Td>
                  <Td className="max-w-[18rem] truncate text-[0.8rem] text-ink-2">{riskLine(p)}</Td>
                  <Td className="text-[0.78rem] text-ink-3">
                    {fmtDate(p.inception)} – {fmtDate(p.renewal)}
                  </Td>
                  <Td className="text-right tabular-nums">{gbp(p.premium, 0)}</Td>
                  <Td>
                    <StatusBadge status={p.status} />
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
      <Drawer open={Boolean(selected)} onClose={() => router.replace("/console/policies")} title={selected ? `${selected.ref} · ${selected.product}` : ""} width="max-w-xl">
        {selected && <PolicyDetail p={selected} />}
      </Drawer>
    </div>
  );
}

function PolicyDetail({ p }: { p: Policy }) {
  const s = useStore();
  const me = useMe()!;
  const cust = customerOf(s, p.customerId);
  const covers = s.coverages.filter((c) => c.policyId === p.id);
  const claims = s.claims.filter((c) => c.policyId === p.id);
  const [driver, setDriver] = useState("");
  const [note, setNote] = useState("");
  const service = can(me, "policies.service");
  useEffect(() => {
    useStore.getState().viewRecord("policy", p.id, p.ref);
  }, [p.id, p.ref]);

  return (
    <div className="grid gap-5">
      <div className="flex items-center justify-between">
        <div>
          <Link href={`/console/customers/${cust.ref}`} className="text-[0.95rem] font-semibold text-brand hover:underline">
            {cust.name}
          </Link>
          <p className="text-[0.78rem] text-ink-3">{riskLine(p)}</p>
        </div>
        <StatusBadge status={p.status} />
      </div>
      <dl className="grid grid-cols-2 gap-3 text-[0.82rem]">
        {[
          ["Term", `${fmtDate(p.inception)} – ${fmtDate(p.renewal)}`],
          ["First with us", fmtDate(p.firstIncepted)],
          ["Premium", `${gbp(p.premium)} · ${p.payment.toLowerCase()}`],
          ["Cover", p.vehicle?.cover ?? p.home?.cover ?? p.travel?.cover ?? "—"],
          ...(p.vehicle ? [["Vehicle", `${p.vehicle.year} ${p.vehicle.make} ${p.vehicle.model} · ${p.vehicle.reg}`], ["No-claims discount", `${p.vehicle.ncdYears} years`]] : []),
          ...(p.home ? [["Property", `${p.home.address.line1}, ${p.home.address.postcode}`], ["Sums insured", `Buildings ${money(p.home.buildingsSum)} · contents ${money(p.home.contentsSum)}`]] : []),
          ...(p.travel ? [["Region", p.travel.region], ["Travellers", p.travel.travellers.join(", ")]] : []),
          ...(p.cancelledOn ? [["Cancelled", fmtDate(p.cancelledOn)]] : []),
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-paper p-2.5">
            <dt className="text-[0.68rem] text-ink-3">{k}</dt>
            <dd className="mt-0.5 font-medium text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p className="mb-2 text-[0.8rem] font-semibold text-ink">Cover sections</p>
        <table className="w-full text-[0.8rem]">
          <thead className="text-left text-[0.7rem] text-ink-3">
            <tr>
              <th className="pb-1 font-medium">Section</th>
              <th className="pb-1 text-right font-medium">Limit</th>
              <th className="pb-1 text-right font-medium">Excess</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-2">
            {covers.map((c) => (
              <tr key={c.id} className={cx(!c.included && "text-ink-3")}>
                <td className="py-1.5">
                  {c.label} {!c.included && <span className="text-[0.7rem]">(not included)</span>}
                </td>
                <td className="py-1.5 text-right tabular-nums">{c.included ? (c.limit ? money(c.limit) : "Market value") : "—"}</td>
                <td className="py-1.5 text-right tabular-nums">{c.included ? money(c.excess) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {p.vehicle && (
        <div>
          <p className="mb-2 text-[0.8rem] font-semibold text-ink">Named drivers</p>
          <ul className="flex flex-wrap gap-1.5">
            {p.vehicle.drivers.map((d) => (
              <li key={d} className="inline-flex items-center gap-1 rounded-full border border-line bg-raised px-2.5 py-1 text-[0.78rem] text-ink-2">
                {d}
                {service && d !== cust.name && (
                  <button aria-label={`Remove ${d}`} className="text-ink-3 hover:text-rose" onClick={() => done(attempt(() => useStore.getState().removeNamedDriver(p.id, d)), `${d} removed`)}>
                    <X className="h-3 w-3" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {service && (
            <form
              noValidate
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (done(attempt(() => useStore.getState().addNamedDriver(p.id, driver)), `${driver.trim()} added`)) setDriver("");
              }}
            >
              <Input value={driver} onChange={(e) => setDriver(e.target.value)} placeholder="Full name" aria-label="New named driver" className="h-9" />
              <Button type="submit" size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />}>
                Add
              </Button>
            </form>
          )}
        </div>
      )}
      <div>
        <p className="mb-2 text-[0.8rem] font-semibold text-ink">Servicing notes</p>
        <p className="rounded-xl bg-paper p-3 text-[0.8rem] whitespace-pre-line text-ink-2">{p.notes || "No notes."}</p>
        {(service || can(me, "customers.edit")) && (
          <div className="mt-2 grid gap-2">
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note" aria-label="Policy note" />
            <div className="flex justify-end">
              <Button size="sm" variant="secondary" disabled={!note.trim()} onClick={() => { if (done(attempt(() => useStore.getState().addPolicyNote(p.id, note)), "Note added")) setNote(""); }}>
                Add note
              </Button>
            </div>
          </div>
        )}
      </div>
      <div>
        <p className="mb-2 text-[0.8rem] font-semibold text-ink">Claims on this policy</p>
        {claims.length === 0 ? (
          <p className="text-[0.8rem] text-ink-3">None.</p>
        ) : (
          <ul className="divide-y divide-line-2 rounded-xl border border-line">
            {claims.map((c) => (
              <li key={c.id}>
                <Link href={`/console/claims/${c.ref}`} className="flex items-center gap-2 px-3 py-2 text-[0.8rem] hover:bg-paper">
                  <span className="font-mono font-semibold">{c.ref}</span>
                  <span className="flex-1 text-ink-3">
                    {typeLabel(c.type)} · {fmtDate(c.incidentDate)}
                  </span>
                  <StatusBadge status={isOpen(c) ? c.status : (c.outcome ?? c.status)} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
