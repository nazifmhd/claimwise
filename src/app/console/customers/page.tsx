"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { HeartHandshake } from "lucide-react";
import { useStore } from "@/lib/store";
import { isOpen } from "@/lib/rules";
import { Avatar, Card, PageHeader, SearchInput, Select, StatusBadge, Table, Td, Th } from "@/components/ui";
import { Guard } from "@/components/console-shell";

export default function CustomersPage() {
  return (
    <Guard perm="customers.view" what="customers">
      <Customers />
    </Guard>
  );
}

function Customers() {
  const s = useStore();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("");
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return s.customers
      .filter((c) => !c.deletedAt)
      .map((c) => ({ c, pols: s.policies.filter((p) => p.customerId === c.id), claims: s.claims.filter((x) => x.customerId === c.id) }))
      .filter(({ c, pols }) => !t || [c.name, c.ref, c.email, c.phone, c.address.postcode, ...pols.map((p) => `${p.ref} ${p.vehicle?.reg ?? ""}`)].some((x) => x.toLowerCase().includes(t)))
      .filter(({ c, claims }) => !filter || (filter === "care" ? Boolean(c.vulnerability) : filter === "open" ? claims.some(isOpen) : true))
      .sort((a, b) => a.c.name.localeCompare(b.c.name));
  }, [s.customers, s.policies, s.claims, q, filter]);

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader eyebrow="Customers" title="Customers" description="Policyholders, their policies and claims. Opening a record is logged in the access history." />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line-2 px-4 py-3">
          <div className="w-80">
            <SearchInput value={q} onChange={setQ} placeholder="Name, ref, email, phone, postcode, policy or reg" />
          </div>
          <Select aria-label="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-48">
            <option value="">All customers</option>
            <option value="open">With an open claim</option>
            <option value="care">Extra care needed</option>
          </Select>
          <span className="ml-auto text-[0.76rem] text-ink-3">{rows.length} customers</span>
        </div>
        <Table>
          <thead>
            <tr>
              <Th>Customer</Th>
              <Th>Contact</Th>
              <Th>Policies</Th>
              <Th className="text-right">Claims</Th>
              <Th>Prefers</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ c, pols, claims }) => (
              <tr key={c.id} className="cursor-pointer transition hover:bg-paper" onClick={() => router.push(`/console/customers/${c.ref}`)}>
                <Td>
                  <span className="flex items-center gap-2.5">
                    <Avatar name={c.name} hue={c.hue} size={30} />
                    <span>
                      <span className="flex items-center gap-1.5 font-semibold text-ink">
                        {c.name}
                        {c.vulnerability && <HeartHandshake className="h-3.5 w-3.5 text-violet" aria-label="Extra care needed" />}
                      </span>
                      <span className="block font-mono text-[0.7rem] text-ink-3">{c.ref}</span>
                    </span>
                  </span>
                </Td>
                <Td className="text-[0.8rem] text-ink-2">
                  {c.email}
                  <span className="block text-ink-3">
                    {c.phone} · {c.address.postcode}
                  </span>
                </Td>
                <Td>
                  <span className="flex flex-wrap gap-1">
                    {pols.map((p) => (
                      <span key={p.id} className="inline-flex items-center gap-1 rounded-md bg-paper px-1.5 py-0.5 font-mono text-[0.7rem] text-ink-2">
                        {p.ref}
                        {p.status !== "Active" && <StatusBadge status={p.status} />}
                      </span>
                    ))}
                  </span>
                </Td>
                <Td className="text-right tabular-nums">
                  {claims.filter(isOpen).length > 0 ? <span className="font-semibold text-ink">{claims.filter(isOpen).length} open</span> : null}
                  <span className="block text-[0.72rem] text-ink-3">{claims.length} total</span>
                </Td>
                <Td className="text-[0.8rem] text-ink-2">{c.contactPref}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
