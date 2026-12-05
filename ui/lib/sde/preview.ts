/**
 * A browser-friendly copy of the source for the preview: the video stream copied
 * as is (no re-encode, same timeline) plus the voice (or source audio) as AAC.
 * Screen recorders often write audio browsers can't decode (Bandicam's MP3 at a
 * "free" bitrate stops Chrome's playback), so the preview never plays the source
 * directly. Render and every other step still use the original files.
 *
 * State per project: missing -> building -> ready | failed (rebuilt when the
 * source or voice is newer than the copy).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { emit } from "./events";
import { P, type Loaded } from "./project";

export type PreviewState =
  | { status: "missing" }
  | { status: "building"; since: string }
  | { status: "ready"; path: string; mtime: number }
  | { status: "failed"; error: string };

type G = { building: Map<string, { since: string }>; failed: Map<string, string> };
const g = ((globalThis as any).__sdePreview ??= { building: new Map(), failed: new Map() }) as G;

function inputs(l: Loaded) {
  const work = P(l.dir, l.project?.work ?? "work")!;
  const src = P(l.dir, l.project?.source)!;
  const voice = P(l.dir, l.project?.voice);
  return { work, src, voice: voice && fs.existsSync(voice) ? voice : null, out: path.join(work, "preview.mp4") };
}

const mtime = (p: string | null) => {
  try {
    return p ? fs.statSync(p).mtimeMs : 0;
  } catch {
    return 0;
  }
};

export function previewState(l: Loaded): PreviewState {
  if (!l.project?.source) return { status: "failed", error: "project.json has no source" };
  const b = g.building.get(l.id);
  if (b) return { status: "building", since: b.since };
  const f = g.failed.get(l.id);
  if (f) return { status: "failed", error: f };
  const { src, voice, out } = inputs(l);
  const m = mtime(out);
  if (m && m >= mtime(src) && m >= mtime(voice)) return { status: "ready", path: out, mtime: m };
  return { status: "missing" };
}

/** Start building the copy if it is missing or stale. Returns the state after the call. */
export function ensurePreview(l: Loaded, retry = false): PreviewState {
  if (retry) g.failed.delete(l.id);
  const s = previewState(l);
  if (s.status !== "missing") return s;
  const { work, src, voice, out } = inputs(l);
  if (!fs.existsSync(src)) {
    g.failed.set(l.id, `source not found: ${src}`);
    return previewState(l);
  }
  fs.mkdirSync(work, { recursive: true });
  const tmp = out.replace(/\.mp4$/, ".part.mp4");
  const args = ["-v", "error", "-y", "-i", src];
  if (voice) args.push("-i", voice, "-map", "0:v:0", "-map", "1:a:0");
  else args.push("-map", "0:v:0", "-map", "0:a:0?");
  args.push("-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ac", "2", "-movflags", "+faststart", tmp);
  const since = new Date().toISOString();
  g.building.set(l.id, { since });
  let err = "";
  const child = spawn("ffmpeg", args, { windowsHide: true });
  child.stderr.on("data", (b) => (err += b));
  const done = (ok: boolean, msg?: string) => {
    g.building.delete(l.id);
    if (ok) {
      try {
        fs.renameSync(tmp, out);
      } catch (e: any) {
        g.failed.set(l.id, e.message);
      }
    } else {
      fs.rmSync(tmp, { force: true });
      g.failed.set(l.id, msg || err.trim().split(/\r?\n/).slice(-2).join(" ") || "ffmpeg failed");
    }
    emit({ type: "files", projectId: l.id, paths: ["work/preview.mp4"] });
  };
  child.on("error", (e) => done(false, `could not start ffmpeg: ${e.message}`));
  child.on("close", (code) => done(code === 0));
  return previewState(l);
}
