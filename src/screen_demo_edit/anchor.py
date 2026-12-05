"""Resolve text-anchored highlights and zoom shots with OCR.

Reads plan.json, writes plan.resolved.json next to it (render.py prefers it).
Coordinates everywhere are pixels of the CROPPED source (project "crop").

Highlight forms in plan.json:
  [t0, t1, [x0,y0,x1,y1]]                      static box, used as is
  {"t0":..,"t1":..,"text":"Deep search",       box follows the OCR'd text and
   "match":"contains|exact|regex",              is shown only while the text is
   "case":true, "region":[x0,y0,x1,y1],         visible; "box" is a position
   "box":[..] (hint), "expand":[l,t,r,b],       hint (picks the nearest match and
   "x_span":[x0,x1], "search":1.5,              limits the search region)
   "any":["A","B"], "thresh":0.72}              any of several texts; template-match
                                                threshold for tracking (lower = looser)
  A followed box that moves gets "keys": [[t, [x0,y0,x1,y1]], ...] in the output.
Shot forms:
  [t, "STATE"]                                  as is
  {"t":..,"state":"POP","anchor":{"text":..,    shot starts when the text shows up
   "region":[..],"until_gone":true,"search":[2,4]}}  (and ends when it is gone)

usage: sde anchor project.json [--rate 10]
OCR results are cached in .anchor_cache.json next to plan.json, so reruns after
editing a few items only scan what changed.
"""
import argparse, json, os, re, sys
import numpy as np, cv2

from screen_demo_edit.common import load_project, P, trim, crop, read_frames, plan_path

ap = argparse.ArgumentParser()
ap.add_argument("project")
ap.add_argument("--rate", type=float, default=10)
a = ap.parse_args()
proj = load_project(a.project)
src = P(proj, proj["source"])
T0, _ = trim(proj)
CX, CY, CW, CH = crop(proj)
plan_file = plan_path(proj, resolved=False)
plan = json.load(open(plan_file, encoding="utf-8"))
CACHE = os.path.join(os.path.dirname(plan_file), ".anchor_cache.json")
cache = json.load(open(CACHE, encoding="utf-8")) if os.path.exists(CACHE) else {}

from rapidocr_onnxruntime import RapidOCR
ocr = RapidOCR()

def norm(s, case):
    s = re.sub(r"\s+", "", s)
    return s if case else s.lower()

def matches(txt, spec):
    case = spec.get("case", True)
    mode = spec.get("match", "contains")
    queries = spec.get("any") or [spec["text"]]
    for q in queries:
        if mode == "regex":
            if re.search(q, txt, 0 if case else re.I):
                return True
        else:
            a_, b_ = norm(txt, case), norm(q, case)
            if (mode == "exact" and a_ == b_) or (mode == "contains" and b_ in a_):
                return True
    return False

def region_of(spec):
    if spec.get("region"):
        return [int(v) for v in spec["region"]]
    if spec.get("box"):
        x0, y0, x1, y1 = spec["box"]; m = 260
        return [max(0, x0 - m), max(0, y0 - m), min(CW, x1 + m), min(CH, y1 + m)]
    return [0, 0, CW, CH]

def scan(spec, t_from, t_to):
    key = json.dumps([src, T0, CX, CY, a.rate, round(t_from, 3), round(t_to, 3),
                      {k: spec.get(k) for k in ("text", "any", "match", "case", "region", "box", "thresh")}], sort_keys=True)
    if key not in cache:
        cache[key] = _scan(spec, t_from, t_to)
        json.dump(cache, open(CACHE, "w", encoding="utf-8"))
    return [(t, b) for t, b in cache[key]]

