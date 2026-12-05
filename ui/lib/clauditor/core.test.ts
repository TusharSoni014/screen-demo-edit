import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { boxAt, makeCamera } from "./camera";
import { argsFor } from "./cli";
import { resolveServable } from "./files";
import { cancelJob, startJob, waitJob } from "./jobs";
import { loadProjectAt, savePlan, saveCaptions, updateProject } from "./project";
import { addProject, listEntries, removeProject } from "./registry";
import { captionIssues, PlanSchema } from "./schema";
import { readStyle, stylePath, writeStyle } from "./style";

let tmp: string;
let proj: string;
const plan = { states: { Z: [640, 360, 2] }, shots: [[0, "F"], [5, "Z"]], highlights: [[1, 2, [10, 10, 50, 50]]] };

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "clauditor-test-"));
  process.env.CLAUDITOR_HOME = path.join(tmp, "home");
  fs.mkdirSync(path.join(tmp, "p"));
  fs.writeFileSync(path.join(tmp, "src.mp4"), "x");
  fs.writeFileSync(path.join(tmp, "secret.txt"), "no");
  proj = path.join(tmp, "p", "project.json");
  fs.writeFileSync(proj, JSON.stringify({ source: "../src.mp4", trim: [0, 60], crop: [0, 0, 1280, 720], output: "out.mp4", custom: 1 }));
  fs.writeFileSync(path.join(tmp, "p", "plan.json"), JSON.stringify(plan));
  fs.writeFileSync(path.join(tmp, "p", "captions.json"), "[[0,2,\"hi\"]]");
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

describe("camera (port of render.py)", () => {
  it("settles on the zoom state's rect", () => {
    const c = makeCamera(plan, 1280, 720, 0.55);
    near(c.cam(10), [320, 180, 640, 360]);
    expect(c.cam(1)).toEqual([0, 0, 1280, 720]);
  });
  it("eases between rects in log-zoom space", () => {
    const w = makeCamera(plan, 1280, 720, 0.55).cam(5 + 0.275)[2];
    expect(w).toBeGreaterThan(640);
    expect(w).toBeLessThan(1280);
    expect(w).toBeCloseTo(Math.sqrt(640 * 1280), 3); // halfway in log space
  });
  it("clamps a state near the edge inside the frame", () => {
    const c = makeCamera({ states: { E: [0, 0, 2] }, shots: [[0, "E"]] }, 1280, 720);
    near(c.cam(3), [0, 0, 640, 360]);
  });
  it("interpolates highlight keys", () => {
    const h = { t0: 0, t1: 2, keys: [[0, [0, 0, 10, 10]], [1, [10, 0, 20, 10]]] as [number, [number, number, number, number]][] };
    expect(boxAt(h, 0.5)).toEqual([5, 0, 15, 10]);
    expect(boxAt(h, 5)).toEqual([10, 0, 20, 10]);
  });
});

describe("schema", () => {
  it("rejects a shot with an unknown state", () => {
    const r = PlanSchema.safeParse({ ...plan, shots: [[0, "NOPE"]] });
    expect(r.success).toBe(false);
  });
  it("flags overlapping and fast captions", () => {
    const issues = captionIssues([[0, 2, "a"], [1.5, 2.5, "x".repeat(40)]]);
    expect(issues.map((i) => i.kind).sort()).toEqual(["fast", "overlap"]);
  });
});

describe("project files", () => {
  it("loads, and reports a missing source", () => {
    const l = loadProjectAt(proj);
    expect(l.plan?.shots.length).toBe(2);
    expect(l.captions).toEqual([[0, 2, "hi"]]);
    expect(l.issues.some((i) => i.msg.includes("source"))).toBe(false);
  });
  it("a project without plan.json loads with plan null and a warning", () => {
    const d = path.join(tmp, "noplan");
    fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, "project.json"), JSON.stringify({ source: "x.mp4", trim: [0, 1], crop: [0, 0, 2, 2], output: "o.mp4" }));
    const l = loadProjectAt(path.join(d, "project.json"));
    expect(l.plan).toBeNull();
    expect(l.issues.map((i) => i.msg).join()).toMatch(/plan.json missing/);
    expect(l.issues.map((i) => i.msg).join()).toMatch(/source file not found/);
  });
  it("an invalid plan is rejected and the file is left as it was", () => {
    const before = fs.readFileSync(path.join(tmp, "p", "plan.json"), "utf8");
    const r = savePlan(loadProjectAt(proj), { states: {}, shots: [["x", "F"]] });
    expect(r.ok).toBe(false);
    expect(fs.readFileSync(path.join(tmp, "p", "plan.json"), "utf8")).toBe(before);
  });
  it("saves captions and keeps unknown project keys on update", () => {
    const l = loadProjectAt(proj);
    expect(saveCaptions(l, [[0, 1, "a"], [1, 2, "b"]]).ok).toBe(true);
    expect(updateProject(l, { fps: 30 }).ok).toBe(true);
    const p = JSON.parse(fs.readFileSync(proj, "utf8"));
    expect(p.fps).toBe(30);
    expect(p.custom).toBe(1);
  });
});

