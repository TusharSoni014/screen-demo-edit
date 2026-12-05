"""Render the main (pre-outro) part: crop, virtual-camera zooms with motion blur,
spotlight highlights, lower third, burned-in captions.

usage: clauditor render project.json [--start S --end E] [--out FILE]
  Full render writes work/main.mp4. A partial render (--start/--end) writes
  work/patch_S_E.mp4; `clauditor assemble` splices patches over main automatically.
"""
import argparse, json, math, os, subprocess, sys
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont

from clauditor.common import load_project, P, trim, crop, out_size, fps, plan_path, main_dur

ap = argparse.ArgumentParser()
ap.add_argument("project")
ap.add_argument("--start", type=float, default=0.0)
ap.add_argument("--end", type=float, default=None)
ap.add_argument("--out", default=None)
a = ap.parse_args()
proj = load_project(a.project)
SRC = P(proj, proj["source"])
T_IN, _ = trim(proj)
MAIN_DUR = main_dur(proj)
CXs, CYs, SW, SH = crop(proj)
OW, OH = out_size(proj)
FPS = fps(proj)
WORK = P(proj, proj.get("work", "work"))
os.makedirs(WORK, exist_ok=True)
t_end = a.end if a.end is not None else MAIN_DUR
partial = a.start > 0 or a.end is not None
out_path = a.out or os.path.join(WORK, f"patch_{a.start:g}_{t_end:g}.mp4" if partial else "main.mp4")

st = proj.get("style", {})
MOVE = st.get("move_s", 0.55)
ORANGE = tuple(int(st.get("accent", "#FF6A28").lstrip("#")[i:i + 2], 16) for i in (4, 2, 0))  # BGR
DIM = st.get("dim", 0.42)
PKG_FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts", "Inter-SemiBold.ttf")
FONT = P(proj, st["font"]) if st.get("font") else PKG_FONT
# libass needs the font in a folder it can reach with a relative path (no drive-letter colons)
FONT_DIR = os.path.join(WORK, "fonts"); os.makedirs(FONT_DIR, exist_ok=True)
import shutil
for f in {FONT, PKG_FONT}:
    if not os.path.exists(os.path.join(FONT_DIR, os.path.basename(f))):
        shutil.copy(f, FONT_DIR)

# fit the cropped source inside the output frame (bars, never crop content)
if SW / SH >= OW / OH:
    CW, CH = OW, round(OW * SH / SW)
else:
    CW, CH = round(OH * SW / SH), OH
CX0, CY0 = (OW - CW) // 2, (OH - CH) // 2

plan = json.load(open(plan_path(proj), encoding="utf-8"))
STATES = {k: tuple(v) for k, v in plan["states"].items()}
STATES.setdefault("F", (SW / 2, SH / 2, 1.0))
if any(isinstance(s, dict) for s in plan["shots"]) or any(isinstance(h, dict) and h.get("text") for h in plan.get("highlights", [])):
    sys.exit("plan.json has text anchors that are not resolved yet (or plan.json is newer than "
             "plan.resolved.json): run `clauditor anchor project.json` first")
SHOTS = sorted(([s[0], s[1]] for s in plan["shots"]), key=lambda s: s[0])
HL = []
for h in plan.get("highlights", []):
    if isinstance(h, list):
        h = {"t0": h[0], "t1": h[1], "box": h[2]}
    HL.append(h)

def ease(p):
    p = min(max(p, 0.0), 1.0)
    return 4 * p ** 3 if p < 0.5 else 1 - (-2 * p + 2) ** 3 / 2

def rect_of(state):
    cx, cy, z = state
    w, h = SW / z, SH / z
    return np.array([min(max(cx - w / 2, 0), SW - w), min(max(cy - h / 2, 0), SH - h), w, h])

_starts = []
def _rect_at(t, upto):
    r = rect_of(STATES["F"])
    for i in range(upto):
        t0, name = SHOTS[i]
        if t < t0:
            break
        tgt, frm = rect_of(STATES[name]), _starts[i]
        p = ease((t - t0) / MOVE)
        w = math.exp(math.log(frm[2]) + (math.log(tgt[2]) - math.log(frm[2])) * p)
        c = (frm[:2] + frm[2:] / 2) + ((tgt[:2] + tgt[2:] / 2) - (frm[:2] + frm[2:] / 2)) * p
        h = w * SH / SW
        r = np.array([min(max(c[0] - w / 2, 0), SW - w), min(max(c[1] - h / 2, 0), SH - h), w, h])
    return r
for i in range(len(SHOTS)):
    _starts.append(_rect_at(SHOTS[i][0] - 1e-6, i) if i else rect_of(STATES["F"]))
