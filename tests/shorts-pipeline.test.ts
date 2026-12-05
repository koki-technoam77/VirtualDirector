import { createDb } from "../app/lib/db.server";
import {
  CONNECTION_MESSAGE,
  FAILED_MESSAGE,
  getGeneration,
  handleGenerate,
  handleGetGeneration,
  NO_USABLE_SHORTS_MESSAGE,
  NOT_CONFIGURED_MESSAGE,
  pipelineBaseUrl,
  PipelineError,
  startGeneration,
  TOO_LARGE_MESSAGE,
  UNAVAILABLE_MESSAGE,
} from "../app/lib/shorts-pipeline.server";
import { fakeD1 } from "./fake-d1";
import { fakeFetch } from "./fakes";

const BASE = "http://localhost:3470";
// Local development: the localhost default applies when SHORTS_PIPELINE_URL is unset.
const LOCAL = { LOCAL_DEV: "1" };

const short = (over: Record<string, unknown> = {}) => ({
  id: "s1", hook: "h", title: "t", description: "d", seconds: 30, file: "/videos/v-abc-s1.mp4", vtt: "/videos/v-abc-s1.vtt", cautions: [], ...over,
});
const job = (status: string, extra: Record<string, unknown> = {}) => ({ id: "v-abc", status, step: status, updatedAt: "2026-12-05T00:00:00Z", ...extra });
const doneJob = (shorts: unknown[] = [short()]) => job("done", { result: { id: "v-abc", sourceSeconds: 120, shorts } });

// Keep console.error quiet in tests, but let a test read what was logged.
let logged: string[] = [];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(" ")));
});
afterEach(() => vi.restoreAllMocks());

