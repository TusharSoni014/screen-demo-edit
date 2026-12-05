import fs from "node:fs";
import { Readable } from "node:stream";
import { handle, json } from "@/lib/http";
import { mimeOf, resolveServable } from "@/lib/clauditor/files";
import { requireProject } from "@/lib/clauditor/service";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** ?path=<project-relative or the project's own source/voice/outro/output>. Supports Range (video seeking). */
export const GET = (req: Request, { params }: Ctx) =>
  handle(async () => {
    const l = requireProject((await params).id);
    const rel = new URL(req.url).searchParams.get("path") ?? "";
    const file = resolveServable(l, rel);
    if (!file) return json({ error: "not a file this project can serve" }, 404);
    const { size, mtimeMs } = fs.statSync(file);
    const headers: Record<string, string> = {
      "Content-Type": mimeOf(file),
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-cache",
      ETag: `"${size}-${Math.floor(mtimeMs)}"`,
    };
    const range = req.headers.get("range");
    const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m) {
      let start = m[1] ? Number(m[1]) : size - Number(m[2]);
      let end = m[1] && m[2] ? Number(m[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1);
      if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
      const stream = Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream;
      return new Response(stream, {
        status: 206,
        headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
      });
    }
    const stream = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
    return new Response(stream, { headers: { ...headers, "Content-Length": String(size) } });
  });
