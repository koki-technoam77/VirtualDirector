import { expect, test } from "vitest";
import { handleCreateProject, intakeErrorMessage, normalizeSiteUrl } from "../app/lib/intake";

function deps() {
  const created: string[] = [];
  return { created, create: async (url: string) => { created.push(url); return "abc123"; } };
}
const jsonReq = (body: unknown) =>
  new Request("http://x/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const formReq = (fields: Record<string, string>) =>
  new Request("http://x/api/projects", { method: "POST", body: new URLSearchParams(fields) });

test("URLは http(s):// で始まるものだけ受ける", () => {
  expect(normalizeSiteUrl(" https://ex.jp/ ")).toBe("https://ex.jp/");
  expect(normalizeSiteUrl("HTTP://ex.jp")).toBe("http://ex.jp/");
  expect(normalizeSiteUrl("ex.jp")).toBeNull();
  expect(normalizeSiteUrl("ftp://ex.jp")).toBeNull();
  expect(normalizeSiteUrl("javascript:alert(1)")).toBeNull();
  expect(normalizeSiteUrl("https://")).toBeNull();
  expect(normalizeSiteUrl(42)).toBeNull();
  expect(normalizeSiteUrl("https://ex.jp/" + "a".repeat(3000))).toBeNull();
});

test("JSON：正しければ { id }、URLが違えば 400", async () => {
  const d = deps();
  const ok = await handleCreateProject(jsonReq({ url: "https://ex.jp/" }), d);
  expect(ok.status).toBe(201);
  expect(await ok.json()).toEqual({ id: "abc123" });
  expect(d.created).toEqual(["https://ex.jp/"]);

  expect((await handleCreateProject(jsonReq({ url: "ex.jp" }), d)).status).toBe(400);
  expect((await handleCreateProject(jsonReq({}), d)).status).toBe(400);
  expect((await handleCreateProject(new Request("http://x/", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" }), d)).status).toBe(400);
  expect(d.created).toHaveLength(1);
});

test("フォーム：正しければプロジェクトの画面へ 303、違えばトップのフォームへ理由つきで戻す", async () => {
  const d = deps();
  const ok = await handleCreateProject(formReq({ url: "https://ex.jp/" }), d);
  expect(ok.status).toBe(303);
  expect(ok.headers.get("Location")).toBe("/app/p/abc123");

  const badUrl = await handleCreateProject(formReq({ url: "ex.jp" }), d);
  expect(badUrl.status).toBe(303);
  expect(badUrl.headers.get("Location")).toBe("/?error=url#start");
  expect(d.created).toHaveLength(1);
});

test("作るのに失敗したら、JSON は 500、フォームは理由つきで戻す", async () => {
  const failing = { create: async () => { throw new Error("D1 down"); } };
  expect((await handleCreateProject(jsonReq({ url: "https://ex.jp/" }), failing)).status).toBe(500);
  const form = await handleCreateProject(formReq({ url: "https://ex.jp/" }), failing);
  expect(form.headers.get("Location")).toBe("/?error=server#start");
});

test("トップに戻ってきた理由のコードは、決まったものだけ文に変える（継承したキーは無視）", () => {
  expect(intakeErrorMessage("url")).toBe("URLは https:// から始まる形で入れてください。");
  expect(intakeErrorMessage("server")).toContain("始められませんでした");
  for (const code of ["__proto__", "constructor", "toString", "hasOwnProperty", "nope", "", null]) {
    expect(intakeErrorMessage(code)).toBeNull();
  }
});
