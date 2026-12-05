"""work/main.mp4 + any work/patch_S_E.mp4 (spliced over main) + outro (crossfade,
fade to black) + work/final_audio.wav -> project "output" (H.264 + lossless FLAC audio, faststart).

usage: sde assemble project.json
"""
import glob, os, re, subprocess, sys

from screen_demo_edit.common import load_project, P, main_dur, out_size, fps, ffprobe

proj = load_project(sys.argv[1])
work = P(proj, proj.get("work", "work"))
OW, OH = out_size(proj); FPS = fps(proj)
main = main_dur(proj)
patches = []
for f in glob.glob(os.path.join(work, "patch_*.mp4")):
    m = re.match(r"patch_([\d.]+)_([\d.]+)\.mp4", os.path.basename(f))
    if m:
        patches.append((float(m.group(1)), float(m.group(2)), f))
patches.sort()
for (s1, e1, _), (s2, e2, _) in zip(patches, patches[1:]):
    if s2 < e1:
        sys.exit(f"overlapping patches {s1}-{e1} and {s2}-{e2}: delete or re-render one")

inputs = ["-i", os.path.join(work, "main.mp4")]
segs, t, fc = [], 0.0, []
for s, e, f in patches:
    inputs += ["-i", f]
    if s > t:
        segs.append(("0", t, s))
    segs.append((str(len(inputs) // 2 - 1), 0.0, e - s))
    t = e
if t < main:
    segs.append(("0", t, main))
uses0 = sum(1 for s in segs if s[0] == "0")
fc.append(f"[0:v]split={uses0}" + "".join(f"[s0_{i}]" for i in range(uses0)) if uses0 > 1 else "[0:v]null[s0_0]")
k0, labels = 0, []
for j, (src, a, b) in enumerate(segs):
    lab = f"[s0_{k0}]" if src == "0" else f"[{src}:v]"
    if src == "0":
        k0 += 1
    fc.append(f"{lab}trim={a:.3f}:{b:.3f},setpts=PTS-STARTPTS[g{j}]"); labels.append(f"[g{j}]")
fc.append("".join(labels) + f"concat=n={len(labels)}:v=1:a=0,fps={FPS},format=yuv420p,settb=1/60000[m]")
fade = float(proj.get("fade_out", 1.6))
outro = P(proj, proj.get("outro")) if proj.get("outro") else None
if outro:
    xf = float(proj.get("outro_xfade", 0.5))
    olen = float(ffprobe(outro)["format"]["duration"])
    total = main + olen - xf
    inputs += ["-i", outro]
    oi = len(inputs) // 2 - 1
    fc.append(f"[{oi}:v]fps={FPS},scale={OW}:{OH}:force_original_aspect_ratio=decrease,"
              f"pad={OW}:{OH}:(ow-iw)/2:(oh-ih)/2,format=yuv420p,setsar=1,settb=1/60000[o]")
    fc.append(f"[m][o]xfade=transition=fade:duration={xf}:offset={main - xf:.3f},fade=t=out:st={total - fade:.3f}:d={fade}[v]")
else:
    total = main
    fc.append(f"[m]fade=t=out:st={total - fade:.3f}:d={fade}[v]")
inputs += ["-i", os.path.join(work, "final_audio.wav")]
ai = len(inputs) // 2 - 1
out = P(proj, proj["output"])
# audio: lossless FLAC (24-bit, the voice's sample rate) by default, so the recording keeps its quality;
# "audio_codec": "aac" gives AAC 320k for players or editors that can't read FLAC in MP4
ACODEC = (["-c:a", "aac", "-b:a", "320k"] if proj.get("audio_codec", "flac") == "aac"
          else ["-c:a", "flac", "-sample_fmt", "s32", "-compression_level", "8"])
cmd = ["ffmpeg", "-v", "error", "-nostats", "-y", *inputs, "-filter_complex", ";".join(fc), "-map", "[v]", "-map", f"{ai}:a",
       "-c:v", "libx264", "-preset", "medium", "-crf", str(proj.get("crf", 18)), "-profile:v", "high", "-pix_fmt", "yuv420p",
       *ACODEC, "-movflags", "+faststart", "-shortest", out]
subprocess.run(cmd, check=True)
d = float(ffprobe(out)["format"]["duration"])
print(f"wrote {out} ({d:.2f}s, expected {total:.2f}s; patches: {[(s, e) for s, e, _ in patches]})")
