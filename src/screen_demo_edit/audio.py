"""Voice + music bed -> work/final_audio.wav (32-bit float, the voice's own sample rate).

The voice is kept as recorded: no denoise, EQ, compressor or limiter unless the
project asks for them. It only gets a clean gain, and never more than its peaks
allow (true peak stays at or under voice_peak_db), so nothing is squashed.
The music bed (tracks crossfaded, set a fixed gap under the voice, ducked while
you talk, lifted under the outro, faded out with the picture) is mixed under it.

usage: sde audio project.json
project keys:
  voice            separate voice file (else the source's audio); Bandicam's VIDEO.mp4.wav is lossless
  voice_lufs       loudness to aim for (-16); reached only if the peaks allow it
  voice_peak_db    ceiling for the voice's true peak after gain (-3, leaves room for the music)
  voice_fx         optional ffmpeg filter chain for the voice, e.g. "afftdn=nf=-30" for a noisy
                   recording; "" (default) keeps the voice untouched. Ask before adding any.
  music [files], music_under_voice_db (10: bed level below the voice before ducking),
  music_lufs (absolute bed level; overrides music_under_voice_db), outro_music_lift_db (7)
Prints the measured levels so the voice/music gap can be reported.
"""
import os, re, subprocess, sys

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
VFX = proj.get("voice_fx", "") or ""
vs = [s for s in ffprobe(voice)["streams"] if s["codec_type"] == "audio"][0]
SR = int(vs.get("sample_rate", 48000))

def loudness(path, af="", ss=None, to=None):
    """integrated LUFS and true peak (dBTP)"""
    cmd = ["ffmpeg", "-hide_banner", "-nostats"] + (["-ss", str(ss)] if ss is not None else []) + \
          (["-to", str(to)] if to is not None else []) + \
          ["-i", path, "-af", (af + "," if af else "") + "ebur128=peak=true", "-f", "null", "-"]
    err = subprocess.run(cmd, capture_output=True, text=True).stderr
    i = re.findall(r"^\s+I:\s+(-?[\d.]+) LUFS", err, re.M)
    p = re.findall(r"^\s+Peak:\s+(-?[\d.]+|-inf) dBFS", err, re.M)
    return float(i[-1]), float(p[-1]) if p else 0.0

v_l, v_pk = loudness(voice, VFX, ss=t_in, to=t_out)
want = float(proj.get("voice_lufs", -16)) - v_l
room = float(proj.get("voice_peak_db", -3.0)) - v_pk
v_gain = min(want, room)
v_out = v_l + v_gain
print(f"voice {SR} Hz, {v_l:.1f} LUFS, true peak {v_pk:.1f} dBTP; fx: {VFX or 'none (as recorded)'}")
print(f"voice gain {v_gain:+.1f} dB -> {v_out:.1f} LUFS"
      + (f" (target {v_l + want:.1f} would need {want - room:.1f} dB of limiting; kept clean instead)" if room < want else ""))

inputs = ["-ss", str(t_in), "-to", str(t_out), "-i", voice]
vch = int(vs.get("channels", 1))
to_stereo = "pan=stereo|c0=c0|c1=c0," if vch == 1 else ""
fc = [f"[0:a]aformat=sample_fmts=flt,{VFX + ',' if VFX else ''}volume={v_gain:.2f}dB,"
      f"{to_stereo}apad=whole_dur={total:.3f},asplit=2[vmix][vsc]"]
if music:
    bed = float(proj["music_lufs"]) if "music_lufs" in proj and "music_under_voice_db" not in proj \
        else v_out - float(proj.get("music_under_voice_db", 10))
    labels = []
    for i, m in enumerate(music):
        g = bed - lufs(m)
        inputs += ["-i", m]
        fc.append(f"[{i + 1}:a]aresample={SR}:resampler=soxr:precision=28,aformat=sample_fmts=flt:channel_layouts=stereo,"
                  f"volume={g:.2f}dB[m{i}]")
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
    # the music only ever goes under the voice, so the sum stays below 0 dBFS; no limiter on the voice
    fc.append("[vmix][mbed]amix=inputs=2:normalize=0:duration=first[out]")
    print(f"music bed {bed:.1f} LUFS ({v_out - bed:.1f} dB under the voice before ducking)")
else:
    fc.append(f"[vsc]anullsink;[vmix]afade=t=out:st={total - fade:.3f}:d={fade}[out]")
out = os.path.join(work, "final_audio.wav")
subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(fc), "-map", "[out]",
                "-ar", str(SR), "-c:a", "pcm_f32le", out], check=True)
m_l, m_pk = loudness(out)
print(f"wrote {out} ({total:.2f}s, {SR} Hz float); mix {m_l:.1f} LUFS, true peak {m_pk:.1f} dBTP"
      + ("  WARNING: over 0 dBTP, lower voice_peak_db or the music" if m_pk > 0 else ""))
