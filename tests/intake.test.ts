import { expect, test } from "vitest";
import { handleCreateProject, normalizeSiteUrl, passcodeMatches } from "../app/lib/intake";

const SECRET = "sesame-open";

function deps(passcode: string | undefined = SECRET) {
  const created: string[] = [];
  return { created, passcode, create: async (url: string) => { created.push(url); return "abc123"; } };
}
const jsonReq = (body: unknown) =>
  new Request("http://x/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const formReq = (fields: Record<string, string>) =>
  new Request("http://x/api/projects", { method: "POST", body: new URLSearchParams(fields) });

test("合言葉は一致したときだけ通る。合言葉が設定されていなければ、だれも通らない", async () => {
  expect(await passcodeMatches(SECRET, SECRET)).toBe(true);
  expect(await passcodeMatches("sesame-ope", SECRET)).toBe(false);
  expect(await passcodeMatches("", SECRET)).toBe(false);
  expect(await passcodeMatches(123, SECRET)).toBe(false);
  expect(await passcodeMatches("", undefined)).toBe(false);
  expect(await passcodeMatches("", "")).toBe(false);
  expect(await passcodeMatches("anything", undefined)).toBe(false);
});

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

test("JSON：正しければ { id }、合言葉が違えば 403、URLが違えば 400", async () => {
  const d = deps();
  const ok = await handleCreateProject(jsonReq({ url: "https://ex.jp/", passcode: SECRET }), d);
  expect(ok.status).toBe(201);
  expect(await ok.json()).toEqual({ id: "abc123" });
  expect(d.created).toEqual(["https://ex.jp/"]);

  expect((await handleCreateProject(jsonReq({ url: "https://ex.jp/", passcode: "no" }), d)).status).toBe(403);
  expect((await handleCreateProject(jsonReq({ url: "ex.jp", passcode: SECRET }), d)).status).toBe(400);
  expect((await handleCreateProject(new Request("http://x/", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" }), d)).status).toBe(400);
  expect(d.created).toHaveLength(1);
});

test("合言葉が違えば、URLが正しくなくても 403（URLの形は合言葉を知る人にだけ返す）", async () => {
  expect((await handleCreateProject(jsonReq({ url: "ex.jp", passcode: "no" }), deps())).status).toBe(403);
});

test("合言葉が設定されていなければ、正しい形でも 403", async () => {
  const d = deps(undefined);
  expect((await handleCreateProject(jsonReq({ url: "https://ex.jp/", passcode: "" }), d)).status).toBe(403);
  expect(d.created).toHaveLength(0);
});

test("フォーム：正しければプロジェクトの画面へ 303、違えばトップのフォームへ理由つきで戻す", async () => {
  const d = deps();
  const ok = await handleCreateProject(formReq({ url: "https://ex.jp/", passcode: SECRET }), d);
  expect(ok.status).toBe(303);
  expect(ok.headers.get("Location")).toBe("/app/p/abc123");

  const wrong = await handleCreateProject(formReq({ url: "https://ex.jp/", passcode: "no" }), d);
  expect(wrong.status).toBe(303);
  expect(wrong.headers.get("Location")).toBe("/?error=passcode#start");

  const badUrl = await handleCreateProject(formReq({ url: "ex.jp", passcode: SECRET }), d);
  expect(badUrl.headers.get("Location")).toBe("/?error=url#start");
});

test("作るのに失敗したら、JSON は 500、フォームは理由つきで戻す", async () => {
  const failing = { passcode: SECRET, create: async () => { throw new Error("D1 down"); } };
  expect((await handleCreateProject(jsonReq({ url: "https://ex.jp/", passcode: SECRET }), failing)).status).toBe(500);
  const form = await handleCreateProject(formReq({ url: "https://ex.jp/", passcode: SECRET }), failing);
  expect(form.headers.get("Location")).toBe("/?error=server#start");
});
