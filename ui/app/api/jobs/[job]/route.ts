import { handle, json } from "@/lib/http";
import { cancelJob, getJob, waitJob } from "@/lib/clauditor/jobs";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ job: string }> };

/** ?wait=seconds waits (max 50) for the job to end. */
export const GET = (req: Request, { params }: Ctx) =>
  handle(async () => {
    const { job } = await params;
    const wait = Math.min(Number(new URL(req.url).searchParams.get("wait") ?? 0) || 0, 50);
    const j = wait ? await waitJob(job, wait) : getJob(job);
    return j ? json(j) : json({ error: "job not found (only jobs started since the studio started can be read live)" }, 404);
  });

export const DELETE = (_: Request, { params }: Ctx) => handle(async () => json({ cancelled: cancelJob((await params).job) }));
