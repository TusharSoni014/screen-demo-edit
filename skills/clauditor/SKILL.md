---
name: clauditor
description: Edit a narrated screen recording (product demo, tutorial, walkthrough) into a finished video with the `clauditor` CLI - trim, crop the taskbar, fit to 1080p, quick zooms with motion blur, OCR-anchored highlight boxes, a lower third, translated burned-in captions plus .srt, a ducked music bed, an outro with crossfade and fade to black. Use when someone asks to edit, polish, caption, translate, add music or an outro to a screen recording (Bandicam, OBS, Loom, QuickTime), or to fix zooms or highlights that land in the wrong place.
---

# clauditor

All heavy work is done by the `clauditor` CLI (repo `clauditor`). Your job is the
judgment: what to cut, where to zoom, what to highlight, how the captions read.
Every step writes small files you can read cheaply instead of watching video.

**Two ways to drive it.** If the `clauditor` MCP server is connected (`clauditor mcp` over
stdio, set up by `clauditor agents` or the Claude Code plugin; or the studio's
`http://127.0.0.1:3210/mcp`), use its tools: they do
the same steps, validate what you write, return images directly, and the person
watches your changes live in the studio. Mapping: `clauditor init` = `init_project`,
`clauditor sheets --at` = `get_frame`, sheets and audit images = `list_images` + `get_image`,
editing captions.json and plan.json = `set_captions` / `set_plan`, `clauditor <step>` and
`clauditor run` = `run` then `get_job` with `wait_s`, the anchor report = `get_anchor_report`,
`clauditor style` = `get_style` (and `set_style` to save a preference).
Otherwise use the CLI as below. Either way the method in this file is the same.

Find the CLI: `clauditor` on PATH, else `<repo>/.venv/Scripts/clauditor.exe` (Windows) or
`<repo>/.venv/bin/clauditor`. If neither exists, run `scripts/setup.ps1` (or `setup.sh`)
from the repo. Needs ffmpeg/ffprobe on PATH; an NVIDIA GPU makes transcription fast.
On Windows set `PYTHONIOENCODING=utf-8` before commands that print OCR or
transcript text.

## 1. Read the person's style, then ask (one round) only what it doesn't answer

Start with their style profile: `clauditor style` (MCP: `get_style`). It holds their
defaults (`clauditor init` already applies its `project` part to new projects) and
their preferences in words (`notes`). Treat it as their answers to the questions
below and follow it; ask only what it leaves open or what this request changes.
When the person states a lasting preference ("always ...", "from now on ..."),
offer to save it: edit `~/.clauditor/style.json` (MCP: `set_style` with the whole
profile). No profile yet? Ask the questions below, then offer to save the answers
as one (`clauditor style --init` writes a template to start from).

- **Frame**: fit the whole recording into 1920x1080 with black bars (default), or
  fill and crop? Crop the OS taskbar/dock (default yes, `clauditor init` detects it)?
- **Trim**: where does the real content start and end? `clauditor init` prints
  first/last speech; never cut inside a sentence. If the user says "cut the last 5 s"
  but speech runs into them, say so and propose the speech end + 0.4 s.
- **Motion**: zooms, highlights, motion blur - "quick, not too much" is the default
  (0.55 s moves, zoom 1.3-2.0, highlight only what the voice is talking about).
- **Music**: source (Epidemic Sound MCP if connected), genre/mood, keep it low under
  the voice (default bed 10 dB under the voice, ducked), continue under the outro and fade out?
- **Voice quality**: the voice is never processed by default - no denoise, EQ,
  compressor or limiter, original sample rate, lossless FLAC audio in the output. It
  only gets as much clean gain as its peaks allow. Only add `voice_fx` (e.g. denoise
  for a noisy room) or pick AAC (`audio_codec`) if the user asks; say what it changes.
- **Captions**: language to translate into, burned in + .srt (default), or .srt only.
- **Outro / intro**: file paths; crossfade 0.5 s and fade to black 1.6 s by default.
- **Platform**: YouTube/general 16:9 (default), or vertical (then set out_size 1080x1920).
- **Lower third**: name and role for the first seconds? (optional)
- Edge cases to raise if they apply: the output file already exists (overwrite?),
  speech in the part the user asked to cut, no separate voice track, mixed
  languages, a secret/API key/email visible on screen (blur? - not supported by
  clauditor yet, flag it), music shorter than the video (clauditor crossfades several tracks).

## 2. Create the project

```
clauditor init "C:/path/recording.mp4" --outro "C:/path/outro.mp4" --lang hi --out "name - edited.mp4"
```
Writes `edit-<name>/project.json`, `plan.json`, `captions.json` and prints the
detected crop, suggested trim, speech span, long pauses and voice loudness. Bandicam's
separate `VIDEO.mp4.wav` voice track is picked up automatically (it is cleaner).
The style profile fills in outro, language, lower third, audio and look (the
output says which keys it applied, then prints the style notes); `--outro`/`--lang`
override it. Edit `project.json` (format: `templates/project.json` in the repo).

