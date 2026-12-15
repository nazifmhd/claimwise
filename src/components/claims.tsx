"use client";

// Claims building blocks shared by the console and the customer portal:
// SLA badges, the case timeline, photo evidence and the document facsimile.

import { useMemo, useState } from "react";
import { AlertTriangle, BadgePoundSterling, Bot, Camera, CheckCircle2, CircleDot, Clock3, FileText, Flag, MessageSquare, NotebookPen, Scale, UserRound, Wallet } from "lucide-react";
import type { Claim, ClaimEvent, DocumentRec, EventKind, PhotoScene } from "@/lib/types";
import { useStore } from "@/lib/store";
import { claimSla, type SlaState } from "@/lib/rules";
import { SCENE_LABEL } from "@/lib/docs";
import { fmtDateTime, relTime } from "@/lib/util";
import { Badge, cx, useNow } from "./ui";

/* ── SLA ── */

const SLA_TONE: Record<SlaState, "mint" | "amber" | "rose"> = { "On track": "mint", "Due soon": "amber", Breached: "rose", Met: "mint", Missed: "rose" };

export function SlaBadge({ claim, withLabel }: { claim: Claim; withLabel?: boolean }) {
  const s = useStore();
  const now = useNow(60_000);
  const { state, milestone } = claimSla(s, claim, now);
  return (
    <Badge tone={SLA_TONE[state]} dot>
      {withLabel && milestone ? `${milestone.label} · ` : ""}
      {state}
    </Badge>
  );
}

export function dueText(due: string, now: Date) {
  const ms = new Date(due).getTime() - now.getTime();
  const h = Math.round(Math.abs(ms) / 3_600_000);
  const span = h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
  return ms < 0 ? `${span} overdue` : `due in ${span}`;
}

/* ── Timeline ── */

const EVENT_ICON: Record<EventKind, typeof Clock3> = { status: CircleDot, note: NotebookPen, document: FileText, evidence: Camera, flag: Flag, decision: Scale, payment: Wallet, communication: MessageSquare, assignment: UserRound, ai: Bot, reserve: BadgePoundSterling };
const EVENT_TONE: Partial<Record<EventKind, string>> = { flag: "text-amber bg-amber-soft", decision: "text-violet bg-violet-soft", payment: "text-mint bg-mint-soft", evidence: "text-sky bg-sky-soft", ai: "text-brand bg-brand-soft" };

