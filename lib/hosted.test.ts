import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  absoluteUrl,
  checkUrlSyntax,
  isAuthorized,
  isPrivateAddress,
  openRecording,
  parsePullBody,
} from "@/lib/hosted";
import { parseRange, serveJobFile } from "@/lib/job-files";
import { handleJob, handleUpload } from "@/lib/shorts-api";
import { startShortsJobFromUrl } from "@/lib/pipeline";

const req = (headers: Record<string, string> = {}) => new Request("http://x/api/shorts", { method: "POST", headers });

describe("token", () => {
  it("is open when PIPELINE_TOKEN is absent", () => expect(isAuthorized(req(), {})).toBe(true));
  it("requires the exact token", () => {
    const env = { PIPELINE_TOKEN: "s3cret" };
    expect(isAuthorized(req(), env)).toBe(false);
    expect(isAuthorized(req({ "x-pipeline-token": "wrong" }), env)).toBe(false);
    expect(isAuthorized(req({ "x-pipeline-token": "s3cret" }), env)).toBe(true);
  });
});

describe("handleUpload auth", () => {
  beforeEach(() => {
    vi.stubEnv("DESK_ENABLED", "1");
    vi.stubEnv("PIPELINE_TOKEN", "s3cret");
  });
  afterEach(() => vi.unstubAllEnvs());
  it("answers 401 with JSON and creates no job", async () => {
    const res = await handleUpload(req({ "content-type": "application/json" }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toMatch(/x-pipeline-token/);
  });
  it("pull mode validates the body after auth", async () => {
    const res = await handleUpload(
      new Request("http://x/api/shorts", {
        method: "POST",
        headers: { "content-type": "application/json", "x-pipeline-token": "s3cret" },
        body: JSON.stringify({ sourceUrl: "http://example.com/a.mov", filename: "a.mov" }),
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe("pull validation", () => {
  it("requires https, link and filename", () => {
    expect(parsePullBody({ filename: "a.mov" }).ok).toBe(false);
    expect(parsePullBody({ sourceUrl: "https://example.com/a" }).ok).toBe(false);
    expect(parsePullBody({ sourceUrl: "http://example.com/a", filename: "a.mov" }).ok).toBe(false);
    expect(parsePullBody({ sourceUrl: "https://example.com/a?sig=1", filename: "a.mov", terms: ["x"] }).ok).toBe(true);
  });
  it("refuses private and loopback hosts", () => {
    for (const h of ["127.0.0.1", "10.1.2.3", "192.168.0.1", "172.16.0.1", "169.254.1.1", "[::1]", "localhost"]) {
      expect(checkUrlSyntax(`https://${h}/a`)).toMatch(/private/);
    }
    expect(isPrivateAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateAddress("93.184.216.34")).toBe(false);
  });
  it("error never echoes the URL", () => {
    expect(checkUrlSyntax("http://example.com/a?sig=SECRET")).not.toMatch(/SECRET/);
  });
});

describe("openRecording", () => {
  const resolve = async () => ["93.184.216.34"];
  it("refuses a host that resolves to a private address", async () => {
    const r = await openRecording("https://evil.example/a", { resolve: async () => ["10.0.0.1"], fetch: vi.fn() });
    expect(r.ok).toBe(false);
  });
  it("connects to the validated address, also after a redirect", async () => {
    const addrs: Record<string, string> = { "a.example": "93.184.216.34", "b.example": "93.184.216.35" };
    const seen: string[] = [];
    const f = vi.fn(async (u: URL, init: { address: string }) => {
      seen.push(init.address);
      return u.hostname === "a.example"
        ? new Response(null, { status: 302, headers: { location: "https://b.example/n" } })
        : new Response("abc", { headers: { "content-length": "3" } });
    });
    const r = await openRecording("https://a.example/a", { resolve: async (h) => [addrs[h]], fetch: f as never });
    expect(r.ok).toBe(true);
    expect(seen).toEqual(["93.184.216.34", "93.184.216.35"]);
  });
  it("a stalled DNS lookup obeys the deadline", async () => {
    const r = await openRecording("https://a.example/a", {
      resolve: () => new Promise(() => undefined),
      fetch: vi.fn() as never,
      signal: AbortSignal.timeout(20),
    });
    expect(r.ok).toBe(false);
  });
  it("detects hex-form IPv4-mapped private addresses", () => {
    for (const h of ["[::ffff:7f00:1]", "[::ffff:a00:1]", "[::ffff:c0a8:1]", "[::ffff:a9fe:a9fe]", "[::7f00:1]"]) {
      expect(checkUrlSyntax(`https://${h}/a`)).toMatch(/private/);
    }
    expect(isPrivateAddress("::ffff:5db8:d822")).toBe(false);
  });
  it("follows at most 3 redirects", async () => {
    const f = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://example.com/n" } }));
    const r = await openRecording("https://example.com/a", { resolve, fetch: f as unknown as typeof fetch });
    expect(r.ok).toBe(false);
    expect(f).toHaveBeenCalledTimes(4);
  });
  it("refuses a redirect to a non-https or private target", async () => {
    const f = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://example.com/n" } }));
    expect((await openRecording("https://example.com/a", { resolve, fetch: f as unknown as typeof fetch })).ok).toBe(false);
  });
  it("returns the body on success", async () => {
    const f = vi.fn(async () => new Response("abc", { headers: { "content-length": "3" } }));
    const r = await openRecording("https://example.com/a", { resolve, fetch: f as unknown as typeof fetch });
    expect(r.ok && r.size).toBe(3);
  });
});

describe("pull job leaves no partial recording and no URL", () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "pull-"));
  });
  it("fails readably, keeping only job.json", async () => {
    const { id } = startShortsJobFromUrl(
      { sourceUrl: "https://example.com/a?sig=SECRET", filename: "a.mov" },
      { root },
      { open: async () => ({ ok: false, error: "The recording could not be downloaded." }) },
    );
    const dir = path.join(root, "content", "videos", id);
    await vi.waitFor(() => expect(JSON.parse(fs.readFileSync(path.join(dir, "job.json"), "utf8")).status).toBe("failed"));
    expect(fs.readdirSync(dir)).toEqual(["job.json"]);
    expect(fs.readFileSync(path.join(dir, "job.json"), "utf8")).not.toMatch(/SECRET|example\.com/);
  });
  it("a body over the time limit fails without a recording", async () => {
    const body = new ReadableStream({ pull: () => new Promise(() => undefined) });
    const { id } = startShortsJobFromUrl(
      { sourceUrl: "https://example.com/a", filename: "a.mov" },
      { root },
      { open: async () => ({ ok: true, body, size: null, contentType: "" }), timeoutMs: 20 },
    );
    const dir = path.join(root, "content", "videos", id);
    await vi.waitFor(() => expect(JSON.parse(fs.readFileSync(path.join(dir, "job.json"), "utf8")).status).toBe("failed"), {
      timeout: 3000,
    });
    expect(fs.readdirSync(dir)).toEqual(["job.json"]);
  });
});

describe("absoluteUrl and job result", () => {
  it("prefixes PUBLIC_BASE_URL only when set", () => {
    expect(absoluteUrl("/api/x", {})).toBe("/api/x");
    expect(absoluteUrl("/api/x", { PUBLIC_BASE_URL: "https://pub.example/" })).toBe("https://pub.example/api/x");
  });
  it("handleJob rebuilds links from ids for old results", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "job-"));
    const dir = path.join(root, "content", "videos", "v-1");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "job.json"), JSON.stringify({ status: "done", step: "done", updatedAt: "" }));
    fs.writeFileSync(
      path.join(dir, "result.json"),
      JSON.stringify({ id: "v-1", sourceSeconds: 1, shorts: [{ id: "s1", file: "/videos/v-1-s1.mp4", vtt: "/videos/v-1-s1.vtt" }] }),
    );
    vi.stubEnv("DESK_ENABLED", "1");
    const b = await handleJob("v-1", root).json();
    vi.unstubAllEnvs();
    expect(b.result.shorts[0].file).toBe("/api/shorts/v-1/files/v-1-s1.mp4");
    expect(b.result.shorts[0].vtt).toBe("/api/shorts/v-1/files/v-1-s1.vtt");
  });
  it("handleJob returns absolute urls", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "job-"));
    const dir = path.join(root, "content", "videos", "v-1");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "job.json"), JSON.stringify({ status: "done", step: "done", updatedAt: "" }));
    fs.writeFileSync(
      path.join(dir, "result.json"),
      JSON.stringify({ id: "v-1", sourceSeconds: 1, shorts: [{ id: "s1", file: "/api/shorts/v-1/files/v-1-s1.mp4", vtt: "/a.vtt" }] }),
    );
    vi.stubEnv("DESK_ENABLED", "1");
    vi.stubEnv("PUBLIC_BASE_URL", "https://pub.example");
    return handleJob("v-1", root)
      .json()
      .then((b) => expect(b.result.shorts[0].file).toBe("https://pub.example/api/shorts/v-1/files/v-1-s1.mp4"))
      .finally(() => vi.unstubAllEnvs());
  });
});

