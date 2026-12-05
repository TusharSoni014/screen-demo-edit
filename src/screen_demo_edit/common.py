"""Shared helpers for the screen-demo-edit toolkit.

Every command takes a project.json (see ../templates/project.json). Relative
paths inside it resolve against the folder that holds project.json.
"""
import json, os, re, subprocess, sys, glob

def load_project(path):
    path = os.path.abspath(path)
    p = json.load(open(path, encoding="utf-8"))
    p["_dir"] = os.path.dirname(path)
    p["_path"] = path
    return p

def P(proj, rel):
    """Resolve a project-relative path."""
    if rel is None:
        return None
    return rel if os.path.isabs(rel) else os.path.join(proj["_dir"], rel)

def trim(proj):
    a, b = proj["trim"]
    return float(a), float(b)

def main_dur(proj):
    a, b = trim(proj)
    return b - a

def crop(proj):
    return [int(v) for v in proj["crop"]]  # x, y, w, h in source pixels

def out_size(proj):
    w, h = proj.get("out_size", [1920, 1080])
    return int(w), int(h)

def fps(proj):
    return int(proj.get("fps", 60))

def plan_path(proj, resolved=True):
    base = P(proj, proj.get("plan", "plan.json"))
    res = base.replace(".json", ".resolved.json")
    if resolved and os.path.exists(res) and os.path.getmtime(res) >= os.path.getmtime(base):
        return res
    return base

def ffprobe(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                        "format=duration:stream=index,codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels",
                        "-of", "json", path], capture_output=True, text=True)
    return json.loads(r.stdout or "{}")

def lufs(path, af="", ss=None, to=None):
    cmd = ["ffmpeg", "-hide_banner", "-nostats"]
    if ss is not None: cmd += ["-ss", str(ss)]
    if to is not None: cmd += ["-to", str(to)]
    cmd += ["-i", path, "-af", (af + "," if af else "") + "ebur128", "-f", "null", "-"]
    err = subprocess.run(cmd, capture_output=True, text=True).stderr
    m = re.findall(r"^\s+I:\s+(-?[\d.]+) LUFS", err, re.M)
    return float(m[-1]) if m else None

def add_cuda_dlls():
    """faster-whisper/ctranslate2 need the pip nvidia-* DLLs on PATH (Windows)."""
    venv = os.path.dirname(os.path.dirname(sys.executable))
    for d in glob.glob(os.path.join(venv, "Lib", "site-packages", "nvidia", "*", "bin")):
        try:
            os.add_dll_directory(d)
        except Exception:
            pass
        os.environ["PATH"] = d + os.pathsep + os.environ["PATH"]

def read_frames(src, start, dur, rate, crop_xywh=None, scale_w=None):
    """Yield (t, bgr ndarray) from ffmpeg at `rate` fps; t is seconds from `start`."""
    import numpy as np
    vf = []
    if crop_xywh:
        x, y, w, h = crop_xywh
        vf.append(f"crop={w}:{h}:{x}:{y}")
    else:
        info = ffprobe(src)
        v = [s for s in info["streams"] if s["codec_type"] == "video"][0]
        w, h = v["width"], v["height"]
    if scale_w:
        h = int(round(h * scale_w / w / 2) * 2); w = scale_w
        vf.append(f"scale={w}:{h}")
    vf.append(f"fps={rate}")
    cmd = ["ffmpeg", "-v", "error", "-ss", f"{start:.3f}", "-i", src, "-t", f"{dur:.3f}",
           "-vf", ",".join(vf), "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
    pr = subprocess.Popen(cmd, stdout=subprocess.PIPE, bufsize=w * h * 3 * 2)
    n = 0
    while True:
        buf = pr.stdout.read(w * h * 3)
        if len(buf) < w * h * 3:
            break
        yield n / rate, np.frombuffer(buf, np.uint8).reshape(h, w, 3)
        n += 1
    pr.kill()
