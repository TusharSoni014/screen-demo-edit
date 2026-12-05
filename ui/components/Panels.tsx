"use client";
import { useEffect, useState } from "react";
import { CircleStop, Loader2, Play, X } from "lucide-react";
import { api, fileUrl, fmtTime } from "@/lib/client/api";

export type JobRow = {
  id: string; label: string; state: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  exitCode: number | null; error?: string; startedAt: string; endedAt?: string; logPath: string;
};

const STATE_COLOR: Record<JobRow["state"], string> = {
  queued: "text-muted", running: "text-cam", succeeded: "text-good", failed: "text-bad", cancelled: "text-warn",
};
const PIPE = ["captions", "anchor", "render", "audio", "assemble", "audit"] as const;

export function RunsPanel({ id, jobs, liveLog }: { id: string; jobs: JobRow[]; liveLog: Record<string, string[]> }) {
  const running = jobs.find((j) => j.state === "running" || j.state === "queued");
  const [from, setFrom] = useState<(typeof PIPE)[number]>("captions");
  const [to, setTo] = useState<(typeof PIPE)[number]>("audit");
  const [start, setStart] = useState<{ status: "idle" } | { status: "starting" } | { status: "error"; error: string }>({ status: "idle" });
  const [shown, setShown] = useState<string | null>(null);
  const [oldLog, setOldLog] = useState<string[] | null>(null);
  const showId = shown ?? running?.id ?? jobs[0]?.id ?? null;
  const showJob = jobs.find((j) => j.id === showId);

  useEffect(() => {
    setOldLog(null);
    if (!showJob || liveLog[showJob.id]) return;
    fetch(fileUrl(id, showJob.logPath)).then((r) => (r.ok ? r.text() : "")).then((t) => setOldLog(t.split(/\r\n|\n|\r/).filter((s) => s.trim()).slice(-400)));
  }, [showJob?.id, showJob?.state]); // eslint-disable-line react-hooks/exhaustive-deps

  async function go(body: object) {
    setStart({ status: "starting" });
    try {
      const r = await api<{ job: { id: string } }>(`/api/projects/${id}/jobs`, { method: "POST", json: body });
      setShown(r.job.id);
      setStart({ status: "idle" });
    } catch (e: any) {
      setStart({ status: "error", error: e.message });
    }
  }
  const busy = !!running || start.status === "starting";
  const lines = (showJob && liveLog[showJob.id]) || oldLog || [];

  return (
    <div className="grid h-full min-h-0 gap-4 md:grid-cols-[18rem_1fr]">
      <div className="min-h-0 space-y-3 overflow-y-auto">
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-muted">From
            <select className="field mt-0.5" value={from} onChange={(e) => setFrom(e.target.value as any)}>{PIPE.map((s) => <option key={s}>{s}</option>)}</select>
          </label>
          <label className="text-xs text-muted">To
            <select className="field mt-0.5" value={to} onChange={(e) => setTo(e.target.value as any)}>{PIPE.map((s) => <option key={s}>{s}</option>)}</select>
          </label>
          <button className="btn btn-primary" disabled={busy || PIPE.indexOf(from) > PIPE.indexOf(to)} onClick={() => go({ step: "run", from, to })}>
            <Play className="size-4" /> Run
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(["transcribe", ...PIPE, "sheets"] as const).map((s) => (
            <button key={s} className="btn px-2 py-1 text-xs" disabled={busy} onClick={() => go({ step: s })}>{s}</button>
          ))}
        </div>
        {start.status === "error" && <p className="text-sm text-bad">{start.error}</p>}
        <ul className="divide-y divide-line rounded-md border border-line">
          {jobs.length === 0 && <li className="px-3 py-2 text-xs text-muted">No runs yet.</li>}
          {jobs.map((j) => (
            <li key={j.id}>
              <button className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs ${j.id === showId ? "bg-raised" : ""}`} onClick={() => setShown(j.id)}>
                {j.state === "running" ? <Loader2 className="size-3.5 animate-spin text-cam" /> : <span className={`size-2 rounded-full ${STATE_COLOR[j.state].replace("text-", "bg-")}`} />}
                <span className="flex-1 truncate">{j.label}</span>
                <span className={STATE_COLOR[j.state]}>{j.state}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex min-h-0 flex-col rounded-md border border-line bg-bg">
        <div className="flex items-center gap-2 border-b border-line px-3 py-1.5 text-xs">
          <span className="flex-1 truncate">{showJob ? `${showJob.label} · started ${new Date(showJob.startedAt).toLocaleTimeString()}` : "Log"}</span>
          {showJob?.error && <span className="truncate text-bad" title={showJob.error}>{showJob.error}</span>}
          {showJob && (showJob.state === "running" || showJob.state === "queued") && (
            <button className="btn px-2 py-0.5 text-xs" onClick={() => api(`/api/jobs/${showJob.id}`, { method: "DELETE" })}>
              <CircleStop className="size-3.5" /> Stop
            </button>
          )}
        </div>
        <pre className="min-h-0 flex-1 overflow-auto px-3 py-2 text-[12px] leading-snug whitespace-pre-wrap text-ink/85" ref={(el) => { if (el) el.scrollTop = el.scrollHeight; }}>
          {lines.length ? lines.join("\n") : showJob ? "No output yet." : "Start a run to see its log here."}
        </pre>
      </div>
    </div>
  );
}

export function Gallery({ id, kind, version }: { id: string; kind: "audit" | "sheets" | "frames"; version: number }) {
  const [imgs, setImgs] = useState<string[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    api<{ images: string[] }>(`/api/projects/${id}/images?kind=${kind}`).then((d) => setImgs(d.images)).catch(() => setImgs([]));
  }, [id, kind, version]);
  if (imgs === null) return <p className="text-muted">Loading…</p>;
  if (!imgs.length)
    return <p className="text-muted">{kind === "audit" ? "No audit sheets yet. Run the pipeline (or the audit step) to make them." : "No contact sheets yet. Run the sheets step."}</p>;
  return (
    <>
      <div className="grid grid-cols-2 gap-2 p-0.5 md:grid-cols-3 xl:grid-cols-4">
        {imgs.map((p) => (
          <button key={p} className="overflow-hidden rounded-md border border-line hover:border-muted" onClick={() => { setOpen(p); setLast(p); }}>
            <img src={fileUrl(id, p, version)} alt={p.split("/").pop()} className="block w-full" loading="lazy" />
            <span className="block truncate px-2 py-1 text-left text-[11px] text-muted">{p.split("/").pop()}</span>
          </button>
        ))}
      </div>
      {/* keeps its image while closing; the image changes only on the next open */}
      <dialog
        className="m-auto max-h-[92vh] max-w-[94vw] rounded-lg border border-line bg-panel p-0 text-ink backdrop:bg-black/70"
        open={!!open}
        onClose={() => setOpen(null)}
      >
        <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-xs">
          <span>{last?.split("/").pop()}</span>
          <button className="btn px-1.5 py-0.5" aria-label="Close" onClick={() => setOpen(null)}><X className="size-4" /></button>
        </div>
        {last && <img src={fileUrl(id, last, version)} alt="" className="block max-h-[85vh] w-auto" />}
      </dialog>
    </>
  );
}

export function OutputPanel({ id, output, exists, version, srt }: { id: string; output?: string; exists: boolean; version: number; srt?: string }) {
  if (!output) return <p className="text-muted">project.json has no output path.</p>;
  if (!exists) return <p className="text-muted">Not rendered yet. Run the pipeline to make <span className="text-ink">{output}</span>.</p>;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <video src={fileUrl(id, output, version)} controls className="min-h-0 w-full flex-1 rounded-md bg-black" />
      <p className="truncate text-xs text-muted" title={output}>{output}{srt ? ` · captions: ${srt}` : ""}</p>
    </div>
  );
}

export function CaptionsTable({
  captions, issues, onChange, onSeek, t,
}: {
  captions: [number, number, string][];
  issues: { i: number; kind: string; msg: string }[];
  onChange: (c: [number, number, string][]) => void;
  onSeek: (t: number) => void;
  t: number;
}) {
  if (!captions.length) return <p className="text-muted">No captions yet. Run transcribe to draft them, or ask your agent.</p>;
  const byLine = new Map<number, string[]>();
  issues.forEach((x) => byLine.set(x.i, [...(byLine.get(x.i) ?? []), x.msg]));
  const set = (i: number, k: 0 | 1 | 2, v: any) => {
    const next = captions.map((c) => [...c] as [number, number, string]);
    (next[i] as any)[k] = v;
    onChange(next);
  };
  return (
    <table className="w-full text-sm">
      <thead className="sticky top-0 bg-panel text-left text-xs text-muted">
        <tr><th className="w-24 py-1 font-normal">Start</th><th className="w-24 font-normal">End</th><th className="font-normal">Text</th></tr>
      </thead>
      <tbody>
        {captions.map((c, i) => {
          const now = c[0] <= t && t < c[1];
          return (
            <tr key={i} className={`align-top ${now ? "bg-raised" : ""}`}>
              <td className="py-0.5 pr-1">
                <input type="number" step={0.05} aria-label={`Caption ${i + 1} start`} className="field tnum px-1 py-0.5" value={c[0]} onChange={(e) => set(i, 0, Number(e.target.value))} onFocus={() => onSeek(c[0])} />
              </td>
              <td className="py-0.5 pr-1">
                <input type="number" step={0.05} aria-label={`Caption ${i + 1} end`} className="field tnum px-1 py-0.5" value={c[1]} onChange={(e) => set(i, 1, Number(e.target.value))} />
              </td>
              <td className="py-0.5">
                <input aria-label={`Caption ${i + 1} text`} className="field py-0.5" value={c[2]} onChange={(e) => set(i, 2, e.target.value)} onFocus={() => onSeek(c[0])} />
                {byLine.get(i) && <div className="text-[11px] text-warn">{byLine.get(i)!.join("; ")}</div>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export { fmtTime };
