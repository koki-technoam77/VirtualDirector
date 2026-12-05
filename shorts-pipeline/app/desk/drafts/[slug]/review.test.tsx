import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DraftPage from "./page";
import PublishedPage from "../../published/[slug]/page";
import { publishAction, unpublishAction } from "./review-actions";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "review-page-"));
const slug = "rp-1";
const art = {
  slug, title: "T", summary: "S", body: "B", quotes: ["But we try.", "We can"], interviewee: "Ann", angle: "a",
  status: "draft", consent: false, createdAt: "2026-12-05T00:00:00.000Z", publishedAt: "",
};
const file = path.join(tmp, "content/articles", `${slug}.json`);
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
// Server actions redirect on success; capture the redirect target.
const redirected = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const d = String((e as { digest?: string }).digest ?? "");
    if (d.startsWith("NEXT_REDIRECT")) return d.split(";")[2];
    throw e;
  }
  return undefined;
};
const params = () => ({ params: Promise.resolve({ slug }) });

beforeEach(() => {
  vi.spyOn(process, "cwd").mockReturnValue(tmp);
  vi.stubEnv("DESK_ENABLED", "1");
  fs.mkdirSync(path.join(tmp, "content/articles"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "content/transcripts"), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(art));
  fs.writeFileSync(path.join(tmp, "content/transcripts", `${slug}.txt`), "We cannot afford it.\nBut we try.");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("review UI and actions", () => {
  it("shows the checklist with an unticked consent box and the bad quote", async () => {
    const html = renderToStaticMarkup(await DraftPage(params()));
    expect(html).toContain("checklist");
    expect(html).toContain("the interviewee agreed to be published");
    expect(html).not.toMatch(/type="checkbox"[^>]*checked=""/);
    expect(html).toContain("Quote 2");
    expect(html).toContain("[done]");
    expect(html).toContain("[missing]");
  });
  it("does not publish with an unverified quote or without consent", async () => {
    const r = await publishAction(null, fd({ slug, consent: "on" }));
    expect(r?.ok).toBe(false);
    expect(r?.missing[0]).toContain("Quote 2");
    expect(JSON.parse(fs.readFileSync(file, "utf8")).status).toBe("draft");
    fs.writeFileSync(file, JSON.stringify({ ...art, quotes: ["But we try."] }));
    const noConsent = await publishAction(null, fd({ slug }));
    expect(noConsent?.missing).toHaveLength(1);
  });
  it("publishes, the draft page is then 404, and unpublish restores the draft", async () => {
    fs.writeFileSync(file, JSON.stringify({ ...art, quotes: ["But we try."] }));
    const pub = await redirected(publishAction(null, fd({ slug, consent: "on" })));
    expect(pub).toBe(`/desk/published/${slug}?done=published`);
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toMatchObject({ status: "published", consent: true });
    await expect(DraftPage(params())).rejects.toThrow();
    const sp = (done: string) => ({ ...params(), searchParams: Promise.resolve({ done }) });
    const pubHtml = renderToStaticMarkup(await PublishedPage(sp("published")));
    expect(pubHtml).toContain("Unpublish");
    expect(pubHtml).toContain("Published. The article is now on the public site.");
    expect((await publishAction(null, fd({ slug, consent: "on" })))?.ok).toBe(false);
    const un = await redirected(unpublishAction(null, fd({ slug })));
    expect(un).toBe(`/desk/drafts/${slug}?done=unpublished`);
    expect(JSON.parse(fs.readFileSync(file, "utf8")).status).toBe("draft");
    const draftHtml = renderToStaticMarkup(await DraftPage({ ...params(), searchParams: Promise.resolve({ done: "unpublished" }) }));
    expect(draftHtml).toContain("Unpublished. The article is a draft again.");
    await expect(PublishedPage(params())).rejects.toThrow();
  });
  it("refuses when the desk is disabled", async () => {
    vi.stubEnv("DESK_ENABLED", "");
    expect((await publishAction(null, fd({ slug, consent: "on" })))?.message).toContain("could not be found");
    expect((await unpublishAction(null, fd({ slug })))?.ok).toBe(false);
    await expect(PublishedPage(params())).rejects.toThrow();
  });
});
