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

async function getHtml(url: string, fetcher: typeof fetch): Promise<string | null> {
  try {
    const res = await fetcher(url, { redirect: "follow", headers: { Accept: "text/html" } });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (type && !/html/i.test(type)) return null;
    return await res.text();
  } catch {
    return null;
  }
}

// トップ + リンク先、合わせて10ページまで。取得できなかったページは飛ばす。
export async function fetchSite(url: string, fetcher: typeof fetch = (...a) => fetch(...a)): Promise<Page[]> {
  const topHtml = await getHtml(url, fetcher);
  if (topHtml === null) return [];
  const pages: Page[] = [{ url, text: extractText(topHtml) }];
  // 断られるページがあるので、候補は多めに取って10ページに届くまで試す
  for (const link of pickLinks(topHtml, url, MAX_PAGES * 3)) {
    if (pages.length >= MAX_PAGES) break;
    const html = await getHtml(link, fetcher);
    if (html === null) continue;
    pages.push({ url: link, text: extractText(html) });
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
