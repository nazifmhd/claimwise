"use client";

import Link from "next/link";
import { ArrowRight, Car, CheckCircle2, Clock3, FileUp, Home as HomeIcon, MessageSquareText, Phone, Plane, ShieldCheck, Siren, Sparkles, Upload } from "lucide-react";
import { useStore } from "@/lib/store";
import { CLAIM_TYPES } from "@/lib/catalog";
import type { Product } from "@/lib/types";
import { Logo } from "@/components/providers";
import { AccountSwitcher } from "@/components/console-shell";

const STEPS = [
  { icon: MessageSquareText, title: "Tell us what happened", body: "In your own words. The First Notice Assistant picks out the details, asks only for what's missing and gives you a claim reference straight away." },
  { icon: Upload, title: "Send your evidence", body: "Photos, invoices, reports — upload them from your phone. You'll see exactly what's still needed and by when." },
  { icon: ShieldCheck, title: "A handler assesses it", body: "A named claims handler checks your policy and evidence and keeps you updated. People make every decision on your claim." },
  { icon: CheckCircle2, title: "We settle and tell you", body: "Once agreed, payment goes to you or your repairer and you're told as soon as it's sent." },
];

const PRODUCT_ICON: Record<Product, typeof Car> = { Motor: Car, Home: HomeIcon, Travel: Plane };

