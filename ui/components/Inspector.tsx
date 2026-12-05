"use client";
import type { Selection } from "./Timeline";
import { fmtTime } from "@/lib/client/api";

type Plan = { states: Record<string, number[]>; shots: any[]; highlights: any[] };
type Props = {
  plan: Plan | null;
  captions: [number, number, string][];
  selection: Selection;
  onPlan: (next: Plan) => void;
  onCaptions: (next: [number, number, string][]) => void;
  t: number;
};

function Num({ label, value, onChange, step = 0.05 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <label className="block">
      <span className="text-[11px] text-muted">{label}</span>
      <input
        type="number"
        step={step}
        className="field tnum mt-0.5"
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => e.target.value !== "" && onChange(Number(e.target.value))}
      />
    </label>
  );
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export default function Inspector({ plan, captions, selection, onPlan, onCaptions, t }: Props) {
  if (!selection) {
    return (
      <div className="text-sm text-muted">
        <p>Select a shot, highlight or caption on the timeline to edit it.</p>
        {plan && <States plan={plan} onPlan={onPlan} />}
      </div>
    );
  }

  if (selection.kind === "caption") {
    const c = captions[selection.i];
    if (!c) return null;
    const set = (k: 0 | 1 | 2, v: number | string) => {
      const next = clone(captions);
      (next[selection.i] as any)[k] = v;
      onCaptions(next);
    };
    return (
      <div className="space-y-2">
        <h3 className="font-semibold">Caption {selection.i + 1}</h3>
        <div className="grid grid-cols-2 gap-2">
          <Num label="Start (s)" value={c[0]} onChange={(v) => set(0, v)} />
          <Num label="End (s)" value={c[1]} onChange={(v) => set(1, v)} />
        </div>
        <label className="block">
          <span className="text-[11px] text-muted">Text</span>
          <textarea className="field mt-0.5 h-24 resize-y" value={c[2]} onChange={(e) => set(2, e.target.value)} />
        </label>
        <p className="tnum text-xs text-muted">{c[2].length} chars, {(c[2].length / Math.max(c[1] - c[0], 0.01)).toFixed(0)} chars/s</p>
      </div>
    );
  }

  if (!plan) return <p className="text-sm text-muted">No plan.json yet.</p>;

  if (selection.kind === "shot") {
    const s = plan.shots[selection.i];
    if (s === undefined) return null;
    const obj = !Array.isArray(s);
    const tt = obj ? s.t : s[0];
    const state = obj ? s.state : s[1];
    const update = (patch: { t?: number; state?: string }) => {
      const next = clone(plan);
      const cur = next.shots[selection.i];
      if (Array.isArray(cur)) next.shots[selection.i] = [patch.t ?? cur[0], patch.state ?? cur[1]];
      else next.shots[selection.i] = { ...cur, ...patch };
      onPlan(next);
    };
    return (
      <div className="space-y-2">
        <h3 className="font-semibold">Camera shot {selection.i + 1}</h3>
        <div className="grid grid-cols-2 gap-2">
          <Num label="Starts at (s)" value={tt} onChange={(v) => update({ t: v })} />
          <label className="block">
            <span className="text-[11px] text-muted">State</span>
            <select className="field mt-0.5" value={state} onChange={(e) => update({ state: e.target.value })}>
              {["F", ...Object.keys(plan.states).filter((k) => k !== "F")].map((k) => <option key={k}>{k}</option>)}
            </select>
          </label>
        </div>
        {obj && s.anchor && (
          <p className="text-xs text-muted">
            Anchored: starts when “{s.anchor.text ?? s.anchor.any?.join("”, “")}” appears{s.anchor.until_gone ? ", back to F when it is gone" : ""}. The time above is the planned time; <code>clauditor anchor</code> moves it.
          </p>
        )}
        <button className="btn" onClick={() => update({ t: Math.round(t * 100) / 100 })}>Set to playhead ({fmtTime(t)})</button>
        <States plan={plan} onPlan={onPlan} highlight={state} />
      </div>
    );
  }

  const h = plan.highlights[selection.i];
  if (h === undefined) return null;
  const arr = Array.isArray(h);
  const t0 = arr ? h[0] : h.t0, t1 = arr ? h[1] : h.t1;
  const box: number[] | undefined = arr ? h[2] : h.box;
  const update = (patch: { t0?: number; t1?: number; box?: number[] }) => {
    const next = clone(plan);
    const cur = next.highlights[selection.i];
    if (Array.isArray(cur)) next.highlights[selection.i] = [patch.t0 ?? cur[0], patch.t1 ?? cur[1], patch.box ?? cur[2]];
    else next.highlights[selection.i] = { ...cur, ...patch };
    onPlan(next);
  };
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">Highlight {selection.i + 1}</h3>
      <div className="grid grid-cols-2 gap-2">
        <Num label="From (s)" value={t0} onChange={(v) => update({ t0: v })} />
        <Num label="To (s)" value={t1} onChange={(v) => update({ t1: v })} />
      </div>
      {!arr && (h.text || h.any) && (
        <p className="text-xs text-muted">
          Follows the text “{h.text ?? h.any.join("”, “")}”. <code>clauditor anchor</code> finds it with OCR and only shows the box while the text is on screen.
        </p>
      )}
      {box && (
        <div>
          <span className="text-[11px] text-muted">Box in cropped-source pixels{!arr && (h.text || h.any) ? " (position hint)" : ""}</span>
          <div className="mt-0.5 grid grid-cols-4 gap-1">
            {(["x0", "y0", "x1", "y1"] as const).map((k, j) => (
              <Num key={k} label={k} step={1} value={box[j]} onChange={(v) => { const b = [...box]; b[j] = v; update({ box: b }); }} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function States({ plan, onPlan, highlight }: { plan: Plan; onPlan: (p: Plan) => void; highlight?: string }) {
  const names = Object.keys(plan.states);
  if (!names.length) return null;
  return (
    <div className="mt-4">
      <h3 className="font-semibold text-ink">Camera states</h3>
      <p className="text-[11px] text-muted">Center x, center y (cropped-source px) and zoom.</p>
      <div className="mt-1 space-y-1">
        {names.map((n) => (
          <div key={n} className={`grid grid-cols-[3.5rem_1fr_1fr_1fr] items-center gap-1 rounded px-1 ${n === highlight ? "bg-raised" : ""}`}>
            <span className="truncate text-xs" title={n}>{n}</span>
            {[0, 1, 2].map((j) => (
              <input
                key={j}
                type="number"
                step={j === 2 ? 0.05 : 10}
                aria-label={`${n} ${["center x", "center y", "zoom"][j]}`}
                className="field tnum px-1 py-0.5 text-xs"
                value={plan.states[n][j]}
                onChange={(e) => {
                  if (e.target.value === "") return;
                  const next = clone(plan);
                  next.states[n][j] = Number(e.target.value);
                  onPlan(next);
                }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
