import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseCliArgs, runCli } from "@/lib/shorts-cli";

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cli-")), "rec.mp4");
fs.writeFileSync(file, "x");
const result = { id: "v-1", sourceSeconds: 10, shorts: [] };

describe("shorts CLI", () => {
  it("parses options", () => {
    expect(parseCliArgs(["a.mp4", "--max", "2", "--target", "45"])).toEqual({ file: "a.mp4", max: 2, target: 45 });
    expect(parseCliArgs([])).toHaveProperty("error");
    expect(parseCliArgs(["a.mp4", "--max", "x"])).toHaveProperty("error");
  });

  it("prints a line per step, the result, and exits 0", async () => {
    const lines: string[] = [];
    const run = vi.fn(async (_f: string, o: { onStep?: (s: string) => void }) => {
      o.onStep?.("transcribe");
      o.onStep?.("plan");
      return { ok: true as const, result };
    });
    const code = await runCli([file, "--max", "2"], (l) => lines.push(l), { env: { LLM_API_KEY: "k" }, run });
    expect(code).toBe(0);
    expect(run.mock.calls[0][1]).toMatchObject({ max: 2 });
    expect(lines.slice(0, 2)).toEqual(["step: transcribe", "step: plan"]);
    expect(JSON.parse(lines[2])).toEqual(result);
  });

  it("exits non-zero with one line for a missing file, missing key, or failed step", async () => {
    const lines: string[] = [];
    const print = (l: string) => lines.push(l);
    expect(await runCli(["/nope.mp4"], print, { env: { LLM_API_KEY: "k" } })).toBe(1);
    expect(await runCli([file], print, { env: {} })).toBe(1);
    const run = async () => ({ ok: false as const, step: "transcribe", error: "speech down" });
    expect(await runCli([file], print, { env: { LLM_API_KEY: "k" }, run })).toBe(1);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/not found/);
    expect(lines[1]).toMatch(/LLM_API_KEY/);
    expect(lines[2]).toMatch(/transcribe.*speech down/);
  });
});
