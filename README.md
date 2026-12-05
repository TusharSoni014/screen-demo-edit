# screen-demo-edit (`sde`)

Turn a raw, narrated screen recording into a finished video from the command line:
trim, crop the taskbar, fit to 1080p, quick camera zooms with motion blur,
spotlight highlights that follow on-screen text (OCR), a lower third, translated
captions (burned in + `.srt`), a ducked music bed and an outro with a crossfade
and fade to black.

It is built so an AI agent (Claude Code, Codex, Cursor, any agent with a shell or an
MCP client) can do the whole edit while reading small text and image files instead
of watching video. The agent workflow is in [`skill/SKILL.md`](skill/SKILL.md).

**sde studio** (`sde ui`) is a local web app for the person: it previews the edit
through the same virtual camera the renderer uses (zooms and highlight boxes drawn
live, before anything renders), lets you fix captions, shots and boxes, runs the
steps with live logs and shows the audit sheets. It also serves an **MCP server**,
so an agent can drive the same projects with tools while you watch its changes
appear.

## Install

Needs Python 3.10+ and ffmpeg/ffprobe on PATH. An NVIDIA GPU makes Whisper fast
(CPU works, about 5x slower). The studio (`sde ui`) also needs Node.js 20+.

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

## sde studio and MCP

```powershell
sde ui                 # http://127.0.0.1:3210 (first start installs and builds the UI)
sde ui --port 3300     # another port; --dev for hot reload; --no-open to skip the browser tab
```

Connect an agent to the MCP server while the studio runs:

```powershell
claude mcp add --transport http sde http://127.0.0.1:3210/mcp     # Claude Code
```
Other clients take the URL `http://127.0.0.1:3210/mcp` (Streamable HTTP); stdio-only
clients can use `npx mcp-remote http://127.0.0.1:3210/mcp`.

| MCP tool | What it does |
|---|---|
| `list_projects`, `open_project`, `init_project` | find, add or create projects (`init_project` runs `sde init`) |
| `get_project`, `update_project` | project.json, problems, file status, recent jobs; merge changes |
| `get_plan`, `set_plan` | read or replace plan.json (validated), or read plan.resolved.json |
| `get_captions`, `set_captions`, `get_transcript` | captions with overlap/speed warnings; Whisper transcript |
| `run`, `get_job`, `cancel_job` | start a step or the whole pipeline, wait for it, read its log, stop it |
| `get_frame`, `list_images`, `get_image` | look at a source frame (optionally gridded), contact sheets and audit sheets |
| `get_anchor_report` | what the last OCR anchor run moved, followed or could not find |

The studio only listens on 127.0.0.1, refuses requests whose Host or Origin is not
local, serves no file outside a project (except the project's own source, voice,
outro and output) and runs only the `sde` CLI with fixed arguments. The preview plays a
light copy of the source (`work/preview.mp4`: video stream copied, voice as AAC),
because some recorders write audio browsers can't decode; rendering always uses the
original files.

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
| `sde ui [--port 3210]` | sde studio (web UI) + MCP server for agents | `~/.sde/projects.json`, `work/logs/`, `work/preview.mp4` |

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

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Ideas and bug reports are welcome as issues.

## Licence

MIT, see [`LICENSE`](LICENSE). The bundled Inter font is under the SIL Open Font
Licence (`src/screen_demo_edit/fonts/OFL.txt`); dependencies keep their own licences,
listed in [`THIRD_PARTY.md`](THIRD_PARTY.md). Music, recordings and outros are never
part of this repo.