def _scan(spec, t_from, t_to):
    """Return list of (t, box or None) sampled over [t_from, t_to]."""
    rx0, ry0, rx1, ry1 = region_of(spec)
    rx0 -= rx0 % 2; ry0 -= ry0 % 2; rx1 -= rx1 % 2; ry1 -= ry1 % 2
    hint = spec.get("box")
    t_from = max(0.0, t_from)
    frames = [(t_from + dt, cv2.cvtColor(img, cv2.COLOR_BGR2GRAY))
              for dt, img in read_frames(src, T0 + t_from, t_to - t_from, a.rate,
                                         crop_xywh=(CX + rx0, CY + ry0, rx1 - rx0, ry1 - ry0))]
    if not frames:
        return []
    # 1) OCR a few frames (middle of the window first, then outwards) until the text is found
    n = len(frames); step = max(1, int(a.rate * 0.5))
    mid = min(n - 1, max(0, int((spec.get("t0", t_from) + spec.get("t1", t_to)) / 2 * a.rate - t_from * a.rate)))
    order = sorted(range(0, n, step), key=lambda i: abs(i - mid))
    found = None
    for i in order[:spec.get("ocr_tries", 10)]:
        res, _ = ocr(cv2.cvtColor(frames[i][1], cv2.COLOR_GRAY2BGR), use_cls=False)
        cands = []
        for quad, txt, score in (res or []):
            if matches(txt, spec):
                xs = [p[0] for p in quad]; ys = [p[1] for p in quad]
                cands.append([min(xs), min(ys), max(xs), max(ys)])
        if cands:
            if hint:
                c = ((hint[0] + hint[2]) / 2 - rx0, (hint[1] + hint[3]) / 2 - ry0)
                cands.sort(key=lambda b: abs((b[0] + b[2]) / 2 - c[0]) + abs((b[1] + b[3]) / 2 - c[1]))
            found = (i, [int(v) for v in cands[0]])
            break
    if not found:
        return [(round(t, 3), None) for t, _ in frames]
    # 2) template-track the left part of the text (stable even when digits after it change)
    i, (x0, y0, x1, y1) = found
    tw = min(x1 - x0 + 4, 170); th = y1 - y0 + 4
    tx, ty = max(0, x0 - 2), max(0, y0 - 2)
    tmpl = frames[i][1][ty:ty + th, tx:tx + tw]
    bw, bh = x1 - x0, y1 - y0
    thr = spec.get("thresh", 0.72)
    out = []
    for t, g in frames:
        m = cv2.matchTemplate(g, tmpl, cv2.TM_CCOEFF_NORMED)
        _, mx, _, loc = cv2.minMaxLoc(m)
        if mx >= thr:
            bx, by = loc[0] + (x0 - tx) + rx0, loc[1] + (y0 - ty) + ry0
            out.append((round(t, 3), [float(bx), float(by), float(bx + bw), float(by + bh)]))
        else:
            out.append((round(t, 3), None))
    return out

def runs(samples):
    rs, cur = [], None
    step = 1.0 / a.rate
    for t, b in samples:
        if b is not None:
            if cur is None:
                cur = [t, t, []]
            cur[1] = t; cur[2].append((t, b))
        elif cur is not None:
            rs.append(cur); cur = None
    if cur is not None:
        rs.append(cur)
    # merge runs split by a single missed OCR frame
    merged = []
    for r in rs:
        if merged and r[0] - merged[-1][1] <= 2.5 * step:
            merged[-1][1] = r[1]; merged[-1][2] += r[2]
        else:
            merged.append(r)
    return merged

def pick_run(rs, t0, t1):
    best, score = None, -1e9
    for r in rs:
        ov = min(t1, r[1]) - max(t0, r[0])
        s = ov if ov > 0 else -min(abs(r[0] - t0), abs(r[1] - t1)) - 100
        if s > score:
            best, score = r, s
    return best

def shape_box(tb, spec):
    l, t, r, b = spec.get("expand", [8, 6, 8, 6])
    x0, y0, x1, y1 = tb[0] - l, tb[1] - t, tb[2] + r, tb[3] + b
    if spec.get("x_span"):
        x0, x1 = spec["x_span"]
    return [round(x0), round(y0), round(x1), round(y1)]

def smooth(keys):
    if len(keys) < 3:
        return keys
    arr = np.array([k[1] for k in keys], float)
    sm = arr.copy()
    for i in range(1, len(arr) - 1):
        sm[i] = np.median(arr[i - 1:i + 2], axis=0)
    return [[k[0], [round(v) for v in sm[i]]] for i, k in enumerate(keys)]

