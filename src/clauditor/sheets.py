"""Look at a recording cheaply: timestamped contact sheets + a list of scene changes.

usage: clauditor sheets project.json [--every 2] [--cols 5] [--rows 6] [--width 384]
       clauditor sheets project.json --at 72,78.5,92 [--grid]      (full-res frames at times)
Times are on the trimmed timeline. Writes work/sheets/*.jpg and work/scenes.txt.
--grid draws a 100 px grid labelled in cropped-source pixels so boxes can be read off.
"""
import argparse, os, subprocess
import numpy as np, cv2
from clauditor.common import load_project, P, trim, crop, read_frames

ap = argparse.ArgumentParser(prog="clauditor sheets")
ap.add_argument("project")
ap.add_argument("--every", type=float, default=2.0)
ap.add_argument("--cols", type=int, default=5)
ap.add_argument("--rows", type=int, default=6)
ap.add_argument("--width", type=int, default=384)
ap.add_argument("--at", default=None)
ap.add_argument("--grid", action="store_true")
ap.add_argument("--scene", type=float, default=0.08)
a = ap.parse_args()
proj = load_project(a.project)
src = P(proj, proj["source"]); t_in, t_out = trim(proj)
cx, cy, cw, ch = crop(proj)
out = os.path.join(P(proj, proj.get("work", "work")), "sheets"); os.makedirs(out, exist_ok=True)

def label(im, text):
    cv2.rectangle(im, (0, 0), (min(im.shape[1], 12 + 11 * len(text)), 26), (0, 0, 0), -1)
    cv2.putText(im, text, (5, 19), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 255), 1, cv2.LINE_AA)

if a.at:
    for t in [float(x) for x in a.at.split(",")]:
        for _, im in read_frames(src, t_in + t, 0.05, 30, crop_xywh=(cx, cy, cw, ch)):
            im = im.copy()
            if a.grid:
                for x in range(0, cw, 100):
                    cv2.line(im, (x, 0), (x, ch), (0, 0, 255) if x % 500 else (0, 200, 255), 1)
                    if x % 200 == 0: cv2.putText(im, str(x), (x + 3, 40), 0, 0.8, (0, 0, 255), 2)
                for y in range(0, ch, 100):
                    cv2.line(im, (0, y), (cw, y), (0, 0, 255) if y % 500 else (0, 200, 255), 1)
                    if y % 200 == 0: cv2.putText(im, str(y), (4, y - 4), 0, 0.8, (0, 0, 255), 2)
            im = cv2.resize(im, (1280, round(ch * 1280 / cw)), interpolation=cv2.INTER_AREA)
            label(im, f"t={t:.2f}")
            p = os.path.join(out, f"at_{t:g}.jpg"); cv2.imwrite(p, im, [cv2.IMWRITE_JPEG_QUALITY, 85]); print(p)
            break
    raise SystemExit

tiles, paths = [], []
per = a.cols * a.rows
def flush():
    if not tiles:
        return
    th, tw = tiles[0].shape[:2]
    while len(tiles) % a.cols:
        tiles.append(np.zeros_like(tiles[0]))
    rows = [np.hstack(tiles[r:r + a.cols]) for r in range(0, len(tiles), a.cols)]
    p = os.path.join(out, f"sheet_{len(paths):02d}.jpg")
    cv2.imwrite(p, np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 80]); paths.append(p); tiles.clear()
for dt, im in read_frames(src, t_in, t_out - t_in, 1 / a.every, crop_xywh=(cx, cy, cw, ch), scale_w=a.width):
    im = im.copy(); m, s = divmod(dt, 60); label(im, f"{int(m)}:{s:04.1f} ({dt:.0f}s)")
    tiles.append(im)
    if len(tiles) == per:
        flush()
flush()

# scene changes (page switches, popups, dialogs) at 10 fps
r = subprocess.run(["ffmpeg", "-hide_banner", "-ss", str(t_in), "-to", str(t_out), "-i", src, "-vf",
                    f"fps=10,crop={cw}:{ch}:{cx}:{cy},scale=320:-2,select='gt(scene,{a.scene})',showinfo",
                    "-f", "null", "-"], capture_output=True, text=True)
import re
ts = [float(x) for x in re.findall(r"pts_time:([\d.]+)", r.stderr)]
merged = []
for t in ts:
    if not merged or t - merged[-1][1] > 0.35:
        merged.append([t, t])
    else:
        merged[-1][1] = t
txt = " ".join(f"{x:.1f}" if y - x < 0.2 else f"{x:.1f}-{y:.1f}" for x, y in merged)
open(os.path.join(out, "..", "scenes.txt"), "w").write(txt + "\n")
print("\n".join(paths)); print("scene changes (s):", txt)
