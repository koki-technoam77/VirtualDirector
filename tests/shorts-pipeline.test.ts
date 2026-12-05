import { getGeneration, handleGenerate, handleGetGeneration, NOT_CONFIGURED_MESSAGE, pipelineBaseUrl, PipelineError, startGeneration } from "../app/lib/shorts-pipeline.server";
import { fakeFetch } from "./fakes";

const BASE = "http://localhost:3470";
// Local development: the localhost default applies when SHORTS_PIPELINE_URL is unset.
const LOCAL = { LOCAL_DEV: "1" };

const doneJob = {
  id: "v-abc",
  status: "done",
  step: "done",
  updatedAt: "2026-12-05T00:00:00Z",
  result: {
    id: "v-abc",
    sourceSeconds: 120,
    shorts: [{ id: "s1", hook: "h", title: "t", description: "d", seconds: 30, file: "/videos/v-abc/s1.mp4", vtt: "/videos/v-abc/s1.vtt", cautions: [] }],
  },
};

const post = (body: unknown) => new Request("http://app/api/projects/p1/generate", { method: "POST", body: JSON.stringify(body) });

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

  test("a non-2xx answer becomes a readable error", async () => {
    const fetchImpl = fakeFetch(() => Response.json({ error: "Too big." }, { status: 413 }));
    await expect(startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", fetchImpl })).rejects.toThrow(/413.*Too big\./);
  });

  test("malformed JSON is reported", async () => {
    const fetchImpl = fakeFetch(() => new Response("<html>nope</html>", { status: 200 }));
    await expect(startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", fetchImpl })).rejects.toThrow(PipelineError);
  });

  test("a missing id is reported", async () => {
    const fetchImpl = fakeFetch(() => Response.json({}));
    await expect(startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", fetchImpl })).rejects.toThrow(/id/);
  });

  test("a connection failure is reported", async () => {
    const fetchImpl = fakeFetch(() => {
      throw new TypeError("fetch failed");
    });
    await expect(startGeneration({ baseUrl: BASE, body: new Blob(["x"]), filename: "a.mp4", fetchImpl })).rejects.toThrow(/接続できません/);
  });
});

describe("getGeneration", () => {
  test("rewrites file and vtt paths to absolute URLs on the base URL", async () => {
    const fetchImpl = fakeFetch(() => Response.json(doneJob));
    const generation = await getGeneration({ baseUrl: BASE, jobId: "v-abc", fetchImpl });
    expect(fetchImpl.calls[0].url).toBe(`${BASE}/api/shorts/v-abc`);
    expect(generation.status).toBe("done");
    expect(generation.result?.shorts[0].file).toBe(`${BASE}/videos/v-abc/s1.mp4`);
    expect(generation.result?.shorts[0].vtt).toBe(`${BASE}/videos/v-abc/s1.vtt`);
  });

  test("a running job has no result", async () => {
    const fetchImpl = fakeFetch(() => Response.json({ id: "v-abc", status: "running", step: "plan", updatedAt: "x" }));
    const generation = await getGeneration({ baseUrl: BASE, jobId: "v-abc", fetchImpl });
    expect(generation.result).toBeUndefined();
    expect(generation.step).toBe("plan");
  });

  test("404 from the pipeline stays 404", async () => {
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

describe("when the pipeline is not configured (no SHORTS_PIPELINE_URL, not local development)", () => {
  test("generate answers 503 「準備中」 and never calls localhost", async () => {
    const fetchImpl = fakeFetch(() => Response.json({ id: "v-abc" }));
    const object = { body: new Blob(["video"]).stream(), size: 5, httpMetadata: { contentType: "video/mp4" } };
    const res = await handleGenerate({
      projectId: "p1",
      request: post({ takeId: "take-0001" }),
      db: { projectExists: async () => true, getTake: async () => ({ id: "take-0001", project_id: "p1", number: 1, source_key: "k", status: "uploaded" as const }) },
      bucket: { get: async () => object } as any,
      env: {},
      fetchImpl,
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: NOT_CONFIGURED_MESSAGE });
    expect(NOT_CONFIGURED_MESSAGE).toBe("動画づくりの機能は準備中です");
    expect(fetchImpl.calls).toHaveLength(0);
  });

  test("polling a job answers 503 and never calls localhost", async () => {
    const fetchImpl = fakeFetch(() => Response.json(doneJob));
    const res = await handleGetGeneration({ projectId: "p1", jobId: "v-abc", request: new Request("http://app/x"), db: { projectExists: async () => true }, env: {}, fetchImpl });
    expect(res.status).toBe(503);
    expect(fetchImpl.calls).toHaveLength(0);
  });
});

describe("handleGenerate", () => {
  const take = { id: "take-0001", project_id: "p1", number: 2, source_key: "projects/p1/takes/take-0001/source", status: "uploaded" as const };
  const makeDb = (t: typeof take | null, projectExists = true) => ({ projectExists: async () => projectExists, getTake: async () => t });
  const bucketWith = (obj: unknown) => ({ get: async () => obj }) as any;

  test("unknown take returns 404 and never calls the pipeline", async () => {
    const fetchImpl = fakeFetch(() => Response.json({ id: "v-abc" }));
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: "take-0001" }), db: makeDb(null), bucket: bucketWith(null), env: LOCAL, fetchImpl });
    expect(res.status).toBe(404);
    expect(fetchImpl.calls).toHaveLength(0);
  });

  test("a take that belongs to another project returns 404", async () => {
    const fetchImpl = fakeFetch(() => Response.json({ id: "v-abc" }));
    const res = await handleGenerate({ projectId: "p2", request: post({ takeId: "take-0001" }), db: makeDb(take), bucket: bucketWith(null), env: LOCAL, fetchImpl });
    expect(res.status).toBe(404);
  });

  test("a bad takeId returns 400", async () => {
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: "x" }), db: makeDb(take), bucket: bucketWith(null), env: LOCAL });
    expect(res.status).toBe(400);
  });

  test("a missing object in R2 returns 409", async () => {
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: "take-0001" }), db: makeDb(take), bucket: bucketWith(null), env: LOCAL });
    expect(res.status).toBe(409);
  });

  test("streams the recording to the pipeline and returns the job id", async () => {
    const fetchImpl = fakeFetch(() => Response.json({ id: "v-abc" }));
    const object = { body: new Blob(["video"]).stream(), size: 5, httpMetadata: { contentType: "video/quicktime" } };
    const res = await handleGenerate({
      projectId: "p1",
      request: post({ takeId: "take-0001" }),
      db: makeDb(take),
      bucket: bucketWith(object),
      env: { SHORTS_PIPELINE_URL: "http://pipe.test:9" },
      fetchImpl,
    });
    expect(await res.json()).toEqual({ jobId: "v-abc" });
    expect(fetchImpl.calls[0].url).toBe("http://pipe.test:9/api/shorts");
    const headers = fetchImpl.calls[0].init.headers as Record<string, string>;
    expect(headers["x-filename"]).toBe("take-2.mov");
    expect(headers["content-length"]).toBe("5");
  });

  test("a pipeline failure becomes a 502 with a message", async () => {
    const fetchImpl = fakeFetch(() => new Response("boom", { status: 500 }));
    const object = { body: new Blob(["video"]).stream(), size: 5, httpMetadata: { contentType: "video/mp4" } };
    const res = await handleGenerate({ projectId: "p1", request: post({ takeId: "take-0001" }), db: makeDb(take), bucket: bucketWith(object), env: LOCAL, fetchImpl });
    expect(res.status).toBe(502);
  });
});

describe("handleGetGeneration", () => {
  test("proxies the job with absolute URLs", async () => {
    const fetchImpl = fakeFetch(() => Response.json(doneJob));
    const res = await handleGetGeneration({ projectId: "p1", jobId: "v-abc", request: new Request("http://app/x"), db: { projectExists: async () => true }, env: LOCAL, fetchImpl });
    const body = (await res.json()) as typeof doneJob;
    expect(body.result.shorts[0].file).toBe(`${BASE}/videos/v-abc/s1.mp4`);
  });

  test("unknown project returns 404", async () => {
    const res = await handleGetGeneration({ projectId: "p1", jobId: "v-abc", request: new Request("http://app/x"), db: { projectExists: async () => false }, env: LOCAL });
    expect(res.status).toBe(404);
  });
});