def cam(t):
    return _rect_at(t, len(SHOTS))

def box_at(h, t):
    if "keys" not in h:
        return h["box"]
    ks = h["keys"]
    if t <= ks[0][0]:
        return ks[0][1]
    for (ta, ba), (tb, bb) in zip(ks, ks[1:]):
        if ta <= t <= tb:
            p = (t - ta) / max(tb - ta, 1e-6)
            return [ba[j] + (bb[j] - ba[j]) * p for j in range(4)]
    return ks[-1][1]

# intermediate encoder: NVENC when this ffmpeg + GPU can use it, else x264 (near-lossless either way)
def _nvenc_ok():
    r = subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=black:s=256x256:d=0.1",
                        "-c:v", "h264_nvenc", "-f", "null", "-"], capture_output=True)
    return r.returncode == 0
ENC = (["-c:v", "h264_nvenc", "-preset", "p7", "-tune", "hq", "-rc", "vbr", "-cq", "16", "-b:v", "0"]
       if os.environ.get("CLAUDITOR_ENCODER", os.environ.get("SDE_ENCODER", "auto")) != "x264" and _nvenc_ok()
       else ["-c:v", "libx264", "-preset", "fast", "-crf", "14"])

# ---- lower third ----
LT = proj.get("lower_third")
def make_lt():
    title, sub = LT["title"], LT.get("subtitle", "")
    ft, fs = ImageFont.truetype(FONT, 40), ImageFont.truetype(FONT, 26)
    W = int(max(ft.getlength(title), fs.getlength(sub)) + 90); H = 118
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, W - 1, H - 1), radius=22, fill=(14, 14, 16, 225))
    r, g, b = ORANGE[2], ORANGE[1], ORANGE[0]
    d.rounded_rectangle((18, 22, 25, H - 22), radius=4, fill=(r, g, b, 255))
    d.text((46, 18), title, font=ft, fill=(255, 255, 255, 255))
    d.text((46, 68), sub, font=fs, fill=(255, 175, 130, 255))
    arr = np.array(im).astype(np.float32)
    return arr[..., [2, 1, 0]], arr[..., 3:4] / 255.0
if LT:
    LT_BGR, LT_A = make_lt()
def draw_lt(frame, t):
    if not LT or not (LT["t"][0] <= t <= LT["t"][1]):
        return
    e = ease(min((t - LT["t"][0]) / 0.4, (LT["t"][1] - t) / 0.35, 1.0))
    h, w = LT_A.shape[:2]
    x = int(80 - (1 - e) * 60); y = int(LT.get("y", OH - 290))
    roi = frame[y:y + h, x:x + w].astype(np.float32); al = LT_A * e
    frame[y:y + h, x:x + w] = (LT_BGR * al + roi * (1 - al)).astype(np.uint8)

# ---- highlights ----
def rmask(shape, x0, y0, x1, y1, rad):
    m = np.zeros(shape, np.uint8); x0, y0, x1, y1 = int(x0), int(y0), int(x1), int(y1)
    rad = int(max(2, min(rad, (x1 - x0) / 2, (y1 - y0) / 2)))
    cv2.rectangle(m, (x0 + rad, y0), (x1 - rad, y1), 255, -1, cv2.LINE_AA)
    cv2.rectangle(m, (x0, y0 + rad), (x1, y1 - rad), 255, -1, cv2.LINE_AA)
    for cx, cy in ((x0 + rad, y0 + rad), (x1 - rad, y0 + rad), (x0 + rad, y1 - rad), (x1 - rad, y1 - rad)):
        cv2.circle(m, (cx, cy), rad, 255, -1, cv2.LINE_AA)
    return m

