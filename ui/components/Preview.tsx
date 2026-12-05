"use client";
/**
 * Draws the source recording through the render camera, so zooms and highlights
 * can be checked without rendering. Edit view: the whole cropped frame with the
 * camera rectangle; Camera view: what render.py will output (approximately: no
 * motion blur, highlight ring simplified).
 */
import { useEffect, useMemo, useRef } from "react";
import { boxAt, highlightList, makeCamera, ease, type ResolvedHighlight } from "@/lib/clauditor/camera";

export type PreviewMode = "edit" | "camera";
type PlanLike = { states: Record<string, number[]>; shots: unknown[]; highlights?: unknown[] };

type Props = {
  src: string;
  trimStart: number;
  duration: number;
  crop: [number, number, number, number];
  outSize: [number, number];
  plan: PlanLike | null;
  moveS: number;
  accent: string;
  dim: number;
  mode: PreviewMode;
  t: number;
  playing: boolean;
  selectedHighlight: number | null;
  captions: [number, number, string][];
  onTime: (t: number) => void;
  onEnded: () => void;
  onStatus: (s: { kind: "loading" | "ready" | "error"; msg?: string }) => void;
};

export default function Preview(p: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cx, cy, cw, ch] = p.crop;
  const cam = useMemo(() => (p.plan ? makeCamera(p.plan, cw, ch, p.moveS) : null), [p.plan, cw, ch, p.moveS]);
  const hls = useMemo<ResolvedHighlight[]>(() => (p.plan ? highlightList(p.plan) : []), [p.plan]);
  const live = useRef(p);
  live.current = p;
  const lastTick = useRef(0);
  const fns = useRef<{ drawEdit: typeof drawEdit; drawCamera: typeof drawCamera }>(null!);

  // play / pause follow the prop
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (p.playing) v.play().catch(() => p.onEnded());
    else v.pause();
  }, [p.playing]); // eslint-disable-line react-hooks/exhaustive-deps

  // seek when t changes from outside (timeline click) while paused
  useEffect(() => {
    const v = videoRef.current;
    if (!v || p.playing) return;
    const want = p.trimStart + p.t;
    if (Math.abs(v.currentTime - want) > 0.02) v.currentTime = want;
  }, [p.t, p.playing, p.trimStart]);

  // draw loop
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const v = videoRef.current, c = canvasRef.current;
      if (!v || !c) return;
      const P = live.current;
      const rect = c.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const W = Math.round(rect.width * dpr), H = Math.round(rect.height * dpr);
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      const g = c.getContext("2d")!;
      g.fillStyle = "#000";
      g.fillRect(0, 0, W, H);
      let t = P.t;
      if (P.playing) {
        t = v.currentTime - P.trimStart;
        if (t >= P.duration) { P.onEnded(); t = P.duration; }
        const now = performance.now();
        if (now - lastTick.current > 33) { lastTick.current = now; P.onTime(t); }
      }
      if (v.readyState < 2) return;
      if (P.mode === "edit") fns.current.drawEdit(g, v, W, H, t, P, dpr);
      else fns.current.drawCamera(g, v, W, H, t, P, dpr);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  function rrect(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, r: number) {
    g.beginPath();
    g.roundRect(x0, y0, x1 - x0, y1 - y0, r);
  }

  function drawEdit(g: CanvasRenderingContext2D, v: HTMLVideoElement, W: number, H: number, t: number, P: Props, dpr: number) {
    const s = Math.min(W / cw, H / ch);
    const ox = (W - cw * s) / 2, oy = (H - ch * s) / 2;
    g.drawImage(v, cx, cy, cw, ch, ox, oy, cw * s, ch * s);
    const X = (x: number) => ox + x * s, Y = (y: number) => oy + y * s;
    hls.forEach((h, i) => {
      const active = h.t0 <= t && t <= h.t1;
      if (!active && P.selectedHighlight !== i) return;
      const b = boxAt(h, Math.min(Math.max(t, h.t0), h.t1));
      if (!b) return;
      g.save();
      g.strokeStyle = P.accent;
      g.lineWidth = (P.selectedHighlight === i ? 3 : 2) * dpr;
      if (!active) g.setLineDash([6 * dpr, 5 * dpr]);
      g.fillStyle = active ? P.accent + "22" : "transparent";
      rrect(g, X(b[0]), Y(b[1]), X(b[2]), Y(b[3]), 6 * dpr);
      g.fill();
      g.stroke();
      g.restore();
    });
    if (cam) {
      const r = cam.cam(t);
      if (r[2] < cw - 0.5) {
        g.save();
        g.fillStyle = "rgba(0,0,0,0.38)";
        g.beginPath();
        g.rect(ox, oy, cw * s, ch * s);
        g.rect(X(r[0]), Y(r[1]), r[2] * s, r[3] * s);
        g.fill("evenodd");
        g.restore();
      }
      g.strokeStyle = "#4fc3d0";
      g.lineWidth = 2 * dpr;
      g.strokeRect(X(r[0]) + dpr, Y(r[1]) + dpr, r[2] * s - 2 * dpr, r[3] * s - 2 * dpr);
      g.fillStyle = "#4fc3d0";
      g.font = `${12 * dpr}px system-ui, sans-serif`;
      g.fillText(`${(cw / r[2]).toFixed(2)}×`, X(r[0]) + 8 * dpr, Y(r[1]) + 18 * dpr);
    }
  }

  function drawCamera(g: CanvasRenderingContext2D, v: HTMLVideoElement, W: number, H: number, t: number, P: Props, dpr: number) {
    const [OW, OH] = P.outSize;
    const so = Math.min(W / OW, H / OH);
    const fx = (W - OW * so) / 2, fy = (H - OH * so) / 2;
    // inner picture fitted inside the output frame with bars, as render.py does
    let IW: number, IH: number;
    if (cw / ch >= OW / OH) { IW = OW; IH = (OW * ch) / cw; } else { IH = OH; IW = (OH * cw) / ch; }
    const ix = fx + ((OW - IW) / 2) * so, iy = fy + ((OH - IH) / 2) * so, iw = IW * so, ih = IH * so;
    const r = cam ? cam.cam(t) : [0, 0, cw, ch];
    g.drawImage(v, cx + r[0], cy + r[1], r[2], r[3], ix, iy, iw, ih);
    const k = iw / r[2];
    for (const h of hls) {
      if (!(h.t0 <= t && t <= h.t1)) continue;
      const b = boxAt(h, t);
      if (!b) continue;
      const e = ease(Math.min((t - h.t0) / 0.28, (h.t1 - t) / 0.25, 1));
      const pad = (10 + (1 - e) * 26) * (iw / IW);
      const x0 = ix + (b[0] - r[0]) * k - pad, y0 = iy + (b[1] - r[1]) * k - pad;
      const x1 = ix + (b[2] - r[0]) * k + pad, y1 = iy + (b[3] - r[1]) * k + pad;
      g.save();
      g.fillStyle = `rgba(0,0,0,${P.dim * e})`;
      g.beginPath();
      g.rect(ix, iy, iw, ih);
      g.roundRect(x0, y0, x1 - x0, y1 - y0, 16 * (iw / IW));
      g.fill("evenodd");
      g.globalAlpha = e;
      g.strokeStyle = P.accent;
      g.lineWidth = 3 * (iw / IW) * 1.5;
      g.shadowColor = P.accent;
      g.shadowBlur = 14 * dpr;
      rrect(g, x0, y0, x1, y1, 16 * (iw / IW));
      g.stroke();
      g.restore();
    }
    // burned-in caption (approximation of the .ass style: dark box, bottom centre)
    const cap = P.captions.find((c) => c[0] <= t && t < c[1]);
    if (cap) {
      const fs = 44 * so, maxW = (OW - 460) * so;
      g.save();
      g.font = `600 ${fs}px Inter, "Segoe UI", system-ui, sans-serif`;
      const words = cap[2].split(/\s+/), lines: string[] = [];
      let cur = "";
      for (const w of words) {
        const next = cur ? `${cur} ${w}` : w;
        if (g.measureText(next).width > maxW && cur) { lines.push(cur); cur = w; } else cur = next;
      }
      if (cur) lines.push(cur);
      const lh = fs * 1.25, base = fy + OH * so - 52 * so;
      lines.forEach((ln, k) => {
        const y = base - (lines.length - 1 - k) * lh;
        const w = g.measureText(ln).width;
        g.fillStyle = "rgba(0,0,0,0.6)";
        g.fillRect(fx + (OW * so - w) / 2 - 10 * so, y - fs, w + 20 * so, lh);
        g.fillStyle = "#fff";
        g.fillText(ln, fx + (OW * so - w) / 2, y - fs * 0.18);
      });
      g.restore();
    }
  }

  // the draw loop is started once; it reads the latest drawing functions (and their plan) from here
  fns.current = { drawEdit, drawCamera };

  return (
    <div className="relative h-full w-full bg-black">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label="Preview of the edit" role="img" />
      <video
        ref={videoRef}
        src={p.src}
        preload="auto"
        playsInline
        className="hidden"
        onLoadedData={() => p.onStatus({ kind: "ready" })}
        onWaiting={() => p.onStatus({ kind: "loading" })}
        onPlaying={() => p.onStatus({ kind: "ready" })}
        onError={() => p.onStatus({ kind: "error", msg: "The browser could not play the source video (codec?)." })}
        onLoadedMetadata={(e) => { e.currentTarget.currentTime = p.trimStart + p.t; }}
      />
    </div>
  );
}
