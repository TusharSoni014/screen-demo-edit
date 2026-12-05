/**
 * MCP server (Streamable HTTP) at http://127.0.0.1:3210/mcp.
 * Every tool goes through lib/clauditor, the same code the UI uses, so whatever an agent
 * changes shows up live in the open studio.
 */
import fs from "node:fs";
import path from "node:path";
import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { listImages, resolveServable } from "@/lib/clauditor/files";
import { cancelJob, getJob, jobLog, waitJob } from "@/lib/clauditor/jobs";
import { saveCaptions, savePlan, updateProject } from "@/lib/clauditor/project";
import { addProject } from "@/lib/clauditor/registry";
import { RunRequestSchema } from "@/lib/clauditor/requests";
import { formatZodError } from "@/lib/clauditor/schema";
import { readStyle, StyleSchema, stylePath, writeStyle } from "@/lib/clauditor/style";
import { frame, initProject, jobs, requireProject, run, summaries, workDir } from "@/lib/clauditor/service";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const INSTRUCTIONS = `clauditor studio edits narrated screen recordings (zooms, OCR-anchored highlights,
captions, music, outro). Start with get_style: the person's own edit style (defaults that init_project
applies, plus preferences in words); follow it and only ask what it doesn't answer. Workflow: list_projects or init_project -> get_project -> get_frame / list_images
to look -> get_transcript, set_captions -> set_plan -> run {step:"run"} -> get_job (wait_s) -> list_images
kind=audit and get_image to check every audit sheet. Times are seconds on the trimmed timeline; boxes and
camera states are pixels of the cropped source. Never delete user files; ask before overwriting an output.
The full method (how to plan zooms, caption rules, audio rules) is skills/clauditor/SKILL.md in the clauditor repo.`;

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
const text = (v: unknown): { content: Content[] } => ({
  content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v, null, 1) }],
});
const fail = (msg: string) => ({ content: [{ type: "text" as const, text: msg }], isError: true });
async function safe(fn: () => Promise<{ content: Content[]; isError?: boolean }> | { content: Content[]; isError?: boolean }) {
  try {
    return await fn();
  } catch (e: any) {
    return fail(e?.message ?? String(e));
  }
}
const Id = z.string().describe("project id from list_projects");
const RO = { readOnlyHint: true, destructiveHint: false } as const;

