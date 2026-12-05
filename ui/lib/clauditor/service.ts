/** The operations both the UI's API routes and the MCP tools use. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { findSde, type RunRequest } from "./cli";
import { watchProject } from "./events";
import { listJobs, runningJob, startJob, type Job } from "./jobs";
import { P, loadProject, type Loaded } from "./project";
import { addProject, listEntries } from "./registry";

export class NotFound extends Error {}

export function requireProject(id: string): Loaded {
  const l = loadProject(id);
  if (!l) throw new NotFound(`no project with id ${id}; list_projects shows the ids`);
  watchProject(id, l.dir);
  return l;
}

export function workDir(l: Loaded): string {
  return P(l.dir, l.project?.work ?? "work")!;
}

export type ProjectSummary = {
  id: string;
  path: string;
  name: string;
  exists: boolean;
  output?: string;
  outputExists?: boolean;
  running?: Pick<Job, "id" | "label" | "state">;
};

export function summaries(): ProjectSummary[] {
  return listEntries().map((e) => {
    const exists = fs.existsSync(e.path);
    const l = exists ? loadProject(e.id) : null;
    const out = l?.project?.output ? P(l.dir, l.project.output)! : undefined;
    const run = runningJob(e.id);
    return {
      id: e.id,
      path: e.path,
      name: out ? path.basename(out, path.extname(out)) : path.basename(path.dirname(e.path)),
      exists,
      output: out,
      outputExists: out ? fs.existsSync(out) : undefined,
      running: run && { id: run.id, label: run.label, state: run.state },
    };
  });
}

export function run(id: string, request: RunRequest) {
  const l = requireProject(id);
  if (!l.project) return { ok: false as const, error: "project.json could not be read" };
  return startJob({ projectId: id, projectJson: l.path, workDir: workDir(l), request });
}

export function jobs(id: string) {
  const l = requireProject(id);
  return listJobs(id, workDir(l));
}

/** Run the CLI and collect its output (for short commands: init, frames). */
export function exec(args: string[], cwd: string, timeoutMs = 120_000): Promise<{ code: number | null; out: string }> {
  const clauditor = findSde();
  return new Promise((resolve) => {
    let out = "";
    const child = spawn(clauditor.cmd, [...clauditor.pre, ...args], {
      cwd, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1" },
    });
    const t = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on("data", (b) => (out += b));
    child.stderr.on("data", (b) => (out += b));
    child.on("error", (e) => {
      clearTimeout(t);
      resolve({ code: null, out: `could not start ${clauditor.cmd}: ${e.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(t);
      resolve({ code, out });
    });
  });
}

/** A full-resolution frame of the cropped source at trimmed time t (optionally with a 100 px grid). */
export async function frame(id: string, t: number, grid = false): Promise<{ path: string; data: Buffer }> {
  const l = requireProject(id);
  if (!l.project) throw new Error("project.json could not be read");
  const [a, b] = l.project.trim as [number, number];
  if (!(t >= 0 && t <= b - a)) throw new Error(`t must be between 0 and ${(b - a).toFixed(2)} (trimmed timeline)`);
  const tt = Math.round(t * 100) / 100;
  const r = await exec(["sheets", l.path, "--at", String(tt), ...(grid ? ["--grid"] : [])], l.dir, 60_000);
  const line = r.out.split(/\r?\n/).map((s) => s.trim()).filter((s) => /\.jpg$/i.test(s)).pop();
  if (r.code !== 0 || !line) throw new Error(`clauditor sheets failed: ${r.out.trim().split(/\r?\n/).slice(-3).join(" | ")}`);
  const p = path.isAbsolute(line) ? line : path.join(l.dir, line);
  const out = grid ? p.replace(/\.jpg$/i, ".grid.jpg") : p;
  if (grid) fs.copyFileSync(p, out); // keep gridded and plain frames apart
  return { path: out, data: fs.readFileSync(out) };
}

export type InitArgs = { video: string; outro?: string; lang?: string; out?: string; dir?: string };

export async function initProject(a: InitArgs) {
  if (!fs.existsSync(a.video)) throw new Error(`video not found: ${a.video}`);
  if (a.outro && !fs.existsSync(a.outro)) throw new Error(`outro not found: ${a.outro}`);
  const args = ["init", path.resolve(a.video)];
  if (a.outro) args.push("--outro", path.resolve(a.outro));
  if (a.lang) args.push("--lang", a.lang);
  if (a.out) args.push("--out", a.out);
  if (a.dir) args.push("--dir", path.resolve(a.dir));
  const r = await exec(args, path.dirname(path.resolve(a.video)), 600_000);
  if (r.code !== 0) throw new Error(`clauditor init failed: ${r.out.trim().split(/\r?\n/).slice(-5).join(" | ")}`);
  const m = r.out.match(/^\{.*"project":\s*"([^"]+)".*$/m);
  const pj = m ? JSON.parse(`"${m[1]}"`) : null;
  if (!pj) throw new Error("clauditor init did not report a project.json");
  const entry = addProject(pj);
  return { entry, report: r.out };
}
