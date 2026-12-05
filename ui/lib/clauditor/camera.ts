/**
 * The render.py virtual camera, ported so the browser preview shows exactly the
 * frame the renderer will use. Keep in step with render.py (rect_of, _rect_at,
 * box_at, ease).
 */
import type { Box } from "./schema";

export type Rect = [x: number, y: number, w: number, h: number];
export type ResolvedHighlight = { t0: number; t1: number; box?: Box; keys?: [number, Box][]; text?: string };

export function ease(p: number): number {
  p = Math.min(Math.max(p, 0), 1);
  return p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;
}

type PlanLike = { states: Record<string, number[]>; shots: unknown[]; highlights?: unknown[] };

/** Shots as [t, state], sorted; anchored (object) shots use their planned t. */
export function shotList(plan: PlanLike): [number, string][] {
  return plan.shots
    .map((s) => (Array.isArray(s) ? [Number(s[0]), String(s[1])] : [Number((s as any).t), String((s as any).state)]) as [number, string])
    .sort((a, b) => a[0] - b[0]);
}

export function highlightList(plan: PlanLike): ResolvedHighlight[] {
  return (plan.highlights ?? []).map((h) =>
    Array.isArray(h) ? { t0: h[0], t1: h[1], box: h[2] as Box } : (h as ResolvedHighlight),
  );
}

export function makeCamera(plan: PlanLike, SW: number, SH: number, moveS = 0.55) {
  const states: Record<string, [number, number, number]> = {};
  for (const [k, v] of Object.entries(plan.states)) states[k] = [v[0], v[1], v[2]];
  states.F ??= [SW / 2, SH / 2, 1];
  const shots = shotList(plan).filter(([, s]) => s in states);

  const rectOf = ([cx, cy, z]: [number, number, number]): Rect => {
    const w = SW / z, h = SH / z;
    return [Math.min(Math.max(cx - w / 2, 0), SW - w), Math.min(Math.max(cy - h / 2, 0), SH - h), w, h];
  };

  const starts: Rect[] = [];
  const rectAt = (t: number, upto: number): Rect => {
    let r = rectOf(states.F);
    for (let i = 0; i < upto; i++) {
      const [t0, name] = shots[i];
      if (t < t0) break;
      const tgt = rectOf(states[name]), frm = starts[i];
      const p = ease((t - t0) / moveS);
      const w = Math.exp(Math.log(frm[2]) + (Math.log(tgt[2]) - Math.log(frm[2])) * p);
      const fc = [frm[0] + frm[2] / 2, frm[1] + frm[3] / 2], tc = [tgt[0] + tgt[2] / 2, tgt[1] + tgt[3] / 2];
      const c = [fc[0] + (tc[0] - fc[0]) * p, fc[1] + (tc[1] - fc[1]) * p];
      const h = (w * SH) / SW;
      r = [Math.min(Math.max(c[0] - w / 2, 0), SW - w), Math.min(Math.max(c[1] - h / 2, 0), SH - h), w, h];
    }
    return r;
  };
  for (let i = 0; i < shots.length; i++) starts.push(i ? rectAt(shots[i][0] - 1e-6, i) : rectOf(states.F));

  return {
    shots,
    cam: (t: number) => rectAt(t, shots.length),
    rectOf: (name: string) => (states[name] ? rectOf(states[name]) : null),
  };
}

/** Highlight box at time t (follows "keys" from clauditor anchor when present). */
export function boxAt(h: ResolvedHighlight, t: number): Box | null {
  const ks = h.keys;
  if (!ks || !ks.length) return h.box ?? null;
  if (t <= ks[0][0]) return ks[0][1];
  for (let i = 0; i + 1 < ks.length; i++) {
    const [ta, ba] = ks[i], [tb, bb] = ks[i + 1];
    if (ta <= t && t <= tb) {
      const p = (t - ta) / Math.max(tb - ta, 1e-6);
      return ba.map((v, j) => v + (bb[j] - v) * p) as Box;
    }
  }
  return ks[ks.length - 1][1];
}
