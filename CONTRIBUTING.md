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

- `src/clauditor/`: the `clauditor` CLI. There is one module per command, run by
  `cli.py`, with shared helpers in `common.py`. A command's docstring is its
  `-h` text, so keep it accurate.
- `ui/`: clauditor studio (Next.js) and the MCP server.
  - `ui/lib/clauditor/` is the server code that the pages, the API routes and `app/mcp/route.ts` all share.
  - `ui/lib/clauditor/camera.ts` is a port of the camera in `render.py`. Change both together.
- `skills/clauditor/SKILL.md`: the agent workflow (also the plugin's skill). `templates/`: example project files.

## Before you open a pull request

- `cd ui && npm run typecheck && npm test`
- Test a pipeline change on a real recording: run `clauditor run project.json`, then look at
  every `work/audit/*.jpg`.
- Keep `README.md`, `skills/clauditor/SKILL.md`, `templates/` and the MCP tool descriptions in step
  with any change to a command, an option or a file format.
- Never commit media (recordings, music, outros, renders) or anything from a project's
  `work/` folder.

By contributing you agree that your contributions are licensed under the MIT licence.
