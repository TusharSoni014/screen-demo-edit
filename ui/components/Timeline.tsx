"use client";
import { useMemo, useRef } from "react";
import { highlightList } from "@/lib/clauditor/camera";
import { fmtTime } from "@/lib/client/api";

export type Selection =
  | { kind: "shot"; i: number }
  | { kind: "highlight"; i: number }
  | { kind: "caption"; i: number }
  | null;

type PlanLike = { states: Record<string, number[]>; shots: unknown[]; highlights?: unknown[] };
type Props = {
  duration: number;
  t: number;
  plan: PlanLike | null;
  captions: [number, number, string][];
  selection: Selection;
  pxPerSec: number;
  onSeek: (t: number) => void;
  onSelect: (s: Selection) => void;
};

const STATE_TINTS = ["#4fc3d0", "#8fb3ff", "#c79bf2", "#7cc47f", "#e5b85c", "#f29bb4"];

/** Greedy row packing so overlapping highlights don't hide each other. */
function pack(items: { t0: number; t1: number }[]): number[] {
  const ends: number[] = [];
  return items.map((it) => {
    let row = ends.findIndex((e) => e <= it.t0);
    if (row < 0) { row = ends.length; ends.push(0); }
    ends[row] = it.t1;
    return row;
  });
}

export default function Timeline(p: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const width = Math.max(p.duration * p.pxPerSec, 200);
  const x = (t: number) => (t / p.duration) * width;

  const shots = useMemo(() => {
    if (!p.plan) return [];
    const raw = p.plan.shots.map((s, i) => ({ i, t: Array.isArray(s) ? Number(s[0]) : Number((s as any).t), state: Array.isArray(s) ? String(s[1]) : String((s as any).state), anchored: !Array.isArray(s) }));
    const sorted = [...raw].sort((a, b) => a.t - b.t);
    return sorted.map((s, k) => ({ ...s, end: sorted[k + 1]?.t ?? p.duration }));
  }, [p.plan, p.duration]);
  const states = useMemo(() => Object.keys(p.plan?.states ?? {}), [p.plan]);
  const hls = useMemo(() => {
    if (!p.plan) return [];
    const list = highlightList(p.plan).map((h, i) => ({ ...h, i, anchored: !Array.isArray(p.plan!.highlights?.[i]) }));
    const rows = pack(list);
    return list.map((h, k) => ({ ...h, row: rows[k] }));
  }, [p.plan]);
  const hlRows = Math.max(1, ...hls.map((h) => h.row + 1));

  function seekFromEvent(e: React.MouseEvent) {
    const r = ref.current!.getBoundingClientRect();
    p.onSeek(Math.min(Math.max(((e.clientX - r.left) / width) * p.duration, 0), p.duration));
  }

  const ticks = useMemo(() => {
    const step = p.pxPerSec >= 30 ? 1 : p.pxPerSec >= 12 ? 5 : p.pxPerSec >= 5 ? 10 : 30;
    const out: number[] = [];
    for (let s = 0; s <= p.duration; s += step) out.push(s);
    return { step, out };
  }, [p.duration, p.pxPerSec]);

  const sel = (k: NonNullable<Selection>["kind"], i: number) => p.selection?.kind === k && p.selection.i === i;
  const trackH = 22;

  return (
    <div className="flex text-xs">
      <div className="w-24 shrink-0 select-none border-r border-line text-muted">
        <div className="h-5" />
        <div className="flex items-center px-2" style={{ height: trackH + 6 }}>Camera</div>
        <div className="flex items-start px-2 pt-1" style={{ height: hlRows * trackH + 6 }}>Highlights</div>
        <div className="flex items-center px-2" style={{ height: trackH + 6 }}>Captions</div>
      </div>
      <div className="min-w-0 flex-1 overflow-x-auto px-1 pb-1">
        <div ref={ref} className="relative" style={{ width }} onMouseDown={(e) => e.target === e.currentTarget && seekFromEvent(e)}>
          {/* ruler */}
          <div className="relative h-5 cursor-pointer border-b border-line" onMouseDown={seekFromEvent}>
            {ticks.out.map((s) => (
              <span key={s} className="tnum pointer-events-none absolute top-0.5 text-[10px] text-muted" style={{ left: x(s) + 2 }}>
                {`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`}
              </span>
            ))}
          </div>
          {/* camera */}
          <div className="relative" style={{ height: trackH + 6 }} onMouseDown={(e) => e.target === e.currentTarget && seekFromEvent(e)}>
            {shots.map((s) => {
              const tint = s.state === "F" ? "#3a3f47" : STATE_TINTS[states.indexOf(s.state) % STATE_TINTS.length];
              return (
                <button
                  key={s.i}
                  title={`${fmtTime(s.t)} ${s.state}${s.anchored ? " (anchored to text)" : ""}`}
                  onClick={() => { p.onSelect({ kind: "shot", i: s.i }); p.onSeek(s.t); }}
                  className="absolute top-[3px] overflow-hidden rounded-[3px] border px-1 text-left text-[10px] leading-[20px] whitespace-nowrap"
                  style={{
                    left: x(s.t), width: Math.max(x(s.end) - x(s.t) - 1, 3), height: trackH,
                    background: s.state === "F" ? "transparent" : tint + "33",
                    borderColor: sel("shot", s.i) ? "#e8e5de" : tint,
                    color: s.state === "F" ? "#9b978e" : tint,
                  }}
                >
                  {s.anchored ? "⌖ " : ""}{s.state}
                </button>
              );
            })}
          </div>
          {/* highlights */}
          <div className="relative" style={{ height: hlRows * trackH + 6 }} onMouseDown={(e) => e.target === e.currentTarget && seekFromEvent(e)}>
            {hls.map((h) => (
              <button
                key={h.i}
                title={`${fmtTime(h.t0)}–${fmtTime(h.t1)}${h.text ? ` "${h.text}"` : ""}`}
                onClick={() => { p.onSelect({ kind: "highlight", i: h.i }); p.onSeek(h.t0 + 0.3); }}
                className="absolute overflow-hidden rounded-[3px] border px-1 text-left text-[10px] leading-[18px] whitespace-nowrap text-accent"
                style={{
                  left: x(h.t0), width: Math.max(x(h.t1) - x(h.t0), 3), top: 3 + h.row * trackH, height: trackH - 2,
                  background: "#ff6a2826", borderColor: sel("highlight", h.i) ? "#e8e5de" : "#ff6a28",
                }}
              >
                {h.text ?? (h.anchored ? "anchored" : "box")}
              </button>
            ))}
          </div>
          {/* captions */}
          <div className="relative" style={{ height: trackH + 6 }} onMouseDown={(e) => e.target === e.currentTarget && seekFromEvent(e)}>
            {p.captions.map((c, i) => (
              <button
                key={i}
                title={c[2]}
                onClick={() => { p.onSelect({ kind: "caption", i }); p.onSeek(c[0]); }}
                className="absolute top-[3px] overflow-hidden rounded-[3px] border px-1 text-left text-[10px] leading-[20px] whitespace-nowrap text-ink/80"
                style={{
                  left: x(c[0]), width: Math.max(x(c[1]) - x(c[0]) - 1, 3), height: trackH,
                  background: "#e8e5de14", borderColor: sel("caption", i) ? "#e8e5de" : "#e8e5de40",
                }}
              >
                {c[2]}
              </button>
            ))}
          </div>
          {/* playhead */}
          <div className="pointer-events-none absolute top-0 bottom-0 w-px bg-ink" style={{ left: x(p.t) }} />
        </div>
      </div>
    </div>
  );
}