const handler = createMcpHandler(
  (server) => {
    server.registerTool(
      "list_projects",
      { title: "List projects", description: "Projects the studio knows, with id, output path and any running job.", inputSchema: z.object({}), annotations: RO },
      () => safe(() => text(summaries())),
    );

    server.registerTool(
      "open_project",
      {
        title: "Open project",
        description: "Add an existing project.json (or the folder holding it) to the studio. Returns its id.",
        inputSchema: z.object({ path: z.string() }),
      },
      ({ path: p }) => safe(() => text(addProject(p))),
    );

    server.registerTool(
      "init_project",
      {
        title: "Create project",
        description:
          "Run `clauditor init` on a recording: creates edit-<name>/project.json, plan.json, captions.json and reports the detected taskbar crop, speech span, pauses and voice loudness. Does not overwrite an existing project.json.",
        inputSchema: z.object({
          video: z.string().describe("absolute path of the screen recording"),
          outro: z.string().optional(),
          lang: z.string().optional().describe("spoken language code, e.g. hi, en"),
          out: z.string().optional().describe("output file name, e.g. 'demo - edited.mp4'"),
          dir: z.string().optional().describe("project folder (default edit-<name> next to the video)"),
        }),
      },
      (a) => safe(async () => {
        const r = await initProject(a);
        return text({ id: r.entry.id, project: r.entry.path, report: r.report.trim() });
      }),
    );

    server.registerTool(
      "get_project",
      {
        title: "Get project",
        description: "project.json, problems found, which files exist, plan/caption counts and recent jobs.",
        inputSchema: z.object({ id: Id }),
        annotations: RO,
      },
      ({ id }) => safe(() => {
        const l = requireProject(id);
        return text({
          id, path: l.path, project: l.project, issues: l.issues, files: l.files,
          plan: l.plan && { states: Object.keys(l.plan.states), shots: l.plan.shots.length, highlights: l.plan.highlights.length },
          resolvedFresh: l.resolvedFresh,
          captions: l.captions?.length ?? 0, captionIssues: l.captionIssues.length,
          jobs: jobs(id).slice(0, 5).map((j) => ({ id: j.id, label: j.label, state: j.state, error: j.error })),
        });
      }),
    );

    server.registerTool(
      "update_project",
      {
        title: "Update project.json",
        description: "Shallow-merge keys into project.json (a key set to null is removed). Validated; nothing is written on error.",
        inputSchema: z.object({ id: Id, patch: z.record(z.string(), z.any()) }),
      },
      ({ id, patch }) => safe(() => {
        const r = updateProject(requireProject(id), patch);
        return r.ok ? text("saved") : fail(r.errors.join("\n"));
      }),
    );

    server.registerTool(
      "get_plan",
      {
        title: "Get plan",
        description: "plan.json (what you edit) and, if present, plan.resolved.json (anchors resolved by OCR, what render uses).",
        inputSchema: z.object({ id: Id, resolved: z.boolean().optional().describe("return plan.resolved.json instead") }),
        annotations: RO,
      },
      ({ id, resolved }) => safe(() => {
        const l = requireProject(id);
        return text(resolved ? { resolved: l.resolved, fresh: l.resolvedFresh } : l.plan);
      }),
    );

    server.registerTool(
      "set_plan",
      {
        title: "Save plan",
        description:
          "Replace plan.json: {states:{NAME:[cx,cy,zoom]}, shots:[[t,'STATE'] | {t,state,anchor}], highlights:[[t0,t1,[x0,y0,x1,y1]] | {t0,t1,text,expand,...}]}. Validated; then run step 'anchor' (or 'run') to apply.",
        inputSchema: z.object({ id: Id, plan: z.record(z.string(), z.any()) }),
      },
      ({ id, plan }) => safe(() => {
        const r = savePlan(requireProject(id), plan);
        return r.ok ? text("saved; run anchor next") : fail(r.errors.join("\n"));
      }),
    );

    server.registerTool(
      "get_captions",
      {
        title: "Get captions",
        description: "captions.json as [[start,end,text],...] plus problems (overlap, >22 chars/s, >84 chars).",
        inputSchema: z.object({ id: Id }),
        annotations: RO,
      },
      ({ id }) => safe(() => {
        const l = requireProject(id);
        return text({ captions: l.captions, issues: l.captionIssues });
      }),
    );

    server.registerTool(
      "set_captions",
      {
        title: "Save captions",
        description: "Replace captions.json with [[start,end,text],...] on the trimmed timeline. Returns remaining problems.",
        inputSchema: z.object({ id: Id, captions: z.array(z.tuple([z.number(), z.number(), z.string()])) }),
      },
      ({ id, captions }) => safe(() => {
        const r = saveCaptions(requireProject(id), captions);
        if (!r.ok) return fail(r.errors.join("\n"));
        return text({ saved: captions.length, issues: requireProject(id).captionIssues });
      }),
    );

    server.registerTool(
      "get_transcript",
      {
        title: "Get transcript",
        description: "work/transcript.txt from `clauditor transcribe` (N native, E Whisper English, R romanised per chunk).",
        inputSchema: z.object({ id: Id }),
        annotations: RO,
      },
      ({ id }) => safe(() => {
        const p = path.join(workDir(requireProject(id)), "transcript.txt");
        if (!fs.existsSync(p)) return fail("no transcript yet: run {step:'transcribe'}");
        return text(fs.readFileSync(p, "utf8"));
      }),
    );

    server.registerTool(
      "run",
      {
        title: "Run a step",
        description:
          "Start a pipeline job and return its id at once. step: 'run' (captions->anchor->render->audio->assemble->audit, optional from/to), 'render' (optional start/end seconds renders a patch), or one of transcribe, captions, anchor, audio, assemble, audit, sheets. One job per project at a time. Follow with get_job.",
        inputSchema: z.object({
          id: Id,
          step: z.enum(["run", "transcribe", "captions", "anchor", "render", "audio", "assemble", "audit", "sheets"]),
          from: z.enum(["captions", "anchor", "render", "audio", "assemble", "audit"]).optional(),
          to: z.enum(["captions", "anchor", "render", "audio", "assemble", "audit"]).optional(),
          start: z.number().optional(),
          end: z.number().optional(),
        }),
      },
      ({ id, ...req }) => safe(() => {
        const parsed = RunRequestSchema.safeParse(req);
        if (!parsed.success) return fail(formatZodError(parsed.error).join("\n"));
        const r = run(id, parsed.data);
        if (!r.ok) return fail(r.error ?? "could not start");
        return text({ job: r.job.id, label: r.job.label, state: r.job.state });
      }),
    );

    server.registerTool(
      "get_job",
      {
        title: "Get job",
        description: "Job state (queued, running, succeeded, failed, cancelled), error and the last log lines. wait_s (max 50) waits for it to end.",
        inputSchema: z.object({ job: z.string(), wait_s: z.number().min(0).max(50).optional(), lines: z.number().min(1).max(400).optional() }),
        annotations: RO,
      },
      ({ job, wait_s, lines }) => safe(async () => {
        const j = wait_s ? await waitJob(job, wait_s) : getJob(job);
        if (!j) return fail("job not found (only jobs started since the studio started)");
        const { tail, ...rest } = j;
        return text({ ...rest, log: jobLog(j, lines ?? 40) });
      }),
    );

    server.registerTool(
      "cancel_job",
      { title: "Cancel job", description: "Stop a running job (and its ffmpeg children).", inputSchema: z.object({ job: z.string() }) },
      ({ job }) => safe(() => text({ cancelled: cancelJob(job) })),
    );

    server.registerTool(
      "get_frame",
      {
        title: "Get frame",
        description:
          "A frame of the cropped source at trimmed time t, as an image (1280 px wide). grid=true draws a 100 px grid labelled in cropped-source pixels, to read box and state coordinates.",
        inputSchema: z.object({ id: Id, t: z.number().min(0), grid: z.boolean().optional() }),
        annotations: RO,
      },
      ({ id, t, grid }) => safe(async () => {
        const f = await frame(id, t, !!grid);
        return { content: [{ type: "image" as const, data: f.data.toString("base64"), mimeType: "image/jpeg" }, { type: "text" as const, text: `t=${t}${grid ? " (grid, cropped-source px)" : ""}` }] };
      }),
    );

    server.registerTool(
      "list_images",
      {
        title: "List images",
        description: "Image files: kind 'audit' (clauditor audit sheets: every highlight and zoom in the output, labelled), 'sheets' (contact sheets every 2 s), 'frames' (single frames).",
        inputSchema: z.object({ id: Id, kind: z.enum(["audit", "sheets", "frames"]) }),
        annotations: RO,
      },
      ({ id, kind }) => safe(() => text(listImages(requireProject(id), kind))),
    );

    server.registerTool(
      "get_image",
      {
        title: "Get image",
        description: "Return an image from list_images (project-relative path) so you can look at it.",
        inputSchema: z.object({ id: Id, path: z.string() }),
        annotations: RO,
      },
      ({ id, path: rel }) => safe(() => {
        const p = resolveServable(requireProject(id), rel);
        if (!p || !/\.(jpe?g|png)$/i.test(p)) return fail("not an image of this project");
        const mime = /\.png$/i.test(p) ? "image/png" : "image/jpeg";
        return { content: [{ type: "image" as const, data: fs.readFileSync(p).toString("base64"), mimeType: mime }] };
      }),
    );

    server.registerTool(
      "get_anchor_report",
      {
        title: "Get anchor report",
        description: "What the last `clauditor anchor` changed: each highlight/shot moved, followed or not found. Read it after every anchor run.",
        inputSchema: z.object({ id: Id }),
        annotations: RO,
      },
      ({ id }) => safe(() => {
        const l = requireProject(id);
        const j = jobs(id).find((x) => x.label === "anchor" || /^run (captions|anchor) /.test(x.label));
        if (!j) return fail("no anchor run yet: run {step:'anchor'}");
        const log = jobLog(j, 400);
        const start = log.findIndex((s) => s.includes("== clauditor anchor"));
        const end = log.findIndex((s, i) => i > start && s.startsWith("== clauditor "));
        const part = start >= 0 ? log.slice(start + 1, end > 0 ? end : undefined) : log;
        return text({ job: j.id, state: j.state, fresh: l.resolvedFresh, report: part.join("\n") });
      }),
    );
    server.registerTool(
      "get_style",
      {
        title: "Get style profile",
        description: "The person's edit style profile (~/.clauditor/style.json): `project` = defaults init_project merges into every new project.json, `notes` = preferences in words (framing, motion, music, voice, captions, outro, trims). Read it before asking the person anything and follow it; ask only what it doesn't answer.",
        inputSchema: z.object({}),
        annotations: RO,
      },
      () => safe(() => {
        const s = readStyle();
        return text(s ? { file: stylePath(), ...s } : { file: stylePath(), missing: true, hint: "no profile yet: ask the person, then save their answers with set_style" });
      }),
    );

    server.registerTool(
      "set_style",
      {
        title: "Set style profile",
        description: "Replace the style profile. Send the whole profile (read it with get_style first and keep what's there). Use it when the person states a lasting preference, with their OK. Per-recording keys (source, voice, trim, crop, output, plan, captions, work) are refused. The previous file is kept as style.json.bak.",
        inputSchema: StyleSchema,
      },
      (style) => safe(() => text({ saved: stylePath(), ...writeStyle(style) })),
    );
  },
  { serverInfo: { name: "clauditor", version: "0.1.0" }, instructions: INSTRUCTIONS },
);

export { handler as GET, handler as POST, handler as DELETE };
