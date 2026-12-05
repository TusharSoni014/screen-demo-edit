/**
 * Jobs: one `clauditor` CLI process, with an explicit state machine
 *   queued -> running -> succeeded | failed | cancelled
 * At most one job runs per project. Logs go to <work>/logs/<id>.log and a small
 * <id>.json, so finished jobs (and jobs cut short by a studio restart) are still
 * listed after the server restarts.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { emit } from "./events";
import { argsFor, describe, findSde, type Launcher, type RunRequest } from "./cli";

export type JobState = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export const TERMINAL: JobState[] = ["succeeded", "failed", "cancelled"];
const NEXT: Record<JobState, JobState[]> = {
  queued: ["running", "failed", "cancelled"],
  running: ["succeeded", "failed", "cancelled"],
  succeeded: [],
  failed: [],
  cancelled: [],
};

export type Job = {
  id: string;
  projectId: string;
  label: string;
  args: string[];
  state: JobState;
  exitCode: number | null;
  error?: string;
  startedAt: string;
  endedAt?: string;
  logPath: string;
};
export type JobView = Job & { tail: string[] };

type Live = { job: Job; tail: string[]; child?: ChildProcess; cancelRequested: boolean; waiters: Set<() => void> };
type G = { jobs: Map<string, Live> };
const g = ((globalThis as any).__sdeJobs ??= { jobs: new Map() }) as G;
const TAIL = 400;

function metaPath(j: Job) {
  return j.logPath.replace(/\.log$/, ".json");
}
function persist(j: Job) {
  try {
    fs.writeFileSync(metaPath(j), JSON.stringify(j));
  } catch {}
}

function transition(l: Live, to: JobState, patch: Partial<Job> = {}) {
  if (!NEXT[l.job.state].includes(to)) return; // ignore impossible moves (e.g. exit after cancel)
  Object.assign(l.job, patch, { state: to });
  if (TERMINAL.includes(to)) l.job.endedAt = new Date().toISOString();
  persist(l.job);
  emit({ type: "job", projectId: l.job.projectId, jobId: l.job.id, state: to });
  if (TERMINAL.includes(to)) {
    l.waiters.forEach((w) => w());
    l.waiters.clear();
  }
}

export function runningJob(projectId: string): Job | undefined {
  for (const l of g.jobs.values()) if (l.job.projectId === projectId && !TERMINAL.includes(l.job.state)) return l.job;
}

export type StartOpts = {
  projectId: string;
  projectJson: string;
  workDir: string;
  request: RunRequest;
  /** tests inject a fake command; normally the clauditor CLI */
  launcher?: Launcher;
  argsOverride?: string[];
};

export function startJob(o: StartOpts): { ok: true; job: Job } | { ok: false; running?: Job; error?: string } {
  const busy = runningJob(o.projectId);
  if (busy) return { ok: false, running: busy, error: `job ${busy.id} (${busy.label}) is still running` };
  let args: string[];
  try {
    args = o.argsOverride ?? argsFor(o.projectJson, o.request);
  } catch (e: any) {
    return { ok: false, error: e.message };
  }
  const logs = path.join(o.workDir, "logs");
  fs.mkdirSync(logs, { recursive: true });
  const id = `${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}-${crypto.randomBytes(2).toString("hex")}`;
  const job: Job = {
    id, projectId: o.projectId, label: describe(o.request), args, state: "queued", exitCode: null,
    startedAt: new Date().toISOString(), logPath: path.join(logs, `${id}.log`),
  };
  const live: Live = { job, tail: [], cancelRequested: false, waiters: new Set() };
  g.jobs.set(id, live);
  persist(job);

  const launcher = o.launcher ?? findSde();
  const log = fs.createWriteStream(job.logPath);
  let partial = "";
  const onData = (buf: Buffer) => {
    log.write(buf);
    const text = partial + buf.toString("utf8");
    const parts = text.split(/\r\n|\n|\r/);
    partial = parts.pop() ?? "";
    const lines = parts.filter((s) => s.trim() !== "");
    if (!lines.length) return;
    live.tail.push(...lines);
    if (live.tail.length > TAIL) live.tail.splice(0, live.tail.length - TAIL);
    emit({ type: "log", projectId: job.projectId, jobId: id, lines });
  };
  const finish = (code: number | null, err?: string) => {
    if (partial.trim()) live.tail.push(partial);
    log.end();
    if (live.cancelRequested) transition(live, "cancelled", { exitCode: code });
    else if (code === 0) transition(live, "succeeded", { exitCode: 0 });
    else transition(live, "failed", { exitCode: code, error: err ?? lastError(live.tail) ?? `exit code ${code}` });
  };

  try {
    const child = spawn(launcher.cmd, [...launcher.pre, ...args], {
      cwd: path.dirname(o.projectJson),
      env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1" },
      windowsHide: true,
      detached: process.platform !== "win32", // own process group, so cancel stops ffmpeg too
    });
    live.child = child;
    transition(live, "running");
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("error", (e) => finish(null, `could not start ${launcher.cmd}: ${e.message}`));
    child.on("close", (code) => finish(code));
  } catch (e: any) {
    finish(null, e.message);
  }
  return { ok: true, job };
}