## 3. See the recording cheaply

```
clauditor sheets project.json                 # contact sheets every 2 s + work/scenes.txt
clauditor sheets project.json --at 72,78.5 --grid   # full frames with a 100 px grid
```
Read the sheets (30 tiles each) and `work/scenes.txt` (scene-change times: popups,
dialogs, page loads). Use `--grid` frames to read box coordinates. All coordinates
are in pixels of the **cropped source**; all times are on the **trimmed timeline**.

## 4. Transcript and captions

```
clauditor transcribe project.json             # Whisper large-v3, chunked at pauses
```
Read `work/transcript.txt` (compact: N native, E Whisper English, R romanised per
chunk). For code-mixed speech (Hinglish etc.) the E line is often wrong: translate
from N and R yourself. It drafts `captions.json` (`[[start, end, "text"], ...]`)
when that file is empty; rewrite each line as natural English, max ~80 chars and
~2 lines, at most ~22 chars/s, no overlaps, brand names spelled the way the brand
writes them. Then `clauditor captions project.json` (also run by `clauditor run`), which
warns about overlaps and fast lines.

## 5. Music (Epidemic Sound MCP)

SearchRecordings with mood/genre words (e.g. "lofi hip hop chill beats", "subtle
hip hop instrumental"), prefer instrumental tracks with no vocals, and enough
total length for main + outro (two tracks are crossfaded). DownloadRecording into
`<project>/music/`, list them in `project.json` "music". Never commit music to a repo.

## 6. Plan the camera and highlights (`plan.json`)

Format: `templates/plan.json` in the repo.
- `states`: named camera positions `[center_x, center_y, zoom]`; `F` = full frame.
- `shots`: `[t, "STATE"]`, sorted; the camera eases to each state over `move_s`
  with motion blur. Return to `F` between topics. Hold a zoom ≥ 2 s.
- `highlights`: spotlight boxes (dims the rest, accent ring). Static form
  `[t0, t1, [x0,y0,x1,y1]]` only for things that never move.
- **Prefer text anchors** for anything that appears, scrolls or moves: a highlight
  `{"t0","t1","text": "Deep search", "expand": [l,t,r,b]}` follows that text and is
  shown only while it is visible; a shot `{"t","state","anchor": {"text" | "any",
  "region", "until_gone", "search": [before, after]}}` starts when the text appears
  (popups, dialogs) and returns to F when it is gone. Options: `match`
  (contains/exact/regex), `x_span` / `region` to pick the right occurrence, `box`
  position hint, `thresh` (tracking looseness, default 0.72, try 0.55 for small
  buttons that change state).
- Then `clauditor anchor project.json` writes `plan.resolved.json` and prints every
  change (`H3 'Deep search' 77.6-79.7 -> 77.9-79.7 (follows, moved 11px)`,
  `S44 POP 273.3 -> 272.05, back to F at 273.20`). Read the report: a shot that
  moved by seconds, or "not found", means the text or timing is wrong - check
  with `clauditor sheets --at`.
- Don't zoom into something that is on screen for less than ~1.5 s (a popup that is
  clicked straight away): the camera would zoom in and straight back out. Keep the
  wide shot and use a highlight instead.

## 7. Render, assemble, check

```
clauditor run project.json                    # captions, anchor, render, audio, assemble, audit
clauditor run project.json --from render      # skip steps that are already done
```
Render is ~2x realtime at 1440p source. Then **look at every** `work/audit/audit_XX.jpg`:
each highlight at start/middle/end and each zoom shot's middle, labelled. A box on
empty space, the wrong row, or a zoom on a blank area is a bug: fix `plan.json`,
`clauditor anchor`, then re-render only that span:
```
clauditor render project.json --start 270 --end 285    # writes work/patch_270_285.mp4
clauditor assemble project.json && clauditor audit project.json
```
`assemble` splices patches over `work/main.mp4` (they must not overlap; delete a
stale patch after asking). A full `clauditor render` makes patches unnecessary.

Suggest `clauditor ui` to the person when they want to review or tweak the edit
themselves: its camera view shows zooms, highlights and captions on the source
without rendering, and edits saved there land in the same files.

## 8. Report

Tell the user: output path and length, the .srt path, trims applied (and any
deviation from what they asked, with why), voice/music loudness (`clauditor audio`
prints them: voice gain, whether the -16 LUFS target was capped to keep the voice
clean, music bed gap), music track names
for attribution/licensing, and anything you could not do.

## Defaults this toolkit was tuned on

1920x1080 60 fps, fit with bars, taskbar cropped, moves 0.55 s with 6-sample motion
blur, accent `#FF6A28`, spotlight dim 0.42, Inter SemiBold captions in a dark box,
voice kept as recorded (gain only, true peak <= -3 dBTP, aiming for -16 LUFS when the
peaks allow), music 10 dB under the voice and ducked by it, lifted 7 dB under the
outro, 3 s music fade, x264 crf 18, lossless FLAC audio at the voice's sample rate.
