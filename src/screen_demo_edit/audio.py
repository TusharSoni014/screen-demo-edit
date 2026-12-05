"""Voice clean-up + loudness, music bed (tracks crossfaded, normalised, ducked under
the voice, lifted under the outro, faded out with the picture) -> work/final_audio.wav

usage: sde audio project.json
project keys: voice (optional, else the source's audio), trim, music [files],
  music_lufs (-26: bed level before ducking), voice_lufs (-16), outro, outro_xfade, fade_out
Prints the measured levels so the voice/music gap can be reported.
"""
import os, subprocess, sys

from screen_demo_edit.common import load_project, P, trim, main_dur, ffprobe, lufs

proj = load_project(sys.argv[1])
work = P(proj, proj.get("work", "work")); os.makedirs(work, exist_ok=True)
t_in, t_out = trim(proj)
voice = P(proj, proj.get("voice") or proj["source"])
main = main_dur(proj)
outro = P(proj, proj.get("outro")) if proj.get("outro") else None
xf = float(proj.get("outro_xfade", 0.5))
outro_len = float(ffprobe(outro)["format"]["duration"]) if outro else 0.0
total = main + (outro_len - xf if outro else 0.0)
fade = float(proj.get("fade_out", 1.6))
music = [P(proj, m) for m in proj.get("music", [])]
VCHAIN = "highpass=f=80,afftdn=nf=-30,acompressor=threshold=-28dB:ratio=3:attack=5:release=120:makeup=1"

v_l = lufs(voice, VCHAIN, ss=t_in, to=t_out)
v_gain = float(proj.get("voice_lufs", -16)) - v_l
print(f"voice {v_l:.1f} LUFS after clean-up -> gain {v_gain:+.1f} dB")

inputs = ["-ss", str(t_in), "-to", str(t_out), "-i", voice]
fc = [f"[0:a]aresample=48000,{VCHAIN},volume={v_gain:.2f}dB,alimiter=limit=0.84:level=false,"
      f"pan=stereo|c0=c0|c1=c0,apad=whole_dur={total:.3f},asplit=2[vmix][vsc]"]
if music:
    labels = []
    for i, m in enumerate(music):
        g = float(proj.get("music_lufs", -26)) - lufs(m)
        inputs += ["-i", m]
        fc.append(f"[{i + 1}:a]aresample=48000,aformat=channel_layouts=stereo,volume={g:.2f}dB[m{i}]")
        labels.append(f"m{i}")
    cur = labels[0]
    for i, l in enumerate(labels[1:], 1):
        fc.append(f"[{cur}][{l}]acrossfade=d=4:c1=tri:c2=tri[x{i}]"); cur = f"x{i}"
    lift = float(proj.get("outro_music_lift_db", 7.0))
    k = 10 ** (lift / 20) - 1
    fc.append(f"[{cur}]apad=whole_dur={total:.3f},atrim=0:{total:.3f},afade=t=in:d=2[mus]")
    fc.append("[mus][vsc]sidechaincompress=threshold=0.02:ratio=5:attack=40:release=700:makeup=1[duck]")
    fc.append(f"[duck]volume='if(lt(t,{main:.3f}),1,min({1 + k:.4f},1+(t-{main:.3f})/1.5*{k:.4f}))':eval=frame,"
              f"afade=t=out:st={total - 3.0:.3f}:d=3.0[mbed]")
    fc.append("[vmix][mbed]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.89:level=false[out]")
else:
    fc.append(f"[vsc]anullsink;[vmix]afade=t=out:st={total - fade:.3f}:d={fade}[out]")
out = os.path.join(work, "final_audio.wav")
subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(fc), "-map", "[out]",
                "-c:a", "pcm_s24le", out], check=True)
print(f"wrote {out} ({total:.2f}s); mix {lufs(out):.1f} LUFS")
