import { body, handle, json } from "@/lib/http";
import { saveCaptions } from "@/lib/sde/project";
import { requireProject } from "@/lib/sde/service";

type Ctx = { params: Promise<{ id: string }> };
export const PUT = (req: Request, { params }: Ctx) =>
  handle(async () => {
    const r = saveCaptions(requireProject((await params).id), await body(req));
    return json(r, r.ok ? 200 : 422);
  });
