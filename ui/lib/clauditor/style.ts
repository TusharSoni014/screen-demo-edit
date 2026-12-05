/**
 * The person's edit style profile: ~/.clauditor/style.json (or $CLAUDITOR_HOME).
 * Same format and rules as src/clauditor/common.py (load_style): `clauditor init`
 * merges "project" into each new project.json; "notes" are preferences in words.
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { sdeHome } from "./registry";

export const STYLE_LOCKED = ["source", "voice", "trim", "crop", "output", "plan", "captions", "captions_ass", "work"] as const;

export const StyleSchema = z.object({
  about: z.string().optional(),
  project: z.record(z.string(), z.unknown()).default({}).refine(
    (p) => !STYLE_LOCKED.some((k) => k in p),
    { message: `per-recording keys can't be in a style: ${STYLE_LOCKED.join(", ")}` },
  ),
  notes: z.array(z.string()).default([]),
});
export type Style = z.infer<typeof StyleSchema>;

export const stylePath = () => path.join(sdeHome(), "style.json");

/** null when there is no profile; throws with a readable message when it is broken. */
export function readStyle(): Style | null {
  const p = stylePath();
  if (!fs.existsSync(p)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(p, "utf8"));
  } catch (e: any) {
    throw new Error(`${p} is not valid JSON: ${e.message}`);
  }
  const r = StyleSchema.safeParse(raw);
  if (!r.success) throw new Error(`${p}: ${r.error.issues.map((i) => i.message).join("; ")}`);
  return r.data;
}

/** Replace the profile (validated). The previous version is kept as style.json.bak. */
export function writeStyle(next: unknown): Style {
  const style = StyleSchema.parse(next);
  const p = stylePath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  if (fs.existsSync(p)) fs.copyFileSync(p, p + ".bak");
  const tmp = p + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(style, null, 1) + "\n");
  fs.renameSync(tmp, p);
  return style;
}
