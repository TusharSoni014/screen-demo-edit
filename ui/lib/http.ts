import { NextResponse } from "next/server";
import { NotFound } from "./clauditor/service";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });

/** Run a route body; turn thrown errors into JSON errors (404 for unknown ids). */
export async function handle(fn: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await fn();
  } catch (e: any) {
    if (e instanceof NotFound) return json({ error: e.message }, 404);
    return json({ error: e?.message ?? String(e) }, 400);
  }
}

export async function body(req: Request): Promise<any> {
  try {
    return await req.json();
  } catch {
    throw new Error("request body must be JSON");
  }
}
