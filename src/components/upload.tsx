"use client";

import { useMemo, useRef, useState } from "react";
import { FileImage, FileText, UploadCloud, X } from "lucide-react";
import { attempt, useStore, type UploadInput } from "@/lib/store";
import { samplesFor } from "@/lib/docs";
import type { Claim, DocKind } from "@/lib/types";
import { Button, cx, done, Modal, Select } from "./ui";

const KINDS: DocKind[] = ["Photo", "Repair invoice", "Repair estimate", "Incident report", "Police report", "Plumber's report", "Medical report", "Receipt", "Booking confirmation", "Cancellation invoice", "Other"];

interface Picked {
  name: string;
  kind: DocKind;
  dataUrl: string | null;
}

/** Add documents to a claim: files from the device, or the documents the customer has to hand for this claim. */
export function UploadModal({ claim, open, onClose, onUploaded, customer }: { claim: Claim; open: boolean; onClose: () => void; onUploaded?: (ids: string[]) => void; customer?: boolean }) {
  const s = useStore();
  const samples = useMemo(() => samplesFor(s, claim), [s, claim]);
  const uploaded = new Set(s.documents.filter((d) => d.claimId === claim.id).map((d) => d.filename));
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [files, setFiles] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const reset = () => {
    setChosen(new Set());
    setFiles([]);
  };
  const close = () => {
    reset();
    onClose();
  };

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const out: Picked[] = [];
    for (const f of Array.from(list).slice(0, 6)) {
      const image = f.type.startsWith("image/");
      const dataUrl = image && f.size < 2_500_000 ? await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f); }) : null;
      out.push({ name: f.name, kind: image ? "Photo" : /invoice/i.test(f.name) ? "Repair invoice" : /estimate|quote/i.test(f.name) ? "Repair estimate" : "Other", dataUrl });
    }
    setFiles((x) => [...x, ...out]);
  };

  const submit = () => {
    const docs: UploadInput[] = [];
    for (const sm of samples.filter((x) => chosen.has(x.id))) docs.push(...sm.build());
    for (const f of files) docs.push({ kind: f.kind, title: f.kind === "Other" ? f.name : `${f.kind} — ${f.name}`, filename: f.name, text: "", ocr: "", scanned: false, photo: null, checklistKey: null, dataUrl: f.dataUrl, readable: false });
    setBusy(true);
    const r = attempt(() => useStore.getState().uploadDocuments(claim.id, docs));
    setBusy(false);
    if (done(r, `${docs.length} document${docs.length === 1 ? "" : "s"} added to ${claim.ref}`)) {
      onUploaded?.(r.value);
      close();
    }
  };

  const count = chosen.size + files.length;
  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title="Add documents"
      description={customer ? "Upload photos, invoices or reports. We'll let your handler know straight away." : `Attach evidence to ${claim.ref}. Readable documents can be run through extraction.`}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button disabled={!count} loading={busy} icon={<UploadCloud className="h-4 w-4" />} onClick={submit}>
            Upload{count ? ` ${count}` : ""}
          </Button>
        </>
      }
    >
      {samples.length > 0 && (
        <div>
          <p className="mb-2 text-[0.78rem] font-semibold text-ink-2">{customer ? "Documents on your phone" : "Documents the customer sent"}</p>
          <ul className="grid gap-2">
            {samples.map((sm) => {
              const files = sm.build();
              const already = files.every((f) => uploaded.has(f.filename));
              const on = chosen.has(sm.id);
              return (
                <li key={sm.id}>
                  <label className={cx("flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition", already ? "cursor-default border-line-2 opacity-55" : on ? "border-brand bg-brand-tint" : "border-line hover:border-brand/40")}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--color-brand)]"
                      disabled={already}
                      checked={on}
                      onChange={(e) => setChosen((x) => { const n = new Set(x); if (e.target.checked) n.add(sm.id); else n.delete(sm.id); return n; })}
                    />
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-paper text-ink-3">{files[0].kind === "Photo" ? <FileImage className="h-4 w-4" /> : <FileText className="h-4 w-4" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.86rem] font-semibold text-ink">{sm.label}</span>
                      <span className="block text-[0.72rem] text-ink-3">{already ? "Already uploaded" : `${sm.hint} · ${files.map((f) => f.filename).join(", ")}`}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="mt-4">
        <p className="mb-2 text-[0.78rem] font-semibold text-ink-2">Or choose files</p>
        <button type="button" onClick={() => input.current?.click()} className="flex w-full flex-col items-center gap-1 rounded-xl border border-dashed border-line bg-raised px-4 py-5 text-center transition hover:border-brand/50">
          <UploadCloud className="h-5 w-5 text-ink-3" />
          <span className="text-[0.84rem] font-semibold text-ink">Choose photos or PDFs</span>
          <span className="text-[0.72rem] text-ink-3">Up to 6 files. Your own files are stored for a handler to read — they aren&apos;t read automatically.</span>
        </button>
        <input ref={input} type="file" multiple accept="image/*,application/pdf" className="hidden" onChange={(e) => void addFiles(e.target.files)} />
        {files.length > 0 && (
          <ul className="mt-2 grid gap-1.5">
            {files.map((f, i) => (
              <li key={i} className="flex items-center gap-2 rounded-lg bg-paper px-2.5 py-1.5 text-[0.8rem]">
                <span className="min-w-0 flex-1 truncate text-ink">{f.name}</span>
                <Select aria-label="Document type" value={f.kind} onChange={(e) => setFiles((x) => x.map((y, j) => (j === i ? { ...y, kind: e.target.value as DocKind } : y)))} className="h-8 w-44 text-[0.78rem]">
                  {KINDS.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </Select>
                <button aria-label="Remove" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} className="text-ink-3 hover:text-rose">
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
