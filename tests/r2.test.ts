import { devR2Handler, isVideoContentType, keys, MAX_UPLOAD_BYTES, parseRange, presignGet, presignPut, resolveMediaKey, serveObject } from "../app/lib/r2.server";

const dummyEnv = {
  R2_ACCOUNT_ID: "acc123",
  R2_ACCESS_KEY_ID: "AKIDEXAMPLE",
  R2_SECRET_ACCESS_KEY: "dummysecret",
} as any;

test("鍵はプロジェクトの下に入る", () => {
  expect(keys.clip("p1", "c1", 2)).toBe("projects/p1/clips/c1/v2.mp4");
  expect(keys.source("p1", "t1")).toBe("projects/p1/takes/t1/source");
});

test("Range を読む", () => {
  expect(parseRange("bytes=0-99", 1000)).toEqual({ offset: 0, length: 100 });
  expect(parseRange("bytes=900-", 1000)).toEqual({ offset: 900, length: 100 });
  expect(parseRange("bytes=-100", 1000)).toEqual({ offset: 900, length: 100 });
  expect(parseRange(null, 1000)).toBeNull();
  expect(parseRange("bytes=2000-", 1000)).toBeNull();
  expect(parseRange("bytes=0-5000", 1000)).toEqual({ offset: 0, length: 1000 });
  expect(parseRange("nonsense", 1000)).toBeNull();
});

test("上限は2GB", () => {
  expect(MAX_UPLOAD_BYTES).toBe(2147483648);
});

describe("resolveMediaKey", () => {
  test("プロジェクトの下の鍵を返す", () => {
    expect(resolveMediaKey("p1", "takes/t1/source")).toBe("projects/p1/takes/t1/source");
  });
  test.each([
    ["", "空"],
    ["../p2/takes/t1/source", ".. で上に出る"],
    ["takes/../../p2/x", "途中の .."],
    ["takes/./x", "."],
    ["takes//x", "空の区切り"],
    ["takes%2f..%2fx", "エンコードされたスラッシュ"],
    ["%2e%2e/x", "エンコードされたドット"],
    ["takes\\x", "バックスラッシュ"],
  ])("拒む: %s (%s)", (splat) => {
    expect(resolveMediaKey("p1", splat)).toBeNull();
  });
  test("不正なプロジェクトIDは拒む", () => {
    expect(resolveMediaKey("../p2", "x")).toBeNull();
    expect(resolveMediaKey("p1/x", "y")).toBeNull();
    expect(resolveMediaKey("", "y")).toBeNull();
  });
});

describe("presign", () => {
  test("PUT の URL は正しい宛先で、署名と期限を持つ", async () => {
    const url = new URL(await presignPut(dummyEnv, "projects/p1/takes/t1/source", "video/quicktime", 3600));
    expect(url.host).toBe("acc123.r2.cloudflarestorage.com");
    expect(url.pathname).toBe("/video-factory/projects/p1/takes/t1/source");
    expect(url.searchParams.get("X-Amz-Signature")).toBeTruthy();
    expect(url.searchParams.get("X-Amz-Expires")).toBe("3600");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("content-type");
  });
  test("GET の URL は正しい宛先で、署名と期限を持つ", async () => {
    const url = new URL(await presignGet(dummyEnv, "projects/p1/clips/c1/v1.mp4", 600));
    expect(url.host).toBe("acc123.r2.cloudflarestorage.com");
    expect(url.pathname).toBe("/video-factory/projects/p1/clips/c1/v1.mp4");
    expect(url.searchParams.get("X-Amz-Signature")).toBeTruthy();
    expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
  });
  test("LOCAL_DEV=1 のときは手元の中継の URL を返す", async () => {
    const env = { LOCAL_DEV: "1", LOCAL_BASE_URL: "http://localhost:5173" } as any;
    expect(await presignPut(env, "projects/p1/x", "video/mp4", 60)).toBe("http://localhost:5173/api/dev/r2/projects/p1/x");
    expect(await presignGet(env, "projects/p1/x", 60)).toBe("http://localhost:5173/api/dev/r2/projects/p1/x");
  });
});

describe("devR2Handler", () => {
  const bucket = {} as any;
  test.each(["GET", "PUT", "DELETE", "POST", "HEAD"])("LOCAL_DEV が 1 でなければ %s は 404", async (method) => {
    for (const LOCAL_DEV of [undefined, "", "0"]) {
      const res = await devR2Handler(new Request("http://x/api/dev/r2/projects/p1/a", { method, body: method === "PUT" || method === "POST" ? "x" : undefined }), { LOCAL_DEV, BUCKET: bucket } as any, "projects/p1/a");
      expect(res.status).toBe(404);
    }
  });
});

test("Content-Type は video/ だけ通す", () => {
  for (const ok of ["video/mp4", "video/quicktime", "Video/MP4", "VIDEO/quicktime"]) expect(isVideoContentType(ok)).toBe(true);
  for (const ng of ["text/html", "", "application/octet-stream", "video/", "xvideo/mp4", " video/mp4", "video/mp4; x=1", "text/html;video/"]) expect(isVideoContentType(ng)).toBe(false);
});

test("配信するレスポンスに nosniff が付く", async () => {
  const bucket = {
    head: async () => ({ size: 3, httpMetadata: { contentType: "video/mp4" } }),
    get: async () => ({ body: new Blob(["abc"]).stream() }),
  } as any;
  const res = await serveObject(bucket, "projects/p1/a", new Request("http://x/"));
  expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
});