def draw_hl(frame, t, r):
    s = CW / r[2]
    for h in HL:
        if not (h["t0"] <= t <= h["t1"]):
            continue
        e = ease(min((t - h["t0"]) / 0.28, (h["t1"] - t) / 0.25, 1.0))
        b = box_at(h, t)
        x0 = CX0 + (b[0] - r[0]) * s; y0 = CY0 + (b[1] - r[1]) * s
        x1 = CX0 + (b[2] - r[0]) * s; y1 = CY0 + (b[3] - r[1]) * s
        pad = 10 + (1 - e) * 26
        x0 -= pad; y0 -= pad; x1 += pad; y1 += pad
        H, W = frame.shape[:2]
        orig = frame.copy()
        cv2.convertScaleAbs(frame, frame, alpha=1 - DIM * e)
        M = 50
        rx0, ry0, rx1, ry1 = max(int(x0) - M, 0), max(int(y0) - M, 0), min(int(x1) + M, W), min(int(y1) + M, H)
        if rx1 <= rx0 or ry1 <= ry0:
            continue
        shp = (ry1 - ry0, rx1 - rx0)
        bx0, by0, bx1, by1 = x0 - rx0, y0 - ry0, x1 - rx0, y1 - ry0
        inside = rmask(shp, bx0, by0, bx1, by1, 16).astype(np.float32) / 255.0
        outer = rmask(shp, bx0 - 3, by0 - 3, bx1 + 3, by1 + 3, 19)
        ring = cv2.subtract(outer, rmask(shp, bx0 + 1, by0 + 1, bx1 - 1, by1 - 1, 15))
        glow = cv2.GaussianBlur(outer, (0, 0), 14).astype(np.float32) / 255.0 * (1 - inside) * 0.55
        o = orig[ry0:ry1, rx0:rx1].astype(np.float32); d = frame[ry0:ry1, rx0:rx1].astype(np.float32)
        f = d + (o - d) * inside[..., None]
        ra = np.clip((ring.astype(np.float32) / 255.0 + glow) * e, 0, 1)[..., None]
        f = f * (1 - ra) + np.array(ORANGE, np.float32) * ra
        frame[ry0:ry1, rx0:rx1] = np.clip(f, 0, 255).astype(np.uint8)

def warp(src, r, still):
    s = CW / r[2]
    if still and s < 1:
        x0, y0 = int(round(r[0])), int(round(r[1]))
        return cv2.resize(src[y0:y0 + int(round(r[3])), x0:x0 + int(round(r[2]))], (CW, CH), interpolation=cv2.INTER_AREA)
    M = np.array([[s, 0, -r[0] * s], [0, s, -r[1] * s]], np.float32)
    return cv2.warpAffine(src, M, (CW, CH), flags=cv2.INTER_CUBIC if s >= 1 else cv2.INTER_LINEAR,
                          borderMode=cv2.BORDER_REPLICATE)

def main():
    dec = subprocess.Popen(["ffmpeg", "-v", "error", "-hwaccel", "auto", "-ss", f"{T_IN + a.start:.3f}", "-i", SRC,
                            "-t", f"{t_end - a.start:.3f}", "-vf", f"crop={SW}:{SH}:{CXs}:{CYs},fps={FPS}",
                            "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE, bufsize=SW * SH * 6)
    caps = proj.get("captions_ass", "work/captions.ass")
    vf = []
    if caps and os.path.exists(P(proj, caps)):
        rel = os.path.relpath(P(proj, caps), proj["_dir"]).replace("\\", "/")
        fdir = os.path.relpath(FONT_DIR, proj["_dir"]).replace("\\", "/")
        vf = [f"setpts=PTS+{a.start}/TB,subtitles='{rel}':fontsdir='{fdir}',setpts=PTS-STARTPTS"]
    enc_cmd = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{OW}x{OH}", "-r", str(FPS),
               "-i", "-"] + (["-vf", vf[0]] if vf else []) + \
              ENC + ["-profile:v", "high", "-pix_fmt", "yuv420p", out_path]
    enc = subprocess.Popen(enc_cmd, stdin=subprocess.PIPE, cwd=proj["_dir"])
    n = int(round((t_end - a.start) * FPS)); fsz = SW * SH * 3; prev = None
    for i in range(n):
        buf = dec.stdout.read(fsz)
        if len(buf) < fsz:
            if prev is None:
                break
            src = prev
        else:
            src = np.frombuffer(buf, np.uint8).reshape(SH, SW, 3); prev = src
        t = a.start + i / FPS
        r = cam(t)
        speed = np.abs(cam(t + 0.5 / FPS) - cam(t - 0.5 / FPS)).max()
        out = np.zeros((OH, OW, 3), np.uint8)
        if speed > 1.5:
            acc = np.zeros((CH, CW, 3), np.float32)
            for k in range(6):
                acc += warp(src, cam(t + (k / 5 - 0.5) / FPS), False)
            out[CY0:CY0 + CH, CX0:CX0 + CW] = (acc / 6).astype(np.uint8)
        else:
            out[CY0:CY0 + CH, CX0:CX0 + CW] = warp(src, r, speed < 0.05)
        draw_hl(out, t, r)
        draw_lt(out, t)
        enc.stdin.write(out.tobytes())
        if i % 1200 == 0:
            print(f"{t:7.1f}s / {t_end:.1f}s", flush=True)
    enc.stdin.close(); enc.wait(); dec.kill()
    print("wrote", out_path)

main()
