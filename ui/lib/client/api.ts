"use client";
/** Small fetch helpers for the studio's own API. */
export async function api<T = any>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.errors?.join?.("\n") || data?.error || `${res.status} ${res.statusText}`;
    throw new Error(msg);
  }
  return data as T;
}

export const fileUrl = (id: string, path: string, v?: number | string) =>
  `/api/projects/${id}/file?path=${encodeURIComponent(path)}${v ? `&v=${v}` : ""}`;

export function fmtTime(t: number): string {
  if (!Number.isFinite(t)) return "–";
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
}

/** Live events for one project (file changes, job state, log lines). */
export function subscribeEvents(projectId: string | null, onEvent: (e: any) => void): () => void {
  const es = new EventSource(`/api/events${projectId ? `?project=${projectId}` : ""}`);
  es.onmessage = (m) => {
    try {
      onEvent(JSON.parse(m.data));
    } catch {}
  };
  return () => es.close();
}