describe("file route", () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "files-"));
    fs.mkdirSync(path.join(root, "content", "videos", "v-1"), { recursive: true });
    fs.writeFileSync(path.join(root, "content", "videos", "v-1", "job.json"), JSON.stringify({ status: "done", step: "done" }));
    fs.writeFileSync(
      path.join(root, "content", "videos", "v-1", "result.json"),
      JSON.stringify({ id: "v-1", sourceSeconds: 1, shorts: [{ id: "s1" }] }),
    );
    fs.mkdirSync(path.join(root, "public", "videos"), { recursive: true });
    fs.writeFileSync(path.join(root, "public", "videos", "v-1-s1.mp4"), "0123456789");
    fs.writeFileSync(path.join(root, "public", "videos", "v-1-s2.mp4"), "unlisted");
    fs.writeFileSync(path.join(root, "public", "videos", "v-2-s1.mp4"), "other");
  });
  it("404 for an on-disk file not in this job's result", () => {
    expect(get("v-1-s2.mp4").status).toBe(404);
  });
  it("a job with a shorter id cannot serve a longer job's file", () => {
    fs.mkdirSync(path.join(root, "content", "videos", "v-1-s1"), { recursive: true });
    fs.writeFileSync(path.join(root, "content", "videos", "v-1-s1", "job.json"), JSON.stringify({ status: "done", step: "done" }));
    fs.writeFileSync(
      path.join(root, "content", "videos", "v-1-s1", "result.json"),
      JSON.stringify({ id: "v-1-s1", sourceSeconds: 1, shorts: [{ id: "x" }] }),
    );
    fs.writeFileSync(path.join(root, "public", "videos", "v-1-s1-x.mp4"), "longer");
    expect(get("v-1-s1-x.mp4").status).toBe(404);
    expect(get("v-1-s1-x.mp4", undefined, "v-1-s1").status).toBe(200);
  });
  const get = (name: string, range?: string, id = "v-1") =>
    serveJobFile(new Request("http://x", { headers: range ? { range } : {} }), id, name, {}, root);
  it("serves whole file with type", async () => {
    const r = get("v-1-s1.mp4");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("video/mp4");
    expect(await r.text()).toBe("0123456789");
  });
  it("serves ranges with 206", async () => {
    const r = get("v-1-s1.mp4", "bytes=2-4");
    expect(r.status).toBe(206);
    expect(r.headers.get("content-range")).toBe("bytes 2-4/10");
    expect(await r.text()).toBe("234");
    expect(get("v-1-s1.mp4", "bytes=20-").status).toBe(416);
  });
  it("404 for other jobs, bad names and traversal", () => {
    expect(get("v-2-s1.mp4").status).toBe(404);
    expect(get("v-1-s1.mov").status).toBe(404);
    expect(get("../job.json").status).toBe(404);
    expect(get("v-1-nope.mp4").status).toBe(404);
    expect(get("v-1-s1.mp4", undefined, "v-9").status).toBe(404);
  });
  it("parseRange handles suffix ranges", () => {
    expect(parseRange("bytes=-3", 10)).toEqual({ start: 7, end: 9 });
    expect(parseRange(null, 10)).toBeNull();
  });
});
