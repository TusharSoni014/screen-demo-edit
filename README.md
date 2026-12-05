# screen-demo-edit (`sde`)

Turn a raw, narrated screen recording into a finished video from the command line:
trim, crop the taskbar, fit to 1080p, quick camera zooms with motion blur,
spotlight highlights that follow on-screen text (OCR), a lower third, translated
captions (burned in + `.srt`), a ducked music bed and an outro with a crossfade
and fade to black.

It is built so an AI agent (Claude Code, Codex, any agent with a shell) can do the
whole edit while reading small text and image files instead of watching video.
The agent workflow is in [`skill/SKILL.md`](skill/SKILL.md).

## Install

Needs Python 3.10+ and ffmpeg/ffprobe on PATH. An NVIDIA GPU makes Whisper fast
(CPU works, about 5x slower).

```powershell
./scripts/setup.ps1            # Windows: .venv + pip install -e .[cuda]
./scripts/setup.ps1 -NoCuda    # without the CUDA wheels
```
```bash
./scripts/setup.sh             # macOS / Linux
```
The CLI is then `.venv/Scripts/sde.exe` (Windows) or `.venv/bin/sde`.

Rendering uses NVENC for the intermediate file when the GPU supports it and falls
back to x264 otherwise (`SDE_ENCODER=x264` forces x264).

To use it as a Claude Code skill, copy `skill/SKILL.md` to
`~/.claude/skills/screen-demo-edit/SKILL.md`. Other agents: see `AGENTS.md`.

## Commands

| Command | What it does | Writes |
|---|---|---|
| `sde init VIDEO [--outro F] [--lang hi] [--out NAME]` | probe the recording: taskbar crop, speech span, pauses, separate voice track | `project.json`, empty `plan.json`, `captions.json` |
| `sde sheets project.json [--every 2] [--at t1,t2 --grid]` | timestamped contact sheets, scene changes, gridded full frames | `work/sheets/*.jpg`, `work/scenes.txt` |
| `sde transcribe project.json` | Whisper large-v3 chunked at pauses: native, English, romanised | `work/transcript.txt/.json`, draft `captions.json` |
| `sde captions project.json` | captions -> styled `.ass` (burned in) and `.srt` | `work/captions.ass`, `<output>.en.srt` |
| `sde anchor project.json` | OCR + template tracking: snap highlights and zoom shots to on-screen text | `plan.resolved.json` |
| `sde render project.json [--start S --end E]` | camera moves, motion blur, highlights, lower third, captions | `work/main.mp4` or `work/patch_S_E.mp4` |
| `sde audio project.json` | voice kept as recorded (clean gain only), music bed ducked under the voice, outro lift and fade | `work/final_audio.wav` |
| `sde assemble project.json` | main + patches + outro crossfade + fade to black + audio, H.264 + lossless FLAC (or AAC) | the output file |
| `sde audit project.json` | labelled frames of every highlight and zoom in the output | `work/audit/*.jpg` |
| `sde run project.json [--from STEP] [--to STEP]` | captions -> anchor -> render -> audio -> assemble -> audit | |

Times are on the trimmed timeline; coordinates are pixels of the cropped source.

## Files

- `project.json` - inputs, trim, crop, output size, music, levels, style
  ([template](templates/project.json))
- `plan.json` - camera states, shots and highlights, with optional text anchors
  ([template](templates/plan.json))
- `captions.json` - `[[start, end, "text"], ...]` ([template](templates/captions.json))

## How the highlights stay in place

Fixed boxes drift when the page scrolls or a popup opens a little late. An anchored
highlight names the text it belongs to; `sde anchor` OCRs a few frames until it finds
that text (RapidOCR), then follows it frame by frame with template matching, so the
box moves with the content and only shows while the text is on screen. Zoom shots
can anchor too: a popup zoom starts when the popup's title appears and returns to
the full view when it closes. OCR results are cached, so reruns only scan what changed.

## Licence

Code: no licence chosen yet (private repo; pick one before making it public). Bundled font Inter (`src/screen_demo_edit/fonts`): SIL Open Font Licence,
see `OFL.txt`. Music, recordings and outros are never part of this repo.
