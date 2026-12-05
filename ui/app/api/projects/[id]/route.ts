import { body, handle, json } from "@/lib/http";
import { updateProject } from "@/lib/clauditor/project";
import { removeProject } from "@/lib/clauditor/registry";
import { ensurePreview } from "@/lib/clauditor/preview";
import { jobs, requireProject } from "@/lib/clauditor/service";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = (_: Request, { params }: Ctx) =>
  handle(async () => {
    const { id } = await params;
    const l = requireProject(id);
    // the preview copy is started on first open; its state rides along
    return json({ ...l, jobs: jobs(id), preview: l.project ? ensurePreview(l) : { status: "failed", error: "no project.json" } });
  });

/** Shallow-merge into project.json (null removes a key). */
export const PATCH = (req: Request, { params }: Ctx) =>
  handle(async () => {
    const { id } = await params;
    const r = updateProject(requireProject(id), await body(req));
    return json(r, r.ok ? 200 : 422);
  });

/** Forget the project in the studio list. Its files stay where they are. */
export const DELETE = (_: Request, { params }: Ctx) =>
  handle(async () => json({ removed: removeProject((await params).id) }));