export default function Landing() {
  const st = useStore((s) => s.settings);
  const promises = [
    { k: `${st.acknowledgeHours} hours`, v: "to acknowledge your claim" },
    { k: `${st.firstContactDays} working days`, v: "for your handler to call" },
    { k: `${st.paymentDays} working days`, v: "to pay once approved" },
  ];
  const products: Product[] = ["Motor", "Home", "Travel"];

  return (
    <div className="min-h-dvh bg-paper">
      <header className="on-dark sticky top-0 z-40 border-b border-white/10 bg-nav/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" aria-label="Halden Mutual claims">
            <Logo dark sub="Claims" />
          </Link>
          <nav className="flex items-center gap-1.5">
            <a href="#how" className="hidden rounded-lg px-3 py-2 text-[0.85rem] font-medium text-white/75 hover:text-white sm:inline">
              How claims work
            </a>
            <a href="#emergency" className="hidden rounded-lg px-3 py-2 text-[0.85rem] font-medium text-white/75 hover:text-white sm:inline">
              Emergencies
            </a>
            <Link href="/signin" className="rounded-lg px-3 py-2 text-[0.85rem] font-semibold text-white hover:bg-white/10">
              Sign in
            </Link>
            <div className="hidden md:block">
              <AccountSwitcher light />
            </div>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section className="on-dark relative overflow-hidden bg-nav">
        <div className="dot-grid absolute inset-0 opacity-40" />
        <div className="absolute -top-48 right-[-10rem] h-[36rem] w-[36rem] rounded-full bg-[#1f4377] opacity-50 blur-3xl" />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-4 pt-16 pb-24 sm:px-6 lg:grid-cols-[1.15fr_1fr] lg:pt-24 lg:pb-32">
          <div>
            <p className="animate-rise inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[0.75rem] font-semibold text-white/85 ring-1 ring-white/15">
              <ShieldCheck className="h-3.5 w-3.5 text-[#6fd3a8]" /> Motor, home and travel claims
            </p>
            <h1 className="animate-rise mt-5 max-w-xl text-[2.5rem] leading-[1.08] font-semibold tracking-tight text-white sm:text-[3.3rem]">Something happened? Let&apos;s put it right.</h1>
            <p className="animate-rise mt-4 max-w-lg text-[1.05rem] leading-relaxed text-white/75">Report a claim in a few minutes, send your evidence from your phone and follow every step — with a named handler looking after you.</p>
            <div className="animate-rise mt-8 flex flex-wrap gap-3">
              <Link href="/signin?next=claim" className="inline-flex h-12 items-center gap-2 rounded-xl bg-[#34c492] px-5 text-[0.95rem] font-semibold text-[#06281c] shadow-pop transition hover:-translate-y-px hover:bg-[#46d3a1]">
                Make a claim <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/signin" className="inline-flex h-12 items-center gap-2 rounded-xl bg-white/10 px-5 text-[0.95rem] font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/15">
                Track a claim
              </Link>
            </div>
            <p className="mt-5 flex items-center gap-2 text-[0.85rem] text-white/60">
              <Phone className="h-4 w-4" /> Prefer to talk? Call {st.contactPhone}, 8am–8pm.
            </p>
          </div>

          <div className="animate-rise self-center rounded-2xl border border-white/10 bg-white/[0.05] p-5 backdrop-blur-sm">
            <p className="flex items-center gap-2 text-[0.8rem] font-semibold text-white/80">
              <Sparkles className="h-4 w-4 text-[#6fd3a8]" /> First Notice Assistant
            </p>
            <div className="mt-4 space-y-3 text-[0.88rem]">
              <p className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-[#2a5aa0] px-3.5 py-2 text-white">A van drove into the back of my car at the lights on Kirkstall Road this morning.</p>
              <div className="max-w-[92%] rounded-2xl rounded-bl-md bg-white/95 px-3.5 py-2.5 text-[#0f1b2d]">
                <p>Sorry to hear that. Here&apos;s what I have so far:</p>
                <ul className="mt-1 list-disc pl-5 text-[#44526a]">
                  <li>Accident or collision</li>
                  <li>Policy MTR-2026-104512 (Ford Puma)</li>
                  <li>Today, Kirkstall Road</li>
                </ul>
                <p className="mt-1.5">Was anyone hurt?</p>
              </div>
            </div>
            <p className="mt-4 text-[0.72rem] text-white/45">The assistant collects the details. A claims handler decides what&apos;s covered.</p>
          </div>
        </div>
      </section>

      {/* Service promises */}
      <section className="relative mx-auto -mt-10 max-w-6xl px-4 sm:px-6">
        <div className="grid gap-4 rounded-2xl border border-line bg-card p-5 shadow-card sm:grid-cols-3">
          {promises.map((p) => (
            <div key={p.v} className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-soft text-brand">
                <Clock3 className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[1.15rem] font-semibold text-ink">{p.k}</p>
                <p className="text-[0.82rem] text-ink-3">{p.v}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
        <p className="text-[0.72rem] font-bold tracking-[0.16em] text-brand uppercase">How claims work</p>
        <h2 className="mt-2 max-w-xl text-[1.9rem] font-semibold tracking-tight text-ink">Four steps, and you can see where you are at every one.</h2>
        <ol className="mt-10 grid gap-4 md:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative rounded-2xl border border-line bg-card p-5 shadow-card">
              <span className="font-mono text-[0.75rem] font-semibold text-ink-3">0{i + 1}</span>
              <s.icon className="mt-3 h-6 w-6 text-brand" />
              <p className="mt-3 font-semibold text-ink">{s.title}</p>
              <p className="mt-1.5 text-[0.86rem] leading-relaxed text-ink-2">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* What you'll need */}
      <section className="border-y border-line bg-card">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-[1.5rem] font-semibold tracking-tight text-ink">What you&apos;ll be asked for</h2>
          <p className="mt-1 text-[0.92rem] text-ink-2">Have these to hand if you can — you can always send them later.</p>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {products.map((p) => {
              const I = PRODUCT_ICON[p];
              return (
                <div key={p} className="rounded-2xl border border-line bg-raised p-5">
                  <p className="flex items-center gap-2 font-semibold text-ink">
                    <I className="h-5 w-5 text-brand" /> {p} claims
                  </p>
                  <ul className="mt-3 space-y-3">
                    {Object.values(CLAIM_TYPES)
                      .filter((t) => t.product === p)
                      .slice(0, 3)
                      .map((t) => (
                        <li key={t.key}>
                          <p className="text-[0.84rem] font-semibold text-ink">{t.label}</p>
                          <p className="text-[0.8rem] text-ink-3">{t.evidence.filter((e) => e.required).map((e) => e.label).join(" · ")}</p>
                        </li>
                      ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Emergencies */}
      <section id="emergency" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6">
        <div className="grid gap-4 rounded-2xl border border-rose/20 bg-rose-soft/60 p-6 md:grid-cols-[auto_1fr] md:items-center">
          <span className="grid h-12 w-12 place-items-center rounded-xl bg-rose text-white">
            <Siren className="h-6 w-6" />
          </span>
          <div>
            <p className="text-[1.05rem] font-semibold text-ink">If anyone is in danger, call 999 first.</p>
            <p className="mt-1 text-[0.9rem] text-ink-2">If you smell gas, leave the property and call the National Gas Emergency line on 0800 111 999. If water is pouring through a ceiling, turn off the stopcock and the electrics if it&apos;s safe. Then report the claim — we can arrange emergency help.</p>
          </div>
        </div>
      </section>

      <footer className="border-t border-line bg-card">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-[0.8rem] text-ink-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <Logo sub="Claims" />
          <p>
            {st.organisation} · {st.supportEmail} · {st.contactPhone}
          </p>
          <Link href="/signin" className="inline-flex items-center gap-1.5 font-semibold text-ink-2 hover:text-brand">
            <FileUp className="h-3.5 w-3.5" /> Staff sign in
          </Link>
        </div>
      </footer>
    </div>
  );
}
