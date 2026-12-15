"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Activity, BadgePoundSterling, BarChart3, Bot, ChevronDown, FileClock, FileStack, LayoutDashboard, LogOut, Menu, MessageSquare, Search, Settings, ShieldAlert, ShieldCheck, Sparkles, UserRound, Users, X } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { can, isStaff, ROLE_HOME, ROLE_LABEL, type Permission } from "@/lib/rbac";
import { AGENTS } from "@/lib/ai/agents";
import { isOpen, typeLabel } from "@/lib/rules";
import { relTime } from "@/lib/util";
import type { ClaimState, User } from "@/lib/types";
import { Avatar, Badge, cx, Drawer, EmptyState, Kbd, PermissionDenied, StatusBadge, toast, useNow } from "./ui";
import { Logo, LogoMark } from "./providers";
import { AiStatusBadge } from "./assistant";

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  perm: Permission;
  badge?: (s: ClaimState, me: User, now: Date) => number;
}
const GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "",
    items: [{ href: "/console", label: "Command centre", icon: LayoutDashboard, perm: "dashboard.view" }],
  },
  {
    label: "Claims",
    items: [
      { href: "/console/claims", label: "Claims", icon: FileStack, perm: "claims.view", badge: (s, me) => s.claims.filter((c) => c.status === "New" && (me.role === "handler" ? c.handlerId === me.id : me.role === "manager" ? !c.handlerId || !c.acknowledgedAt : false)).length },
      { href: "/console/review", label: "Review queue", icon: ShieldAlert, perm: "flags.view", badge: (s, me) => (me.role === "compliance" ? s.approvals.filter((a) => a.route === "compliance" && a.status === "Pending").length : s.flags.filter((f) => f.status === "Open" && (me.role !== "handler" || s.claims.find((c) => c.id === f.claimId)?.handlerId === me.id)).length) },
      { href: "/console/payments", label: "Payments", icon: BadgePoundSterling, perm: "payments.view", badge: (s, me) => (me.authority > 0 ? s.payments.filter((p) => p.status === "Pending approval" && p.createdBy !== me.id && p.amount <= me.authority).length : 0) },
    ],
  },
  {
    label: "Customers",
    items: [
      { href: "/console/customers", label: "Customers", icon: Users, perm: "customers.view" },
      { href: "/console/policies", label: "Policies", icon: ShieldCheck, perm: "customers.view" },
      { href: "/console/messages", label: "Messages", icon: MessageSquare, perm: "comms.view", badge: (s) => s.comms.filter((m) => m.direction === "In" && m.status === "Received").length },
    ],
  },
  {
    label: "Oversight",
    items: [
      { href: "/console/reports", label: "Reports", icon: BarChart3, perm: "reports.view" },
      { href: "/console/ai", label: "AI assistants", icon: Bot, perm: "ai.runs.view", badge: (s) => s.aiRuns.filter((r) => r.approval === "pending").length },
      { href: "/console/audit", label: "Audit & access", icon: FileClock, perm: "audit.view" },
      { href: "/console/settings", label: "Settings", icon: Settings, perm: "settings.manage" },
    ],
  },
];
const ALL = GROUPS.flatMap((g) => g.items);

const isActive = (pathname: string, href: string) => (href === "/console" ? pathname === "/console" : pathname.startsWith(href));

