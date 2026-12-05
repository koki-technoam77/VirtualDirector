import { createHash, timingSafeEqual } from "node:crypto";
import dns from "node:dns/promises";
import https from "node:https";
import net from "node:net";
import { Readable } from "node:stream";

export const TOKEN_HEADER = "x-pipeline-token";
export const MAX_REDIRECTS = 3;
export const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;
export const UNAUTHORIZED_MESSAGE = "A valid x-pipeline-token header is required to start a job.";

const sha = (v: string) => createHash("sha256").update(v).digest();

// No PIPELINE_TOKEN set: open (local mode). Otherwise constant-time comparison.
type Env = Record<string, string | undefined>;
export function isAuthorized(request: Request, env: Env = process.env): boolean {
  const expected = env.PIPELINE_TOKEN;
  if (!expected) return true;
  const given = request.headers.get(TOKEN_HEADER) ?? "";
  return timingSafeEqual(sha(given), sha(expected));
}

// Adds PUBLIC_BASE_URL in front of a relative path when configured.
export function absoluteUrl(p: string, env: Env = process.env): string {
  const base = env.PUBLIC_BASE_URL?.trim();
  if (!base || /^https?:\/\//.test(p)) return p;
  return `${base.replace(/\/+$/, "")}${p}`;
}

const IPV6_GROUPS = 8;

// Expands an IPv6 literal to eight 16-bit groups (handles "::" and a dotted IPv4 tail).
function expandIPv6(ip: string): number[] | null {
  let text = ip.split("%")[0];
  const tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    if (!net.isIPv4(tail[1])) return null;
    const [a, b, c, d] = tail[1].split(".").map(Number);
    text = text.slice(0, -tail[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? IPV6_GROUPS - head.length - rest.length : 0;
  if (fill < 0) return null;
  const groups = [...head, ...Array<string>(fill).fill("0"), ...rest].map((g) => parseInt(g, 16));
  return groups.length === IPV6_GROUPS && groups.every((g) => Number.isInteger(g)) ? groups : null;
}

export function isPrivateAddress(address: string): boolean {
  const ip = address.replace(/^\[|\]$/g, "").toLowerCase();
  if (net.isIPv6(ip)) {
    const g = expandIPv6(ip);
    if (!g) return true;
    const embedsV4 =
      g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0) || // mapped / compatible
      (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)); // NAT64
    if (embedsV4 && !(g.slice(0, 7).every((x) => x === 0) && g[7] <= 1)) {
      return isPrivateAddress(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
    }
  }
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) || a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    return ip === "::" || ip === "::1" || /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip);
  }
  return false;
}

export type PullRequest = { sourceUrl: string; filename: string; title?: string; terms?: string[] };

export function parsePullBody(body: unknown): { ok: true; value: PullRequest } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.sourceUrl !== "string" || !b.sourceUrl.trim()) return { ok: false, error: "sourceUrl is required." };
  if (typeof b.filename !== "string" || !b.filename.trim()) return { ok: false, error: "filename is required." };
  const err = checkUrlSyntax(b.sourceUrl);
  if (err) return { ok: false, error: err };
  const terms = Array.isArray(b.terms) ? b.terms.filter((t): t is string => typeof t === "string") : undefined;
  return {
    ok: true,
    value: {
      sourceUrl: b.sourceUrl.trim(),
      filename: b.filename.trim(),
      ...(typeof b.title === "string" && b.title.trim() ? { title: b.title.trim() } : {}),
      ...(terms ? { terms } : {}),
    },
  };
}

// Never echoes the URL: it may carry a signature.
export function checkUrlSyntax(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return "sourceUrl is not a valid URL.";
  }
  if (u.protocol !== "https:") return "sourceUrl must use https.";
  if (isPrivateAddress(u.hostname) || /^localhost$|\.localhost$|\.local$|\.internal$/i.test(u.hostname)) {
    return "sourceUrl points to a private or local address.";
  }
  return null;
}

