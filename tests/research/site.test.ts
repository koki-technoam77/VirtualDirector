import { expect, test } from "vitest";
import { extractText, fetchSite, isTooThin, pickLinks, profileSite } from "../../app/lib/research/site";
import { fakeGemini } from "../fakes";

test("本文だけを取り出す", () => {
  expect(extractText("<nav>メニュー</nav><main><p>診療時間</p><script>x()</script></main><footer>c</footer>")).toBe("診療時間");
});
test("リンクは同じホストだけ、重複なし、上限まで", () => {
  const html = '<a href="/a">a</a><a href="https://ex.jp/a">a</a><a href="https://other.jp/b">b</a><a href="/c">c</a>';
  expect(pickLinks(html, "https://ex.jp/", 9)).toEqual(["https://ex.jp/a", "https://ex.jp/c"]);
  expect(pickLinks(html, "https://ex.jp/", 1)).toHaveLength(1);
});
test("読むのは合わせて10ページまで。取得を断られたページは飛ばす", async () => {
  const links = Array.from({ length: 30 }, (_, i) => `<a href="/p${i}">x</a>`).join("");
  const fetcher = async (u: any) => String(u).endsWith("/p3") ? new Response("", { status: 403 })
    : new Response(`<main>${"本文".repeat(50)}${links}</main>`, { headers: { "content-type": "text/html" } });
  const pages = await fetchSite("https://ex.jp/", fetcher as typeof fetch);
  expect(pages.length).toBeLessThanOrEqual(10);
  expect(pages.some(p => p.url.endsWith("/p3"))).toBe(false);
});
test("文章がほとんど無いサイトは、薄いと判定する", () => {
  expect(isTooThin([{ url: "https://ex.jp/", text: "ようこそ" }])).toBe(true);
  expect(isTooThin([{ url: "https://ex.jp/", text: "あ".repeat(400) }])).toBe(false);
});
test("プロフィールの事実のうち、引用がサイトに無いものは捨てる", async () => {
  const pages = [{ url: "https://ex.jp/", text: "当院は平日20時まで診療しています。" }];
  const g = fakeGemini([{ industry: "歯科", area: "渋谷", summary: "s", facts: [
    { claim: "夜8時まで", sourceUrl: "https://ex.jp/", sourceQuote: "平日20時まで診療しています" },
    { claim: "無痛", sourceUrl: "https://ex.jp/", sourceQuote: "無痛治療を保証します" } ] }]);
  const p = await profileSite(g, pages);
  expect(p.facts.map(f => f.claim)).toEqual(["夜8時まで"]);
  expect(g.calls[0].text).toContain("平日20時まで");
});