describe("startGeneration", () => {
  test("POSTs the recording and returns the job id", async () => {
    const fetchImpl = fakeFetch(() => Response.json({ id: "v-abc" }));
    const id = await startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "take 1.mp4", title: "A title", fetchImpl });
    expect(id).toBe("v-abc");
    expect(fetchImpl.calls[0].url).toBe(`${BASE}/api/shorts`);
    const headers = fetchImpl.calls[0].init.headers as Record<string, string>;
    expect(headers["x-filename"]).toBe("take%201.mp4");
    expect(headers["x-title"]).toBe("A%20title");
  });

  test("a 413 from the service becomes the fixed size message; the service's own text is only logged", async () => {
    const fetchImpl = fakeFetch(() => Response.json({ error: "This recording is larger than the 300 MB limit." }, { status: 413 }));
    const error = await startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", fetchImpl }).catch(e => e);
    expect(error).toBeInstanceOf(PipelineError);
    expect(error.message).toBe(TOO_LARGE_MESSAGE);
    expect(TOO_LARGE_MESSAGE).toBe("動画が大きすぎます（300MBまで）");
    expect(error.status).toBe(413);
    expect(logged.join("\n")).toContain("300 MB limit");
  });

  test("other failures become one fixed message with no status code or service name", async () => {
    const fetchImpl = fakeFetch(() => Response.json({ error: "Kaboom." }, { status: 500 }));
    const error = await startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", fetchImpl }).catch(e => e);
    expect(error.message).toBe(FAILED_MESSAGE);
    expect(FAILED_MESSAGE).toBe("動画づくりに失敗しました。もう一度お試しください");
    expect(error.message).not.toMatch(/shorts-pipeline|500|Kaboom/);
  });

  test("the logged detail has URL query strings removed", async () => {
    const signed = "https://bucket.example/obj?X-Amz-" + "Signature=abc123&X-Amz-Credential=zzz";
    const fetchImpl = fakeFetch(() => Response.json({ error: `could not read ${signed}` }, { status: 500 }));
    await startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", fetchImpl }).catch(() => {});
    const out = logged.join("\n");
    expect(out).toContain("https://bucket.example/obj");
    expect(out).not.toContain("abc123");
    expect(out).not.toContain("Credential");
  });

  test("malformed JSON is reported", async () => {
    const fetchImpl = fakeFetch(() => new Response("<html>nope</html>", { status: 200 }));
    await expect(startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", fetchImpl })).rejects.toThrow(FAILED_MESSAGE);
  });

  test("a missing or malformed id is reported", async () => {
    for (const body of [{}, { id: "../etc" }, { id: "." }]) {
      const fetchImpl = fakeFetch(() => Response.json(body));
      await expect(startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", fetchImpl })).rejects.toThrow(PipelineError);
    }
  });

  test("a connection failure is reported in plain words", async () => {
    const fetchImpl = fakeFetch(() => {
      throw new TypeError("fetch failed");
    });
    await expect(startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", fetchImpl })).rejects.toThrow(UNAVAILABLE_MESSAGE);
  });
});

describe("getGeneration", () => {
  test("rewrites file and vtt paths to absolute URLs on the base URL", async () => {
    const fetchImpl = fakeFetch(() => Response.json(doneJob()));
    const generation = await getGeneration({ baseUrl: BASE, jobId: "v-abc", fetchImpl });
    expect(fetchImpl.calls[0].url).toBe(`${BASE}/api/shorts/v-abc`);
    expect(generation.status).toBe("done");
    expect(generation.result?.shorts[0].file).toBe(`${BASE}/videos/v-abc-s1.mp4`);
    expect(generation.result?.shorts[0].vtt).toBe(`${BASE}/videos/v-abc-s1.vtt`);
  });

  test("drops shorts whose file is on another host, is not http(s), or is missing", async () => {
    const fetchImpl = fakeFetch(() =>
      Response.json(
        doneJob([
          short({ id: "other-host", file: "https://evil.example/x.mp4" }),
          short({ id: "protocol-relative", file: "//evil.example/x.mp4" }),
          short({ id: "script", file: "javascript:alert(1)" }),
          short({ id: "data", file: "data:video/mp4;base64,AAAA" }),
          short({ id: "missing", file: undefined }),
          short({ id: "empty", file: "" }),
          short({ id: "ok", file: `${BASE}/videos/ok.mp4`, vtt: "javascript:alert(1)" }),
        ]),
      ),
    );
    const generation = await getGeneration({ baseUrl: BASE, jobId: "v-abc", fetchImpl });
    expect(generation.status).toBe("done");
    expect(generation.result?.shorts.map(s => s.id)).toEqual(["ok"]);
    // a bad captions URL only drops the captions
    expect(generation.result?.shorts[0].vtt).toBeNull();
  });

  test("a finished job whose shorts were all dropped is shown as failed with a fixed message", async () => {
    const fetchImpl = fakeFetch(() => Response.json(doneJob([short({ file: "https://evil.example/x.mp4" }), short({ file: undefined })])));
    const generation = await getGeneration({ baseUrl: BASE, jobId: "v-abc", fetchImpl });
    expect(generation.status).toBe("failed");
    expect(generation.error).toBe(NO_USABLE_SHORTS_MESSAGE);
    expect(generation.result).toBeUndefined();
  });

  test("a failed job's own error text is replaced by a fixed message and logged", async () => {
    const fetchImpl = fakeFetch(() => Response.json(job("failed", { error: "ENOENT /Users/koki/secret/path" })));
    const generation = await getGeneration({ baseUrl: BASE, jobId: "v-abc", fetchImpl });
    expect(generation.error).toBe(FAILED_MESSAGE);
    expect(logged.join("\n")).toContain("ENOENT");
  });

  test("only known fields are passed on", async () => {
    const fetchImpl = fakeFetch(() => Response.json(job("running", { step: "plan", internalPath: "/Users/koki/x" })));
    const generation = await getGeneration({ baseUrl: BASE, jobId: "v-abc", fetchImpl });
    expect(generation.result).toBeUndefined();
    expect(generation.step).toBe("plan");
    expect(JSON.stringify(generation)).not.toContain("koki");
  });

  test("404 from the service stays 404", async () => {
    const fetchImpl = fakeFetch(() => Response.json({ error: "Job not found." }, { status: 404 }));
    await expect(getGeneration({ baseUrl: BASE, jobId: "v-x", fetchImpl })).rejects.toMatchObject({ status: 404 });
  });

  test("malformed JSON is reported", async () => {
    const fetchImpl = fakeFetch(() => new Response("not json"));
    await expect(getGeneration({ baseUrl: BASE, jobId: "v-abc", fetchImpl })).rejects.toThrow(PipelineError);
  });
});

test("pipelineBaseUrl defaults to localhost only in local development and trims trailing slashes", () => {
  expect(pipelineBaseUrl(LOCAL)).toBe(BASE);
  expect(pipelineBaseUrl({})).toBeNull();
  expect(pipelineBaseUrl({ SHORTS_PIPELINE_URL: "http://example.test:1/" })).toBe("http://example.test:1");
});

// ---- route logic against the SQLite-backed fake D1 ----

const TAKE = "take-0001";
async function setup() {
  const db = createDb(fakeD1());
  await db.createProject({ id: "p1", url: "https://p1.example/" });
  await db.createProject({ id: "p2", url: "https://p2.example/" });
  await db.insertTake({ id: TAKE, projectId: "p1", sourceKey: `projects/p1/takes/${TAKE}/source` });
  await db.insertTake({ id: "take-0002", projectId: "p2", sourceKey: "projects/p2/takes/take-0002/source" });
  return db;
}
const recording = () => ({ body: new Blob(["video"]).stream(), size: 5, httpMetadata: { contentType: "video/quicktime" } });
const bucket = (obj: (() => unknown) | null = recording) => ({ get: async () => (obj ? obj() : null), head: async () => (obj ? obj() : null) }) as any;
const post = (body: unknown, projectId = "p1") => new Request(`http://app/api/projects/${projectId}/generate`, { method: "POST", body: JSON.stringify(body) });
const get = () => new Request("http://app/x");
const jobOf = async (db: ReturnType<typeof createDb>, takeId = TAKE) => (await db.getTake(takeId))?.generation_job_id ?? null;

// A fake service: POST /api/shorts hands out v-job1, v-job2, …; GET answers with the status set per job.
function fakeService(opts: { statuses?: Record<string, string>; startStatus?: number } = {}) {
  let n = 0;
  return fakeFetch((url, init) => {
    if (init.method === "POST") {
      if (opts.startStatus) return Response.json({ error: "nope" }, { status: opts.startStatus });
      n += 1;
      return Response.json({ id: `v-job${n}` });
    }
    const id = url.split("/").pop()!;
    const status = opts.statuses?.[id];
    if (!status) return Response.json({ error: "Job not found." }, { status: 404 });
    return Response.json(status === "done" ? { ...doneJob(), id } : { ...job(status), id });
  });
}
const posts = (f: ReturnType<typeof fakeFetch>) => f.calls.filter(c => c.init.method === "POST").length;

describe("when the service is not configured (no SHORTS_PIPELINE_URL, not local development)", () => {
  test("generate answers 503 「準備中」 and never calls localhost", async () => {
    const db = await setup();
    const fetchImpl = fakeService();
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: {}, fetchImpl });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: NOT_CONFIGURED_MESSAGE });
    expect(NOT_CONFIGURED_MESSAGE).toBe("動画づくりの機能は準備中です");
    expect(fetchImpl.calls).toHaveLength(0);
    expect(await jobOf(db)).toBeNull();
  });

  test("polling a job answers 503 and never calls localhost", async () => {
    const db = await setup();
    const fetchImpl = fakeService();
    const res = await handleGetGeneration({ projectId: "p1", jobId: "v-abc", request: get(), db, env: {}, fetchImpl });
    expect(res.status).toBe(503);
    expect(fetchImpl.calls).toHaveLength(0);
  });
});

