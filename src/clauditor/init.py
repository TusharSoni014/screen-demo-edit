"""Create a project folder for a screen recording and report what matters for the edit.

usage: clauditor init VIDEO [--dir DIR] [--outro FILE] [--out NAME.mp4] [--lang hi] [--no-style]

Your style profile (~/.clauditor/style.json, see `clauditor style`) fills in the
defaults: outro, language, lower third, audio and look. Flags given here win over it.

Writes DIR/project.json (+ empty plan.json / captions.json) and prints:
  - video/audio streams, a better separate voice file if one sits next to the video
    (Bandicam writes VIDEO.wav), loudness of the voice
  - a detected Windows/macOS taskbar or dock at the bottom (crop suggestion)
  - first and last speech (so trims never cut a sentence), long silences
  - the outro's size / audio
Nothing is rendered; review the printed suggestions, then edit project.json.
"""
import argparse, json, os, re, subprocess, sys
import numpy as np
from clauditor.common import apply_style, ffprobe, load_style, lufs, style_path

ap = argparse.ArgumentParser(prog="clauditor init")
ap.add_argument("video")
ap.add_argument("--dir", default=None)
ap.add_argument("--outro", default=None)
ap.add_argument("--out", default=None)
ap.add_argument("--lang", default=None, help="spoken language code (default: style profile, else hi)")
ap.add_argument("--no-style", action="store_true", help="ignore the style profile")
a = ap.parse_args()

try:
    style = None if a.no_style else load_style()
except ValueError as e:
    sys.exit(f"style profile problem: {e} (fix it, or run with --no-style)")
sproj = (style or {}).get("project", {})
outer = a.outro or sproj.get("outro")
if outer and not os.path.exists(outer):
    print(f"WARNING: outro not found: {outer}")
    outer = None

video = os.path.abspath(a.video)
base = os.path.splitext(os.path.basename(video))[0]
d = os.path.abspath(a.dir or os.path.join(os.path.dirname(video), f"edit-{base[:40].strip()}"))
os.makedirs(os.path.join(d, "work"), exist_ok=True)

info = ffprobe(video)
dur = float(info["format"]["duration"])
v = [s for s in info["streams"] if s["codec_type"] == "video"][0]
W, H = v["width"], v["height"]
fr = v.get("r_frame_rate", "60/1"); fps = round(eval(fr)) if "/" in fr else int(fr)
voice = None
for cand in (video + ".wav", os.path.splitext(video)[0] + ".wav"):
    if os.path.exists(cand):
        voice = cand
has_audio = any(s["codec_type"] == "audio" for s in info["streams"])
vsrc = voice or (video if has_audio else None)

# --- taskbar / dock detection: a uniform band at the bottom that never changes ---
def frame_at(t):
    r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.2f}", "-i", video, "-frames:v", "1",
                        "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True)
    return np.frombuffer(r.stdout, np.uint8).reshape(H, W) if len(r.stdout) == W * H else None
frames = [f for f in (frame_at(dur * k) for k in (0.15, 0.4, 0.65, 0.9)) if f is not None]
bar = 0
if len(frames) >= 2:
    st = np.stack(frames).astype(np.int16)
    static = (np.abs(st - st[0]).max(axis=0) < 6)          # pixels that never change
    row_static = static.mean(axis=1)
    y = H - 1
    while y > H * 0.8 and row_static[y] > 0.9:
        y -= 1
    # snap to the strongest horizontal edge just above the static band
    edge = np.abs(np.diff(frames[0].astype(np.int16), axis=0)).mean(axis=1)
    lo = max(int(y - 30), int(H * 0.8))
    cut = lo + int(np.argmax(edge[lo:min(H - 1, y + 30)])) + 1 if y < H - 1 else H
    bar = H - cut if (H - cut) >= 24 else 0

# --- speech span and silences ---
speech = {}
if vsrc:
    err = subprocess.run(["ffmpeg", "-hide_banner", "-i", vsrc, "-af", "silencedetect=n=-38dB:d=0.6", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    ss = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", err)]
    se = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", err)]
    sil = list(zip(ss, se + [dur] * (len(ss) - len(se))))
    first = sil[0][1] if sil and sil[0][0] < 0.3 else 0.0
    last = sil[-1][0] if sil and sil[-1][1] >= dur - 0.3 else dur
    speech = {"first_speech": round(first, 2), "last_speech": round(last, 2),
              "long_pauses": ", ".join(f"{x:.1f}-{y:.1f}" for x, y in sil if y - x >= 3 and x > first and y < last),
              "voice_lufs": lufs(vsrc)}

outro_info = None
if outer:
    oi = ffprobe(outer)
    ov = [s for s in oi["streams"] if s["codec_type"] == "video"][0]
    outro_info = {"size": [ov["width"], ov["height"]], "duration": float(oi["format"]["duration"]),
                  "has_audio": any(s["codec_type"] == "audio" for s in oi["streams"])}

t_in = max(0.0, round(speech.get("first_speech", 0) - 0.5, 2)) if speech else 0.0
t_out = min(dur, round(speech.get("last_speech", dur) + 0.6, 2)) if speech else dur
proj = {
    "source": video, "voice": voice, "lang": "hi",
    "trim": [t_in, t_out], "crop": [0, 0, W, H - bar], "out_size": [1920, 1080], "fps": fps,
    "outro": None, "outro_xfade": 0.5, "fade_out": 1.6,
    "music": [], "music_under_voice_db": 10, "voice_lufs": -16, "outro_music_lift_db": 7,
    "lower_third": None,
    "plan": "plan.json", "captions": "captions.json", "captions_ass": "work/captions.ass", "work": "work",
    "output": os.path.join(os.path.dirname(video), a.out or f"{base} - edited.mp4"),
    "style": {"accent": "#FF6A28", "dim": 0.42, "move_s": 0.55},
}
styled = apply_style(proj, style)
if a.lang:
    proj["lang"] = a.lang
proj["outro"] = os.path.abspath(outer) if outer else None
pj = os.path.join(d, "project.json")
if os.path.exists(pj):
    print(f"project.json exists, not overwritten: {pj}")
else:
    json.dump(proj, open(pj, "w", encoding="utf-8"), indent=1)
for name, body in (("plan.json", {"states": {"F": [W / 2, (H - bar) / 2, 1.0]}, "shots": [[0, "F"]], "highlights": []}),
                   ("captions.json", [])):
    p = os.path.join(d, name)
    if not os.path.exists(p):
        json.dump(body, open(p, "w", encoding="utf-8"), indent=1)

print(json.dumps({"project": pj, "video": {"size": [W, H], "fps": fps, "duration": round(dur, 2)},
                  "voice_file": vsrc, "bottom_bar_px": bar, "crop": proj["crop"],
                  "suggested_trim": proj["trim"], **speech, "outro": outro_info,
                  "style": {"file": style_path(), "applied": styled} if style else None}, indent=1))
if style and style.get("notes"):
    print("STYLE NOTES (the person's preferences, follow them):")
    for n in style["notes"]:
        print(f"  - {n}")
print("NOTE: suggested trim keeps all speech; if the user asked to cut N seconds, compare with first/last_speech"
      " and ask before cutting words.")
