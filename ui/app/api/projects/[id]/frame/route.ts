import { handle } from "@/lib/http";
import { frame } from "@/lib/clauditor/service";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** ?t=<trimmed seconds>&grid=1 -> JPEG of the cropped source (via `clauditor sheets --at`). */
export const GET = (req: Request, { params }: Ctx) =>
  handle(async () => {
    const q = new URL(req.url).searchParams;
    const f = await frame((await params).id, Number(q.get("t")), q.get("grid") === "1");
    return new Response(new Uint8Array(f.data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
  });
