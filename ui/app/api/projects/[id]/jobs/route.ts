import { body, handle, json } from "@/lib/http";
import { RunRequestSchema } from "@/lib/clauditor/requests";
import { formatZodError } from "@/lib/clauditor/schema";
import { jobs, run } from "@/lib/clauditor/service";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = (_: Request, { params }: Ctx) => handle(async () => json({ jobs: jobs((await params).id) }));

export const POST = (req: Request, { params }: Ctx) =>
  handle(async () => {
    const parsed = RunRequestSchema.safeParse(await body(req));
    if (!parsed.success) return json({ ok: false, error: formatZodError(parsed.error).join("; ") }, 422);
    const r = run((await params).id, parsed.data);
    return json(r, r.ok ? 202 : 409);
  });
