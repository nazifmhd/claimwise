// Small, dependency-free helpers shared by the seed, the rules and the UI.

/** Deterministic PRNG (mulberry32) so every restore produces the same starting data. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => Math.floor(next() * (max - min + 1)) + min,
    pick: <T,>(arr: readonly T[]) => arr[Math.floor(next() * arr.length)],
    chance: (p: number) => next() < p,
    shuffle: <T,>(arr: T[]) => {
      const out = [...arr];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}
export type Rng = ReturnType<typeof rng>;

/** UUID v4 shaped id. Deterministic when a generator is passed (seed), random otherwise. */
export function uuid(r?: Rng): string {
  const rand = r ? r.next : Math.random;
  const hex = Array.from({ length: 32 }, () => Math.floor(rand() * 16).toString(16));
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const h = hex.join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const DAY = 86_400_000;

/* ── Workspace clock ──
   The workspace runs on its own clock: it starts at the seeded operations
   time (a working morning) and advances in real time from then on. Every
   rule, record and screen reads the time from here. */
let clockAnchor = 0;
let clockStart = 0;
export function setClock(anchorIso: string, startedAt: number) {
  clockAnchor = new Date(anchorIso).getTime();
  clockStart = startedAt;
}
export function clockNow(): Date {
  if (!clockAnchor) return new Date();
  return new Date(clockAnchor + (Date.now() - clockStart));
}
export const nowIso = () => clockNow().toISOString();

/** Minutes after local midnight. */
export function minutesOf(d: Date | string): number {
  const x = typeof d === "string" ? new Date(d) : d;
  return x.getHours() * 60 + x.getMinutes();
}
/** ISO timestamp for a date (YYYY-MM-DD) at a minute-of-day. */
export function atMinutes(date: string, minutes: number): string {
  const d = new Date(date + "T00:00:00");
  d.setMinutes(minutes);
  return d.toISOString();
}
export function fmtTime(s: string | Date | null | undefined): string {
  if (!s) return "—";
  const d = typeof s === "string" ? new Date(s) : s;
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}
export function gbp(n: number, digits = 2): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
}
export const round2 = (n: number) => Math.round(n * 100) / 100;
/** Stable small hash for deterministic per-record choices. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(d: Date | string, n: number): Date {
  const base = typeof d === "string" ? new Date(d.length === 10 ? d + "T00:00:00" : d) : d;
  return new Date(base.getTime() + n * DAY);
}

export function startOfWeek(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7; // Monday = 0
  return addDays(x, -dow);
}

export function daysBetween(a: string | Date, b: string | Date): number {
  const da = typeof a === "string" ? new Date(a.length === 10 ? a + "T00:00:00" : a) : a;
  const db = typeof b === "string" ? new Date(b.length === 10 ? b + "T00:00:00" : b) : b;
  return Math.round((db.getTime() - da.getTime()) / DAY);
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Same day-of-month n months later (clamped to the month's last day). */
export function addMonths(d: Date | string, n: number): Date {
  const base = typeof d === "string" ? new Date(d.length === 10 ? d + "T00:00:00" : d) : d;
  const y = base.getFullYear();
  const m = base.getMonth() + n;
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(base.getDate(), last), base.getHours(), base.getMinutes());
}
export const monthKey = (d: Date | string) => (typeof d === "string" ? d.slice(0, 7) : isoDate(d).slice(0, 7));
export function monthLabel(key: string, long = false): string {
  return new Date(key + "-01T00:00:00").toLocaleDateString("en-GB", { month: long ? "long" : "short", year: long ? "numeric" : undefined });
}
/** Rounds down to the penny, so a capped amount never exceeds its cap. */
export const floor2 = (n: number) => Math.floor(n * 100 + 1e-6) / 100;

export function hhmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function fmtDate(s: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }): string {
  if (!s) return "—";
  const d = new Date(s.length === 10 ? s + "T00:00:00" : s);
  return d.toLocaleDateString("en-GB", opts);
}

export function fmtDateTime(s: string | null | undefined): string {
  if (!s) return "—";
  const d = new Date(s);
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function relTime(s: string): string {
  const diff = clockNow().getTime() - new Date(s).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 0) {
    const ahead = -mins;
    if (ahead < 60) return `in ${ahead} min`;
    if (ahead < 1440) return `in ${Math.round(ahead / 60)} h`;
    return `in ${Math.round(ahead / 1440)} d`;
  }
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days} d ago`;
  return fmtDate(s);
}

export function money(n: number, currency = "GBP"): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
}
/** Whole-pound amounts stay short (£3,486); pence are shown when present (£3,486.50). */
export function gbpSmart(n: number): string {
  return Math.round(n * 100) % 100 === 0 ? money(n) : gbp(n);
}
/** Masks all but the last characters of an account number or sort code. */
export const mask = (s: string, keep = 4) => (s.length <= keep ? s : `${"•".repeat(Math.max(2, s.length - keep))}${s.slice(-keep)}`);

export function pct(n: number, digits = 0): string {
  return `${(Number.isFinite(n) ? n : 0).toFixed(digits)}%`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function sum(ns: number[]): number {
  return ns.reduce((a, b) => a + b, 0);
}

export function avg(ns: number[]): number {
  return ns.length ? sum(ns) / ns.length : 0;
}

export function groupBy<T, K extends string | number>(items: T[], key: (t: T) => K): Record<K, T[]> {
  const out = {} as Record<K, T[]>;
  for (const it of items) (out[key(it)] ??= []).push(it);
  return out;
}

export function byId<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map((i) => [i.id, i]));
}

export function toCsv(rows: Record<string, string | number | null | undefined>[]): string {
  if (!rows.length) return "";
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\n");
}

export function download(filename: string, content: string, type = "text/csv") {
  const blob = new Blob([content], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "401276", "40 12 76", "40-12-76" → "40-12-76"; anything else is returned trimmed. */
export function normSortCode(v: string): string {
  const d = v.replace(/[\s-]/g, "");
  return /^\d{6}$/.test(d) ? `${d.slice(0, 2)}-${d.slice(2, 4)}-${d.slice(4)}` : v.trim();
}

/** Pulls a UK sort code and 8-digit account number out of free text, however it's written. */
export function parseBank(text: string): { sortCode: string; account: string } | null {
  const sc = text.match(/(?<!\d)(\d{2})[\s-]?(\d{2})[\s-]?(\d{2})(?!\d)/);
  if (!sc) return null;
  const rest = text.slice(0, sc.index) + " " + text.slice(sc.index! + sc[0].length);
  const acct = rest.replace(/(\d)\s+(?=\d)/g, "$1").match(/(?<!\d)\d{8}(?!\d)/);
  if (!acct) return null;
  return { sortCode: `${sc[1]}-${sc[2]}-${sc[3]}`, account: acct[0] };
}
