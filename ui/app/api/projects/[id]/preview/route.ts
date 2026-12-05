import { handle, json } from "@/lib/http";
import { ensurePreview, previewState } from "@/lib/clauditor/preview";
import { requireProject } from "@/lib/clauditor/service";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** State of the browser-friendly preview copy of the source. */
export const GET = (_: Request, { params }: Ctx) => handle(async () => json(previewState(requireProject((await params).id))));

/** Build it if missing or stale (?retry=1 after a failure). */
export const POST = (req: Request, { params }: Ctx) =>
  handle(async () => json(ensurePreview(requireProject((await params).id), new URL(req.url).searchParams.get("retry") === "1")));
