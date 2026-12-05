import { body, handle, json } from "@/lib/http";
import { addProject } from "@/lib/sde/registry";
import { initProject, summaries } from "@/lib/sde/service";

export const dynamic = "force-dynamic";

export const GET = () => handle(() => json({ projects: summaries() }));

/** {path} opens an existing project.json; {init: {video, outro?, lang?, out?}} runs `sde init`. */
export const POST = (req: Request) =>
  handle(async () => {
    const b = await body(req);
    if (b?.init?.video) {
      const r = await initProject(b.init);
      return json({ project: r.entry, report: r.report });
    }
    if (typeof b?.path !== "string" || !b.path.trim()) throw new Error("give {path} of a project.json or its folder");
    return json({ project: addProject(b.path.trim().replace(/^"|"$/g, "")) });
  });
