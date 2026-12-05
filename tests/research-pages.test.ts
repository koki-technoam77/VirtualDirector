import { expect, test } from "vitest";
import { createDb } from "../app/lib/db.server";
import { DESCRIPTION_URL, projectPages } from "../workers/research-pages";
import { fakeD1 } from "./fake-d1";

const DESCRIPTION = "世田谷区の歯科医院です。平日は20時まで診療しています。";
// サイトを読めない（どのページも取れない）fetch
const unreachable = (async () => { throw new Error("unreachable"); }) as unknown as typeof fetch;

test("貼り付けた説明は保存され、調査が失敗してやり直しても、サイトの代わりのページとして使われる", async () => {
  const db = createDb(fakeD1());
  await db.createProject({ id: "P", url: "https://p.example/" });
  await db.markNeedsDescription("P");

  expect(await db.submitDescription("P", DESCRIPTION)).toBe(true);
  expect((await db.getProject("P"))?.status).toBe("researching");

  await db.markFailed("P", "「サイトを読む」の途中で止まりました。");
  expect(await db.restartResearch("P", "failed")).toBe(true);

  const project = await db.getProject("P");
  expect(project?.description).toBe(DESCRIPTION);
  const pages = await projectPages(project!, unreachable);
  expect(pages).toEqual([{ url: DESCRIPTION_URL, text: DESCRIPTION }]);
});

test("説明は、説明を待っているときだけ受け付ける", async () => {
  const db = createDb(fakeD1());
  await db.createProject({ id: "P", url: "https://p.example/" });
  expect(await db.submitDescription("P", DESCRIPTION)).toBe(false);
  expect((await db.getProject("P"))?.description).toBeNull();
});

test("説明が無ければ、読めたページだけを返す。各ページは6000文字まで", async () => {
  const html = `<html><body><p>${"あ".repeat(7000)}</p></body></html>`;
  const site = (async () => new Response(html, { headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
  const pages = await projectPages({ url: "https://p.example/", description: null }, site);
  expect(pages).toHaveLength(1);
  expect(pages[0].url).toBe("https://p.example/");
  expect(pages[0].text).toHaveLength(6000);
});

test("画面が読む状態には、貼り付けた説明を含めない", async () => {
  const db = createDb(fakeD1());
  await db.createProject({ id: "P", url: "https://p.example/" });
  await db.markNeedsDescription("P");
  await db.submitDescription("P", DESCRIPTION);
  const state = await db.getProjectState("P");
  expect(JSON.stringify(state)).not.toContain("世田谷区の歯科医院");
  expect(state?.project).not.toHaveProperty("description");
});
