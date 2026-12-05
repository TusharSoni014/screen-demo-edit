/** In-process events for live updates: file changes in a project, job changes. */
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";

export type SdeEvent =
  | { type: "files"; projectId: string; paths: string[] }
  | { type: "job"; projectId: string; jobId: string; state: string }
  | { type: "log"; projectId: string; jobId: string; lines: string[] };

type G = { bus: EventEmitter; watchers: Map<string, fs.FSWatcher> };
// survives dev hot reloads
const g = ((globalThis as any).__sdeEvents ??= { bus: new EventEmitter().setMaxListeners(0), watchers: new Map() }) as G;

export function emit(e: SdeEvent) {
  g.bus.emit("event", e);
}

export function subscribe(fn: (e: SdeEvent) => void): () => void {
  g.bus.on("event", fn);
  return () => g.bus.off("event", fn);
}

// noise the UI never needs to refresh for
const IGNORE = /(^|[\\/])(logs|fonts|\.anchor_cache\.json|.*\.tmp|.*\.part)$|[\\/]logs[\\/]|\.tmp$|\.part\.mp4$/;

/** Watch a project folder (recursive) and emit debounced "files" events. Idempotent. */
export function watchProject(projectId: string, dir: string) {
  if (g.watchers.has(projectId)) return;
  let pending = new Set<string>();
  let timer: NodeJS.Timeout | null = null;
  try {
    const w = fs.watch(dir, { recursive: true }, (_ev, name) => {
      if (!name || IGNORE.test(String(name))) return;
      pending.add(String(name).split(path.sep).join("/"));
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const paths = [...pending];
        pending = new Set();
        emit({ type: "files", projectId, paths });
      }, 300);
    });
    w.on("error", () => g.watchers.delete(projectId));
    g.watchers.set(projectId, w);
  } catch {
    // folder missing or watching unsupported: the UI still works, it just won't auto-refresh
  }
}
