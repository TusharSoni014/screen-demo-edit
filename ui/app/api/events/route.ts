import { subscribe, type SdeEvent } from "@/lib/clauditor/events";
import { requireProject } from "@/lib/clauditor/service";

export const dynamic = "force-dynamic";

/** Server-sent events: ?project=<id> limits to one project (and starts watching its folder). */
export function GET(req: Request) {
  const only = new URL(req.url).searchParams.get("project");
  if (only) {
    try {
      requireProject(only);
    } catch {
      return new Response("unknown project", { status: 404 });
    }
  }
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(ctrl) {
      const send = (e: SdeEvent | { type: "hello" }) => {
        try {
          ctrl.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          cleanup();
        }
      };
      send({ type: "hello" });
      const off = subscribe((e) => {
        if (!only || e.projectId === only) send(e);
      });
      const ping = setInterval(() => {
        try {
          ctrl.enqueue(enc.encode(": ping\n\n"));
        } catch {
          cleanup();
        }
      }, 20000);
      cleanup = () => {
        off();
        clearInterval(ping);
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          ctrl.close();
        } catch {}
      });
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
