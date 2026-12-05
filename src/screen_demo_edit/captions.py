"""captions.json ([[start, end, "text"], ...] on the trimmed timeline) -> work/captions.ass
(burned in by render.py) and the .srt next to the final output.

usage: sde captions project.json
"""
import json, os, sys

from screen_demo_edit.common import load_project, P, out_size

proj = load_project(sys.argv[1])
caps = json.load(open(P(proj, proj.get("captions", "captions.json")), encoding="utf-8"))
OW, OH = out_size(proj)
st = proj.get("caption_style", {})
size = st.get("size", round(44 * OH / 1080))
margin_v = st.get("margin_v", round(52 * OH / 1080))
margin_lr = st.get("margin_lr", round(230 * OW / 1920))
font = st.get("font", "Inter SemiBold")

def ts(t):
    return f"{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}"

head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {OW}
PlayResY: {OH}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,{font},{size},&H00FFFFFF,&H00FFFFFF,&H38101010,&H00000000,0,0,0,0,100,100,0.2,0,3,14,0,2,{margin_lr},{margin_lr},{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
ev = [f"Dialogue: 0,{ts(s)},{ts(e)},Cap,,0,0,0,,{{\\fad(120,100)}}{t}" for s, e, t in caps]
ass_path = P(proj, proj.get("captions_ass", "work/captions.ass"))
os.makedirs(os.path.dirname(ass_path), exist_ok=True)
open(ass_path, "w", encoding="utf-8").write(head + "\n".join(ev) + "\n")

def srt_ts(t):
    ms = int(round(t * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"
srt = "\n".join(f"{i}\n{srt_ts(s)} --> {srt_ts(e)}\n{t}\n" for i, (s, e, t) in enumerate(caps, 1))
srt_path = os.path.splitext(P(proj, proj["output"]))[0] + ".en.srt"
open(srt_path, "w", encoding="utf-8").write(srt)
# warn about overlaps and too-fast lines
for (s, e, t), nxt in zip(caps, caps[1:] + [None]):
    if nxt and e > nxt[0] + 0.01:
        print(f"overlap: {s}-{e} runs into {nxt[0]}")
    if len(t) / max(e - s, 0.1) > 22:
        print(f"fast ({len(t) / (e - s):.0f} chars/s): {s} {t}")
print("wrote", ass_path, "and", srt_path, f"({len(caps)} captions)")