describe("handleGenerate", () => {
  test("streams the recording to the service, records the job on the take, and returns the job id", async () => {
    const db = await setup();
    const fetchImpl = fakeService();
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: { SHORTS_PIPELINE_URL: "http://pipe.test:9", LOCAL_DEV: "1" }, fetchImpl });
    expect(await res.json()).toEqual({ jobId: "v-job1" });
    expect(fetchImpl.calls[0].url).toBe("http://pipe.test:9/api/shorts");
    const headers = fetchImpl.calls[0].init.headers as Record<string, string>;
    expect(headers["x-filename"]).toBe("take-1.mov");
    expect(headers["content-length"]).toBe("5");
    const take = await db.getTake(TAKE);
    expect(take?.generation_job_id).toBe("v-job1");
    expect(take?.generation_started_at).toBeTruthy();
  });

  test("a second start returns the same job id without calling the service", async () => {
    const db = await setup();
    const fetchImpl = fakeService();
    await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl });
    const again = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl });
    expect(await again.json()).toEqual({ jobId: "v-job1" });
    expect(fetchImpl.calls).toHaveLength(1);
  });

  test("two simultaneous starts make one service call", async () => {
    const db = await setup();
    let release!: () => void;
    const gate = new Promise<void>(r => (release = r));
    const fetchImpl = fakeFetch(async () => {
      await gate;
      return Response.json({ id: "v-job1" });
    });
    const first = handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl });
    const second = handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl });
    // let both requests reach the claim before the service answers
    await new Promise(r => setTimeout(r, 20));
    release();
    const [a, b] = await Promise.all([first, second]);
    expect(fetchImpl.calls).toHaveLength(1);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 409]);
    expect(await jobOf(db)).toBe("v-job1");
  });

  test("retry starts a new job only when the last one failed", async () => {
    const db = await setup();
    const statuses: Record<string, string> = { "v-job1": "running" };
    const fetchImpl = fakeService({ statuses });
    await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl });

    // still running: retry is refused quietly and returns the same job
    const whileRunning = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE, retry: true }), db, bucket: bucket(), env: LOCAL, fetchImpl });
    expect(await whileRunning.json()).toEqual({ jobId: "v-job1" });
    expect(posts(fetchImpl)).toBe(1);

    // done: same
    statuses["v-job1"] = "done";
    const whenDone = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE, retry: true }), db, bucket: bucket(), env: LOCAL, fetchImpl });
    expect(await whenDone.json()).toEqual({ jobId: "v-job1" });
    expect(posts(fetchImpl)).toBe(1);

    // failed but no retry flag: same job
    statuses["v-job1"] = "failed";
    const noFlag = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl });
    expect(await noFlag.json()).toEqual({ jobId: "v-job1" });
    expect(posts(fetchImpl)).toBe(1);

    // failed + retry: a new job replaces the old one
    const retried = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE, retry: true }), db, bucket: bucket(), env: LOCAL, fetchImpl });
    expect(await retried.json()).toEqual({ jobId: "v-job2" });
    expect(posts(fetchImpl)).toBe(2);
    expect(await jobOf(db)).toBe("v-job2");
  });

  test("retry also starts again when the service no longer knows the job", async () => {
    const db = await setup();
    const fetchImpl = fakeService({ statuses: {} });
    await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl });
    const retried = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE, retry: true }), db, bucket: bucket(), env: LOCAL, fetchImpl });
    expect(await retried.json()).toEqual({ jobId: "v-job2" });
  });

  test("a failed start clears the claim so the owner can try again", async () => {
    const db = await setup();
    const failing = fakeService({ startStatus: 500 });
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl: failing });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: FAILED_MESSAGE });
    expect(await jobOf(db)).toBeNull();

    const ok = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl: fakeService() });
    expect(await ok.json()).toEqual({ jobId: "v-job1" });
  });

  test("a failed retry puts the old failed job back", async () => {
    const db = await setup();
    await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl: fakeService() });
    const failing = fakeService({ statuses: { "v-job1": "failed" }, startStatus: 413 });
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE, retry: true }), db, bucket: bucket(), env: LOCAL, fetchImpl: failing });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: TOO_LARGE_MESSAGE });
    expect(await jobOf(db)).toBe("v-job1");
  });

  test("a claim left behind by a start that never finished is taken over after 30 minutes, not before", async () => {
    const db = await setup();
    await db.d1.prepare("UPDATE takes SET generation_job_id = 'pending:x', generation_started_at = datetime('now', '-5 minutes') WHERE id = ?").bind(TAKE).run();
    const fresh = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl: fakeService() });
    expect(fresh.status).toBe(409);

    await db.d1.prepare("UPDATE takes SET generation_started_at = datetime('now', '-31 minutes') WHERE id = ?").bind(TAKE).run();
    const stale = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl: fakeService() });
    expect(await stale.json()).toEqual({ jobId: "v-job1" });
  });

  test("unknown take returns 404 and never calls the service", async () => {
    const db = await setup();
    const fetchImpl = fakeService();
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: "take-9999" }), db, bucket: bucket(), env: LOCAL, fetchImpl });
    expect(res.status).toBe(404);
    expect(fetchImpl.calls).toHaveLength(0);
  });

  test("a take that belongs to another project returns 404", async () => {
    const db = await setup();
    const fetchImpl = fakeService();
    const res = await handleGenerate({ projectId: "p2", request: post({ takeId: TAKE }, "p2"), db, bucket: bucket(), env: LOCAL, fetchImpl });
    expect(res.status).toBe(404);
    expect(fetchImpl.calls).toHaveLength(0);
  });

  test("a bad takeId returns 400", async () => {
    const db = await setup();
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: "x" }), db, bucket: bucket(), env: LOCAL });
    expect(res.status).toBe(400);
  });

  test("a missing object in R2 returns 409 and leaves no claim", async () => {
    const db = await setup();
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(null), env: LOCAL, fetchImpl: fakeService() });
    expect(res.status).toBe(409);
    expect(await jobOf(db)).toBeNull();
  });
});