export function Timeline({ claimId, customerView, limit }: { claimId: string; customerView?: boolean; limit?: number }) {
  const events = useStore((s) => s.events);
  const users = useStore((s) => s.users);
  const list = useMemo(() => {
    const xs = events.filter((e) => e.claimId === claimId && (!customerView || e.customerVisible)).sort((a, b) => b.at.localeCompare(a.at));
    return limit ? xs.slice(0, limit) : xs;
  }, [events, claimId, customerView, limit]);
  if (!list.length) return <p className="text-sm text-ink-3">Nothing yet.</p>;
  return (
    <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[13px] before:w-px before:bg-line">
      {list.map((e: ClaimEvent) => {
        const I = EVENT_ICON[e.kind];
        const by = users.find((u) => u.id === e.by);
        return (
          <li key={e.id} className="relative flex gap-3">
            <span className={cx("relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full ring-4 ring-card", EVENT_TONE[e.kind] ?? "bg-paper-2 text-ink-2")}>
              <I className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 pt-0.5">
              <p className="text-[0.84rem] text-ink">{customerView ? customerText(e.text) : e.text}</p>
              <p className="mt-0.5 text-[0.72rem] text-ink-3">
                {fmtDateTime(e.at)} · {customerView ? (by?.role === "customer" ? "You" : by ? "Halden Mutual" : "Halden Mutual") : by ? by.name : "System"}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Timeline wording for the customer: no staff names or internal references. */
const customerText = (t: string) => t.replace(/ \(taken by [^)]+\)/, "").replace(/\s*\((APR|EV|DOC)-\d+\)/g, "");

/* ── Photo evidence ── */

export function PhotoArt({ scene, className }: { scene: PhotoScene; className?: string }) {
  const sky = "#cfd9e6";
  const g = (children: React.ReactNode, bg = "#dfe5ec") => (
    <svg viewBox="0 0 320 220" className={cx("h-full w-full", className)} role="img" aria-label={SCENE_LABEL[scene]}>
      <rect width="320" height="220" fill={bg} />
      {children}
    </svg>
  );
  const car = (paint: string, view: "rear" | "front" | "side") =>
    view === "side" ? (
      <>
        <rect y="150" width="320" height="70" fill="#8d96a3" />
        <path d="M40 150 L70 112 Q80 100 100 100 L200 100 Q222 100 238 114 L268 132 Q290 136 292 150 Z" fill={paint} />
        <path d="M84 112 L104 104 L150 104 L150 128 L78 128 Z M158 104 L198 104 Q214 104 226 116 L236 128 L158 128 Z" fill="#c9d6e3" opacity=".9" />
        <circle cx="94" cy="152" r="20" fill="#232a33" />
        <circle cx="94" cy="152" r="9" fill="#9aa4b1" />
        <circle cx="236" cy="152" r="20" fill="#232a33" />
        <circle cx="236" cy="152" r="9" fill="#9aa4b1" />
        <path d="M172 118 q8 10 2 22 q-6 8 4 14" fill="none" stroke="#2a2f36" strokeWidth="2.5" opacity=".6" />
        <ellipse cx="180" cy="134" rx="22" ry="12" fill="#000" opacity=".12" />
      </>
    ) : (
      <>
        <rect y="160" width="320" height="60" fill="#8d96a3" />
        <path d="M70 160 L80 104 Q86 86 110 84 L210 84 Q234 86 240 104 L250 160 Z" fill={paint} />
        <path d="M96 104 Q100 92 116 92 L204 92 Q220 92 224 104 L228 118 L92 118 Z" fill="#c9d6e3" opacity=".9" />
        <rect x="70" y="130" width="180" height="34" rx="8" fill={paint} />
        <rect x="132" y="138" width="56" height="16" rx="2" fill="#f2f2ea" stroke="#444" strokeWidth="1" />
        <rect x="76" y="126" width="34" height="12" rx="3" fill={view === "rear" ? "#c0392b" : "#f4f1d0"} />
        <rect x="210" y="126" width="34" height="12" rx="3" fill={view === "rear" ? "#c0392b" : "#f4f1d0"} />
        {view === "rear" && (
          <>
            <path d="M150 128 l14 6 l-6 10 l16 4" fill="none" stroke="#1f242b" strokeWidth="2.5" opacity=".65" />
            <ellipse cx="166" cy="140" rx="30" ry="12" fill="#000" opacity=".14" />
          </>
        )}
        <rect x="64" y="160" width="26" height="16" rx="4" fill="#232a33" />
        <rect x="230" y="160" width="26" height="16" rx="4" fill="#232a33" />
      </>
    );
  switch (scene) {
    case "car-rear":
      return g(car("#3a5a8c", "rear"), sky);
    case "car-front":
      return g(car("#7a2e2e", "front"), sky);
    case "car-side":
      return g(car("#4b5563", "side"), sky);
    case "windscreen":
      return g(
        <>
          <path d="M30 190 L70 40 Q160 20 250 40 L290 190 Z" fill="#9fb5cc" />
          <path d="M160 110 l-40 -30 M160 110 l50 -40 M160 110 l-60 40 M160 110 l70 30 M160 110 l8 60 M160 110 l-14 -60" stroke="#f8fbff" strokeWidth="1.6" />
          <circle cx="160" cy="110" r="5" fill="#f8fbff" />
        </>,
        "#5c6672",
      );
    case "ceiling-leak":
      return g(
        <>
          <rect width="320" height="120" fill="#efece6" />
          <rect y="120" width="320" height="100" fill="#d8d2c6" />
          <ellipse cx="170" cy="50" rx="70" ry="28" fill="#b49a6a" opacity=".55" />
          <ellipse cx="170" cy="50" rx="44" ry="16" fill="#8f7445" opacity=".5" />
          <path d="M168 70 q-4 10 0 16 q4 -6 0 -16" fill="#7aa6c9" />
          <path d="M176 96 q-4 10 0 16 q4 -6 0 -16" fill="#7aa6c9" />
          <ellipse cx="172" cy="190" rx="40" ry="8" fill="#7aa6c9" opacity=".5" />
        </>,
      );
    case "kitchen-water":
      return g(
        <>
          <rect width="320" height="110" fill="#e9e4da" />
          <rect x="20" y="40" width="280" height="70" fill="#f6f4ef" stroke="#c9c1b2" />
          <rect y="110" width="320" height="110" fill="#b9aa8f" />
          <path d="M0 150 Q80 130 160 152 T320 146 L320 220 L0 220 Z" fill="#7aa6c9" opacity=".45" />
        </>,
      );
    case "fence-down":
      return g(
        <>
          <rect y="140" width="320" height="80" fill="#7c9a5c" />
          {[20, 70, 120].map((x) => (
            <rect key={x} x={x} y="60" width="44" height="82" fill="#9b7650" stroke="#6b4f33" />
          ))}
          <g transform="rotate(68 200 140)">
            <rect x="170" y="60" width="44" height="82" fill="#9b7650" stroke="#6b4f33" />
          </g>
          <g transform="rotate(80 255 140)">
            <rect x="225" y="60" width="44" height="82" fill="#8a6847" stroke="#6b4f33" />
          </g>
          <rect x="164" y="96" width="6" height="46" fill="#5a4129" transform="rotate(25 167 140)" />
        </>,
        sky,
      );
    case "roof-tiles":
      return g(
        <>
          <path d="M20 160 L160 50 L300 160 Z" fill="#7d4a3a" />
          {Array.from({ length: 6 }, (_, i) => (
            <path key={i} d={`M${40 + i * 6} ${150 - i * 16} L${280 - i * 6} ${150 - i * 16}`} stroke="#5e3428" strokeWidth="2" />
          ))}
          <path d="M150 90 l26 0 l0 22 l-26 0 Z" fill="#2c2f36" />
          <rect x="40" y="160" width="240" height="60" fill="#d6cfc2" />
        </>,
        sky,
      );
    case "broken-window":
      return g(
        <>
          <rect x="70" y="30" width="180" height="160" fill="#efece6" stroke="#bdb6a8" strokeWidth="6" />
          <rect x="82" y="42" width="156" height="136" fill="#9fb5cc" />
          <path d="M160 110 L120 60 M160 110 L215 70 M160 110 L105 160 M160 110 L220 170 M160 110 L170 45" stroke="#f8fbff" strokeWidth="2" />
          <path d="M140 95 L160 110 L150 130 Z" fill="#3c4652" />
        </>,
      );
    case "suitcase":
      return g(
        <>
          <rect x="90" y="60" width="140" height="120" rx="12" fill="#2f4d6e" />
          <rect x="135" y="44" width="50" height="18" rx="6" fill="none" stroke="#1e3248" strokeWidth="6" />
          <path d="M120 80 l20 30 l-10 20" stroke="#cfd9e6" strokeWidth="2" fill="none" />
        </>,
      );
    case "laptop":
      return g(
        <>
          <rect x="70" y="40" width="180" height="116" rx="8" fill="#262b33" />
          <rect x="80" y="50" width="160" height="96" fill="#5a6b80" />
          <path d="M120 70 L150 100 L135 130 M150 100 L200 80 M150 100 L190 140" stroke="#e8eef5" strokeWidth="1.6" />
          <path d="M50 160 L270 160 L284 176 L36 176 Z" fill="#9aa3ae" />
        </>,
      );
    case "receipt-photo":
      return g(
        <>
          <rect width="320" height="220" fill="#a89276" />
          <g transform="rotate(-12 130 110)">
            <rect x="90" y="96" width="70" height="30" rx="8" fill="#20252c" />
            <rect x="160" y="104" width="44" height="12" rx="3" fill="#c9ccd1" />
          </g>
          <g transform="rotate(10 210 130)">
            <rect x="170" y="120" width="70" height="30" rx="8" fill="#20252c" />
            <rect x="240" y="128" width="44" height="12" rx="3" fill="#c9ccd1" />
          </g>
        </>,
      );
  }
}

/* ── Document facsimile ── */

/** The page as sent, or the OCR text layer the extractor read. Handwritten answers render in pen; the active quote is highlighted. */
export function DocViewer({ doc, quote, low, className }: { doc: DocumentRec; quote?: string | null; low?: boolean; className?: string }) {
  const hasOcr = Boolean(doc.ocr) && doc.ocr !== doc.text;
  const [layer, setLayer] = useState<"page" | "ocr">("page");
  if (doc.photo || doc.dataUrl) {
    return (
      <div className={cx("overflow-hidden rounded-xl border border-line bg-nav", className)}>
        <div className="relative aspect-[16/11]">
          {doc.dataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={doc.dataUrl} alt={doc.title} className="h-full w-full object-contain" />
          ) : (
            <PhotoArt scene={doc.photo!.scene} />
          )}
          {doc.photo && (
            <span className="absolute right-2 bottom-2 rounded-md bg-black/60 px-2 py-1 font-mono text-[0.68rem] text-white">
              {doc.filename} · taken {fmtDateTime(doc.photo.taken)}
            </span>
          )}
        </div>
        {doc.photo && <pre className="bg-[#0f1b2d] px-3 py-2 font-mono text-[0.68rem] whitespace-pre-wrap text-white/70">{doc.ocr}</pre>}
      </div>
    );
  }
  if (!doc.readable)
    return (
      <div className={cx("grid place-items-center rounded-xl border border-dashed border-line bg-paper-2 p-10 text-center", className)}>
        <div>
          <AlertTriangle className="mx-auto h-6 w-6 text-amber" />
          <p className="mt-2 text-sm font-semibold text-ink">{doc.filename}</p>
          <p className="mt-1 text-[0.8rem] text-ink-3">This file type has no text layer, so it can&apos;t be read automatically. Key the values in from the original.</p>
        </div>
      </div>
    );
  const text = layer === "ocr" && hasOcr ? doc.ocr : doc.text;
  const lines = text.split("\n");
  // On the page view the quote may contain an OCR misread: fall back to the field label.
  const target = quote ? (text.includes(quote) ? quote : quote.split(":")[0] + ":") : null;
  return (
    <div className={className}>
      {hasOcr && (
        <div className="mb-2 flex items-center gap-1 rounded-lg bg-paper-2 p-1 text-[0.72rem] font-semibold">
          {(["page", "ocr"] as const).map((l) => (
            <button key={l} onClick={() => setLayer(l)} className={cx("flex-1 rounded-md px-2 py-1 transition", layer === l ? "bg-card text-ink shadow-card" : "text-ink-3 hover:text-ink")}>
              {l === "page" ? "Page" : "Text the extractor read"}
            </button>
          ))}
        </div>
      )}
      <div className={cx("doc-page overflow-x-auto rounded-sm px-6 py-5", doc.scanned && "scanned")}>
        {lines.map((line, i) => (
          <DocLine key={i} line={line} target={target} low={low} first={i === 0} />
        ))}
      </div>
    </div>
  );
}

function DocLine({ line, target, low, first }: { line: string; target: string | null; low?: boolean; first: boolean }) {
  const mark = (t: string) => {
    if (!target || !t.includes(target)) return <>{t}</>;
    if (target.endsWith(":")) {
      // Highlight the rest of the line after the label
      const at = t.indexOf(target) + target.length;
      return (
        <>
          {t.slice(0, at)}
          <mark className={cx("quote", low && "low")}>{t.slice(at)}</mark>
        </>
      );
    }
    const at = t.indexOf(target);
    return (
      <>
        {t.slice(0, at)}
        <mark className={cx("quote", low && "low")}>{target}</mark>
        {t.slice(at + target.length)}
      </>
    );
  };
  const hand = line.indexOf("✎ ");
  if (hand >= 0) {
    // Handwritten answers (may be more than one on a line)
    const parts = line.split(/✎ /);
    return (
      <div className="min-h-[1.65em]">
        {parts.map((p, i) => (i === 0 ? <span key={i}>{mark(p)}</span> : <span key={i} className="hand">{mark(p)}</span>))}
      </div>
    );
  }
  return <div className={cx("min-h-[1.65em]", first && "font-semibold tracking-wide")}>{mark(line)}</div>;
}

export function ConfidenceBar({ value, threshold }: { value: number; threshold: number }) {
  const pct = Math.round(value * 100);
  const tone = value >= threshold ? "bg-mint" : value >= 0.6 ? "bg-amber" : "bg-rose";
  return (
    <span className="inline-flex items-center gap-1.5" title={`Confidence ${pct}% (review below ${Math.round(threshold * 100)}%)`}>
      <span className="relative h-1.5 w-12 overflow-hidden rounded-full bg-line-2">
        <span className={cx("absolute inset-y-0 left-0 rounded-full", tone)} style={{ width: `${pct}%` }} />
      </span>
      <span className={cx("tabular text-[0.7rem] font-semibold", value >= threshold ? "text-mint" : value >= 0.6 ? "text-amber" : "text-rose")}>{pct}%</span>
    </span>
  );
}

export function Done({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-[0.78rem] font-semibold text-mint">
      <CheckCircle2 className="h-3.5 w-3.5" /> {children}
    </span>
  );
}

export { relTime };
