import { body, handle, json } from "@/lib/http";
import { savePlan } from "@/lib/clauditor/project";
import { requireProject } from "@/lib/clauditor/service";

type Ctx = { params: Promise<{ id: string }> };
export const PUT = (req: Request, { params }: Ctx) =>
  handle(async () => {
    const r = savePlan(requireProject((await params).id), await body(req));
    return json(r, r.ok ? 200 : 422);
  });
