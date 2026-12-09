import { useRef, useState } from "react";
import { FileText, Image as ImageIcon, Paperclip, X } from "lucide-react";
import { APPROACH_MAX_FILE_BYTES, APPROACH_MAX_FILES, approachFileDownloadSchema, approachFileSchema, approachFileUploadSchema, type ApproachFile } from "@mushin/contracts";
import { apiRequest } from "../../api/client";
import { useToast } from "../../lib/toast";

const ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf";
const TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const size = (n: number | null) => (n == null ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const Icon = ({ f }: { f: ApproachFile }) => (f.contentType === "application/pdf" ? <FileText className="h-3.5 w-3.5 shrink-0" /> : <ImageIcon className="h-3.5 w-3.5 shrink-0" />);

/**
 * Files for one email (owner, 9 Dec): JPG, PNG, WebP or PDF, at most 3 and 5 MB in all. Each file goes straight to
 * private storage through a short-lived link, then MUSHIN checks its real contents before it can be sent.
 */
export function useAttachments() {
  const toast = useToast();
  const [files, setFiles] = useState<ApproachFile[]>([]);
  const [busy, setBusy] = useState(false);
  const used = files.reduce((n, f) => n + (f.sizeBytes ?? 0), 0);

  async function add(list: FileList | null) {
    const picked = [...(list ?? [])];
    if (picked.length === 0) return;
    if (files.length + picked.length > APPROACH_MAX_FILES) return toast.error("Too many files", `Attach at most ${APPROACH_MAX_FILES} files to one email.`);
    if (picked.some((f) => !TYPES.has(f.type))) return toast.error("This file type can't be attached", "Use a JPG, PNG, WebP or PDF file.");
    if (used + picked.reduce((n, f) => n + f.size, 0) > APPROACH_MAX_FILE_BYTES) return toast.error("Too large", "Attachments can be at most 5 MB in all.");
    setBusy(true);
    try {
      for (const file of picked) {
        const { file: rec, uploadUrl } = await apiRequest("/v1/approach-files", approachFileUploadSchema, { method: "POST", body: { fileName: file.name, contentType: file.type, sizeBytes: file.size } });
        const put = await fetch(uploadUrl, { method: "PUT", body: file, headers: { "content-type": file.type } });
        if (!put.ok) throw new Error("The upload didn't finish. Please try again.");
        const checked = await apiRequest(`/v1/approach-files/${rec.id}/complete`, approachFileSchema, { method: "POST" });
        setFiles((fs) => [...fs, checked]);
      }
    } catch (err) {
      toast.error("Couldn't attach the file", err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }
  return { files, busy, ids: files.map((f) => f.id), add, remove: (id: string) => setFiles((fs) => fs.filter((f) => f.id !== id)), reset: () => setFiles([]) };
}
export type AttachmentsState = ReturnType<typeof useAttachments>;

/** The "Attach files" button and the files chosen for this email (removable until sent). */
export function AttachmentPicker({ att, disabled }: { att: AttachmentsState; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const full = att.files.length >= APPROACH_MAX_FILES;
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Attachments">
      {att.files.map((f) => (
        <span key={f.id} className="inline-flex max-w-[14rem] items-center gap-1.5 rounded-lg bg-slate-100 px-2 py-1 text-[11.5px] text-slate-700 ring-1 ring-slate-200">
          <Icon f={f} />
          <span className="truncate">{f.fileName}</span>
          <span className="shrink-0 text-[10px] text-slate-500">{size(f.sizeBytes)}</span>
          <button type="button" onClick={() => att.remove(f.id)} disabled={disabled} aria-label={`Remove ${f.fileName}`} className="rounded p-0.5 text-slate-500 hover:bg-slate-200"><X className="h-3 w-3" /></button>
        </span>
      ))}
      {!full && (
        <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-medium text-slate-600 hover:bg-slate-100 ${att.busy || disabled ? "pointer-events-none opacity-50" : ""}`}>
          <Paperclip className="h-3.5 w-3.5" />
          {att.busy ? "Attaching…" : "Attach files"}
          <span className="text-[10px] font-normal text-slate-500">JPG, PNG, WebP or PDF · up to 3, 5 MB in all</span>
          <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" disabled={att.busy || disabled} onChange={(e) => { void att.add(e.target.files).finally(() => { if (input.current) input.current.value = ""; }); }} />
        </label>
      )}
    </div>
  );
}

/** Files sent with a message; each downloads through a one-minute link. */
export function MessageFiles({ files, dark }: { files: ApproachFile[]; dark?: boolean }) {
  const toast = useToast();
  if (files.length === 0) return null;
  async function download(id: string) {
    try {
      const { url } = await apiRequest(`/v1/approach-files/${id}/download`, approachFileDownloadSchema);
      const a = document.createElement("a");
      a.href = url;
      a.rel = "noopener noreferrer";
      a.click();
    } catch (err) {
      toast.error("Couldn't download the file", err instanceof Error ? err.message : undefined);
    }
  }
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5">
      {files.map((f) => (
        <li key={f.id}>
          <button type="button" onClick={() => void download(f.id)} className={`inline-flex max-w-[14rem] items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] ${dark ? "bg-white/10 text-white hover:bg-white/20" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}>
            <Icon f={f} />
            <span className="truncate">{f.fileName}</span>
            <span className="shrink-0 text-[10px] opacity-70">{size(f.sizeBytes)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