describe("file serving", () => {
  it("serves project files and the project's own source only", () => {
    const l = loadProjectAt(proj);
    expect(resolveServable(l, "plan.json")).toBeTruthy();
    expect(resolveServable(l, "../src.mp4")).toBeTruthy();
    expect(resolveServable(l, "../secret.txt")).toBeNull();
    expect(resolveServable(l, path.join(tmp, "secret.txt"))).toBeNull();
    expect(resolveServable(l, "C:/Windows/win.ini")).toBeNull();
  });
});

describe("registry", () => {
  it("adds by folder, dedupes, removes without touching files", () => {
    const a = addProject(path.join(tmp, "p"));
    const b = addProject(proj);
    expect(a.id).toBe(b.id);
    expect(listEntries()).toHaveLength(1);
    expect(removeProject(a.id)).toBe(true);
    expect(fs.existsSync(proj)).toBe(true);
    expect(() => addProject(path.join(tmp, "nope"))).toThrow(/no project.json/);
  });
});

describe("cli args", () => {
  it("builds fixed args and rejects bad ranges", () => {
    expect(argsFor("p.json", { step: "run", from: "audio" })).toEqual(["run", "p.json", "--from", "audio"]);
    expect(() => argsFor("p.json", { step: "run", from: "audit", to: "captions" })).toThrow();
    expect(() => argsFor("p.json", { step: "render", start: 5, end: 2 })).toThrow();
    expect(() => argsFor("p.json", { step: "rm -rf" } as any)).toThrow();
  });
});

describe("jobs", () => {
  const node = { cmd: process.execPath, pre: [] };
  const base = () => ({ projectId: "t1", projectJson: proj, workDir: path.join(tmp, "p", "work"), request: { step: "audit" as const } });

  it("runs to succeeded, refuses a second job while one runs", async () => {
    const r = startJob({ ...base(), launcher: node, argsOverride: ["-e", "console.log('hello'); setTimeout(()=>{}, 300)"] });
    expect(r.ok).toBe(true);
    const second = startJob({ ...base(), launcher: node, argsOverride: ["-e", "1"] });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.running?.id).toBe(r.ok ? r.job.id : "");
    const done = await waitJob(r.ok ? r.job.id : "", 10);
    expect(done?.state).toBe("succeeded");
    expect(done?.tail).toContain("hello");
  });
  it("a failing process ends as failed with its exit code", async () => {
    const r = startJob({ ...base(), launcher: node, argsOverride: ["-e", "console.error('Error: boom'); process.exit(3)"] });
    const done = await waitJob(r.ok ? r.job.id : "", 10);
    expect(done?.state).toBe("failed");
    expect(done?.exitCode).toBe(3);
    expect(done?.error).toMatch(/boom/);
  });
  it("a missing executable fails instead of hanging", async () => {
    const r = startJob({ ...base(), launcher: { cmd: "definitely-not-a-command-xyz", pre: [] }, argsOverride: [] });
    const done = await waitJob(r.ok ? r.job.id : "", 10);
    expect(done?.state).toBe("failed");
  });
  it("cancel ends as cancelled", async () => {
    const r = startJob({ ...base(), launcher: node, argsOverride: ["-e", "setTimeout(()=>{}, 20000)"] });
    const id = r.ok ? r.job.id : "";
    await new Promise((res) => setTimeout(res, 200));
    expect(cancelJob(id)).toBe(true);
    const done = await waitJob(id, 10);
    expect(done?.state).toBe("cancelled");
  });
});

import { isLocalRequest } from "../localhost";
describe("localhost guard", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  it("accepts local host and origin, refuses others (DNS rebinding, other sites)", () => {
    expect(isLocalRequest(h({ host: "127.0.0.1:3210" }))).toBe(true);
    expect(isLocalRequest(h({ host: "localhost:3210", origin: "http://localhost:3210" }))).toBe(true);
    expect(isLocalRequest(h({ host: "evil.example:3210" }))).toBe(false);
    expect(isLocalRequest(h({ host: "127.0.0.1:3210", origin: "https://evil.example" }))).toBe(false);
    expect(isLocalRequest(h({ host: "127.0.0.1.evil.example" }))).toBe(false);
  });
});

describe("style profile", () => {
  it("is null when there is none, and round-trips with a backup", () => {
    expect(readStyle()).toBeNull();
    writeStyle({ project: { lang: "hi", style: { accent: "#123456" } }, notes: ["quick zooms"] });
    expect(readStyle()).toMatchObject({ project: { lang: "hi" }, notes: ["quick zooms"] });
    writeStyle({ project: { lang: "en" }, notes: [] });
    expect(JSON.parse(fs.readFileSync(stylePath() + ".bak", "utf8")).project.lang).toBe("hi");
    expect(readStyle()?.project.lang).toBe("en");
  });
  it("refuses per-recording keys and broken files", () => {
    expect(() => writeStyle({ project: { trim: [0, 1] } })).toThrow(/per-recording/);
    expect(readStyle()?.project.lang).toBe("en");
    fs.writeFileSync(stylePath(), "{ nope");
    expect(() => readStyle()).toThrow(/not valid JSON/);
  });
});
