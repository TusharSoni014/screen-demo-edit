# clauditor

Turn a raw, narrated screen recording into a finished video from the command line:
trim, crop the taskbar, fit to 1080p, quick camera zooms with motion blur,
spotlight highlights that follow on-screen text (OCR), a lower third, translated
captions (burned in + `.srt`), a ducked music bed and an outro with a crossfade
and fade to black.

It is built so an AI agent (Claude Code, Codex, Cursor, any agent with a shell or an
MCP client) can do the whole edit while reading small text and image files instead
of watching video. The agent workflow is in [`skills/clauditor/SKILL.md`](skills/clauditor/SKILL.md),
and [Connect your agent](#connect-your-agent) sets it up for Claude Code, Codex, Cursor,
Gemini CLI, VS Code, Claude Desktop and Windsurf.

**clauditor studio** (`clauditor ui`) is a local web app for the person: it previews the edit
through the same virtual camera the renderer uses (zooms and highlight boxes drawn
live, before anything renders), lets you fix captions, shots and boxes, runs the
steps with live logs and shows the audit sheets. It also serves an **MCP server**,
so an agent can drive the same projects with tools while you watch its changes
appear.

## Install

Needs Python 3.10+ and ffmpeg/ffprobe (with libass) on PATH. An NVIDIA GPU makes
Whisper fast (CPU works, about 5x slower). The studio and the MCP server need
Node.js 20+.

```powershell
git clone https://github.com/TusharSoni014/clauditor
cd clauditor
./scripts/setup.ps1            # Windows
```
```bash
git clone https://github.com/TusharSoni014/clauditor
cd clauditor
./scripts/setup.sh             # macOS / Linux
```

The setup script makes `.venv`, installs the `clauditor` command (with the CUDA
wheels when it finds an NVIDIA GPU), builds the studio UI when Node.js 20+ is
there, and puts a `clauditor` launcher in `~/.local/bin`. Options: `-NoCuda`,
`-NoUI`, `-NoLauncher` (`--no-cuda`, `--no-ui`, `--no-launcher` in `setup.sh`).
`sde` is a short alias of `clauditor`.

Rendering uses NVENC for the intermediate file when the GPU supports it and falls
back to x264 otherwise (`CLAUDITOR_ENCODER=x264` forces x264).

## Connect your agent

An agent gets two things: the **skill** (`skills/clauditor/SKILL.md`, the editing
method: what to ask, how to plan zooms and highlights, how to check the result) and
the **MCP server** (19 tools to open projects, edit plans and captions, run steps and
look at frames, plus your style profile). The MCP server is `clauditor mcp`, a stdio server that starts the
studio in the background when it isn't running (first start can take a minute
while it builds the UI; its log is `~/.clauditor/studio.log`).

### One command

```powershell
clauditor agents
```

It finds the agents on this computer, shows exactly which files it would change,
and writes only after you say yes (`--yes` skips the question, `--only cursor,codex`
limits it). Each changed config file is backed up once to `<file>.clauditor-bak`;
your other servers and settings stay as they are, and an existing `clauditor`
entry is left alone. It uses the full path of the `clauditor` executable, so it
works even when `~/.local/bin` is not on PATH.

