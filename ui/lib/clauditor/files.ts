/** Which files the studio may serve over HTTP: the project folder, plus the
 * project's own source, voice, outro and output files. Nothing else. */
import fs from "node:fs";
import path from "node:path";
import { P, type Loaded } from "./project";

const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);

function real(p: string): string | null {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return null;
  }
}

export function isInside(child: string, parent: string): boolean {
  const rel = path.relative(norm(parent), norm(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** Absolute path of an existing file the project may serve, or null. */
export function resolveServable(l: Pick<Loaded, "dir" | "project">, relOrAbs: string): string | null {
  if (!relOrAbs || relOrAbs.includes("\0")) return null;
  const abs = path.isAbsolute(relOrAbs) ? path.normalize(relOrAbs) : path.join(l.dir, relOrAbs);
  const r = real(abs);
  if (!r || !fs.statSync(/*turbopackIgnore: true*/ r).isFile()) return null;
  const dir = real(l.dir);
  if (dir && isInside(r, dir)) return r;
  for (const k of ["source", "voice", "outro", "output"]) {
    const own = P(l.dir, l.project?.[k]);
    const ownReal = own && real(own);
    if (ownReal && norm(ownReal) === norm(r)) return r;
  }
  return null;
}

export const MIME: Record<string, string> = {
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska",
  ".wav": "audio/wav", ".mp3": "audio/mpeg", ".flac": "audio/flac", ".m4a": "audio/mp4",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
  ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".srt": "text/plain; charset=utf-8",
  ".ass": "text/plain; charset=utf-8", ".log": "text/plain; charset=utf-8",
};
export const mimeOf = (p: string) => MIME[path.extname(p).toLowerCase()] ?? "application/octet-stream";

/** Images of a kind, newest first, as project-relative paths. */
export function listImages(l: Loaded, kind: "audit" | "sheets" | "frames"): string[] {
  if (!l.project) return [];
  const work = P(l.dir, l.project.work ?? "work")!;
  const sub = kind === "audit" ? "audit" : "sheets";
  const d = path.join(work, sub);
  let names: string[] = [];
  try {
    names = fs.readdirSync(d).filter((n) => /\.(jpe?g|png)$/i.test(n));
  } catch {
    return [];
  }
  if (kind === "sheets") names = names.filter((n) => n.startsWith("sheet_"));
  if (kind === "frames") names = names.filter((n) => n.startsWith("at_"));
  return names.sort().map((n) => path.relative(l.dir, path.join(d, n)).split(path.sep).join("/"));
}
