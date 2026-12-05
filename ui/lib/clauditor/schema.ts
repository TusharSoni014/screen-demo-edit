import { z } from "zod";

/** Pixel box in cropped-source coordinates: [x0, y0, x1, y1]. */
export const Box = z.tuple([z.number(), z.number(), z.number(), z.number()]);
export type Box = z.infer<typeof Box>;

/** Camera state: [center_x, center_y, zoom]. */
export const State = z.tuple([z.number(), z.number(), z.number().min(1).max(8)]);

const Anchor = z
  .object({
    text: z.string().optional(),
    any: z.array(z.string()).optional(),
    region: Box.optional(),
    until_gone: z.boolean().optional(),
    search: z.tuple([z.number(), z.number()]).optional(),
  })
  .passthrough()
  .refine((a) => a.text || (a.any && a.any.length), { message: "anchor needs text or any" });

export const ShotArr = z.tuple([z.number().min(0), z.string()]);
export const ShotObj = z
  .object({ t: z.number().min(0), state: z.string(), anchor: Anchor.optional() })
  .passthrough();
export const Shot = z.union([ShotArr, ShotObj]);

export const HighlightArr = z.tuple([z.number().min(0), z.number().min(0), Box]);
export const HighlightObj = z
  .object({
    t0: z.number().min(0),
    t1: z.number().min(0),
    box: Box.optional(),
    text: z.string().optional(),
    any: z.array(z.string()).optional(),
    keys: z.array(z.tuple([z.number(), Box])).optional(),
  })
  .passthrough()
  .refine((h) => h.t1 > h.t0, { message: "t1 must be after t0" })
  .refine((h) => h.box || h.text || (h.any && h.any.length) || h.keys, {
    message: "highlight needs box, text, any or keys",
  });
export const Highlight = z.union([HighlightArr, HighlightObj]);

export const PlanSchema = z
  .object({
    states: z.record(z.string(), State),
    shots: z.array(Shot),
    highlights: z.array(Highlight).default([]),
  })
  .passthrough()
  .superRefine((p, ctx) => {
    p.shots.forEach((s, i) => {
      const name = Array.isArray(s) ? s[1] : s.state;
      if (name !== "F" && !(name in p.states))
        ctx.addIssue({ code: "custom", path: ["shots", i], message: `unknown state "${name}"` });
    });
    p.highlights.forEach((h, i) => {
      if (Array.isArray(h) && h[1] <= h[0])
        ctx.addIssue({ code: "custom", path: ["highlights", i], message: "t1 must be after t0" });
    });
  });
export type Plan = z.infer<typeof PlanSchema>;

export const CaptionSchema = z
  .tuple([z.number().min(0), z.number().min(0), z.string()])
  .refine((c) => c[1] > c[0], { message: "caption end must be after start" });
export const CaptionsSchema = z.array(CaptionSchema);
export type Caption = z.infer<typeof CaptionSchema>;

/** project.json: known keys are checked, unknown keys are kept as they are. */
export const ProjectSchema = z
  .object({
    source: z.string(),
    voice: z.string().optional(),
    lang: z.string().optional(),
    trim: z.tuple([z.number(), z.number()]),
    crop: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    out_size: z.tuple([z.number(), z.number()]).optional(),
    fps: z.number().optional(),
    outro: z.string().nullable().optional(),
    music: z.array(z.string()).optional(),
    plan: z.string().optional(),
    captions: z.string().optional(),
    work: z.string().optional(),
    output: z.string(),
    style: z.object({ accent: z.string().optional(), dim: z.number().optional(), move_s: z.number().optional() }).passthrough().optional(),
  })
  .passthrough()
  .refine((p) => p.trim[1] > p.trim[0], { message: "trim end must be after start" });
export type Project = z.infer<typeof ProjectSchema>;

export type CaptionIssue = { i: number; kind: "overlap" | "fast" | "long"; msg: string };

/** Same limits the skill gives: no overlaps, <= 22 chars/s, <= ~84 chars. */
export function captionIssues(caps: Caption[]): CaptionIssue[] {
  const out: CaptionIssue[] = [];
  caps.forEach(([s, e, text], i) => {
    const prev = caps[i - 1];
    if (prev && s < prev[1] - 1e-3) out.push({ i, kind: "overlap", msg: `starts ${(prev[1] - s).toFixed(2)} s before the previous line ends` });
    const cps = text.length / Math.max(e - s, 0.01);
    if (cps > 22) out.push({ i, kind: "fast", msg: `${cps.toFixed(0)} chars/s (max 22)` });
    if (text.length > 84) out.push({ i, kind: "long", msg: `${text.length} chars (max 84)` });
  });
  return out;
}

/** Readable one-line-per-problem errors for agents and the UI. */
export function formatZodError(err: z.ZodError): string[] {
  return err.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
}
