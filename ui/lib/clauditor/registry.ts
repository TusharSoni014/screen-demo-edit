/** The list of projects the studio knows about: ~/.clauditor/projects.json (or $CLAUDITOR_HOME). */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

export type Entry = { id: string; path: string; added: string };

export function sdeHome(): string {
  return process.env.CLAUDITOR_HOME || path.join(os.homedir(), ".clauditor");
}
const file = () => path.join(sdeHome(), "projects.json");

/** Stable id for a project.json path (case-insensitive on Windows). */
export function projectId(p: string): string {
  let abs = path.resolve(p);
  if (process.platform === "win32") abs = abs.toLowerCase();
  return crypto.createHash("sha1").update(abs).digest("hex").slice(0, 10);
}

/** Where the project list lived before the rename to clauditor. */
const legacyFile = () => path.join(os.homedir(), ".sde", "projects.json");

function read(): Entry[] {
  try {
    const f = fs.existsSync(file()) || process.env.CLAUDITOR_HOME ? file() : legacyFile();
    const data = JSON.parse(fs.readFileSync(f, "utf8"));
    return Array.isArray(data.projects) ? data.projects : [];
  } catch {
    return [];
  }
}
function write(list: Entry[]) {
  fs.mkdirSync(sdeHome(), { recursive: true });
  const tmp = file() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ projects: list }, null, 1));
  fs.renameSync(tmp, file());
}

export function listEntries(): Entry[] {
  return read();
}

export function getEntry(id: string): Entry | undefined {
  return read().find((e) => e.id === id);
}

/** Add a project.json (or a folder holding one). Throws with a readable message if it is not there. */
export function addProject(p: string): Entry {
  let abs = path.resolve(p);
  if (fs.existsSync(/*turbopackIgnore: true*/ abs) && fs.statSync(/*turbopackIgnore: true*/ abs).isDirectory()) abs = path.join(abs, "project.json");
  if (!fs.existsSync(/*turbopackIgnore: true*/ abs)) throw new Error(`no project.json at ${abs}`);
  const id = projectId(abs);
  const list = read();
  const found = list.find((e) => e.id === id);
  if (found) return found;
  const entry = { id, path: abs, added: new Date().toISOString() };
  write([entry, ...list]);
  return entry;
}

/** Forget a project. Never touches its files. */
export function removeProject(id: string): boolean {
  const list = read();
  const next = list.filter((e) => e.id !== id);
  if (next.length === list.length) return false;
  write(next);
  return true;
}
