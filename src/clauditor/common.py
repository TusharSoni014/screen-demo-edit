"""Shared helpers for the clauditor toolkit.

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


# --- personal style profile: ~/.clauditor/style.json (or $CLAUDITOR_HOME/style.json) ---
# {"project": {defaults merged into every new project.json}, "notes": ["preferences in words"]}
# It lives outside the repo on purpose: it holds the person's own paths and name.
STYLE_LOCKED = ("source", "voice", "trim", "crop", "output", "plan", "captions", "captions_ass", "work")


def clauditor_home():
    return os.environ.get("CLAUDITOR_HOME") or os.path.join(os.path.expanduser("~"), ".clauditor")


def style_path():
    return os.path.join(clauditor_home(), "style.json")


def load_style():
    """The style profile, or None when there is none. Raises ValueError when it is broken."""
    p = style_path()
    if not os.path.exists(p):
        return None
    try:
        with open(p, encoding="utf-8") as f:
            s = json.load(f)
    except Exception as e:
        raise ValueError(f"{p} is not valid JSON: {e}")
    if not isinstance(s, dict) or not isinstance(s.get("project", {}), dict) or not isinstance(s.get("notes", []), list):
        raise ValueError(f"{p} must be {{\"project\": {{...}}, \"notes\": [...]}}")
    locked = [k for k in s.get("project", {}) if k in STYLE_LOCKED]
    if locked:
        raise ValueError(f"{p}: these keys are per recording and can't be in a style: {', '.join(locked)}")
    return s


def apply_style(proj, style):
    """Merge style["project"] into proj (one level deep for dicts). Returns the keys it set."""
    keys = []
    for k, v in (style or {}).get("project", {}).items():
        if isinstance(v, dict) and isinstance(proj.get(k), dict):
            proj[k] = {**proj[k], **v}
        else:
            proj[k] = v
        keys.append(k)
    return keys
