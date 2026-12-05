// Signed URLs carry their credentials in the query string. Strip it (and any fragment) from every URL in a text.
export function redactUrls(text: string): string {
  return text.replace(/https?:\/\/[^\s'"<>)\]]+/gi, (url) => {
    const trailing = /[.,;:!]+$/.exec(url)?.[0] ?? "";
    return url.slice(0, url.length - trailing.length).replace(/[?#].*$/, "") + trailing;
  });
}
