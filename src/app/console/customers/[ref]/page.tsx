"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, FilePlus2, HeartHandshake, Mail, MapPin, Pencil, Phone } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { isOpen, riskLine, typeLabel, userName } from "@/lib/rules";
import { clockNow, fmtDate, fmtDateTime, gbp } from "@/lib/util";
import type { ContactPref, Customer } from "@/lib/types";
import { Avatar, Badge, Button, Callout, Card, CardHeader, done, EmptyState, Field, Input, Modal, Select, StatusBadge, Textarea } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { SlaBadge } from "@/components/claims";

export default function CustomerPage() {
  return (
    <Guard perm="customers.view" what="customers">
      <CustomerRecord />
    </Guard>
  );
}

function CustomerRecord() {
  const { ref } = useParams<{ ref: string }>();
  const s = useStore();
  const me = useMe()!;
  const c = s.customers.find((x) => x.ref === decodeURIComponent(ref));
  const [edit, setEdit] = useState(false);
  useEffect(() => {
    if (c) useStore.getState().viewRecord("customer", c.id, `${c.ref} ${c.name}`);
  }, [c?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c)
    return (
      <Card>
        <EmptyState title="Customer not found" />
      </Card>
    );
  const pols = s.policies.filter((p) => p.customerId === c.id);
  const claims = s.claims.filter((x) => x.customerId === c.id).sort((a, b) => b.reportedAt.localeCompare(a.reportedAt));
  const comms = s.comms.filter((m) => m.customerId === c.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);
  const age = Math.floor((clockNow().getTime() - new Date(c.dob).getTime()) / (365.25 * 86_400_000));

  return (
    <div className="mx-auto max-w-[1300px]">
      <Link href="/console/customers" className="mb-3 inline-flex items-center gap-1 text-[0.8rem] font-medium text-ink-3 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Customers
      </Link>
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <Avatar name={c.name} hue={c.hue} size={52} />
        <div className="min-w-0 flex-1">
          <h1 className="text-[1.45rem] font-semibold tracking-tight text-ink">{c.name}</h1>
          <p className="text-[0.82rem] text-ink-3">
            <span className="font-mono">{c.ref}</span> · customer since {fmtDate(pols.map((p) => p.firstIncepted).sort()[0] ?? c.createdAt, { month: "long", year: "numeric" })} · age {age}
          </p>
        </div>
        {can(me, "customers.edit") && (
          <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEdit(true)}>
            Edit contact details
          </Button>
        )}
        {can(me, "claims.create") && (
          <Link href="/console/claims/new">
            <Button icon={<FilePlus2 className="h-4 w-4" />}>Report a claim</Button>
          </Link>
        )}
      </div>

      {c.vulnerability && (
        <Callout tone="violet" icon={<HeartHandshake className="h-4 w-4" />} title="Extra care needed" className="mb-5">
          {c.vulnerability}
        </Callout>
      )}

      <div className="grid gap-5 xl:grid-cols-[1fr_1.6fr]">
        <div className="grid content-start gap-5">
          <Card>
            <CardHeader title="Contact" />
            <ul className="grid gap-2.5 px-5 py-4 text-[0.84rem]">
              <li className="flex items-center gap-2 text-ink-2">
                <Mail className="h-4 w-4 text-ink-3" />
                {c.email}
              </li>
              <li className="flex items-center gap-2 text-ink-2">
                <Phone className="h-4 w-4 text-ink-3" />
                {c.phone}
              </li>
              <li className="flex items-start gap-2 text-ink-2">
                <MapPin className="mt-0.5 h-4 w-4 text-ink-3" />
                {c.address.line1}, {c.address.town} {c.address.postcode}
              </li>
              <li className="flex flex-wrap gap-1.5 pt-1">
                <Badge tone="brand">Prefers {c.contactPref.toLowerCase()}</Badge>
                <Badge tone={c.marketingOptIn ? "mint" : "neutral"}>{c.marketingOptIn ? "Marketing: yes" : "Marketing: no"}</Badge>
              </li>
            </ul>
          </Card>
          <Card>
            <CardHeader title="Policies" subtitle={`${pols.length} on record`} />
            <ul className="divide-y divide-line-2">
              {pols.map((p) => (
                <li key={p.id}>
                  <Link href={`/console/policies?policy=${p.ref}`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-paper">
                    <span className="min-w-0 flex-1">
                      <span className="block font-mono text-[0.82rem] font-semibold text-ink">{p.ref}</span>
                      <span className="block truncate text-[0.74rem] text-ink-3">
                        {p.product} · {riskLine(p)} · renews {fmtDate(p.renewal)}
                      </span>
                    </span>
                    <StatusBadge status={p.status} />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <div className="grid content-start gap-5">
          <Card>
            <CardHeader title="Claims" subtitle={`${claims.filter(isOpen).length} open · ${claims.length} total`} />
            {claims.length === 0 ? (
              <p className="px-5 py-6 text-center text-[0.84rem] text-ink-3">No claims.</p>
            ) : (
              <ul className="divide-y divide-line-2">
                {claims.map((x) => (
                  <li key={x.id}>
                    <Link href={`/console/claims/${x.ref}`} className="flex flex-wrap items-center gap-3 px-5 py-3 transition hover:bg-paper">
                      <span className="w-24 font-mono text-[0.8rem] font-semibold text-ink">{x.ref}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[0.84rem] text-ink">{typeLabel(x.type)}</span>
                        <span className="block text-[0.72rem] text-ink-3">
                          {fmtDate(x.incidentDate)} · {userName(s, x.handlerId, "Unassigned")}
                          {x.reserve ? ` · reserve ${gbp(x.reserve, 0)}` : ""}
                        </span>
                      </span>
                      <StatusBadge status={x.status} />
                      {isOpen(x) ? <SlaBadge claim={x} /> : x.outcome && <StatusBadge status={x.outcome} />}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Recent messages" />
            {comms.length === 0 ? (
              <p className="px-5 py-6 text-center text-[0.84rem] text-ink-3">No messages.</p>
            ) : (
              <ul className="divide-y divide-line-2">
                {comms.map((m) => (
                  <li key={m.id} className="px-5 py-2.5">
                    <div className="flex items-center gap-2 text-[0.74rem] text-ink-3">
                      <Badge tone={m.direction === "In" ? "sky" : "neutral"}>{m.direction === "In" ? "From customer" : m.channel}</Badge>
                      <span className="truncate font-semibold text-ink">{m.subject}</span>
                      <span className="ml-auto shrink-0">{fmtDateTime(m.at)}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[0.8rem] text-ink-2">{m.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      <EditModal customer={c} open={edit} onClose={() => setEdit(false)} />
    </div>
  );
}

function EditModal({ customer: c, open, onClose }: { customer: Customer; open: boolean; onClose: () => void }) {
  const [email, setEmail] = useState(c.email);
  const [phone, setPhone] = useState(c.phone);
  const [line1, setLine1] = useState(c.address.line1);
  const [town, setTown] = useState(c.address.town);
  const [postcode, setPostcode] = useState(c.address.postcode);
  const [pref, setPref] = useState<ContactPref>(c.contactPref);
  const [care, setCare] = useState(c.vulnerability ?? "");
  const [mkt, setMkt] = useState(c.marketingOptIn);
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Edit contact details"
      description="Changes are recorded in the audit trail."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (done(attempt(() => useStore.getState().updateCustomer(c.id, { email, phone, contactPref: pref, vulnerability: care.trim() || null, marketingOptIn: mkt, address: { line1, town, postcode } })), "Customer updated")) onClose();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Email">{(id) => <Input id={id} value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Phone">{(id) => <Input id={id} value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
        <Field label="Address">{(id) => <Input id={id} value={line1} onChange={(e) => setLine1(e.target.value)} />}</Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Town">{(id) => <Input id={id} value={town} onChange={(e) => setTown(e.target.value)} />}</Field>
          <Field label="Postcode">{(id) => <Input id={id} value={postcode} onChange={(e) => setPostcode(e.target.value.toUpperCase())} />}</Field>
        </div>
        <Field label="Preferred contact">
          {(id) => (
            <Select id={id} value={pref} onChange={(e) => setPref(e.target.value as ContactPref)}>
              <option>Email</option>
              <option>SMS</option>
              <option>Phone</option>
              <option>Post</option>
            </Select>
          )}
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-[0.86rem] text-ink-2">
          <input type="checkbox" checked={mkt} onChange={(e) => setMkt(e.target.checked)} className="h-4 w-4 accent-[var(--color-brand)]" />
          Happy to receive marketing
        </label>
        <div className="sm:col-span-2">
          <Field label="Extra care note" hint="Staff only. Record only what's needed to support the customer, with their agreement.">
            {(id) => <Textarea id={id} rows={2} value={care} onChange={(e) => setCare(e.target.value)} />}
          </Field>
        </div>
      </div>
    </Modal>
  );
}