| Agent | MCP server goes into | Skill goes into |
|---|---|---|
| Claude Code | `claude mcp add --scope user` | `~/.claude/skills/clauditor/` |
| Codex | `~/.codex/config.toml` | `~/.codex/skills/clauditor/` |
| Cursor | `~/.cursor/mcp.json` | |
| Gemini CLI | `~/.gemini/settings.json` | |
| VS Code (Copilot) | user `mcp.json` | |
| Claude Desktop | `claude_desktop_config.json` | |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` | |

Agents without skill support still get the method: the MCP server's instructions
point them to it, and they can read `skills/clauditor/SKILL.md` from this repo.

### Claude Code plugin

The repo is also a Claude Code plugin (skill + MCP server in one). Install
clauditor first (above) so the `clauditor` command is on PATH, then in Claude Code:

```
/plugin marketplace add TusharSoni014/clauditor
/plugin install clauditor@clauditor
```

### By hand

Use `clauditor` as the command if `~/.local/bin` is on your PATH, otherwise the full
path: `<repo>\.venv\Scripts\clauditor.exe` on Windows (write `\\` inside JSON),
`<repo>/.venv/bin/clauditor` elsewhere.

**Claude Code**
```bash
claude mcp add --scope user clauditor -- clauditor mcp
mkdir -p ~/.claude/skills/clauditor && cp skills/clauditor/SKILL.md ~/.claude/skills/clauditor/
```

**Codex** (`~/.codex/config.toml`; skill: copy `SKILL.md` to `~/.codex/skills/clauditor/`)
```toml
[mcp_servers.clauditor]
command = "clauditor"
args = ["mcp"]
startup_timeout_sec = 120
```

**Cursor** (`~/.cursor/mcp.json`), **Claude Desktop** (`claude_desktop_config.json`),
**Windsurf** (`~/.codeium/windsurf/mcp_config.json`)
```json
{ "mcpServers": { "clauditor": { "command": "clauditor", "args": ["mcp"] } } }
```

**Gemini CLI** (`~/.gemini/settings.json`; the first start may build the UI, so allow time)
```json
{ "mcpServers": { "clauditor": { "command": "clauditor", "args": ["mcp"], "timeout": 120000 } } }
```

**VS Code** (Command Palette > "MCP: Open User Configuration")
```json
{ "servers": { "clauditor": { "type": "stdio", "command": "clauditor", "args": ["mcp"] } } }
```

**Any other MCP client**: run `clauditor mcp` over stdio, or, while `clauditor ui`
runs, connect to `http://127.0.0.1:3210/mcp` (Streamable HTTP), for example
`claude mcp add --transport http clauditor http://127.0.0.1:3210/mcp`.

**Agents with only a shell**: point them at `skills/clauditor/SKILL.md` (or
[`AGENTS.md`](AGENTS.md)); every step is a `clauditor` command.

## clauditor studio and MCP

```powershell
clauditor ui                 # http://127.0.0.1:3210 (first start installs and builds the UI)
clauditor ui --port 3300     # another port; --dev for hot reload; --no-open to skip the browser tab
```

