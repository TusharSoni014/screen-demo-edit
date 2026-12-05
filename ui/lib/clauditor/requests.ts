import { z } from "zod";
import { PIPE } from "./cli";

const Pipe = z.enum(PIPE);
export const RunRequestSchema = z.discriminatedUnion("step", [
  z.object({ step: z.literal("run"), from: Pipe.optional(), to: Pipe.optional() }),
  z.object({ step: z.literal("render"), start: z.number().min(0).optional(), end: z.number().positive().optional() }),
  z.object({ step: z.enum(["transcribe", "captions", "anchor", "audio", "assemble", "audit", "sheets"]) }),
]);
