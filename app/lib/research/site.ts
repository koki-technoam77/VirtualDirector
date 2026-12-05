import type { Gemini } from "../gemini.server";
import { MODELS } from "../gemini.server";
import type { SiteProfile } from "../types";
import { quoteExists } from "./facts";

export type Page = { url: string; text: string };

const MAX_PAGES = 10;
const THIN_CHARS = 400;
const PROMPT_CHARS_PER_PAGE = 6000;
const SKIP_EXT = /\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4|mov|docx?|xlsx?)$/i;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

// script・style・nav・footer などを除いた本文
export function extractText(html: string): string {
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|nav|footer|noscript|svg|template)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<\/?(p|div|section|article|main|header|li|ul|ol|br|h[1-6]|tr|td|th|table|dd|dt|dl)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "");
  return decodeEntities(stripped)
    .split("\n").map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

// 同じホストのリンクだけ、重複なし
export function pickLinks(html: string, baseUrl: string, max: number): string[] {
  const base = new URL(baseUrl);
  const seen = new Set<string>([base.href.replace(/#.*$/, "")]);
  const out: string[] = [];
  for (const m of html.matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    if (out.length >= max) break;
    let u: URL;
    try { u = new URL(decodeEntities(m[1] ?? m[2] ?? "").trim(), base); } catch { continue; }
    if (u.protocol !== "http:" && u.protocol !== "https:") continue;
    if (u.host !== base.host || SKIP_EXT.test(u.pathname)) continue;
    u.hash = "";
    if (seen.has(u.href)) continue;
    seen.add(u.href);
    out.push(u.href);
  }
  return out;
}

// 全ページ合わせて400文字に満たない
export function isTooThin(pages: Page[]): boolean {
  return pages.reduce((n, p) => n + p.text.replace(/\s/g, "").length, 0) < THIN_CHARS;
}

const FETCH_TIMEOUT_MS = 8000;
const MAX_BODY_BYTES = 2_000_000;

// 内部・自分自身を指しそうなURLは取りに行かない（DNS は引かない）
function isAllowedUrl(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (h === "localhost" || /\.(localhost|local|internal)$/.test(h)) return false;
  const v4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 127 || a === 10 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) return false;
  }
  if (h.startsWith("[")) {
    const v6 = h.slice(1, -1);
    if (v6 === "::1" || v6 === "::" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6)) return false;
    const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isAllowedUrl(`http://${mapped[1]}/`);
  }
  return true;
}

// 上限のバイト数までだけ読む。超えたら読むのをやめ、そこまでを返す。
async function readCapped(res: Response): Promise<string> {
  if (!res.body) return (await res.text()).slice(0, MAX_BODY_BYTES);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < MAX_BODY_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  if (total >= MAX_BODY_BYTES) await reader.cancel().catch(() => {});
  const all = new Uint8Array(Math.min(total, MAX_BODY_BYTES));
  let off = 0;
  for (const c of chunks) {
    const part = c.subarray(0, all.length - off);
    all.set(part, off);
    off += part.length;
    if (off >= all.length) break;
  }
  return new TextDecoder().decode(all);
}

async function getHtml(url: string, fetcher: typeof fetch): Promise<{ html: string; finalUrl: string } | null> {
  if (!isAllowedUrl(url)) return null;
  try {
    const res = await fetcher(url, { redirect: "follow", headers: { Accept: "text/html" }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return null;
    const finalUrl = res.url || url;
    if (!isAllowedUrl(finalUrl)) return null;
    const type = res.headers.get("content-type") ?? "";
    if (type && !/html/i.test(type)) return null;
    return { html: await readCapped(res), finalUrl };
  } catch {
    return null;
  }
}

// トップ + リンク先、合わせて10ページまで。取得できなかったページは飛ばす。
export async function fetchSite(url: string, fetcher: typeof fetch = (...a) => fetch(...a)): Promise<Page[]> {
  const top = await getHtml(url, fetcher);
  if (top === null) return [];
  const pages: Page[] = [{ url: top.finalUrl, text: extractText(top.html) }];
  // 転送先のホストを基準にする。断られるページがあるので、候補は多めに取って10ページに届くまで試す
  for (const link of pickLinks(top.html, top.finalUrl, MAX_PAGES * 3)) {
    if (pages.length >= MAX_PAGES) break;
    const got = await getHtml(link, fetcher);
    if (got === null) continue;
    pages.push({ url: got.finalUrl, text: extractText(got.html) });
  }
  return pages;
}

const PROFILE_SCHEMA = {
  type: "object",
  properties: {
    industry: { type: "string" },
    area: { type: "string" },
    summary: { type: "string" },
    facts: {
      type: "array",
      items: {
        type: "object",
        properties: { claim: { type: "string" }, sourceUrl: { type: "string" }, sourceQuote: { type: "string" } },
        required: ["claim", "sourceUrl", "sourceQuote"],
      },
    },
  },
  required: ["industry", "area", "summary", "facts"],
};

// サイトを読んで、業種・地域・要約・事実を取り出す。引用がサイトに無い事実は捨てる。
export async function profileSite(gemini: Gemini, pages: Page[]): Promise<SiteProfile> {
  const body = pages.map(p => `# ${p.url}\n${p.text.slice(0, PROMPT_CHARS_PER_PAGE)}`).join("\n\n");
  const profile = await gemini.json<SiteProfile>({
    model: MODELS.editor,
    system: "あなたは店舗・医院のサイトを読む調査役です。サイトに書かれていることだけを使い、推測や一般論は足しません。",
    text:
      "次のサイトの本文を読み、業種（industry）、地域（area）、事業の要約（summary）、動画の台本に使える事実（facts）を返してください。\n" +
      "facts の各項目は、claim（事実を一文で）、sourceUrl（その事実が載っているページのURL）、" +
      "sourceQuote（本文からそのまま抜き出した一続きの文。言い換えない）を持ちます。本文に無いことは facts に入れないでください。\n\n" + body,
    schema: PROFILE_SCHEMA,
  });
  return { ...profile, facts: profile.facts.filter(f => quoteExists(f.sourceQuote, pages)) };
}
