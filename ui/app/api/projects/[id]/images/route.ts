import { handle, json } from "@/lib/http";
import { listImages } from "@/lib/clauditor/files";
import { requireProject } from "@/lib/clauditor/service";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** ?kind=audit|sheets|frames */
export const GET = (req: Request, { params }: Ctx) =>
  handle(async () => {
    const kind = (new URL(req.url).searchParams.get("kind") ?? "audit") as "audit" | "sheets" | "frames";
    if (!["audit", "sheets", "frames"].includes(kind)) throw new Error("kind is audit, sheets or frames");
    return json({ images: listImages(requireProject((await params).id), kind) });
  });
