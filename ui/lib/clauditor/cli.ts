/** How to start the Python `clauditor` CLI, and which commands the studio may run. */
import fs from "node:fs";
import path from "node:path";

export type Launcher = { cmd: string; pre: string[] };

/** `clauditor ui` sets CLAUDITOR_PYTHON (its own interpreter). Else the repo's .venv, else `clauditor` on PATH. */
export function findSde(): Launcher {
  const py = process.env.CLAUDITOR_PYTHON || process.env.SDE_PYTHON;
  if (py) return { cmd: py, pre: ["-m", "clauditor.cli"] };
  const bin = process.env.CLAUDITOR_BIN || process.env.SDE_BIN;
  if (bin) return { cmd: bin, pre: [] };
  const repo = process.env.CLAUDITOR_REPO || process.env.SDE_REPO || path.resolve(process.cwd(), "..");
  for (const c of [path.join(repo, ".venv", "Scripts", "clauditor.exe"), path.join(repo, ".venv", "bin", "clauditor")]) {
    if (fs.existsSync(/*turbopackIgnore: true*/ c)) return { cmd: c, pre: [] };
  }
  return { cmd: process.platform === "win32" ? "clauditor.exe" : "clauditor", pre: [] };
}

export const PIPE = ["captions", "anchor", "render", "audio", "assemble", "audit"] as const;
export const STEPS = ["transcribe", ...PIPE, "sheets"] as const;
export type Step = (typeof STEPS)[number];

export type RunRequest =
  | { step: "run"; from?: (typeof PIPE)[number]; to?: (typeof PIPE)[number] }
  | { step: "render"; start?: number; end?: number }
  | { step: Exclude<Step, "render"> };

/** CLI args for a request on a project.json. Only fixed flags; never a shell string. */
export function argsFor(projectJson: string, r: RunRequest): string[] {
  if (r.step === "run") {
    const a = ["run", projectJson];
    if (r.from) a.push("--from", r.from);
    if (r.to) a.push("--to", r.to);
    if (r.from && r.to && PIPE.indexOf(r.from) > PIPE.indexOf(r.to)) throw new Error("--from comes after --to");
    return a;
  }
  if (r.step === "render") {
    const a = ["render", projectJson];
    if (r.start !== undefined) a.push("--start", String(r.start));
    if (r.end !== undefined) a.push("--end", String(r.end));
    if (r.start !== undefined && r.end !== undefined && r.end <= r.start) throw new Error("end must be after start");
    return a;
  }
  if (!(STEPS as readonly string[]).includes(r.step)) throw new Error(`unknown step ${r.step}`);
  return [r.step, projectJson];
}

export function describe(r: RunRequest): string {
  if (r.step === "run") return `run ${r.from ?? PIPE[0]} → ${r.to ?? PIPE[PIPE.length - 1]}`;
  if (r.step === "render" && (r.start !== undefined || r.end !== undefined)) return `render ${r.start ?? 0}–${r.end ?? "end"} s`;
  return r.step;
}
