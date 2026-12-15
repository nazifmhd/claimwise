"use client";

import { useState } from "react";
import { Bot, Check, CheckCheck, FileImage, FileQuestion, FileText, Pencil, ScanLine, UploadCloud, X } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { claimDocs, isOpen, userName } from "@/lib/rules";
import { runAgent } from "@/lib/ai/client";
import { fmtDateTime, relTime } from "@/lib/util";
import type { Claim, DocumentRec, ExtractedField } from "@/lib/types";
import { Badge, Button, Callout, Card, cx, done, EmptyState, Input, StatusBadge, toast } from "@/components/ui";
import { ConfidenceBar, DocViewer } from "@/components/claims";
import { UploadModal } from "@/components/upload";

export function Documents({ claim: c, docRef, setDocRef }: { claim: Claim; docRef: string | null; setDocRef: (r: string) => void }) {
  const s = useStore();
  const me = useMe()!;
  const docs = claimDocs(s, c.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const doc = docs.find((d) => d.ref === docRef) ?? docs.find((d) => d.extraction && !d.extraction.reviewedAt) ?? docs.find((d) => d.readable && !d.photo && !d.extraction) ?? docs[0];
  const [upload, setUpload] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const work = can(me, "claims.work") && isOpen(c);

  return (
    <div className="grid gap-5 xl:grid-cols-[22rem_1fr]">
      <Card className="self-start">
        <div className="flex items-center justify-between border-b border-line-2 px-4 py-3">
          <p className="text-[0.86rem] font-semibold text-ink">{docs.length} documents</p>
          {work && (
            <Button size="sm" variant="secondary" icon={<UploadCloud className="h-3.5 w-3.5" />} onClick={() => setUpload(true)}>
              Add
            </Button>
          )}
        </div>
        {docs.length === 0 ? (
          <p className="px-4 py-8 text-center text-[0.82rem] text-ink-3">Nothing uploaded yet.</p>
        ) : (
          <ul className="scroll-thin max-h-[40rem] divide-y divide-line-2 overflow-y-auto">
            {docs.map((d) => {
              const st = docState(d);
              return (
                <li key={d.id}>
                  <button onClick={() => { setDocRef(d.ref); setActive(null); }} className={cx("flex w-full items-center gap-3 px-4 py-2.5 text-left transition", d.id === doc?.id ? "bg-brand-tint" : "hover:bg-paper")}>
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-paper text-ink-3">{d.photo || d.dataUrl ? <FileImage className="h-4 w-4" /> : d.readable ? <FileText className="h-4 w-4" /> : <FileQuestion className="h-4 w-4" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 block text-[0.82rem] leading-snug font-semibold text-ink">{d.title}</span>
                      <span className="block text-[0.7rem] text-ink-3">
                        {d.ref} · {d.source} · {relTime(d.createdAt)}
                      </span>
                    </span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {doc ? (
        <div className="grid gap-5 2xl:grid-cols-[1fr_27rem]">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[0.78rem] text-ink-3">
              <span className="font-semibold text-ink">{doc.title}</span>
              <span>·</span>
              <span className="font-mono">{doc.filename}</span>
              <span>·</span>
              <span>
                {doc.source}, {fmtDateTime(doc.createdAt)}
              </span>
            </div>
            <DocViewer doc={doc} quote={doc.extraction?.fields.find((f) => f.key === active)?.quote ?? null} low={(doc.extraction?.fields.find((f) => f.key === active)?.confidence ?? 1) < s.settings.confidenceThreshold} />
          </div>
          <FieldsPanel key={doc.id} doc={doc} claim={c} active={active} setActive={setActive} />
        </div>
      ) : (
        <Card>
          <EmptyState icon={<FileText className="h-5 w-5" />} title="No documents yet" body="Ask the customer for evidence from the Overview tab, or add documents they've emailed." />
        </Card>
      )}

      <UploadModal claim={c} open={upload} onClose={() => setUpload(false)} onUploaded={(ids) => { const d = useStore.getState().documents.find((x) => x.id === ids[0]); if (d) setDocRef(d.ref); }} />
    </div>
  );
}

function docState(d: DocumentRec): { label: string; tone: "amber" | "mint" | "sky" | "neutral" | "slate" } {
  if (!d.readable) return { label: "Manual", tone: "slate" };
  if (d.extraction?.reviewedAt) return { label: "Checked", tone: "mint" };
  if (d.extraction) return { label: "To check", tone: "amber" };
  if (d.photo) return { label: "Photo", tone: "neutral" };
  return { label: "Not read", tone: "sky" };
}

function FieldsPanel({ doc, claim, active, setActive }: { doc: DocumentRec; claim: Claim; active: string | null; setActive: (k: string | null) => void }) {
  const s = useStore();
  const me = useMe()!;
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const review = can(me, "documents.review") && isOpen(claim);
  const ex = doc.extraction;
  const threshold = s.settings.confidenceThreshold;

  const extract = async () => {
    setBusy(true);
    try {
      const { runId, response } = await runAgent("extract", `Extract the fields from ${doc.ref} (${doc.kind})`, { claimId: claim.id, docId: doc.id });
      const fields = response.output.fields ?? [];
      if (!fields.length) {
        toast.error(response.output.answer || "No fields could be read from this document");
        return;
      }
      if (done(attempt(() => useStore.getState().saveExtraction(doc.id, fields, runId, response.meta.mode === "live" ? "ai" : "rules")), `${fields.length} fields read — check the highlighted ones against the page`)) {
        const first = fields.find((f) => f.status === "Needs review");
        if (first) setActive(first.key);
      }
    } finally {
      setBusy(false);
    }
  };

  const act = (f: ExtractedField, status: "Accepted" | "Corrected" | "Not found", v?: string) => {
    if (done(attempt(() => useStore.getState().reviewField(doc.id, f.key, status, v)))) {
      setEditing(null);
      const next = useStore.getState().documents.find((d) => d.id === doc.id)?.extraction?.fields.find((x) => x.status === "Needs review");
      setActive(next?.key ?? null);
    }
  };

  if (!doc.readable)
    return (
      <Card className="self-start p-5">
        <p className="text-[0.9rem] font-semibold text-ink">Read by a person</p>
        <p className="mt-1 text-[0.82rem] text-ink-3">This file type can&apos;t be read automatically. Look at it and record anything that matters in a file note.</p>
      </Card>
    );

  if (!ex)
    return (
      <Card className="self-start p-5">
        <div className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand-soft text-brand">
            <ScanLine className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[0.92rem] font-semibold text-ink">Document Extraction Agent</p>
            <p className="text-[0.75rem] text-ink-3">Reads the text layer field by field, quoting where each value came from</p>
          </div>
        </div>
        <p className="mt-3 text-[0.82rem] text-ink-2">Values below {Math.round(threshold * 100)}% confidence, or that fail a format check, are marked for you to check against the page. Nothing is used until you finish the review.</p>
        {review ? (
          <Button className="mt-4 w-full" loading={busy} icon={<Bot className="h-4 w-4" />} onClick={() => void extract()}>
            Extract fields
          </Button>
        ) : (
          <p className="mt-4 text-[0.78rem] text-ink-3">A claims handler runs and checks extraction.</p>
        )}
      </Card>
    );

  const pending = ex.fields.filter((f) => f.status === "Needs review").length;
  return (
    <Card className="self-start">
      <div className="flex items-center justify-between gap-2 border-b border-line-2 px-4 py-3">
        <div>
          <p className="text-[0.9rem] font-semibold text-ink">Extracted fields</p>
          <p className="text-[0.72rem] text-ink-3">
            {ex.engine === "ai" ? "Extraction agent" : "Rules extractor"} · {relTime(ex.at)}
            {ex.reviewedAt ? ` · checked by ${userName(s, ex.reviewedBy)}` : ""}
          </p>
        </div>
        {ex.reviewedAt ? <StatusBadge status="Done" /> : pending ? <Badge tone="amber">{pending} to check</Badge> : <Badge tone="mint">Ready</Badge>}
      </div>
      <ul className="divide-y divide-line-2">
        {ex.fields.map((f) => {
          const open = !ex.reviewedAt && review;
          return (
            <li key={f.key} className={cx("px-4 py-2.5 transition", active === f.key && "bg-brand-tint", f.status === "Needs review" && active !== f.key && "bg-amber-soft/40")} onMouseEnter={() => setActive(f.key)}>
              <div className="flex items-center gap-2">
                <span className="w-28 shrink-0 text-[0.74rem] text-ink-3">{f.label}</span>
                {editing === f.key ? (
                  <form
                    className="flex min-w-0 flex-1 gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      act(f, "Corrected", value);
                    }}
                  >
                    <Input autoFocus value={value} onChange={(e) => setValue(e.target.value)} className="h-8 font-mono text-[0.8rem]" aria-label={`Correct ${f.label}`} />
                    <Button size="sm" type="submit" icon={<Check className="h-3.5 w-3.5" />}>
                      Save
                    </Button>
                  </form>
                ) : (
                  <span className="min-w-0 flex-1 truncate font-mono text-[0.82rem] text-ink">
                    {f.status === "Corrected" && <s className="mr-1.5 text-ink-3">{f.original}</s>}
                    {f.status === "Not found" ? <span className="text-ink-3">—</span> : f.value}
                  </span>
                )}
                {editing !== f.key && <ConfidenceBar value={f.confidence} threshold={threshold} />}
              </div>
              <div className="mt-1 flex items-center gap-2 pl-30">
                <span className="min-w-0 flex-1 truncate text-[0.7rem] text-ink-3" title={f.quote}>
                  “{f.quote}”
                </span>
                {f.status !== "Needs review" && <StatusBadge status={f.status} />}
                {open && editing !== f.key && (
                  <span className="flex shrink-0 gap-1">
                    {f.status === "Needs review" && (
                      <button className="rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold text-mint hover:bg-mint-soft" onClick={() => act(f, "Accepted")}>
                        Correct as read
                      </button>
                    )}
                    <button
                      className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold text-brand hover:bg-brand-soft"
                      onClick={() => {
                        setEditing(f.key);
                        setValue(f.value);
                        setActive(f.key);
                      }}
                    >
                      <Pencil className="h-3 w-3" /> Fix
                    </button>
                    {f.status === "Needs review" && (
                      <button className="rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold text-ink-3 hover:bg-paper" onClick={() => act(f, "Not found")} aria-label="Not on the document">
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!ex.reviewedAt && review && (
        <div className="border-t border-line-2 p-3">
          {pending > 0 && <p className="mb-2 text-[0.74rem] text-ink-3">Hover a field to highlight where it was read on the page. Check each amber one before finishing.</p>}
          <Button className="w-full" disabled={pending > 0} icon={<CheckCheck className="h-4 w-4" />} onClick={() => done(attempt(() => useStore.getState().completeReview(doc.id)), "Review complete — the checked values are on the claim")}>
            Finish review
          </Button>
        </div>
      )}
      {ex.reviewedAt && ex.fields.some((f) => f.status === "Corrected") && (
        <Callout tone="brand" className="m-3" title="Corrections recorded">
          {ex.fields.filter((f) => f.status === "Corrected").map((f) => `${f.label}: ${f.original} → ${f.value}`).join(" · ")}
        </Callout>
      )}
    </Card>
  );
}
