# sde studio + MCP: implementation plan

> For agentic workers: use superpowers:executing-plans. Steps are checkboxes.

**Goal:** a local Next.js app (`sde ui`) that shows sde projects and serves an MCP
endpoint, so agents run the pipeline through tools and people watch and tweak.

**Architecture:** `ui/` is a Next.js 16 App Router app. Everything on the server side
goes through `ui/lib/sde/*`: registry, project files, jobs, events, file serving. The
React pages and the MCP route (`app/mcp/route.ts`, mcp-handler 2) both call it. Jobs
spawn the Python `sde` CLI.

**Tech stack:** Next 16, React 19, TypeScript, Tailwind 4, zod 4, mcp-handler 2 with
@modelcontextprotocol/server 2, lucide-react, vitest.

**Spec:** `docs/design/2026-12-05-studio-and-mcp.md`

## Global constraints

- Bind to 127.0.0.1. Default port 3210.
- Refuse non-localhost `Origin` or `Host` on every `/api` and `/mcp` request.
- Use no sparkle icons, and no hover effects that move things on the Y axis.
- The camera preview must use the same math as `render.py` (`rect_of`, `_rect_at`,
  log-zoom easeInOutCubic over `move_s`, `box_at` key interpolation).
- Code is MIT. Never commit media.

## Review focus

1. **A project whose source video or plan is missing.** Show a clear "missing"
   state, never a crash. Test: `loadProject` on a folder without plan.json returns
   `plan: null` with an issue.
2. **A second run while a job is running.** Refuse it and return the running job's
   id. Test: `startJob` twice gives the second call `{ok:false, running:<id>}`.
3. **Path traversal in the file route** (`../`, or another drive). Test:
   `resolveServable` returns null for both.
4. **Invalid plan or captions from an agent.** Reject with readable zod errors and
   leave the file untouched. Test: `savePlan` with a bad shot keeps the old file.
5. **A job process that dies, or the server restarting mid-job.** The job ends as
   `failed` with its exit code, so no spinner is left running. Test: a job running
   a failing command reaches `failed`.

## Tasks

### Task 1: Scaffold and core library

- Files: `ui/package.json`, `ui/tsconfig.json`, `ui/next.config.ts`,
  `ui/vitest.config.ts`, `ui/lib/sde/{schema,registry,project,files,camera}.ts`,
  and tests in `ui/lib/sde/*.test.ts`.
- `schema.ts`: zod schemas `ProjectSchema` (passthrough), `PlanSchema`
  (states, shots, highlights in either the array or the object form) and
  `CaptionsSchema` (`[start,end,text][]`, start < end).
  - Also `captionIssues(caps)`, which returns `{i, kind:'overlap'|'fast'|'long', msg}[]`
    (fast means more than 22 chars/s; long means more than 84 chars).
- `registry.ts`: `listProjects()`, `addProject(path)`, `removeProject(id)`.
  - The id is the first 10 hex characters of sha1(absolute path).
  - The file is `~/.sde/projects.json`, or `SDE_HOME` when that is set.
- `project.ts`: `loadProject(id)` returns `{id, path, dir, project, plan, resolved, captions, issues}`.
  - Also `savePlan`, `saveCaptions` and `updateProject(patch)`. These validate and
    write atomically.
  - `P(dir, rel)` resolves paths the same way as `common.py`.
- `files.ts`: `resolveServable(project, relOrAbs)` returns an absolute path or null.
  The allowed set is the project dir plus `source`, `voice`, `outro` and `output`.
- `camera.ts`: a port of the render camera (`makeCamera(plan, SW, SH, moveS)`
  returns `{cam(t), boxAt(h,t)}`).
  - Test: with a plan that has F and Z=[640,360,2] at t=0, `cam(10)` is
    `[320,180,640,360]` for SW=1280.
  - Test: while easing, `cam(t0 + move/2)` has a width between the two zoom widths.

### Task 2: Jobs and events

- Files: `ui/lib/sde/{jobs,events,cli}.ts`, plus tests.
- `cli.ts`: `findSde()` checks `SDE_BIN`, then `<repo>/.venv/Scripts/sde.exe` or
  `.venv/bin/sde`, then `sde` on PATH.
- `jobs.ts`: the job state machine `queued|running|succeeded|failed|cancelled`.
  - `startJob(projectId, args)` returns `{ok:true, job} | {ok:false, running}`.
  - Also `getJob`, `listJobs(projectId)`, `cancelJob`, and
    `waitJob(id, s)`. Logs go to `work/logs/<jobId>.log`; the tail is kept in memory.
  - Jobs spawn with an args array and never a shell.
- `events.ts`: an in-process emitter, plus `watchProject(id)` using `fs.watch` with a
  300 ms debounce. It sends `{type:'files'|'job', projectId, ...}`.
- Route `app/api/events/route.ts` streams SSE.

### Task 3: API routes and the localhost guard

- `middleware.ts` (proxy) checks the Host and Origin headers.
- Routes:
  - `api/projects` (GET list, POST open);
  - `api/projects/[id]` (GET, PATCH project);
  - `.../plan` and `.../captions` (GET, PUT);
  - `.../jobs` (GET, POST);
  - `api/jobs/[job]` (GET, DELETE);
  - `api/projects/[id]/file?path=` (Range streaming);
  - `.../frame?t=&grid=` (runs `sde sheets --at`, returns a JPEG);
  - `.../images?kind=audit|sheets`.

### Task 4: MCP route

- `app/mcp/route.ts` uses `createMcpHandler` with the tools from the spec table.
  Images come back as `{type:'image', data, mimeType:'image/jpeg'}`; they are resized
  by `sde sheets` (1280 px).
- Verify: an MCP client lists the tools and calls `get_frame`.

### Task 5: UI

- Pages: `/` (project list and open-by-path), `/p/[id]` (the studio).
- Studio parts: header with run controls; preview (video plus a canvas overlay of the
  camera frame and highlight boxes, scaled from cropped-source pixels); timeline
  tracks; inspector; tabs for Plan JSON, Captions, Runs (live logs), Audit, Output.
- Live: an EventSource on `/api/events?project=id` re-fetches on `files` and `job` events.

### Task 6: `sde ui`, docs, licence, going public

- `cli.py ui`: find `ui/` (the repo checkout), check node 20+, run `npm ci` and
  `npm run build` when `.next/BUILD_ID` is older than the sources, then
  `next start -H 127.0.0.1 -p PORT`.
- Docs: LICENSE (MIT), THIRD_PARTY.md, CONTRIBUTING.md, README (UI + MCP), SKILL.md
  (prefer MCP when `sde ui` is running), AGENTS.md, `.gitignore` (ui/node_modules,
  ui/.next).
- Rewrite the commit emails to the noreply address, force-push, set the local email,
  make the repo public, and check that it is public.
