import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { readJob, readResult } from "@/lib/pipeline";
import { VIDEO_ID } from "@/lib/videos";

export const FILE_NAME = /^[a-z0-9-]+\.(mp4|vtt)$/;
const TYPES: Record<string, string> = { mp4: "video/mp4", vtt: "text/vtt; charset=utf-8" };

// "bytes=a-b", "bytes=a-", "bytes=-n". null = no/invalid range, "unsatisfiable" = 416.
export function parseRange(header: string | null, size: number): { start: number; end: number } | "unsatisfiable" | null {
  const m = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number;
  let end: number;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0) return "unsatisfiable";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return "unsatisfiable";
  return { start, end };
}

export function serveJobFile(
  request: Request,
  id: string,
  name: string,
  headers: Record<string, string>,
  root = process.cwd(),
): Response {
  const notFound = () => new Response("Not found", { status: 404, headers });
  if (!VIDEO_ID.test(id) || !FILE_NAME.test(name) || !name.startsWith(`${id}-`)) return notFound();
  if (!readJob(id, root)) return notFound();
  // The exact name must be one of this job's own recorded shorts.
  const owned = readResult(id, root)?.shorts.some((s) => name === `${id}-${s.id}.mp4` || name === `${id}-${s.id}.vtt`);
  if (!owned) return notFound();
  const file = path.join(root, "public", "videos", name);
  let size: number;
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return notFound();
    size = st.size;
  } catch {
    return notFound();
  }
  const base = {
    ...headers,
    "content-type": TYPES[name.split(".").pop() as string],
    "accept-ranges": "bytes",
  };
  const range = parseRange(request.headers.get("range"), size);
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { ...base, "content-range": `bytes */${size}` } });
  }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  const body = size === 0 ? null : (Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream);
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      ...base,
      "content-length": String(size === 0 ? 0 : end - start + 1),
      ...(range ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
    },
  });
}
