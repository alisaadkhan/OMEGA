import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Upload, Users, X } from "lucide-react";
import { creatorUploadPreviewSchema, creatorUploadResultSchema, myUploadsSchema, UPLOAD_MAX_BYTES, UPLOAD_MAX_LINES, type MyUploads, type UploadLine } from "@mushin/contracts";
import { apiRequest } from "../../api/client";
import { useToast } from "../../lib/toast";
import { PlatformIcon, type Platform } from "./PlatformIcon";
import type { Creator } from "./CreatorProfilePanel";

const STATUS: Record<UploadLine["status"], { text: string; tone: string }> = {
  ready: { text: "Ready", tone: "bg-cyan-50 text-cyan-800" },
  invalid: { text: "Not a creator link", tone: "bg-rose-50 text-rose-700" },
  repeat: { text: "Already in this file", tone: "bg-slate-100 text-slate-600" },
  blocked: { text: "Can't be added", tone: "bg-rose-50 text-rose-700" },
  added: { text: "Added", tone: "bg-emerald-50 text-emerald-800" },
  fetching: { text: "Checking…", tone: "bg-indigo-50 text-indigo-700" },
  unavailable: { text: "Try again later", tone: "bg-amber-50 text-amber-800" },
};

/** Lines of the file or the box: one creator per line (a link or a username; the first column of a CSV). */
const linesOf = (text: string) => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, UPLOAD_MAX_LINES);

/**
 * Upload creators (owner, 29 Nov): a small file of links or usernames. The preview shows the price before anything is
 * charged; each creator found costs that price, is checked, added to MUSHIN and always shown under "Your creators".
 */