export type Resolver = (host: string) => Promise<string[]>;
const defaultResolver: Resolver = async (host) => (await dns.lookup(host, { all: true })).map((a) => a.address);

// Rejects as soon as the signal aborts, even if the promise never settles.
function withSignal<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const fail = () => reject(new Error("aborted"));
    if (signal.aborted) return fail();
    signal.addEventListener("abort", fail, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", fail));
  });
}

// Validates the host and returns the one address the connection must use.
async function checkHost(
  u: URL,
  resolve: Resolver,
  signal?: AbortSignal,
): Promise<{ error: string } | { address: string }> {
  const syntax = checkUrlSyntax(u.toString());
  if (syntax) return { error: syntax };
  const literal = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(literal)) return { address: literal };
  try {
    const addrs = await withSignal(resolve(u.hostname), signal);
    if (addrs.length === 0 || addrs.some(isPrivateAddress)) return { error: "sourceUrl points to a private or local address." };
    return { address: addrs[0] };
  } catch {
    return { error: "The recording link could not be resolved." };
  }
}

type PinnedInit = { redirect: "manual"; signal?: AbortSignal; address: string };
type PinnedFetch = (url: URL, init: PinnedInit) => Promise<Response>;

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

// Default transport: connects only to the validated address (TLS name still comes from the URL).
const pinnedFetch: PinnedFetch = (url, { signal, address }) =>
  new Promise<Response>((resolve, reject) => {
    const family = net.isIPv6(address) ? 6 : 4;
    const req = https.request(
      url,
      {
        method: "GET",
        signal,
        lookup: ((_h: string, opts: { all?: boolean }, cb: (...a: unknown[]) => void) =>
          opts?.all ? cb(null, [{ address, family }]) : cb(null, address, family)) as never,
      },
      (res) => {
        const headers = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
        }
        const status = res.statusCode ?? 0;
        if (NULL_BODY_STATUSES.has(status)) {
          res.resume();
          return resolve(new Response(null, { status, headers }));
        }
        resolve(new Response(Readable.toWeb(res) as ReadableStream, { status, headers }));
      },
    );
    req.on("error", reject);
    req.end();
  });

export type Download = { ok: true; body: ReadableStream; size: number | null; contentType: string } | { ok: false; error: string };

// Opens the recording; follows at most MAX_REDIRECTS redirects, checking every hop.
export async function openRecording(
  sourceUrl: string,
  deps: { fetch?: PinnedFetch | typeof fetch; resolve?: Resolver; signal?: AbortSignal } = {},
): Promise<Download> {
  const doFetch = (deps.fetch ?? pinnedFetch) as PinnedFetch;
  const resolve = deps.resolve ?? defaultResolver;
  let current = new URL(sourceUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const checked = await checkHost(current, resolve, deps.signal);
    if ("error" in checked) return { ok: false, error: checked.error };
    let res: Response;
    try {
      res = await doFetch(current, { redirect: "manual", signal: deps.signal, address: checked.address });
    } catch {
      return { ok: false, error: "The recording could not be downloaded." };
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel().catch(() => undefined);
      if (!location) return { ok: false, error: "The recording link redirected without a target." };
      if (hop === MAX_REDIRECTS) return { ok: false, error: "The recording link redirected too many times." };
      try {
        current = new URL(location, current);
      } catch {
        return { ok: false, error: "The recording link redirected to an invalid address." };
      }
      continue;
    }
    if (!res.ok || !res.body) {
      await res.body?.cancel().catch(() => undefined);
      return { ok: false, error: `The recording could not be downloaded (status ${res.status}).` };
    }
    const len = res.headers.get("content-length");
    return {
      ok: true,
      body: res.body,
      size: len !== null && /^\d+$/.test(len) ? Number(len) : null,
      contentType: res.headers.get("content-type")?.split(";")[0].trim() ?? "",
    };
  }
  return { ok: false, error: "The recording link redirected too many times." };
}
