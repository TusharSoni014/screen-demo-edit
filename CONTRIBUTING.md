# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Set up

```powershell
./scripts/setup.ps1          # Windows: Python venv + editable install (+ CUDA wheels)
```
```bash
./scripts/setup.sh           # macOS / Linux
cd ui && npm ci              # the studio (Next.js)
```

## Where things live

- `src/screen_demo_edit/`: the `sde` CLI. There is one module per command, run by
  `cli.py`, with shared helpers in `common.py`. A command's docstring is its
  `-h` text, so keep it accurate.
- `ui/`: sde studio (Next.js) and the MCP server.
  - `ui/lib/sde/` is the server code that the pages, the API routes and `app/mcp/route.ts` all share.
  - `ui/lib/sde/camera.ts` is a port of the camera in `render.py`. Change both together.
- `skill/SKILL.md`: the agent workflow. `templates/`: example project files.

## Before you open a pull request

- `cd ui && npm run typecheck && npm test`
- Test a pipeline change on a real recording: run `sde run project.json`, then look at
  every `work/audit/*.jpg`.
- Keep `README.md`, `skill/SKILL.md`, `templates/` and the MCP tool descriptions in step
  with any change to a command, an option or a file format.
- Never commit media (recordings, music, outros, renders) or anything from a project's
  `work/` folder.

By contributing you agree that your contributions are licensed under the MIT licence.
