"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, FileVideo, FolderOpen, Loader2, Trash2, TriangleAlert } from "lucide-react";
import { api, subscribeEvents } from "@/lib/client/api";

type Summary = {
  id: string; path: string; name: string; exists: boolean;
  output?: string; outputExists?: boolean; running?: { id: string; label: string; state: string };
};
type Load = { status: "loading" } | { status: "ready"; projects: Summary[] } | { status: "error"; error: string };
type Action = { status: "idle" } | { status: "working" } | { status: "error"; error: string };

export default function ProjectList() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [openPath, setOpenPath] = useState("");
  const [openState, setOpenState] = useState<Action>({ status: "idle" });
  const [init, setInit] = useState({ video: "", outro: "", lang: "en", out: "" });
  const [initState, setInitState] = useState<Action>({ status: "idle" });
  const [origin, setOrigin] = useState("http://127.0.0.1:3210");

  const refresh = useCallback(() => {
    api<{ projects: Summary[] }>("/api/projects")
      .then((d) => setLoad({ status: "ready", projects: d.projects }))
      .catch((e) => setLoad({ status: "error", error: e.message }));
  }, []);
  useEffect(() => {
    setOrigin(window.location.origin);
    refresh();
    return subscribeEvents(null, (e) => e.type === "job" && refresh());
  }, [refresh]);

  async function open(e: React.FormEvent) {
    e.preventDefault();
    setOpenState({ status: "working" });
    try {
      await api("/api/projects", { method: "POST", json: { path: openPath } });
      setOpenPath("");
      setOpenState({ status: "idle" });
      refresh();
    } catch (err: any) {
      setOpenState({ status: "error", error: err.message });
    }
  }
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setInitState({ status: "working" });
    try {
      const body = Object.fromEntries(Object.entries(init).filter(([, v]) => v.trim()));
      const r = await api<{ project: { id: string } }>("/api/projects", { method: "POST", json: { init: body } });
      window.location.href = `/p/${r.project.id}`;
    } catch (err: any) {
      setInitState({ status: "error", error: err.message });
    }
  }
  async function forget(id: string) {
    await api(`/api/projects/${id}`, { method: "DELETE" }).catch(() => {});
    refresh();
  }

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <h1 className="text-2xl font-semibold">clauditor studio</h1>
      <p className="mt-1 max-w-[62ch] text-muted">
        Review and run your screen demo edits. Agents work on the same projects through MCP, and their changes show up here as they make them.
      </p>

      <section className="mt-8" aria-labelledby="projects-h">
        <h2 id="projects-h" className="text-base font-semibold">Projects</h2>
        {load.status === "loading" && <p className="mt-3 text-muted">Loading projects…</p>}
        {load.status === "error" && <p className="mt-3 text-bad">Could not load projects: {load.error}</p>}
        {load.status === "ready" && load.projects.length === 0 && (
          <p className="mt-3 text-muted">No projects yet. Open a project.json below, or start one from a recording.</p>
        )}
        {load.status === "ready" && load.projects.length > 0 && (
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-panel">
            {load.projects.map((p) => (
              <li key={p.id} className="flex items-center gap-4 px-4 py-3">
                <FileVideo className="size-5 shrink-0 text-muted" aria-hidden />
                <div className="min-w-0 flex-1">
                  {p.exists ? (
                    <Link href={`/p/${p.id}`} className="font-medium hover:text-cam">{p.name}</Link>
                  ) : (
                    <span className="font-medium text-muted">{p.name}</span>
                  )}
                  <div className="truncate text-xs text-muted" title={p.path}>{p.path}</div>
                </div>
                <div className="shrink-0 text-xs">
                  {!p.exists ? (
                    <span className="inline-flex items-center gap-1 text-warn"><TriangleAlert className="size-3.5" />project.json missing</span>
                  ) : p.running ? (
                    <span className="inline-flex items-center gap-1 text-cam"><Loader2 className="size-3.5 animate-spin" />{p.running.label}</span>
                  ) : p.outputExists ? (
                    <span className="text-good">Output ready</span>
                  ) : (
                    <span className="text-muted">Not rendered yet</span>
                  )}
                </div>
                <button className="btn shrink-0 px-2" title="Remove from this list (files stay)" aria-label={`Remove ${p.name} from the list`} onClick={() => forget(p.id)}>
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <form onSubmit={open} className="rounded-lg border border-line bg-panel p-4">
          <h2 className="font-semibold">Open a project</h2>
          <label className="mt-3 block text-xs text-muted" htmlFor="open-path">Path to project.json or its folder</label>
          <input id="open-path" className="field mt-1" value={openPath} onChange={(e) => setOpenPath(e.target.value)} placeholder="D:\Recordings\edit-demo" />
          {openState.status === "error" && <p className="mt-2 text-sm text-bad">{openState.error}</p>}
          <button className="btn mt-3" disabled={!openPath.trim() || openState.status === "working"}>
            <FolderOpen className="size-4" /> Open project
          </button>
        </form>

        <form onSubmit={create} className="rounded-lg border border-line bg-panel p-4">
          <h2 className="font-semibold">Start from a recording</h2>
          <p className="mt-1 text-xs text-muted">Runs <code>clauditor init</code>: finds the taskbar, the speech span and a separate voice track.</p>
          {([
            ["video", "Recording (full path)", "D:\\Recordings\\demo.mp4"],
            ["outro", "Outro video (optional)", "D:\\Brand\\outro.mp4"],
            ["lang", "Spoken language code", "en"],
            ["out", "Output file name (optional)", "demo - edited.mp4"],
          ] as const).map(([k, label, ph]) => (
            <div key={k} className="mt-2">
              <label className="block text-xs text-muted" htmlFor={`init-${k}`}>{label}</label>
              <input id={`init-${k}`} className="field mt-1" value={init[k]} placeholder={ph} onChange={(e) => setInit({ ...init, [k]: e.target.value })} />
            </div>
          ))}
          {initState.status === "error" && <p className="mt-2 text-sm text-bad">{initState.error}</p>}
          <button className="btn btn-primary mt-3" disabled={!init.video.trim() || initState.status === "working"}>
            {initState.status === "working" ? <Loader2 className="size-4 animate-spin" /> : <FileVideo className="size-4" />}
            {initState.status === "working" ? "Creating project…" : "Create project"}
          </button>
        </form>
      </div>

      <McpHelp origin={origin} />
    </main>
  );
}

function McpHelp({ origin }: { origin: string }) {
  return (
    <section className="mt-8 rounded-lg border border-line p-4" aria-labelledby="mcp-h">
      <h2 id="mcp-h" className="font-semibold">Connect an agent</h2>
      <p className="mt-1 max-w-[70ch] text-sm text-muted">
        Run this in a terminal to connect Claude Code, Codex, Cursor, Gemini CLI, VS Code, Claude Desktop or Windsurf. It shows what it will change and asks first.
      </p>
      <CopyLine text="clauditor agents" label="Copy the setup command" />
      <p className="mt-3 max-w-[70ch] text-sm text-muted">
        Any other MCP client can run <code>clauditor mcp</code> over stdio, or connect to <span className="text-ink">{origin}/mcp</span> while the studio runs:
      </p>
      <CopyLine text={`claude mcp add --transport http clauditor ${origin}/mcp`} label="Copy the HTTP command" />
    </section>
  );
}

function CopyLine({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex items-center gap-2 rounded-md bg-bg px-3 py-2 text-sm">
      <code className="min-w-0 flex-1 truncate">{text}</code>
      <button
        className="btn px-2"
        aria-label={label}
        onClick={() => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}
      >
        {copied ? <Check className="size-4 text-good" /> : <Copy className="size-4" />}
      </button>
    </div>
  );
}
