"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, BadgeCheck, Building2, CheckCircle2, Clock3, FileSearch, Lock, Mail, ShieldCheck, UserRound } from "lucide-react";
import { useStore } from "@/lib/store";
import { isStaff, ROLE_HOME, ROLE_LABEL } from "@/lib/rbac";
import { PASSWORD } from "@/lib/seed";
import type { User } from "@/lib/types";
import { Avatar, Button, Field, Input, toast } from "@/components/ui";
import { Logo } from "@/components/providers";

const GROUPS: { label: string; icon: typeof Building2; blurb: string; test: (u: User) => boolean }[] = [
  { label: "Claims operations", icon: Building2, blurb: "Claims, review, payments, customers and reporting", test: (u) => isStaff(u) },
  { label: "Customers", icon: UserRound, blurb: "Make a claim, upload evidence, track progress", test: (u) => u.role === "customer" },
];

export default function SignIn() {
  const users = useStore((s) => s.users);
  const signIn = useStore((s) => s.signIn);
  const log = useStore((s) => s.log);
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const enter = (u: User) => {
    signIn(u.id);
    log("auth.login", "user", `${u.name} signed in`);
    const next = new URLSearchParams(window.location.search).get("next");
    router.push(u.role === "customer" && next === "claim" ? "/portal?tab=claim" : ROLE_HOME[u.role]);
    toast.success(`Welcome, ${u.name.split(" ")[0]}`);
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <div className="on-dark relative hidden overflow-hidden bg-nav lg:block">
        <div className="dot-grid absolute inset-0 opacity-50" />
        <div className="absolute -top-40 -right-40 h-[32rem] w-[32rem] rounded-full bg-[#1f4377] opacity-40 blur-3xl" />
        <div className="relative flex h-full flex-col justify-between p-10">
          <Link href="/">
            <Logo dark />
          </Link>
          <ClaimSnapshot />
          <div>
            <p className="max-w-md text-[2.1rem] leading-tight font-semibold tracking-tight text-white">Claims handled with care, evidence and a clear audit trail.</p>
            <p className="mt-3 max-w-md text-[0.95rem] text-ink-2">For Halden Mutual&apos;s claims, review and payments teams — and for customers reporting and tracking a claim.</p>
          </div>
        </div>
      </div>

      <div className="flex flex-col px-5 py-8 sm:px-10 lg:px-14">
        <Link href="/" className="lg:hidden">
          <Logo />
        </Link>
        <div className="mx-auto w-full max-w-md flex-1 pt-10 lg:pt-16">
          <h1 className="text-[1.9rem] font-semibold tracking-tight text-ink">Sign in</h1>
          <p className="mt-1 text-sm text-ink-2">Use your email and password, or choose an account below.</p>

          <form
            className="mt-6 space-y-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const u = users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase() && !x.deletedAt);
              if (!u || password !== PASSWORD) {
                setError("That email and password don't match an account.");
                return;
              }
              setError(null);
              enter(u);
            }}
          >
            <Field label="Email">
              {(id) => (
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-3" />
                  <Input id={id} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="pl-9" placeholder="you@haldenmutual.co.uk" />
                </div>
              )}
            </Field>
            <Field label="Password" error={error}>
              {(id) => (
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-3" />
                  <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="pl-9" aria-invalid={Boolean(error)} />
                </div>
              )}
            </Field>
            <Button type="submit" size="lg" className="w-full">
              Sign in <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <div className="my-8 flex items-center gap-3 text-[0.72rem] font-semibold text-ink-3">
            <span className="h-px flex-1 bg-line" /> CHOOSE AN ACCOUNT <span className="h-px flex-1 bg-line" />
          </div>

          <div className="space-y-5 pb-10">
            {GROUPS.map((g) => (
              <div key={g.label}>
                <p className="flex items-center gap-2 text-[0.8rem] font-bold text-ink">
                  <g.icon className="h-4 w-4 text-brand" /> {g.label}
                  <span className="font-normal text-ink-3">· {g.blurb}</span>
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {users.filter(g.test).map((u) => (
                    <button key={u.id} onClick={() => enter(u)} className="group flex items-center gap-2.5 rounded-xl border border-line bg-card px-3 py-2.5 text-left shadow-card transition hover:-translate-y-px hover:border-brand/40">
                      <Avatar name={u.name} hue={u.hue} size={32} />
                      <span className="min-w-0">
                        <span className="block truncate text-[0.82rem] font-semibold text-ink group-hover:text-brand">{u.name}</span>
                        <span className="block truncate text-[0.7rem] text-ink-3">{isStaff(u) ? ROLE_LABEL[u.role] : u.title}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <p className="text-[0.72rem] text-ink-3">Each browser keeps its own private copy of the workspace. Passwords for every account: {PASSWORD}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A case as the team sees it: SLA clock, evidence and approvals at a glance. */
function ClaimSnapshot() {
  const rows: { icon: typeof Clock3; label: string; meta: string; tone: string }[] = [
    { icon: CheckCircle2, label: "Acknowledged", meta: "12 min after report", tone: "text-[#6fd3a8]" },
    { icon: FileSearch, label: "Invoice read · 1 field corrected", meta: "Total checked against the page", tone: "text-[#9cc3f5]" },
    { icon: ShieldCheck, label: "Review flag explained", meta: "Invoice number confirmed with repairer", tone: "text-[#f3c969]" },
    { icon: BadgeCheck, label: "Payment approved · four-eyes", meta: "Within authority £25,000", tone: "text-[#6fd3a8]" },
  ];
  return (
    <div className="max-w-md rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-sm">
      <div className="flex items-center justify-between">
        <div>
          <p className="font-mono text-[0.78rem] text-white/60">CLM-58071 · Motor</p>
          <p className="mt-0.5 text-[1.05rem] font-semibold text-white">Rear-end collision, Kirkstall Road</p>
        </div>
        <span className="rounded-full bg-[#0e7a5a]/30 px-2.5 py-0.5 text-[0.7rem] font-semibold text-[#8fe3bf] ring-1 ring-[#6fd3a8]/30">On track</span>
      </div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full w-[72%] rounded-full bg-gradient-to-r from-[#34c492] to-[#6fd3a8]" />
      </div>
      <p className="mt-1.5 text-[0.7rem] text-white/50">Decision due in 4 days · 3 of 3 required evidence items in</p>
      <ul className="mt-4 space-y-2.5">
        {rows.map((r) => (
          <li key={r.label} className="flex items-start gap-2.5">
            <r.icon className={`mt-0.5 h-4 w-4 shrink-0 ${r.tone}`} />
            <div>
              <p className="text-[0.82rem] font-medium text-white/90">{r.label}</p>
              <p className="text-[0.7rem] text-white/50">{r.meta}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