describe("handleGetGeneration", () => {
  async function withJob() {
    const db = await setup();
    await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl: fakeService() });
    return db;
  }

  test("proxies the job of this project with absolute URLs", async () => {
    const db = await withJob();
    const fetchImpl = fakeFetch(() => Response.json({ ...doneJob(), id: "v-job1" }));
    const res = await handleGetGeneration({ projectId: "p1", jobId: "v-job1", request: get(), db, env: LOCAL, fetchImpl });
    const body = (await res.json()) as { result: { shorts: Array<{ file: string }> } };
    expect(body.result.shorts[0].file).toBe(`${BASE}/videos/v-abc-s1.mp4`);
  });

  test("another project's job returns 404 without asking the service", async () => {
    const db = await withJob();
    const fetchImpl = fakeFetch(() => Response.json(doneJob()));
    const res = await handleGetGeneration({ projectId: "p2", jobId: "v-job1", request: get(), db, env: LOCAL, fetchImpl });
    expect(res.status).toBe(404);
    expect(fetchImpl.calls).toHaveLength(0);
  });

  test("a job id no take has returns 404", async () => {
    const db = await withJob();
    const fetchImpl = fakeFetch(() => Response.json(doneJob()));
    const res = await handleGetGeneration({ projectId: "p1", jobId: "v-other", request: get(), db, env: LOCAL, fetchImpl });
    expect(res.status).toBe(404);
    expect(fetchImpl.calls).toHaveLength(0);
  });

  test("a job id that could reach another path on the service is refused with 400", async () => {
    const db = await withJob();
    const fetchImpl = fakeFetch(() => Response.json(doneJob()));
    for (const jobId of [".", "..", "a/b", "pending:x", "", "x".repeat(65)]) {
      const res = await handleGetGeneration({ projectId: "p1", jobId, request: get(), db, env: LOCAL, fetchImpl });
      expect(res.status).toBe(400);
    }
    expect(fetchImpl.calls).toHaveLength(0);
  });
});