export function UploadCreatorsDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [platform, setPlatform] = useState<Platform>("instagram");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const lines = linesOf(text);
  const preview = useMutation({ mutationFn: () => apiRequest("/v1/creators/uploads/preview", creatorUploadPreviewSchema, { method: "POST", body: { lines, platform } }) });
  const upload = useMutation({
    mutationFn: (costEach: number) => apiRequest("/v1/creators/uploads", creatorUploadResultSchema, { method: "POST", body: { lines, platform, confirmedCostEach: costEach }, idempotencyKey: key }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["uploads"] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      const added = r.rows.filter((x) => x.status === "added").length;
      const checking = r.rows.filter((x) => x.status === "fetching").length;
      toast.success(`${added} added${checking ? `, ${checking} being checked` : ""}`);
      setKey(crypto.randomUUID());
    },
    onError: (e) => toast.error("Upload failed", e instanceof Error ? e.message : undefined),
  });
  if (!open) return null;
  const rows = upload.data?.rows ?? preview.data?.rows ?? [];
  const p = preview.data;
  const readFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > UPLOAD_MAX_BYTES) return toast.error("File too large", `Up to ${UPLOAD_MAX_LINES} creators per file.`);
    setText(await f.text());
    preview.reset();
    upload.reset();
  };
  const edit = (v: string) => { setText(v); preview.reset(); upload.reset(); };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 px-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Upload creators" className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-[15px] font-semibold text-slate-900">Upload creators</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3 overflow-y-auto px-5 py-4">
          <p className="text-xs text-slate-600">One link or username per line, up to {UPLOAD_MAX_LINES}.</p>
          <input type="file" accept=".csv,.txt,text/csv,text/plain" aria-label="Choose a file" onChange={(e) => void readFile(e.target.files?.[0])} className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-cyan-800" />
          <textarea rows={5} value={text} onChange={(e) => edit(e.target.value)} aria-label="Creators" placeholder={"instagram.com/creator\n@another_creator"} className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-cyan-300 focus:outline-none focus:ring-2 focus:ring-cyan-100" />
          <label className="flex items-center gap-2 text-xs text-slate-700">Usernames are on
            <select value={platform} onChange={(e) => { setPlatform(e.target.value as Platform); preview.reset(); upload.reset(); }} className="rounded-md border border-slate-200 px-2 py-1 text-xs">
              <option value="instagram">Instagram</option>
              <option value="tiktok">TikTok</option>
              <option value="youtube">YouTube</option>
            </select>
          </label>
          {rows.length > 0 && (
            <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {rows.map((r, i) => (
                <li key={`${r.input}-${i}`} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                  <span className="flex min-w-0 items-center gap-1.5">{r.platform && <PlatformIcon platform={r.platform} className="h-3.5 w-3.5" />}<span className="truncate">{r.handle ? `@${r.handle}` : r.input}</span></span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${STATUS[r.status].tone}`}>{STATUS[r.status].text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-5 py-3">
          <span className="text-xs text-slate-600">{p && !upload.data ? `${p.ready} × ${p.costEach} credits = ${p.ready * p.costEach} credits` : ""}</span>
          {upload.data ? (
            <button onClick={() => { onClose(); onDone(); }} className="btn btn-primary btn-sm">See your creators</button>
          ) : !p ? (
            <button disabled={lines.length === 0 || preview.isPending} onClick={() => preview.mutate()} className="btn btn-primary btn-sm">{preview.isPending ? "Checking…" : "Check file"}</button>
          ) : (
            <button disabled={p.ready === 0 || upload.isPending} onClick={() => upload.mutate(p.costEach)} className="btn btn-primary btn-sm"><Upload className="h-3.5 w-3.5" />{upload.isPending ? "Uploading…" : `Upload for ${p.ready * p.costEach} credits`}</button>
          )}
        </div>
        <p className="px-5 pb-3 text-[11px] text-slate-500">Only creators we find are charged.</p>
      </div>
    </div>
  );
}

/** Everything this account uploaded, qualifying or not (owner, 6 Dec). Polls while a creator is still being checked. */
export function useMyUploads() {
  return useQuery({ queryKey: ["uploads"], queryFn: () => apiRequest("/v1/creators/uploads", myUploadsSchema), refetchInterval: (s) => ((s.state.data?.fetching.some((f) => f.status === "fetching") ?? false) ? 15_000 : false) });
}

/** The small "Your creators" button beside Upload creators; hidden until the account has uploaded someone. */
export function YourCreatorsButton({ data, onOpen }: { data: MyUploads | undefined; onOpen: () => void }) {
  if (!data || (data.cards.length === 0 && data.fetching.length === 0)) return null;
  return <button type="button" onClick={onOpen} className="btn btn-outline btn-sm"><Users className="h-3.5 w-3.5" />Your creators ({data.cards.length + data.fetching.filter((f) => f.status === "fetching").length})</button>;
}

/** "Your creators" (owner, 7 Dec): its own page, laid out like Search, with the same cards. */
export function YourCreatorsPage({ data, cards, onBack, renderCard }: { data: MyUploads | undefined; cards: Creator[]; onBack: () => void; renderCard: (c: Creator, i: number) => ReactNode }) {
  const checking = data?.fetching ?? [];
  return (
    <section aria-label="Your creators" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onBack} aria-label="Back to Search" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"><ArrowLeft className="h-5 w-5" /></button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Your creators</h1>
            <p className="mt-0.5 text-sm text-slate-500">{cards.length} creator{cards.length === 1 ? "" : "s"} you uploaded.</p>
          </div>
        </div>
      </div>
      {checking.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {checking.map((f, i) => (
            <li key={`f-${i}`} className="flex items-center gap-1.5 rounded-full bg-slate-50 px-3 py-1 text-xs text-slate-600 ring-1 ring-slate-200">
              <PlatformIcon platform={f.platform} className="h-3.5 w-3.5" />{f.input} · {f.status === "failed" ? "Not found" : "Checking…"}
            </li>
          ))}
        </ul>
      )}
      {cards.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">{checking.length ? "Your creators appear here once they are checked." : "No creators uploaded yet."}</p>
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{cards.map(renderCard)}</div>
      )}
    </section>
  );
}