report = []
out_h = []
for i, h in enumerate(plan.get("highlights", [])):
    tag = f"H{i}"
    if isinstance(h, list) or "text" not in h and "any" not in h:
        hh = h if isinstance(h, dict) else {"t0": h[0], "t1": h[1], "box": h[2]}
        out_h.append({"t0": hh["t0"], "t1": hh["t1"], "box": hh["box"]})
        continue
    s = h.get("search", 1.5)
    samples = scan(h, h["t0"] - s, h["t1"] + s)
    r = pick_run(runs(samples), h["t0"], h["t1"])
    if not r:
        report.append(f"{tag} '{h.get('text')}' NOT FOUND near {h['t0']}-{h['t1']}: dropped")
        continue
    if min(h["t1"], r[1]) - max(h["t0"], r[0]) > 0:
        t0n, t1n = max(h["t0"], r[0]), min(h["t1"], r[1] + 0.5 / a.rate)
    else:
        t0n = r[0]; t1n = min(r[1] + 0.5 / a.rate, r[0] + (h["t1"] - h["t0"]))
    if t1n - t0n < 0.45:
        report.append(f"{tag} '{h.get('text')}' visible only {t1n - t0n:.2f}s: dropped")
        continue
    keys = smooth([[t, shape_box(b, h)] for t, b in r[2] if t0n - 0.2 <= t <= t1n + 0.2])
    moved = np.ptp(np.array([k[1] for k in keys]), axis=0).max() if len(keys) > 1 else 0
    item = {"t0": round(t0n, 2), "t1": round(t1n, 2)}
    if moved > 6:
        item["keys"] = keys
    else:
        item["box"] = keys[len(keys) // 2][1]
    out_h.append(item)
    report.append(f"{tag} '{h.get('text') or h.get('any')}' {h['t0']}-{h['t1']} -> {item['t0']}-{item['t1']}"
                  f"{' (follows, moved %dpx)' % moved if moved > 6 else ''}")

out_s = []
shots = plan.get("shots", [])
for i, s_ in enumerate(shots):
    tag = f"S{i}"
    if isinstance(s_, list):
        out_s.append(s_); continue
    anc = s_.get("anchor")
    if not anc:
        out_s.append([s_["t"], s_["state"]]); continue
    pre, post = anc.get("search", [2.0, 4.0])
    samples = scan(dict(anc, t0=s_["t"], t1=s_["t"] + 1.0), s_["t"] - pre, s_["t"] + post)
    rs = runs(samples)
    r = pick_run(rs, s_["t"], s_["t"] + 0.5)
    if not r:
        report.append(f"{tag} {s_['state']} anchor NOT visible near {s_['t']}: shot dropped")
        continue
    if r[0] > s_["t"] or s_["t"] > r[1] - 0.6:
        t = r[0] + 0.05          # planned time misses the visible span: start when it appears
    else:
        t = max(r[0], s_["t"] - 0.1)
    out_s.append([round(t, 2), s_["state"]])
    msg = f"{tag} {s_['state']} {s_['t']} -> {t:.2f}"
    if anc.get("until_gone"):
        nxt = shots[i + 1] if i + 1 < len(shots) else None
        nt = (nxt[0] if isinstance(nxt, list) else nxt["t"]) if nxt else 1e9
        if r[1] + 0.1 < nt:
            out_s.append([round(r[1] + 0.1, 2), anc.get("then", "F")])
            msg += f", back to {anc.get('then', 'F')} at {r[1] + 0.1:.2f}"
    report.append(msg)
out_s.sort(key=lambda x: x[0])

res = dict(plan)
res["highlights"] = [h for h in out_h]
res["shots"] = out_s
out_path = plan_file.replace(".json", ".resolved.json")
json.dump(res, open(out_path, "w", encoding="utf-8"), indent=1)
print("\n".join(report))
print("wrote", out_path)
