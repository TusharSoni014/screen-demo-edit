"""Contact sheets that show every highlight (start / middle / end) and every zoom
shot (middle) of a rendered video, labelled, so placement can be checked at a glance.

usage: clauditor audit project.json [--video FILE] [--only h|s] [--cols 4]
Checks the final output (or --video, e.g. work/main.mp4) against the resolved plan.
Writes work/audit/audit_XX.jpg and prints their paths. Look at every sheet: a box
that sits on empty space, on the wrong row, or a zoom on a blank area is a bug.
"""
import argparse, json, os, subprocess
import numpy as np, cv2
from clauditor.common import load_project, P, plan_path

ap = argparse.ArgumentParser(prog="clauditor audit")
ap.add_argument("project")
ap.add_argument("--video", default=None)
ap.add_argument("--offset", type=float, default=0.0)
ap.add_argument("--only", choices=["h", "s"], default=None)
ap.add_argument("--cols", type=int, default=4)
ap.add_argument("--width", type=int, default=480)
a = ap.parse_args()
proj = load_project(a.project)
a.video = a.video or P(proj, proj["output"])
a.out = os.path.join(P(proj, proj.get("work", "work")), "audit")
os.makedirs(a.out, exist_ok=True)
plan = json.load(open(plan_path(proj), encoding="utf-8"))

items = []
if a.only != "s":
    for i, h in enumerate(plan.get("highlights", [])):
        t0, t1 = (h[0], h[1]) if isinstance(h, list) else (h["t0"], h["t1"])
        for tag, t in (("start", t0 + 0.35), ("mid", (t0 + t1) / 2), ("end", t1 - 0.12)):
            items.append((t, f"H{i} {tag} {t:.2f}"))
if a.only != "h":
    shots = plan.get("shots", [])
    for i, (t, name) in enumerate(shots):
        if name == "F":
            continue
        nxt = shots[i + 1][0] if i + 1 < len(shots) else t + 2
        items.append(((t + 0.6 + nxt) / 2, f"S{i} {name} {t:.2f}"))

def grab(t):
    r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(t + a.offset, 0):.3f}", "-i", a.video,
                        "-frames:v", "1", "-vf", f"scale={a.width}:-2", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
                       capture_output=True)
    h = len(r.stdout) // (a.width * 3)
    if h == 0:
        return np.zeros((a.width * 9 // 16, a.width, 3), np.uint8)
    return np.frombuffer(r.stdout, np.uint8).reshape(h, a.width, 3).copy()

tiles = []
for t, label in items:
    im = grab(t)
    cv2.rectangle(im, (0, 0), (a.width, 24), (0, 0, 0), -1)
    cv2.putText(im, label, (6, 17), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 255), 1, cv2.LINE_AA)
    tiles.append(im)

per = a.cols * 3
paths = []
for s in range(0, len(tiles), per):
    chunk = tiles[s:s + per]
    th, tw = chunk[0].shape[:2]
    while len(chunk) % a.cols:
        chunk.append(np.zeros_like(chunk[0]))
    rows = [np.hstack([c[:th, :tw] for c in chunk[r:r + a.cols]]) for r in range(0, len(chunk), a.cols)]
    p = os.path.join(a.out, f"audit_{s // per:02d}.jpg")
    cv2.imwrite(p, np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 82])
    paths.append(p)
print("\n".join(paths))
