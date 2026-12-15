"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowLeft, HeartHandshake } from "lucide-react";
import { useStore } from "@/lib/store";
import { claimablePolicies } from "@/lib/rules";
import type { Claim } from "@/lib/types";
import { Avatar, Card, Callout, cx, PageHeader, SearchInput, Select } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { ClaimIntake } from "@/components/intake";

export default function NewClaimPage() {
  return (
    <Guard perm="claims.create" what="reporting a claim">
      <NewClaim />
    </Guard>
  );
}

function NewClaim() {
  const s = useStore();
  const router = useRouter();
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [channel, setChannel] = useState<Claim["channel"]>("Phone");
  const [q, setQ] = useState("");
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    return s.customers
      .filter((c) => !c.deletedAt && [c.name, c.ref, c.email, c.phone, c.address.postcode, ...s.policies.filter((p) => p.customerId === c.id).map((p) => `${p.ref} ${p.vehicle?.reg ?? ""}`)].some((x) => x.toLowerCase().includes(t)))
      .slice(0, 8);
  }, [q, s.customers, s.policies]);
  const cust = s.customers.find((c) => c.id === customerId);

  return (
    <div className="mx-auto max-w-[1300px]">
      <Link href="/console/claims" className="mb-3 inline-flex items-center gap-1 text-[0.8rem] font-medium text-ink-3 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Claims
      </Link>
      <PageHeader eyebrow="First notice of loss" title="Report a claim" description="Take the first notice on the customer's behalf. The assistant asks the questions and drafts the claim; you check it before submitting." />

      <Card className="mb-5 p-4">
        {cust ? (
          <div className="flex flex-wrap items-center gap-3">
            <Avatar name={cust.name} hue={cust.hue} size={38} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-ink">
                {cust.name} <span className="font-mono text-[0.75rem] font-normal text-ink-3">{cust.ref}</span>
              </p>
              <p className="text-[0.78rem] text-ink-3">
                {cust.phone} · {cust.address.postcode} · prefers {cust.contactPref.toLowerCase()} · {claimablePolicies(s, cust.id).length} policies
              </p>
            </div>
            <Select aria-label="Channel" value={channel} onChange={(e) => setChannel(e.target.value as Claim["channel"])} className="w-36">
              <option>Phone</option>
              <option>Email</option>
              <option>Broker</option>
            </Select>
            <button className="text-[0.8rem] font-semibold text-brand hover:underline" onClick={() => setCustomerId(null)}>
              Change customer
            </button>
            {cust.vulnerability && (
              <Callout tone="violet" icon={<HeartHandshake className="h-4 w-4" />} title="Extra care needed" className="basis-full">
                {cust.vulnerability}
              </Callout>
            )}
          </div>
        ) : (
          <div>
            <p className="mb-2 text-[0.84rem] font-semibold text-ink">Find the customer</p>
            <SearchInput value={q} onChange={setQ} placeholder="Name, customer ref, policy, reg or postcode" />
            {matches.length > 0 && (
              <ul className="mt-2 divide-y divide-line-2 rounded-xl border border-line">
                {matches.map((c) => (
                  <li key={c.id}>
                    <button className={cx("flex w-full items-center gap-3 px-3 py-2 text-left transition hover:bg-paper")} onClick={() => setCustomerId(c.id)}>
                      <Avatar name={c.name} hue={c.hue} size={28} />
                      <span className="flex-1">
                        <span className="block text-[0.86rem] font-semibold text-ink">{c.name}</span>
                        <span className="block text-[0.72rem] text-ink-3">
                          {c.ref} · {c.address.line1}, {c.address.postcode}
                        </span>
                      </span>
                      <span className="text-[0.72rem] text-ink-3">{s.policies.filter((p) => p.customerId === c.id).map((p) => p.ref).join(" · ")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {q.trim().length >= 2 && matches.length === 0 && <p className="mt-2 text-[0.8rem] text-ink-3">No customer matches “{q}”.</p>}
          </div>
        )}
      </Card>

      {cust &&
        (claimablePolicies(s, cust.id).length ? (
          <ClaimIntake key={cust.id} customerId={cust.id} channel={channel} staff onSubmitted={(r) => router.push(`/console/claims/${r.ref}`)} />
        ) : (
          <Callout tone="amber" title="No policy to claim on">
            {cust.name} has no active policy. Check the policy history before taking a claim.
          </Callout>
        ))}
    </div>
  );
}
