import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";

// Serves rendered shorts from public/videos/ (reached through the /videos rewrite in next.config.ts). `next start` only serves public files that existed
// at build time, and on Cloud Run the files are written later (by the render job, onto the
// mounted bucket), so they are served here. Video players need byte ranges, so ranges work.
const FILE_NAME = /^[a-z0-9-]+\.(mp4|vtt)$/;
const TYPES: Record<string, string> = { mp4: "video/mp4", vtt: "text/vtt; charset=utf-8" };
const RANGE = /^bytes=(\d*)-(\d*)$/;

export function serveMediaFile(name: string, rangeHeader: string | null, root = process.cwd()): Response {
  const match = FILE_NAME.exec(name);
  if (!match) return new Response(null, { status: 404 });
  const file = path.join(root, "public", "videos", name);
  let size: number;
  try {
    size = fs.statSync(file).size;
  } catch {
    return new Response(null, { status: 404 });
  }
  // The file names carry a random video id, so knowing the URL is the permission to watch.
  const headers: Record<string, string> = {
    "content-type": TYPES[match[1]],
    "accept-ranges": "bytes",
    "access-control-allow-origin": "*",
    "cache-control": "private, max-age=3600",
  };
  let start = 0;
  let end = size - 1;
  const range = rangeHeader ? RANGE.exec(rangeHeader.trim()) : null;
  if (rangeHeader && !range) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  if (range) {
    const [, from, to] = range;
    if (from === "" && to === "") return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    if (from === "") {
      start = Math.max(0, size - Number(to)); // "bytes=-500": the last 500 bytes
    } else {
      start = Number(from);
      if (to !== "") end = Math.min(Number(to), size - 1);
    }
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    headers["content-range"] = `bytes ${start}-${end}/${size}`;
  }
  headers["content-length"] = String(end - start + 1);
  const body = size === 0 ? null : (Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream);
  return new Response(body, { status: range ? 206 : 200, headers });
}
