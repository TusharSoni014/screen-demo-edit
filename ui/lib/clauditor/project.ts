/** Read and write a project's files (project.json, plan.json, captions.json) safely. */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { getEntry } from "./registry";
import {
  CaptionsSchema, PlanSchema, ProjectSchema, captionIssues, formatZodError,
  type Caption, type CaptionIssue, type Plan,
} from "./schema";

export type Issue = { level: "error" | "warn"; msg: string };
export type Loaded = {
  id: string;
  path: string;
  dir: string;
  project: Record<string, any> | null;
  plan: Plan | null;
  /** plan.resolved.json when it is at least as new as plan.json (what render uses) */
  resolved: Plan | null;
  resolvedFresh: boolean;
  captions: Caption[] | null;
  captionIssues: CaptionIssue[];
  files: Record<string, { path: string; exists: boolean; mtime?: number; size?: number }>;
  issues: Issue[];
};

export type SaveResult = { ok: true } | { ok: false; errors: string[] };

/** Resolve a project-relative path the way common.py does. */
export function P(dir: string, rel: string | null | undefined): string | null {
  if (!rel) return null;
  return path.isAbsolute(rel) ? path.normalize(rel) : path.join(dir, rel);
}

function stat(p: string | null) {
  if (!p) return { path: "", exists: false };
  try {
    const s = fs.statSync(p);
    return { path: p, exists: true, mtime: s.mtimeMs, size: s.size };
  } catch {
    return { path: p, exists: false };
  }
}

function readJson(p: string): { ok: true; data: unknown } | { ok: false; err: string } {
  try {
    return { ok: true, data: JSON.parse(fs.readFileSync(p, "utf8")) };
  } catch (e: any) {
    return { ok: false, err: e.code === "ENOENT" ? "missing" : `invalid JSON: ${e.message}` };
  }
}

/** Write JSON atomically (temp file + rename) so a reader never sees half a file. */
export function writeJsonAtomic(p: string, data: unknown) {
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1) + "\n", "utf8");
  try {
    fs.renameSync(tmp, p);
  } catch {
    fs.copyFileSync(tmp, p);
    fs.rmSync(tmp, { force: true });
  }
}

export function planFile(dir: string, project: Record<string, any>) {
  const plan = P(dir, project.plan ?? "plan.json")!;
  return { plan, resolved: plan.replace(/\.json$/, ".resolved.json") };
}
export function captionsFile(dir: string, project: Record<string, any>) {
  return P(dir, project.captions ?? "captions.json")!;
}

export function loadProject(id: string): Loaded | null {
  const entry = getEntry(id);
  if (!entry) return null;
  return loadProjectAt(entry.path, id);
}

export function loadProjectAt(projectPath: string, id = ""): Loaded {
  const dir = path.dirname(projectPath);
  const issues: Issue[] = [];
  const out: Loaded = {
    id, path: projectPath, dir, project: null, plan: null, resolved: null, resolvedFresh: false,
    captions: null, captionIssues: [], files: {}, issues,
  };
  const pj = readJson(projectPath);
  if (!pj.ok) {
    issues.push({ level: "error", msg: `project.json ${pj.err}` });
    return out;
  }
  const parsed = ProjectSchema.safeParse(pj.data);
  if (!parsed.success) formatZodError(parsed.error).forEach((m) => issues.push({ level: "error", msg: `project.json ${m}` }));
  const project = pj.data as Record<string, any>;
  out.project = project;

  for (const k of ["source", "voice", "outro", "output"] as const) {
    const f = stat(P(dir, project[k]));
    if (project[k]) out.files[k] = f;
    if (project[k] && !f.exists && k !== "output") issues.push({ level: "error", msg: `${k} file not found: ${f.path}` });
  }
  const work = P(dir, project.work ?? "work")!;
  out.files.main = stat(path.join(work, "main.mp4"));
  out.files.transcript = stat(path.join(work, "transcript.txt"));

  const pf = planFile(dir, project);
  const plan = readJson(pf.plan);
  if (!plan.ok) issues.push({ level: plan.err === "missing" ? "warn" : "error", msg: `plan.json ${plan.err}` });
  else {
    const p = PlanSchema.safeParse(plan.data);
    if (p.success) out.plan = p.data;
    else formatZodError(p.error).forEach((m) => issues.push({ level: "error", msg: `plan.json ${m}` }));
  }
  const res = readJson(pf.resolved);
  if (res.ok) {
    const p = PlanSchema.safeParse(res.data);
    if (p.success) out.resolved = p.data;
    const a = stat(pf.plan), b = stat(pf.resolved);
    out.resolvedFresh = !!(a.mtime && b.mtime && b.mtime >= a.mtime);
    if (!out.resolvedFresh) issues.push({ level: "warn", msg: "plan.json changed since the last `clauditor anchor`; run anchor before render" });
  }

  const cf = captionsFile(dir, project);
  const caps = readJson(cf);
  if (caps.ok) {
    const c = CaptionsSchema.safeParse(caps.data);
    if (c.success) {
      out.captions = c.data;
      out.captionIssues = captionIssues(c.data);
    } else formatZodError(c.error).forEach((m) => issues.push({ level: "error", msg: `captions.json ${m}` }));
  } else if (caps.err !== "missing") issues.push({ level: "error", msg: `captions.json ${caps.err}` });
  return out;
}

function saveValidated<T>(schema: z.ZodType<T>, file: string, data: unknown): SaveResult {
  const r = schema.safeParse(data);
  if (!r.success) return { ok: false, errors: formatZodError(r.error) };
  // keep the caller's exact JSON (passthrough keys, array/object forms), not zod's defaults
  writeJsonAtomic(file, data);
  return { ok: true };
}

export function savePlan(l: Loaded, plan: unknown): SaveResult {
  if (!l.project) return { ok: false, errors: ["project.json could not be read"] };
  return saveValidated(PlanSchema, planFile(l.dir, l.project).plan, plan);
}

export function saveCaptions(l: Loaded, caps: unknown): SaveResult {
  if (!l.project) return { ok: false, errors: ["project.json could not be read"] };
  return saveValidated(CaptionsSchema, captionsFile(l.dir, l.project), caps);
}

/** Shallow-merge a patch into project.json; a key set to null is removed. */
export function updateProject(l: Loaded, patch: Record<string, unknown>): SaveResult {
  if (!l.project) return { ok: false, errors: ["project.json could not be read"] };
  const next: Record<string, unknown> = { ...l.project };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete next[k];
    else next[k] = v;
  }
  return saveValidated(ProjectSchema, l.path, next);
}