// ---- hosted service: token and pull mode ----

const R2 = { R2_ACCOUNT_ID: "acct123", R2_ACCESS_KEY_ID: "AKIDEXAMPLE", R2_SECRET_ACCESS_KEY: "r2-secret-value" };
const HOSTED = { SHORTS_PIPELINE_URL: "https://pipe.example", ...R2 };
const TOKEN = "tok-" + "abcdef123456";
const header = (call: { init: RequestInit }, name: string) => (call.init.headers as Record<string, string>)[name];

describe("service token", () => {
  test("both auth headers go on the start call and the status call when a token is set", async () => {
    const start = fakeFetch(() => Response.json({ id: "v-abc" }));
    await startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", token: TOKEN, fetchImpl: start });
    expect(header(start.calls[0], "authorization")).toBe(`Bearer ${TOKEN}`);
    expect(header(start.calls[0], "x-pipeline-token")).toBe(TOKEN);

    const status = fakeFetch(() => Response.json(job("running")));
    await getGeneration({ baseUrl: BASE, jobId: "v-abc", token: TOKEN, fetchImpl: status });
    expect(header(status.calls[0], "authorization")).toBe(`Bearer ${TOKEN}`);
    expect(header(status.calls[0], "x-pipeline-token")).toBe(TOKEN);
  });

  test("no auth headers when no token is set", async () => {
    const start = fakeFetch(() => Response.json({ id: "v-abc" }));
    await startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", fetchImpl: start });
    const status = fakeFetch(() => Response.json(job("running")));
    await getGeneration({ baseUrl: BASE, jobId: "v-abc", fetchImpl: status });
    for (const call of [start.calls[0], status.calls[0]]) {
      expect(header(call, "authorization")).toBeUndefined();
      expect(header(call, "x-pipeline-token")).toBeUndefined();
    }
  });

  test("the polling route sends the token from the environment", async () => {
    const db = await setup();
    await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: LOCAL, fetchImpl: fakeService() });
    const fetchImpl = fakeFetch(() => Response.json(job("running")));
    await handleGetGeneration({ projectId: "p1", jobId: "v-job1", request: get(), db, env: { ...LOCAL, SHORTS_PIPELINE_TOKEN: TOKEN }, fetchImpl });
    expect(header(fetchImpl.calls[0], "x-pipeline-token")).toBe(TOKEN);
    expect(header(fetchImpl.calls[0], "authorization")).toBe(`Bearer ${TOKEN}`);
  });

  test("a token with a trailing newline is trimmed; an all-whitespace token counts as unset", async () => {
    const db = await setup();
    const start = fakeService();
    await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: { ...LOCAL, SHORTS_PIPELINE_TOKEN: `${TOKEN}\n` }, fetchImpl: start });
    expect(header(start.calls[0], "x-pipeline-token")).toBe(TOKEN);
    expect(header(start.calls[0], "authorization")).toBe(`Bearer ${TOKEN}`);

    const status = fakeFetch(() => Response.json(job("running")));
    await handleGetGeneration({ projectId: "p1", jobId: "v-job1", request: get(), db, env: { ...LOCAL, SHORTS_PIPELINE_TOKEN: `${TOKEN}\n` }, fetchImpl: status });
    expect(header(status.calls[0], "x-pipeline-token")).toBe(TOKEN);

    const blank = fakeFetch(() => Response.json(job("running")));
    await handleGetGeneration({ projectId: "p1", jobId: "v-job1", request: get(), db, env: { ...LOCAL, SHORTS_PIPELINE_TOKEN: " \n" }, fetchImpl: blank });
    expect(header(blank.calls[0], "authorization")).toBeUndefined();
    expect(header(blank.calls[0], "x-pipeline-token")).toBeUndefined();
  });

  test("the real service's shapes work: v-<12 hex> job ids and origin-relative file paths", async () => {
    const id = "v-0123456789ab";
    const fetchImpl = fakeFetch(url =>
      url.endsWith("/api/shorts")
        ? Response.json({ id })
        : Response.json({ ...doneJob([short({ file: `/videos/${id}-s1.mp4`, vtt: `/videos/${id}-s1.vtt` })]), id }),
    );
    expect(await startGeneration({ baseUrl: "https://pipe.example", sourceUrl: "https://r2.example/o", filename: "take-1.mp4", title: "take-1", fetchImpl })).toBe(id);
    const g = await getGeneration({ baseUrl: "https://pipe.example", jobId: id, fetchImpl });
    expect(g.result?.shorts[0].file).toBe(`https://pipe.example/videos/${id}-s1.mp4`);
  });

  test("a 401 or 403 gives the fixed connection message; neither the token nor any URL is logged", async () => {
    expect(CONNECTION_MESSAGE).toBe("動画づくりのサービスにつながりませんでした。設定を確かめています");
    for (const status of [401, 403]) {
      logged = [];
      const fetchImpl = fakeFetch(() => Response.json({ error: `bad token ${TOKEN} for https://x.example/o?X-Amz-` + "Signature=sig999" }, { status }));
      const error = await startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", token: TOKEN, fetchImpl }).catch(e => e);
      expect(error).toBeInstanceOf(PipelineError);
      expect(error.message).toBe(CONNECTION_MESSAGE);
      const out = logged.join("\n");
      expect(out).toContain("token was refused");
      expect(out).not.toContain(TOKEN);
      expect(out).not.toContain("sig999");
    }
    logged = [];
    const polled = fakeFetch(() => Response.json({}, { status: 401 }));
    await expect(getGeneration({ baseUrl: BASE, jobId: "v-abc", token: TOKEN, fetchImpl: polled })).rejects.toThrow(CONNECTION_MESSAGE);
    expect(logged.join("\n")).not.toContain(TOKEN);
  });
});

