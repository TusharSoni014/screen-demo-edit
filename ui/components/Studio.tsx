"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Loader2, Pause, Play, Save, TriangleAlert, Undo2, ZoomIn, ZoomOut } from "lucide-react";
import { api, fileUrl, fmtTime, subscribeEvents } from "@/lib/client/api";
import Preview, { type PreviewMode } from "./Preview";
import Timeline, { type Selection } from "./Timeline";
import Inspector from "./Inspector";
import { CaptionsTable, Gallery, OutputPanel, RunsPanel, type JobRow } from "./Panels";

type Caption = [number, number, string];
type Plan = { states: Record<string, number[]>; shots: any[]; highlights: any[] };
type Data = {
  id: string; path: string; dir: string;
  project: Record<string, any> | null;
  plan: Plan | null; resolved: Plan | null; resolvedFresh: boolean;
  captions: Caption[] | null; captionIssues: { i: number; kind: string; msg: string }[];
  files: Record<string, { path: string; exists: boolean; mtime?: number }>;
  issues: { level: "error" | "warn"; msg: string }[];
  jobs: JobRow[];
  preview: { status: "missing" } | { status: "building"; since: string } | { status: "ready"; path: string; mtime: number } | { status: "failed"; error: string };
};
type Load = { status: "loading" } | { status: "ready"; data: Data } | { status: "error"; error: string };

/** An edited copy of a file: clean (matches disk), dirty (unsaved edits), saving, or error. */
type Draft<T> =
  | { status: "clean"; value: T }
  | { status: "dirty"; value: T; conflict: boolean }
  | { status: "saving"; value: T }
  | { status: "error"; value: T; error: string };

type Tab = "captions" | "runs" | "audit" | "sheets" | "output" | "json";
const TABS: [Tab, string][] = [["captions", "Captions"], ["runs", "Runs"], ["audit", "Audit"], ["sheets", "Sheets"], ["output", "Output"], ["json", "Plan JSON"]];

