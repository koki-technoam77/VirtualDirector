import { fetchSite, type Page } from "../app/lib/research/site";

// 貼り付けてもらった説明を1ページとして扱うときのURL。画面ではリンクにせず「いただいた説明」と出す
export const DESCRIPTION_URL = "about:description";
// サイトの本文は、モデルに見せる長さ（site.ts と同じ6000文字）までで持つ。段の戻り値を小さく保つため
const PAGE_CHARS = 6000;

// 調査に使うページ：読めたサイトのページ ＋ 保存してある説明（あれば）
export async function projectPages(
  project: { url: string; description: string | null },
  fetcher?: typeof fetch,
): Promise<Page[]> {
  const fetched = await fetchSite(project.url, fetcher);
  const all = project.description ? [...fetched, { url: DESCRIPTION_URL, text: project.description }] : fetched;
  return all.map(p => ({ url: p.url, text: p.text.slice(0, PAGE_CHARS) }));
}