function lastError(tail: string[]): string | undefined {
  for (let i = tail.length - 1; i >= Math.max(0, tail.length - 30); i--) {
    if (/error|failed|exception|not found|usage:/i.test(tail[i])) return tail[i].slice(0, 300);
  }
}

export function cancelJob(id: string): boolean {
  const l = g.jobs.get(id);
  if (!l || TERMINAL.includes(l.job.state)) return false;
  l.cancelRequested = true;
  const pid = l.child?.pid;
  if (!pid) {
    transition(l, "cancelled");
    return true;
  }
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
  else {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      l.child?.kill("SIGTERM");
    }
  }
  return true;
}

export function getJob(id: string): JobView | undefined {
  const l = g.jobs.get(id);
  return l ? { ...l.job, tail: [...l.tail] } : undefined;
}

/** Wait until the job ends or `seconds` pass; returns the job either way. */
export async function waitJob(id: string, seconds: number): Promise<JobView | undefined> {
  const l = g.jobs.get(id);
  if (!l) return undefined;
  if (!TERMINAL.includes(l.job.state) && seconds > 0) {
    await new Promise<void>((res) => {
      const t = setTimeout(done, seconds * 1000);
      function done() {
        clearTimeout(t);
        l!.waiters.delete(done);
        res();
      }
      l.waiters.add(done);
    });
  }
  return getJob(id);
}

/** Jobs of a project, newest first: live ones plus finished ones on disk. */
export function listJobs(projectId: string, workDir: string, limit = 20): Job[] {
  const byId = new Map<string, Job>();
  const logs = path.join(workDir, "logs");
  let names: string[] = [];
  try {
    names = fs.readdirSync(logs).filter((n) => n.endsWith(".json"));
  } catch {}
  for (const n of names) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(logs, n), "utf8")) as Job;
      if (j.projectId !== projectId) continue;
      if (!TERMINAL.includes(j.state) && !g.jobs.has(j.id)) {
        // the studio stopped while this ran: it can't still be running under us
        j.state = "failed";
        j.error = "the studio stopped while this job ran";
      }
      byId.set(j.id, j);
    } catch {}
  }
  for (const l of g.jobs.values()) if (l.job.projectId === projectId) byId.set(l.job.id, { ...l.job });
  return [...byId.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit);
}

/** Last lines of a job's log (live tail, or read from disk for old jobs). */
export function jobLog(j: Job, lines = 200): string[] {
  const l = g.jobs.get(j.id);
  if (l) return l.tail.slice(-lines);
  try {
    return fs.readFileSync(j.logPath, "utf8").split(/\r\n|\n|\r/).filter((s) => s.trim()).slice(-lines);
  } catch {
    return [];
  }
}
