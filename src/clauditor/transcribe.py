"""Transcribe the voice (any language Whisper knows), chunked at pauses, three passes
per chunk: native transcript, Whisper's English translation, and a romanised/English
read (best for Hinglish and other code-mixed speech). Also writes a DRAFT
captions.json from the translation pass so the agent only has to polish wording.

usage: clauditor transcribe project.json [--lang hi] [--model large-v3] [--max-chunk 10]
                                   [--force-draft]
writes work/transcript.json, work/transcript.txt (compact, cheap to read) and
captions.json (only if it is empty, unless --force-draft).
Needs an NVIDIA GPU for speed (falls back to CPU int8, ~5x slower).
"""
import argparse, json, os, re, subprocess
import numpy as np
from clauditor.common import load_project, P, trim, add_cuda_dlls

ap = argparse.ArgumentParser(prog="clauditor transcribe")
ap.add_argument("project")
ap.add_argument("--lang", default=None)
ap.add_argument("--model", default="large-v3")
ap.add_argument("--max-chunk", type=float, default=10.0)
ap.add_argument("--force-draft", action="store_true")
a = ap.parse_args()
proj = load_project(a.project)
lang = a.lang or proj.get("lang") or None
t_in, t_out = trim(proj)
voice = P(proj, proj.get("voice") or proj["source"])
work = P(proj, proj.get("work", "work")); os.makedirs(work, exist_ok=True)

raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(t_in), "-to", str(t_out), "-i", voice, "-ac", "1", "-ar", "16000",
                      "-f", "s16le", "-"], capture_output=True).stdout
audio = np.frombuffer(raw, np.int16).astype(np.float32) / 32768.0
sr = 16000; dur = len(audio) / sr

err = subprocess.run(["ffmpeg", "-hide_banner", "-ss", str(t_in), "-to", str(t_out), "-i", voice, "-af",
                      "silencedetect=n=-38dB:d=0.35", "-f", "null", "-"], capture_output=True, text=True).stderr
ss = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", err)]
se = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", err)]
speech, t = [], 0.0
for x, y in zip(ss, se + [dur] * (len(ss) - len(se))):
    if x - t > 0.25: speech.append([t, x])
    t = y
if dur - t > 0.25: speech.append([t, dur])
chunks = []
for x, y in speech:
    if chunks and y - chunks[-1][0] <= a.max_chunk and x - chunks[-1][1] < 1.2:
        chunks[-1][1] = y
    else:
        chunks.append([x, y])

add_cuda_dlls()
from faster_whisper import WhisperModel
try:
    model = WhisperModel(a.model, device="cuda", compute_type="float16")
except Exception as e:
    print("CUDA unavailable, using CPU:", e)
    model = WhisperModel(a.model, device="cpu", compute_type="int8")

def run(seg, task, lg, words=False):
    out, _ = model.transcribe(seg, language=lg, task=task, beam_size=5, condition_on_previous_text=False,
                              vad_filter=False, word_timestamps=words)
    out = list(out)
    return " ".join(s.text.strip() for s in out), [[round(w.start, 2), round(w.end, 2), w.word] for s in out for w in (s.words or [])]

res = []
for x, y in chunks:
    off = max(0.0, x - 0.15)
    seg = audio[int(off * sr): int(min(dur, y + 0.15) * sr)]
    native, words = run(seg, "transcribe", lang, words=True)
    item = {"start": round(x, 2), "end": round(y, 2), "native": native,
            "words": [[w[0] + off, w[1] + off, w[2]] for w in words]}
    if lang and lang != "en":
        item["en"] = run(seg, "translate", lang)[0]
        item["roman"] = run(seg, "transcribe", "en")[0]
    res.append(item)
    print(f"[{x:7.2f}-{y:7.2f}] {item.get('en') or native}", flush=True)
json.dump(res, open(os.path.join(work, "transcript.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
with open(os.path.join(work, "transcript.txt"), "w", encoding="utf-8") as f:
    for r in res:
        f.write(f"[{r['start']:.2f}-{r['end']:.2f}]\n  N: {r['native']}\n")
        if "en" in r:
            f.write(f"  E: {r['en']}\n  R: {r['roman']}\n")

cap_path = P(proj, proj.get("captions", "captions.json"))
existing = json.load(open(cap_path, encoding="utf-8")) if os.path.exists(cap_path) else []
if not existing or a.force_draft:
    draft = []
    for r in res:
        text = (r.get("en") or r["native"]).strip()
        if not text:
            continue
        # split long chunks into ~2 lines of captions, proportional to time
        parts = re.split(r"(?<=[.!?,])\s+", text) if len(text) > 80 else [text]
        groups, cur = [], ""
        for p in parts:
            if cur and len(cur) + len(p) > 80:
                groups.append(cur); cur = p
            else:
                cur = (cur + " " + p).strip()
        groups.append(cur)
        span = r["end"] - r["start"]; total = sum(len(g) for g in groups) or 1; t = r["start"]
        for g in groups:
            e = t + span * len(g) / total
            draft.append([round(t, 2), round(e, 2), g]); t = e
    json.dump(draft, open(cap_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"wrote DRAFT {cap_path} ({len(draft)} lines) - polish the wording against transcript.txt")
print("wrote", os.path.join(work, "transcript.txt"))