export default function Studio({ id }: { id: string }) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [plan, setPlan] = useState<Draft<Plan | null>>({ status: "clean", value: null });
  const [caps, setCaps] = useState<Draft<Caption[]>>({ status: "clean", value: [] });
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [mode, setMode] = useState<PreviewMode>("camera");
  const [selection, setSelection] = useState<Selection>(null);
  const [tab, setTab] = useState<Tab>("runs");
  const [pps, setPps] = useState(6);
  const [video, setVideo] = useState<{ kind: "loading" | "ready" | "error"; msg?: string }>({ kind: "loading" });
  const [liveLog, setLiveLog] = useState<Record<string, string[]>>({});
  const [version, setVersion] = useState(1);
  const planRef = useRef(plan), capsRef = useRef(caps);
  planRef.current = plan;
  capsRef.current = caps;

  const refresh = useCallback(async () => {
    try {
      const data = await api<Data>(`/api/projects/${id}`);
      setLoad({ status: "ready", data });
      // take the file's content unless the person has unsaved edits; then flag the conflict
      setPlan((d) => (d.status === "dirty" || d.status === "saving" ? (d.status === "dirty" && JSON.stringify(d.value) !== JSON.stringify(data.plan) ? { ...d, conflict: true } : d) : { status: "clean", value: data.plan }));
      setCaps((d) => (d.status === "dirty" || d.status === "saving" ? (d.status === "dirty" && JSON.stringify(d.value) !== JSON.stringify(data.captions ?? []) ? { ...d, conflict: true } : d) : { status: "clean", value: data.captions ?? [] }));
    } catch (e: any) {
      setLoad({ status: "error", error: e.message });
    }
  }, [id]);

  useEffect(() => {
    refresh();
    let timer: ReturnType<typeof setTimeout> | null = null;
    return subscribeEvents(id, (e) => {
      if (e.type === "log") setLiveLog((m) => ({ ...m, [e.jobId]: [...(m[e.jobId] ?? []), ...e.lines].slice(-600) }));
      if (e.type === "files" || e.type === "job") {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { refresh(); setVersion((v) => v + 1); }, 150);
      }
    });
  }, [id, refresh]);

  // space plays/pauses, arrows step, unless typing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable) return;
      if (e.code === "Space") { e.preventDefault(); setPlaying((p) => !p); }
      if (e.code === "ArrowLeft") { setPlaying(false); setT((x) => Math.max(0, x - (e.shiftKey ? 5 : 1 / 6))); }
      if (e.code === "ArrowRight") { setPlaying(false); setT((x) => x + (e.shiftKey ? 5 : 1 / 6)); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const data = load.status === "ready" ? load.data : null;
  const project = data?.project;
  const duration = project ? project.trim[1] - project.trim[0] : 0;
  const crop = (project?.crop ?? [0, 0, 1920, 1080]) as [number, number, number, number];
  const outSize = (project?.out_size ?? [1920, 1080]) as [number, number];

  // preview shows unsaved edits first, then the resolved plan (what render uses), then plan.json
  const preview = useMemo(() => {
    if (plan.status !== "clean") return { plan: plan.value, label: "your unsaved plan" };
    if (data?.resolved && data.resolvedFresh) return { plan: data.resolved, label: "the anchored plan (what render uses)" };
    return { plan: plan.value, label: data?.resolved ? "plan.json (changed since the last anchor run)" : "plan.json (not anchored yet)" };
  }, [plan, data]);

  const dirty = plan.status === "dirty" || caps.status === "dirty" || plan.status === "error" || caps.status === "error";
  const saving = plan.status === "saving" || caps.status === "saving";

  async function save() {
    const p = planRef.current, c = capsRef.current;
    if (p.status === "dirty" || p.status === "error") {
      setPlan({ status: "saving", value: p.value });
      try {
        await api(`/api/projects/${id}/plan`, { method: "PUT", json: p.value });
        setPlan({ status: "clean", value: p.value });
      } catch (e: any) {
        setPlan({ status: "error", value: p.value, error: e.message });
      }
    }
    if (c.status === "dirty" || c.status === "error") {
      setCaps({ status: "saving", value: c.value });
      try {
        await api(`/api/projects/${id}/captions`, { method: "PUT", json: c.value });
        setCaps({ status: "clean", value: c.value });
      } catch (e: any) {
        setCaps({ status: "error", value: c.value, error: e.message });
      }
    }
    refresh();
  }
  function discard() {
    setPlan({ status: "clean", value: data?.plan ?? null });
    setCaps({ status: "clean", value: data?.captions ?? [] });
  }
  const conflict = (plan.status === "dirty" && plan.conflict) || (caps.status === "dirty" && caps.conflict);

  if (load.status === "loading") return <Center><Loader2 className="size-5 animate-spin text-muted" /> Loading project…</Center>;
  if (load.status === "error")
    return (
      <Center>
        <div>
          <p className="text-bad">Could not open this project: {load.error}</p>
          <Link className="btn mt-3" href="/"><ArrowLeft className="size-4" /> All projects</Link>
        </div>
      </Center>
    );
  const d = load.data;
  const running = d.jobs.find((j) => j.state === "running" || j.state === "queued");
  const name = project?.output ? String(project.output).split(/[\\/]/).pop()!.replace(/\.[^.]+$/, "") : d.dir.split(/[\\/]/).pop();
  const errors = d.issues.filter((i) => i.level === "error");

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center gap-3 border-b border-line px-4 py-2">
        <Link href="/" className="btn px-2" aria-label="All projects"><ArrowLeft className="size-4" /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold">{name}</h1>
          <p className="truncate text-xs text-muted" title={d.path}>{d.path}</p>
        </div>
        {running && <span className="hidden items-center gap-1.5 text-xs text-cam sm:inline-flex"><Loader2 className="size-3.5 animate-spin" />{running.label}</span>}
        {(dirty || saving) && (
          <>
            <button className="btn" onClick={discard} disabled={saving}><Undo2 className="size-4" /> Discard</button>
            <button className="btn btn-primary" onClick={save} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Save changes
            </button>
          </>
        )}
      </header>

      {(conflict || errors.length > 0 || plan.status === "error" || caps.status === "error") && (
        <div className="space-y-1 border-b border-line bg-panel px-4 py-2 text-sm">
          {conflict && (
            <p className="text-warn">
              <TriangleAlert className="mr-1 inline size-4" />
              The files changed on disk (an agent or another editor) while you had unsaved edits. Save to keep yours, or discard to load theirs.
            </p>
          )}
          {plan.status === "error" && <p className="text-bad">Plan not saved: {plan.error}</p>}
          {caps.status === "error" && <p className="text-bad">Captions not saved: {caps.error}</p>}
          {errors.map((e, i) => <p key={i} className="text-bad">{e.msg}</p>)}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[1fr_20rem]">
        <div className="flex min-h-0 min-w-0 flex-col">
          <div className="relative min-h-[34vh] flex-1">
            {d.preview.status === "ready" ? (
              <Preview
                src={fileUrl(id, d.preview.path, d.preview.mtime)}
                trimStart={project!.trim[0]}
                duration={duration}
                crop={crop}
                outSize={outSize}
                plan={preview.plan}
                moveS={project?.style?.move_s ?? 0.55}
                accent={project?.style?.accent ?? "#FF6A28"}
                dim={project?.style?.dim ?? 0.42}
                mode={mode}
                t={t}
                playing={playing}
                selectedHighlight={selection?.kind === "highlight" ? selection.i : null}
                captions={caps.value}
                onTime={setT}
                onEnded={() => setPlaying(false)}
                onStatus={setVideo}
              />
            ) : d.preview.status === "failed" ? (
              <Center>
                <div>
                  <p className="text-bad">Could not make the preview copy: {d.preview.error}</p>
                  <button className="btn mt-3" onClick={() => api(`/api/projects/${id}/preview?retry=1`, { method: "POST" }).then(refresh)}>Try again</button>
                </div>
              </Center>
            ) : (
              <Center><Loader2 className="size-5 animate-spin" /> Making a preview copy of the recording (video copied as is, voice as AAC)…</Center>
            )}
            {video.kind === "error" && <div className="absolute inset-x-0 bottom-0 bg-black/70 px-3 py-2 text-sm text-bad">{video.msg}</div>}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-y border-line px-3 py-1.5">
            <button className="btn px-2" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"}>
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </button>
            <span className="tnum text-sm">{fmtTime(t)} <span className="text-muted">/ {fmtTime(duration)}</span></span>
            <div className="ml-2 inline-flex rounded-md border border-line p-0.5 text-xs" role="group" aria-label="Preview mode">
              {(["camera", "edit"] as const).map((m) => (
                <button key={m} className={`rounded px-2 py-0.5 ${mode === m ? "bg-raised text-ink" : "text-muted hover:text-ink"}`} aria-pressed={mode === m} onClick={() => setMode(m)}>
                  {m === "camera" ? "Camera view" : "Edit view"}
                </button>
              ))}
            </div>
            <span className="hidden truncate text-xs text-muted md:inline">Showing {preview.label}</span>
            <span className="flex-1" />
            <button className="btn px-2" aria-label="Zoom timeline out" onClick={() => setPps((v) => Math.max(1, v / 1.5))}><ZoomOut className="size-4" /></button>
            <button className="btn px-2" aria-label="Zoom timeline in" onClick={() => setPps((v) => Math.min(80, v * 1.5))}><ZoomIn className="size-4" /></button>
          </div>

          <div className="border-b border-line py-1">
            <Timeline
              duration={duration || 1}
              t={t}
              plan={preview.plan}
              captions={caps.value}
              selection={selection}
              pxPerSec={pps}
              onSeek={(x) => { setPlaying(false); setT(x); }}
              onSelect={setSelection}
            />
          </div>

          <div className="flex min-h-[30vh] flex-col lg:h-[32vh]">
            <div className="flex gap-1 overflow-x-auto border-b border-line px-2 pt-1" role="tablist">
              {TABS.map(([k, label]) => (
                <button key={k} role="tab" aria-selected={tab === k}
                  className={`border-b-2 px-3 py-1.5 text-sm whitespace-nowrap ${tab === k ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`}
                  onClick={() => setTab(k)}>
                  {label}
                  {k === "captions" && d.captionIssues.length > 0 && <span className="ml-1 text-warn">{d.captionIssues.length}</span>}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-3" role="tabpanel">
              {tab === "captions" && (
                <CaptionsTable captions={caps.value} issues={d.captionIssues} t={t}
                  onSeek={(x) => { setPlaying(false); setT(x); }}
                  onChange={(c) => setCaps({ status: "dirty", value: c, conflict: false })} />
              )}
              {tab === "runs" && <RunsPanel id={id} jobs={d.jobs} liveLog={liveLog} />}
              {tab === "audit" && <Gallery id={id} kind="audit" version={version} />}
              {tab === "sheets" && <Gallery id={id} kind="sheets" version={version} />}
              {tab === "output" && <OutputPanel id={id} output={project?.output} exists={!!d.files.output?.exists} version={d.files.output?.mtime ?? version} />}
              {tab === "json" && <PlanJson value={plan.value} onChange={(v) => setPlan({ status: "dirty", value: v, conflict: false })} />}
            </div>
          </div>
        </div>

        <aside className="min-h-0 overflow-y-auto border-t border-line p-4 lg:border-t-0 lg:border-l">
          <Inspector
            plan={plan.value}
            captions={caps.value}
            selection={selection}
            t={t}
            onPlan={(v) => setPlan({ status: "dirty", value: v, conflict: false })}
            onCaptions={(c) => setCaps({ status: "dirty", value: c, conflict: false })}
          />
          {d.issues.filter((i) => i.level === "warn").length > 0 && (
            <div className="mt-6 text-xs text-warn">
              {d.issues.filter((i) => i.level === "warn").map((i, k) => <p key={k} className="mt-1">{i.msg}</p>)}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function PlanJson({ value, onChange }: { value: Plan | null; onChange: (v: Plan) => void }) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 1));
  const [err, setErr] = useState<string | null>(null);
  const shown = useRef(value);
  useEffect(() => {
    if (value !== shown.current) { shown.current = value; setText(JSON.stringify(value, null, 1)); setErr(null); }
  }, [value]);
  return (
    <div className="flex h-full flex-col gap-1">
      <textarea
        className="field min-h-48 flex-1 font-[ui-monospace,Consolas,monospace] text-xs"
        spellCheck={false}
        aria-label="plan.json"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          try {
            const v = JSON.parse(e.target.value);
            shown.current = v;
            onChange(v);
            setErr(null);
          } catch (x: any) {
            setErr(x.message);
          }
        }}
      />
      {err && <p className="text-xs text-bad">Not valid JSON yet: {err}</p>}
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full min-h-40 w-full items-center justify-center gap-2 p-6 text-center text-muted">{children}</div>;
}