export function ConsoleShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileNav, setMobileNav] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [search, setSearch] = useState(false);

  useEffect(() => {
    if (!me) router.replace("/signin");
    else if (!isStaff(me)) router.replace(ROLE_HOME[me.role]);
  }, [me, router]);
  useEffect(() => setMobileNav(false), [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  if (!me || !isStaff(me)) return null;

  return (
    <div className="min-h-dvh lg:pl-[248px]">
      <Sidebar />
      <TopBar onMenu={() => setMobileNav(true)} onAi={() => setAiOpen(true)} onSearch={() => setSearch(true)} />
      {mobileNav && <MobileNav onClose={() => setMobileNav(false)} />}
      <main className="canvas-wash min-w-0 px-4 pt-6 pb-24 sm:px-6 lg:px-8">{children}</main>
      <AiActivityDrawer open={aiOpen} onClose={() => setAiOpen(false)} />
      <QuickSearch open={search} onClose={() => setSearch(false)} />
    </div>
  );
}

function useNav() {
  const me = useMe()!;
  const state = useStore();
  const now = useNow(60_000);
  return GROUPS.map((g) => ({ label: g.label, items: g.items.filter((i) => can(me, i.perm)).map((i) => ({ ...i, n: i.badge?.(state, me, now) ?? 0 })) })).filter((g) => g.items.length);
}

function NavList({ dense }: { dense?: boolean }) {
  const pathname = usePathname();
  const groups = useNav();
  return (
    <nav className="space-y-5">
      {groups.map((g) => (
        <div key={g.label || "home"}>
          {g.label && <p className="mb-1.5 px-3 text-[0.62rem] font-bold tracking-[0.16em] text-white/40 uppercase">{g.label}</p>}
          <ul className="space-y-0.5">
            {g.items.map((i) => {
              const active = isActive(pathname, i.href);
              return (
                <li key={i.href}>
                  <Link href={i.href} aria-current={active ? "page" : undefined} className={cx("group flex items-center gap-3 rounded-xl px-3 text-[0.85rem] font-semibold transition", dense ? "py-2" : "py-[0.5rem]", active ? "bg-white/[0.09] text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]" : "text-white/65 hover:bg-white/[0.05] hover:text-white")}>
                    <i.icon className={cx("h-[1.05rem] w-[1.05rem]", active ? "text-[#6fd3a8]" : "text-white/45 group-hover:text-white/75")} />
                    <span className="flex-1">{i.label}</span>
                    {i.n > 0 && <span className="min-w-5 rounded-full bg-accent px-1.5 text-center text-[0.65rem] leading-5 font-bold text-white tabular-nums">{i.n > 99 ? "99+" : i.n}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Sidebar() {
  const me = useMe()!;
  return (
    <aside className="on-dark fixed inset-y-0 left-0 z-50 hidden w-[248px] flex-col bg-nav lg:flex" aria-label="Main">
      <div className="dot-grid pointer-events-none absolute inset-0 opacity-40" />
      <Link href="/console" className="relative px-5 pt-5 pb-6" aria-label="Command centre">
        <Logo dark sub="ClaimWise claims operations" />
      </Link>
      <div className="nav-scroll relative flex-1 overflow-y-auto px-3 pb-4">
        <NavList />
      </div>
      <div className="relative border-t border-white/10 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <Avatar name={me.name} hue={me.hue} size={32} />
          <div className="min-w-0">
            <p className="truncate text-[0.8rem] font-semibold text-white">{me.name}</p>
            <p className="truncate text-[0.68rem] text-white/50">{ROLE_LABEL[me.role]}</p>
          </div>
        </div>
      </div>
    </aside>
  );
}

function TopBar({ onMenu, onAi, onSearch }: { onMenu: () => void; onAi: () => void; onSearch: () => void }) {
  const pathname = usePathname();
  const pending = useStore((s) => s.aiRuns.filter((r) => r.approval === "pending").length);
  const now = useNow();
  const title = ALL.filter((i) => isActive(pathname, i.href)).sort((a, b) => b.href.length - a.href.length)[0]?.label ?? "Workspace";
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/85 backdrop-blur-md">
      <div className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:px-8">
        <button className="rounded-lg p-2 text-ink-2 hover:bg-paper-2 lg:hidden" onClick={onMenu} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <Link href="/console" className="flex items-center gap-2 lg:hidden" aria-label="Command centre">
          <LogoMark size={28} />
        </Link>
        <div className="hidden min-w-0 items-center gap-2 sm:flex">
          <span className="text-[0.82rem] font-semibold text-ink-3">Halden Mutual</span>
          <span className="text-line">/</span>
          <span className="truncate text-[0.85rem] font-bold text-ink">{title}</span>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <span className="hidden text-[0.78rem] font-medium text-ink-3 xl:inline">{now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</span>
          <button onClick={onSearch} className="hidden h-9 w-64 items-center gap-2 rounded-xl border border-line bg-card px-3 text-[0.8rem] text-ink-3 shadow-card transition hover:border-ink-3/30 hover:text-ink md:flex" aria-label="Search">
            <Search className="h-3.5 w-3.5" /> <span className="flex-1 text-left">Search claims, customers…</span>
            <span className="rounded bg-paper-2 px-1.5 text-[0.65rem] font-semibold">Ctrl K</span>
          </button>
          <button onClick={onSearch} className="rounded-lg p-2 text-ink-2 hover:bg-paper-2 md:hidden" aria-label="Search">
            <Search className="h-4 w-4" />
          </button>
          <div className="hidden 2xl:block">
            <AiStatusBadge />
          </div>
          <button onClick={onAi} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-[0.8rem] font-semibold text-ink-2 shadow-card hover:text-ink">
            <Activity className="h-3.5 w-3.5 text-brand" />
            <span className="hidden sm:inline">AI activity</span>
            {pending > 0 && <span className="rounded-full bg-accent px-1.5 text-[0.65rem] font-bold text-white tabular-nums">{pending}</span>}
          </button>
          <AccountSwitcher />
        </div>
      </div>
    </header>
  );
}

function MobileNav({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[70] lg:hidden">
      <div className="animate-fade absolute inset-0 bg-[#0c1a30]/50" onClick={onClose} />
      <aside className="on-dark animate-rise absolute inset-y-0 left-0 flex w-[17rem] flex-col bg-nav p-3 shadow-pop">
        <div className="flex items-center justify-between px-2 py-2">
          <Logo dark />
          <button className="rounded-lg p-1.5 text-white/60 hover:bg-white/5" onClick={onClose} aria-label="Close menu">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="scroll-thin mt-4 overflow-y-auto">
          <NavList dense />
        </div>
      </aside>
    </div>
  );
}

/* ───────── Search ───────── */

type Hit = { id: string; kind: "Claim" | "Customer" | "Policy"; title: string; sub: string; href: string; status: string };

function QuickSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const s = useStore();
  const me = useMe();
  const router = useRouter();
  useEffect(() => {
    if (open) setQ("");
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  const results = useMemo<Hit[]>(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2 || !me) return [];
    const out: Hit[] = [];
    const nm = (id: string) => s.customers.find((c) => c.id === id);
    if (can(me, "claims.view"))
      for (const c of s.claims.filter((x) => !x.deletedAt)) {
        const cu = nm(c.customerId);
        const p = s.policies.find((x) => x.id === c.policyId);
        if (`${c.ref} ${cu?.name} ${p?.ref} ${c.vehicleReg ?? ""} ${c.vehicleReg?.replace(/\s/g, "") ?? ""}`.toLowerCase().includes(t)) out.push({ id: c.id, kind: "Claim", title: `${c.ref} · ${typeLabel(c.type)}`, sub: `${cu?.name} · ${p?.ref}`, href: `/console/claims/${c.ref}`, status: c.status });
      }
    if (can(me, "customers.view")) {
      for (const c of s.customers.filter((x) => `${x.ref} ${x.name} ${x.email} ${x.phone} ${x.address.postcode}`.toLowerCase().includes(t)).slice(0, 6)) out.push({ id: c.id, kind: "Customer", title: c.name, sub: `${c.ref} · ${c.address.town} ${c.address.postcode}`, href: `/console/customers/${c.ref}`, status: s.claims.some((x) => x.customerId === c.id && isOpen(x)) ? "Open" : "Active" });
      for (const p of s.policies.filter((x) => `${x.ref} ${x.vehicle?.reg ?? ""} ${x.vehicle?.reg.replace(/\s/g, "") ?? ""}`.toLowerCase().includes(t)).slice(0, 5)) out.push({ id: p.id, kind: "Policy", title: p.ref, sub: `${nm(p.customerId)?.name} · ${p.product}${p.vehicle ? ` · ${p.vehicle.reg}` : ""}`, href: `/console/policies?policy=${p.ref}`, status: p.status });
    }
    return out.slice(0, 14);
  }, [q, s, me]);
  if (!open) return null;
  const icon = { Claim: FileStack, Customer: Users, Policy: ShieldCheck };
  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center p-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search">
      <div className="animate-fade absolute inset-0 bg-[#0c1a30]/50" onClick={onClose} />
      <div className="animate-rise relative w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-card shadow-pop">
        <div className="flex items-center gap-2 border-b border-line-2 px-4">
          <Search className="h-4 w-4 text-ink-3" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search claims, customers, policies or registrations…" className="h-13 flex-1 bg-transparent py-4 text-[0.95rem] text-ink outline-none placeholder:text-ink-3" />
          <Kbd>Esc</Kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-2">
          {q.trim().length >= 2 && results.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-3">No matches</li>}
          {q.trim().length < 2 && <li className="px-3 py-6 text-center text-sm text-ink-3">Try a claim (CLM-58001), a policy (MTR-2026-104512), a registration (LB21 KXR) or a name</li>}
          {results.map((r) => {
            const I = icon[r.kind];
            return (
              <li key={r.kind + r.id}>
                <button
                  onClick={() => {
                    router.push(r.href);
                    onClose();
                  }}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition hover:bg-paper-2"
                >
                  <span className="grid h-[30px] w-[30px] place-items-center rounded-lg bg-brand-soft text-brand">
                    <I className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{r.title}</span>
                    <span className="block truncate text-[0.75rem] text-ink-3">{r.sub}</span>
                  </span>
                  <StatusBadge status={r.status} />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/* ───────── Account switcher ───────── */

export function AccountSwitcher({ light }: { light?: boolean }) {
  const me = useMe();
  const users = useStore((s) => s.users);
  const signIn = useStore((s) => s.signIn);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const groups = useMemo(
    () => [
      { label: "Claims operations", users: users.filter((u) => isStaff(u)) },
      { label: "Customers", users: users.filter((u) => u.role === "customer") },
    ],
    [users],
  );
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className={cx("flex items-center gap-2 rounded-xl py-1 pr-2 pl-1 transition", light ? "border border-line bg-card shadow-card hover:border-ink-3/30" : "hover:bg-paper-2")} aria-expanded={open} aria-haspopup="menu" data-tour="account">
        {me ? <Avatar name={me.name} hue={me.hue} size={28} /> : <UserRound className="h-7 w-7 p-1 text-ink-3" />}
        <span className="hidden max-w-36 truncate text-[0.8rem] font-semibold text-ink md:inline">{me?.name ?? "Sign in"}</span>
        <ChevronDown className="h-3.5 w-3.5 text-ink-3" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div role="menu" className="animate-rise absolute top-11 right-0 z-50 w-80 rounded-2xl border border-line bg-card p-2 text-ink shadow-pop">
            <p className="px-2.5 pt-1.5 pb-2 text-[0.7rem] font-semibold text-ink-3">Switch account</p>
            <div className="scroll-thin max-h-[62vh] overflow-y-auto">
              {groups.map((g) => (
                <div key={g.label} className="mb-1">
                  <p className="px-2.5 py-1 text-[0.62rem] font-bold tracking-[0.12em] text-ink-3 uppercase">{g.label}</p>
                  {g.users.map((u) => (
                    <button
                      key={u.id}
                      role="menuitem"
                      onClick={() => {
                        signIn(u.id);
                        setOpen(false);
                        router.push(ROLE_HOME[u.role]);
                        toast.info(`Signed in as ${u.name} · ${ROLE_LABEL[u.role]}`);
                      }}
                      className={cx("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-paper-2", me?.id === u.id && "bg-brand-tint")}
                    >
                      <Avatar name={u.name} hue={u.hue} size={28} />
                      <span className="min-w-0">
                        <span className="block truncate text-[0.8rem] font-semibold text-ink">{u.name}</span>
                        <span className="block truncate text-[0.7rem] text-ink-3">{u.title}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
            {me && (
              <div className="mt-1 border-t border-line-2 pt-1">
                <button
                  onClick={() => {
                    signIn(null);
                    setOpen(false);
                    router.push("/");
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[0.8rem] font-semibold text-ink-2 hover:bg-paper-2"
                >
                  <LogOut className="h-4 w-4" /> Sign out
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ───────── AI activity ───────── */

export const KIND_LABEL = { suggestion: { t: "Suggestion", tone: "sky" }, draft: { t: "Hand-off", tone: "amber" }, completed: { t: "Completed action", tone: "mint" }, "awaiting-approval": { t: "Awaiting approval", tone: "violet" } } as const;

export function AiActivityDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const runs = useStore((s) => s.aiRuns);
  const users = useStore((s) => s.users);
  const me = useMe();
  const [filter, setFilter] = useState<"mine" | "all" | "pending">("mine");
  const scoped = can(me, "ai.runs.view") ? runs : runs.filter((r) => r.actorId === me?.id);
  const list = scoped.filter((r) => (filter === "pending" ? r.approval === "pending" : filter === "mine" ? r.actorId === me?.id : true));
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={
        <div>
          <p className="flex items-center gap-1.5 font-bold text-ink">
            <Sparkles className="h-4 w-4 text-brand" /> AI activity
          </p>
          <p className="text-[0.75rem] text-ink-3">Suggestions, hand-offs and approvals — each with its trace.</p>
        </div>
      }
    >
      <div className="flex gap-1.5 border-b border-line-2 px-5 py-2.5">
        {(["mine", ...(can(me, "ai.runs.view") ? (["all"] as const) : []), "pending"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={cx("rounded-md px-2.5 py-1 text-[0.75rem] font-semibold", filter === f ? "bg-brand-soft text-brand" : "text-ink-3 hover:bg-paper-2")}>
            {f === "mine" ? "My runs" : f === "all" ? "Everyone" : `Awaiting approval (${scoped.filter((r) => r.approval === "pending").length})`}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <EmptyState icon={<Bot className="h-5 w-5" />} title={filter === "pending" ? "Nothing awaiting approval" : "No AI runs yet"} body="Ask any assistant a question and it will appear here with its trace, sources and status." />
      ) : (
        <ul className="divide-y divide-line-2">
          {list.slice(0, 60).map((r) => {
            const k = KIND_LABEL[r.kind];
            const actor = users.find((u) => u.id === r.actorId);
            return (
              <li key={r.id} className="px-5 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[0.8rem] font-bold text-ink">{AGENTS[r.agent].name}</p>
                  <span className="text-[0.7rem] text-ink-3">{relTime(r.createdAt)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-[0.8rem] text-ink-2">“{r.prompt}”</p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge tone={k.tone}>{k.t}</Badge>
                  <Badge tone={r.mode === "live" ? "brand" : "slate"}>{r.mode === "live" ? "AI" : "Rules engine"}</Badge>
                  {r.validation === "repaired" && <Badge tone="amber">Guard applied</Badge>}
                  {r.approval === "approved" && <Badge tone="mint">Approved</Badge>}
                  {r.approval === "dismissed" && <Badge tone="neutral">Dismissed</Badge>}
                  <span className="text-[0.7rem] text-ink-3">{actor?.name ?? "—"}</span>
                </div>
                {r.approval === "pending" && <p className="mt-2 text-[0.72rem] text-ink-3">Review and approve it where it was created — nothing has changed yet.</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Drawer>
  );
}

/** Page-level permission gate (the service layer enforces the same rules again). */
export function Guard({ perm, what, children }: { perm: Permission; what: string; children: ReactNode }) {
  const me = useMe();
  const log = useStore((s) => s.log);
  const allowed = can(me, perm);
  useEffect(() => {
    if (me && !allowed) log("access.denied", "page", `${me.name} was blocked from ${what} (${perm})`);
  }, [me, allowed, log, perm, what]);
  if (!allowed) return <PermissionDenied what={what} />;
  return <>{children}</>;
}
