# Agent instructions

## Editing a video with this toolkit

Follow [`skills/clauditor/SKILL.md`](skills/clauditor/SKILL.md): it is the full workflow (questions to ask,
commands in order, how to plan zooms and highlights, how to check the result). It is
written for any agent with a shell, not only Claude.

If the `clauditor` MCP server is connected (`clauditor mcp`, or the studio's
`http://127.0.0.1:3210/mcp`), prefer its tools; the skill maps each CLI step to its tool.
To connect agents, run `clauditor agents` (see README, "Connect your agent").

Before asking the person anything, read their style profile (`clauditor style`, MCP
`get_style`) and follow it; save lasting preferences they state to it (with their OK).

Ground rules:
- Let the CLI do the work. Read its small outputs (`work/transcript.txt`, contact
  sheets, `clauditor anchor` report, audit sheets) instead of extracting frames by hand.
- Never cut speech: compare trims with the first/last speech `clauditor init` prints.
- Never overwrite the user's source files; ask before deleting anything
  (patches, outputs, music).
- Look at every audit sheet before calling an edit done.
- Never commit media (recordings, music, outros, rendered output) to this repo.

## Working on the toolkit itself

- Package: `src/clauditor/`, one module per command, each a script run by
  `cli.py` through `runpy` (`clauditor <cmd>` = `python -m clauditor.cli <cmd>`).
  Shared helpers are in `common.py`.
- Install for development: `scripts/setup.ps1` / `scripts/setup.sh` (editable install).
- `mcp.py` is the stdio bridge to the studio's `/mcp`; `agents.py` writes agent configs
  (test it with `--home <temp dir>` so your real configs stay untouched).
- The Claude Code plugin is the repo root: `.claude-plugin/`, `.mcp.json`, `skills/`.
  Check with `claude plugin validate .`; bump `version` in `.claude-plugin/plugin.json`
  with `pyproject.toml`.
- The studio and MCP server are in `ui/` (Next.js). `ui/lib/clauditor/` is the one server-side
  library that the pages, the API routes and `app/mcp/route.ts` all use. `ui/lib/clauditor/camera.ts`
  ports the camera in `render.py`; change both together. Check with
  `cd ui && npm run typecheck && npm test`.
- Keep each command's docstring accurate: it is the `-h`/usage text agents read.
- The style profile format lives in two places: `load_style`/`apply_style` in
  `common.py` and `ui/lib/clauditor/style.ts`; change both together.
- Keep `skills/clauditor/SKILL.md`, `README.md`, `templates/` and the MCP tool descriptions in
  step with any change to a command, option or file format.
- Test a change on a real recording: `clauditor run project.json`, then read the audit sheets.