Agents connect as described in [Connect your agent](#connect-your-agent). The tools:

| MCP tool | What it does |
|---|---|
| `list_projects`, `open_project`, `init_project` | find, add or create projects (`init_project` runs `clauditor init`) |
| `get_project`, `update_project` | project.json, problems, file status, recent jobs; merge changes |
| `get_plan`, `set_plan` | read or replace plan.json (validated), or read plan.resolved.json |
| `get_captions`, `set_captions`, `get_transcript` | captions with overlap/speed warnings; Whisper transcript |
| `run`, `get_job`, `cancel_job` | start a step or the whole pipeline, wait for it, read its log, stop it |
| `get_frame`, `list_images`, `get_image` | look at a source frame (optionally gridded), contact sheets and audit sheets |
| `get_anchor_report` | what the last OCR anchor run moved, followed or could not find |
| `get_style`, `set_style` | read or update your style profile (defaults + preferences) |

The studio only listens on 127.0.0.1, refuses requests whose Host or Origin is not
local, serves no file outside a project (except the project's own source, voice,
outro and output) and runs only the `clauditor` CLI with fixed arguments. The preview plays a
light copy of the source (`work/preview.mp4`: video stream copied, voice as AAC),
because some recorders write audio browsers can't decode; rendering always uses the
original files.

## Your edit style

Every person edits a little differently: your outro, your name in the lower third,
the music you like, the caption language, how much zoom is too much. clauditor keeps
that in a style profile, `~/.clauditor/style.json`, on your computer and outside this
repo (it holds your own paths):

- `project`: defaults that `clauditor init` merges into every new `project.json`
  (flags like `--outro` and `--lang` still win; `--no-style` skips it).
- `notes`: your preferences in words. Agents read them before asking you anything
  and only ask what they don't answer.

```powershell
clauditor style           # show it
clauditor style --init    # start one from templates/style.json
```

Tell your agent "from now on ..." and it adds the preference to the profile (MCP
`set_style`, or by editing the file), so the next edit starts from it. Per-recording
keys (source, trim, crop, output, ...) are refused. Example: [`templates/style.json`](templates/style.json).

## Commands

| Command | What it does | Writes |
|---|---|---|
| `clauditor init VIDEO [--outro F] [--lang hi] [--out NAME] [--no-style]` | probe the recording: taskbar crop, speech span, pauses, separate voice track; applies your style profile | `project.json`, empty `plan.json`, `captions.json` |
| `clauditor sheets project.json [--every 2] [--at t1,t2 --grid]` | timestamped contact sheets, scene changes, gridded full frames | `work/sheets/*.jpg`, `work/scenes.txt` |
| `clauditor transcribe project.json` | Whisper large-v3 chunked at pauses: native, English, romanised | `work/transcript.txt/.json`, draft `captions.json` |
| `clauditor captions project.json` | captions -> styled `.ass` (burned in) and `.srt` | `work/captions.ass`, `<output>.en.srt` |
| `clauditor anchor project.json` | OCR + template tracking: snap highlights and zoom shots to on-screen text | `plan.resolved.json` |
| `clauditor render project.json [--start S --end E]` | camera moves, motion blur, highlights, lower third, captions | `work/main.mp4` or `work/patch_S_E.mp4` |
| `clauditor audio project.json` | voice kept as recorded (clean gain only), music bed ducked under the voice, outro lift and fade | `work/final_audio.wav` |
| `clauditor assemble project.json` | main + patches + outro crossfade + fade to black + audio, H.264 + lossless FLAC (or AAC) | the output file |
| `clauditor audit project.json` | labelled frames of every highlight and zoom in the output | `work/audit/*.jpg` |
| `clauditor run project.json [--from STEP] [--to STEP]` | captions -> anchor -> render -> audio -> assemble -> audit | |
| `clauditor ui [--port 3210]` | clauditor studio (web UI) + MCP server for agents | `~/.clauditor/projects.json`, `work/logs/`, `work/preview.mp4` |
| `clauditor mcp [--port 3210]` | stdio MCP server for agents; starts the studio when needed | |
| `clauditor style [--init] [--json]` | show your style profile, or start one from the template | `~/.clauditor/style.json` |
| `clauditor agents [--yes] [--only ...]` | connect your agents (shows the changes, asks first) | the agents' MCP configs, skill copies |

Times are on the trimmed timeline; coordinates are pixels of the cropped source.

## Files

- `project.json` - inputs, trim, crop, output size, music, levels, style
  ([template](templates/project.json))
- `plan.json` - camera states, shots and highlights, with optional text anchors
  ([template](templates/plan.json))
- `captions.json` - `[[start, end, "text"], ...]` ([template](templates/captions.json))
- `~/.clauditor/style.json` - your style profile ([template](templates/style.json))

## How the highlights stay in place

Fixed boxes drift when the page scrolls or a popup opens a little late. An anchored
highlight names the text it belongs to; `clauditor anchor` OCRs a few frames until it finds
that text (RapidOCR), then follows it frame by frame with template matching, so the
box moves with the content and only shows while the text is on screen. Zoom shots
can anchor too: a popup zoom starts when the popup's title appears and returns to
the full view when it closes. OCR results are cached, so reruns only scan what changed.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Ideas and bug reports are welcome as issues.

## Licence

MIT, see [`LICENSE`](LICENSE). The bundled Inter font is under the SIL Open Font
Licence (`src/clauditor/fonts/OFL.txt`); dependencies keep their own licences,
listed in [`THIRD_PARTY.md`](THIRD_PARTY.md). Music, recordings and outros are never
part of this repo.
