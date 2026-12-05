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

const htmlRes = (body: string, url = "") => {
  const r = new Response(body, { headers: { "content-type": "text/html" } });
  if (url) Object.defineProperty(r, "url", { value: url });
  return r;
};

test("転送されたら、転送先のホストを基準にリンクをたどり、Page.url にも転送先を残す", async () => {
  const fetcher = async (u: any) => {
    const s = String(u);
    if (s === "https://ex.jp/") return htmlRes(`<main>${"本文".repeat(50)}<a href="/a">a</a></main>`, "https://www.ex.jp/");
    return htmlRes(`<main>${"頁".repeat(50)}</main>`, s);
  };
  const pages = await fetchSite("https://ex.jp/", fetcher as typeof fetch);
  expect(pages.map(p => p.url)).toEqual(["https://www.ex.jp/", "https://www.ex.jp/a"]);
});
test.each(["http://localhost/", "http://169.254.169.254/", "http://10.0.0.5/", "ftp://ex.jp/", "file:///etc/passwd",
  "http://[::1]/", "http://foo.internal/", "http://192.168.1.1/", "http://172.20.0.1/"])("危ないURLは取りに行かず空を返す: %s", async (url) => {
  let called = 0;
  const fetcher = async () => { called++; return htmlRes("<main>x</main>"); };
  expect(await fetchSite(url, fetcher as typeof fetch)).toEqual([]);
  expect(called).toBe(0);
});
test("転送先が内部のホストなら、そのページは捨てる", async () => {
  const fetcher = async () => htmlRes("<main>x</main>", "http://127.0.0.1/admin");
  expect(await fetchSite("https://ex.jp/", fetcher as typeof fetch)).toEqual([]);
});
test("大きすぎる本文は上限で打ち切る（全部は溜めない）", async () => {
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) { pulled++; c.enqueue(new TextEncoder().encode("a".repeat(100_000))); },
  });
  const fetcher = async () => new Response(stream, { headers: { "content-type": "text/html" } });
  const pages = await fetchSite("https://ex.jp/", fetcher as typeof fetch);
  expect(pages).toHaveLength(1);
  expect(pages[0].text.length).toBeGreaterThan(1_000_000);
  expect(pages[0].text.length).toBeLessThanOrEqual(2_000_000);
  expect(pulled).toBeLessThan(40);
});
test("時間切れで落ちた取得は飛ばす。取得には打ち切りの合図を付ける", async () => {
  const signals: unknown[] = [];
  const fetcher = async (u: any, init?: RequestInit) => {
    signals.push(init?.signal);
    if (String(u).endsWith("/slow")) throw new DOMException("timed out", "TimeoutError");
    return htmlRes(`<main>${"本文".repeat(50)}<a href="/slow">s</a><a href="/ok">o</a></main>`);
  };
  const pages = await fetchSite("https://ex.jp/", fetcher as typeof fetch);
  expect(pages.some(p => p.url.endsWith("/slow"))).toBe(false);
  expect(pages.some(p => p.url.endsWith("/ok"))).toBe(true);
  expect(signals.every(s => s instanceof AbortSignal)).toBe(true);
});
