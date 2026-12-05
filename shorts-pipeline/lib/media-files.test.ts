import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { serveMediaFile } from "@/lib/media-files";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "media-files-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
fs.mkdirSync(path.join(root, "public", "videos"), { recursive: true });
fs.writeFileSync(path.join(root, "public", "videos", "v-1-s1.mp4"), "0123456789");

describe("rendered file serving", () => {
  it("serves the whole file with its type", async () => {
    const r = serveMediaFile("v-1-s1.mp4", null, root);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("video/mp4");
    expect(r.headers.get("accept-ranges")).toBe("bytes");
    expect(await r.text()).toBe("0123456789");
  });

  it("serves byte ranges, including open-ended and suffix ranges", async () => {
    const mid = serveMediaFile("v-1-s1.mp4", "bytes=2-4", root);
    expect(mid.status).toBe(206);
    expect(mid.headers.get("content-range")).toBe("bytes 2-4/10");
    expect(await mid.text()).toBe("234");
    expect(await serveMediaFile("v-1-s1.mp4", "bytes=7-", root).text()).toBe("789");
    expect(await serveMediaFile("v-1-s1.mp4", "bytes=-2", root).text()).toBe("89");
  });

  it("refuses ranges past the end, unknown files and names that are not a rendered file", () => {
    expect(serveMediaFile("v-1-s1.mp4", "bytes=20-", root).status).toBe(416);
    expect(serveMediaFile("v-2-s1.mp4", null, root).status).toBe(404);
    expect(serveMediaFile("..%2Fsecret.mp4", null, root).status).toBe(404);
    expect(serveMediaFile("v-1-s1.json", null, root).status).toBe(404);
  });
});
