# sde studio + MCP server (design, 2026-12-05)

## Why

The `sde` CLI already does the whole edit, but an agent drives it through a shell
and a person only sees results as files. The goal is one local app that:

- lets an agent (Claude Code, Codex, Cursor, any MCP client) run every step
  through MCP tools instead of shell commands and file edits, and
- lets the person watch those edits live and review or tweak them in a browser.

The repo also goes open source (MIT), so it has to be easy to install and safe to
run on someone's own machine.

## Goals

- `sde ui` starts a local Next.js app on `127.0.0.1:3210` (port configurable).
- The same app serves MCP (Streamable HTTP) at `/mcp`. Both the UI and MCP go
  through one server-side library that reads and writes project files and spawns
  `sde <step>` jobs. Nothing is duplicated.
- UI v1, "review + control":
  - project list and "open project.json";
  - preview of the trimmed source with the plan's zoom frames and highlight
    boxes drawn over it, plus a timeline (shots, highlights, captions) with a playhead;
  - an inspector to edit a selected shot, highlight or state as numbers;
  - a captions table you can edit, which warns about overlaps and fast lines;
  - run buttons for each step and "run all", with live logs;
  - audit and contact sheet gallery;
  - output player.
- Live: when an agent changes a file through MCP (or by hand), the open UI
  refreshes within about a second.

## Non-goals (v1)

- No drag-to-draw boxes or dragging shots on the timeline (later).
- No hosting or cloud. It is localhost only, single user, no accounts.
- No rewrite of the Python pipeline. The UI never renders video itself.

## Anti-goals

- Exposing files outside a project over HTTP, or reachable from other machines.
- A UI that shows stale data after an agent edit, or a spinner that never ends
  when a job dies.

## Approach (picked)

**MCP inside the Next.js app.**

Rejected alternatives:

- A Python stdio MCP server plus a separate UI. Two servers, and the UI would not
  see agent edits live.
- Both. Two code paths for the same tools.

Stdio-only clients can still connect through `mcp-remote`.

## Architecture

- `ui/`: a Next.js 16 app (App Router, TypeScript, Tailwind 4, lucide icons),
  living in the same repo. MCP is served with `mcp-handler` 2.x and
  `@modelcontextprotocol/server` 2.x, with zod 4 for input schemas.
- `ui/lib/sde/` is the one server-side library:
  - **Registry**: `~/.sde/projects.json` holds a list of project.json paths. `sde init`
    and "open project" add to it; "remove" only removes the entry and never deletes files.
  - **Project files**: read and write project.json, plan.json and captions.json, with
    zod validation. Writes are atomic (temp file, then rename).
  - **Jobs**: spawn the `sde` CLI (found the same way the skill finds it). Each job is
    an explicit state machine, `queued -> running -> succeeded | failed | cancelled`.
    Only one job runs per project at a time; a second request is refused with the
    running job's id. Logs go to `work/logs/<job>.log`, so they outlive the server.
    The job list is kept in memory and rebuilt from the log files after a restart.
  - **Events**: `fs.watch` on each open project, plus job state changes, are sent as
    server-sent events to the UI (`/api/events`).
  - **Files**: one route serves media with Range support. It only serves files inside
    the project folder, or the project's own source, voice, outro and output paths.
- `sde ui [--port N] [--dev]` (Python). It checks Node 20+, runs `npm ci` and
  `next build` the first time (or when `ui/` changed), then `next start -H 127.0.0.1`.

## MCP tools (v1)

| Tool | What it does |
|---|---|
| `list_projects` | registry entries, with status (ok, missing) |
| `open_project(path)` | add a project.json to the registry |
| `init_project(video, outro?, lang?, out?)` | run `sde init` |
| `get_project(id)` | project.json, file status, last job, short summary |
| `update_project(id, patch)` | merge a JSON patch into project.json, validated |
| `get_plan` / `set_plan` | plan.json, validated, with readable errors |
| `get_captions` / `set_captions` | captions.json plus warnings (overlaps, chars/s) |
| `get_transcript(id)` | work/transcript.txt |
| `run(id, step | from/to)` | start a job, return its id at once |
| `get_job(job, wait_s?)` | state and log tail; waits up to `wait_s` (max 50 s) for it to end |
| `cancel_job(job)` | stop a running job |
| `get_frame(id, t, grid?)` | a frame of the cropped source as an image (via `sde sheets --at`) |
| `list_images(id, kind)` / `get_image(id, path)` | contact sheets, audit sheets as images |
| `get_anchor_report(id)` | the last `sde anchor` report |

Images are returned as MCP image content: JPEG, at most 1600 px wide.

## Security (it runs on people's machines)

- Bind to 127.0.0.1 only.
- Reject a request whose `Origin` or `Host` is not localhost, to stop DNS rebinding.
- The file route resolves real paths and refuses anything outside the allowed set.
- Jobs only run the `sde` executable with fixed arguments, never a shell string.

## Open source

- `LICENSE` is MIT, "Copyright (c) 2026 Tushar Verma".
- pyproject and `ui/package.json` declare `MIT`.
- Inter stays under OFL (`OFL.txt`).
- `THIRD_PARTY.md` lists the main dependencies and their licences: faster-whisper
  MIT, RapidOCR Apache-2.0, OpenCV Apache-2.0, Next MIT, mcp-handler Apache-2.0.
  ffmpeg is used as an external program and is not bundled.
- Add `CONTRIBUTING.md`, and a README section on the UI and connecting agents
  (`claude mcp add --transport http sde http://127.0.0.1:3210/mcp`).
- Rewrite the existing commits' author email to the GitHub noreply address, set
  that as the repo's commit email, force-push once, then make the repo public
  after everything is checked.

## Left to the builder

The visual style (dark, compact, video-tool feel; accent #FF6A28), component
structure, and exact timeline rendering.

## Done means

- `sde ui` starts on a clean checkout.
- The test project from 2026-12-05 opens, previews, and its overlay matches the
  audit frames.
- A captions edit saves.
- `run --from audio` runs from both the UI and MCP, with live logs.
- An MCP client (Claude Code) lists the tools, reads a frame image and sees changes.
- Typecheck, lint and unit tests for `lib/sde` pass.
