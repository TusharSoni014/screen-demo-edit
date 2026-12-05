# Agent instructions

## Editing a video with this toolkit

Follow [`skill/SKILL.md`](skill/SKILL.md): it is the full workflow (questions to ask,
commands in order, how to plan zooms and highlights, how to check the result). It is
written for any agent with a shell, not only Claude.

Ground rules:
- Let the CLI do the work. Read its small outputs (`work/transcript.txt`, contact
  sheets, `sde anchor` report, audit sheets) instead of extracting frames by hand.
- Never cut speech: compare trims with the first/last speech `sde init` prints.
- Never overwrite the user's source files; ask before deleting anything
  (patches, outputs, music).
- Look at every audit sheet before calling an edit done.
- Never commit media (recordings, music, outros, rendered output) to this repo.

## Working on the toolkit itself

- Package: `src/screen_demo_edit/`, one module per command, each a script run by
  `cli.py` through `runpy` (`sde <cmd>` = `python -m screen_demo_edit.cli <cmd>`).
  Shared helpers are in `common.py`.
- Install for development: `scripts/setup.ps1` / `scripts/setup.sh` (editable install).
- Keep each command's docstring accurate: it is the `-h`/usage text agents read.
- Keep `skill/SKILL.md`, `README.md` and `templates/` in step with any change to a
  command, option or file format.
- Test a change on a real recording: `sde run project.json`, then read the audit sheets.