describe("pull mode (hosted)", () => {
  test("sends JSON with a presigned link on the R2 host for the take's key, and never reads the object body", async () => {
    const db = await setup();
    const gets: string[] = [];
    const b = { get: async (key: string) => (gets.push(key), recording()), head: async () => ({ size: 5, httpMetadata: { contentType: "video/quicktime" } }) } as any;
    const fetchImpl = fakeService();
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: b, env: { ...HOSTED, SHORTS_PIPELINE_TOKEN: TOKEN }, fetchImpl });
    expect(await res.json()).toEqual({ jobId: "v-job1" });
    expect(gets).toEqual([]);
    const call = fetchImpl.calls[0];
    expect(call.url).toBe("https://pipe.example/api/shorts");
    expect(header(call, "content-type")).toBe("application/json");
    expect(header(call, "content-length")).toBeUndefined();
    expect(header(call, "x-pipeline-token")).toBe(TOKEN);
    const sent = JSON.parse(call.init.body as string) as { sourceUrl: string; filename: string; title: string };
    const url = new URL(sent.sourceUrl);
    expect(url.host).toBe("acct123.r2.cloudflarestorage.com");
    expect(url.pathname).toBe(`/video-factory/projects/p1/takes/${TAKE}/source`);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("3600");
    expect(sent.filename).toBe("take-1.mov");
    expect(sent.title).toBe("take-1");
    expect(Object.keys(sent).sort()).toEqual(["filename", "sourceUrl", "title"]);
  });

  test("the presigned link is not in the browser answer, the D1 row or the logs, even when the service fails", async () => {
    const db = await setup();
    const okRes = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: HOSTED, fetchImpl: fakeService() });
    expect(JSON.stringify(await okRes.json())).not.toMatch(/Signature|r2\.cloudflarestorage|sourceUrl/i);
    expect(JSON.stringify(await db.getTake(TAKE))).not.toMatch(/Signature|r2\.cloudflarestorage/i);

    const db2 = await setup();
    const failing = fakeFetch((_url, init) => {
      const sent = JSON.parse(init.body as string) as { sourceUrl: string };
      return Response.json({ error: `cannot download ${sent.sourceUrl}` }, { status: 500 });
    });
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db: db2, bucket: bucket(), env: HOSTED, fetchImpl: failing });
    const text = JSON.stringify(await res.json());
    const out = logged.join("\n");
    for (const s of [text, out]) expect(s).not.toMatch(/X-Amz|Signature|Credential/i);
    expect(out).toContain("cannot download https://acct123.r2.cloudflarestorage.com/video-factory/");
    expect(out).not.toContain("sourceUrl");
    expect(await jobOf(db2)).toBeNull();
  });

  test("a 401 on start releases the claim and answers the fixed connection message", async () => {
    const db = await setup();
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: { ...HOSTED, SHORTS_PIPELINE_TOKEN: TOKEN }, fetchImpl: fakeService({ startStatus: 401 }) });
    expect(await res.json()).toEqual({ error: CONNECTION_MESSAGE });
    expect(logged.join("\n")).not.toContain(TOKEN);
    expect(await jobOf(db)).toBeNull();
  });

  test("a 413 keeps the too-large message", async () => {
    const db = await setup();
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env: HOSTED, fetchImpl: fakeService({ startStatus: 413 }) });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: TOO_LARGE_MESSAGE });
  });

  test("a missing object is caught before the service is called", async () => {
    const db = await setup();
    const fetchImpl = fakeService();
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(null), env: HOSTED, fetchImpl });
    expect(res.status).toBe(409);
    expect(fetchImpl.calls).toHaveLength(0);
    expect(await jobOf(db)).toBeNull();
  });

  test("outside local development with R2 secrets missing: no service call, no claim left, only the secret NAMES are logged", async () => {
    const db = await setup();
    const fetchImpl = fakeService();
    const env = { SHORTS_PIPELINE_URL: "https://pipe.example", R2_ACCOUNT_ID: "acct123", R2_SECRET_ACCESS_KEY: "r2-secret-value" };
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env, fetchImpl });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: CONNECTION_MESSAGE });
    expect(fetchImpl.calls).toHaveLength(0);
    expect(await jobOf(db)).toBeNull();
    const out = logged.join("\n");
    expect(out).toContain("R2_ACCESS_KEY_ID");
    expect(out).not.toContain("R2_ACCOUNT_ID");
    expect(out).not.toMatch(/acct123|r2-secret-value/);
  });

  test("local development still streams, even with R2 secrets set", async () => {
    for (const env of [{ ...HOSTED, LOCAL_DEV: "1" }, LOCAL]) {
      const db = await setup();
      const fetchImpl = fakeService();
      const res = await handleGenerate({ projectId: "p1", request: post({ takeId: TAKE }), db, bucket: bucket(), env, fetchImpl });
      expect(await res.json()).toEqual({ jobId: "v-job1" });
      expect(header(fetchImpl.calls[0], "x-filename")).toBe("take-1.mov");
      expect(header(fetchImpl.calls[0], "content-type")).toBe("video/quicktime");
    }
  });
});
