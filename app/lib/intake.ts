// POST /api/projects の受け付け。ランディングページのフォーム（通常の送信）と JSON の両方を受ける。
// 画面からも読むので、サーバー専用のものは import しない。

export const INTAKE_ERRORS = {
  passcode: "合言葉が違います。もう一度入れてください。",
  url: "URLは https:// から始まる形で入れてください。",
  server: "始められませんでした。時間をおいて、もう一度お試しください。",
} as const;
export type IntakeError = keyof typeof INTAKE_ERRORS;

const MAX_URL_LENGTH = 2000;

export function normalizeSiteUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed) || trimmed.length > MAX_URL_LENGTH) return null;
  try {
    const u = new URL(trimmed);
    return u.hostname ? u.href : null;
  } catch {
    return null;
  }
}

async function sha256(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
}

// 長さを揃えるために両方をハッシュしてから、全バイトを比べる（途中で抜けない）。
// 合言葉が設定されていなければ、だれも通さない。
export async function passcodeMatches(given: unknown, expected: string | undefined): Promise<boolean> {
  if (!expected || typeof given !== "string") return false;
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

type Deps = { passcode: string | undefined; create: (url: string) => Promise<string> };

export async function handleCreateProject(request: Request, deps: Deps): Promise<Response> {
  const isJson = (request.headers.get("Content-Type") ?? "").toLowerCase().includes("application/json");
  const fail = (error: IntakeError, status: number) =>
    isJson
      ? Response.json({ error: INTAKE_ERRORS[error] }, { status })
      : new Response(null, { status: 303, headers: { Location: `/?error=${error}#start` } });

  let fields: { url?: unknown; passcode?: unknown } | null;
  if (isJson) {
    fields = (await request.json().catch(() => null)) as typeof fields;
  } else {
    const form = await request.formData().catch(() => null);
    fields = form ? { url: form.get("url"), passcode: form.get("passcode") } : null;
  }
  if (!fields || typeof fields !== "object") return Response.json({ error: "url と passcode が必要です" }, { status: 400 });

  if (!(await passcodeMatches(fields.passcode, deps.passcode))) return fail("passcode", 403);
  const url = normalizeSiteUrl(fields.url);
  if (!url) return fail("url", 400);

  let id: string;
  try {
    id = await deps.create(url);
  } catch (e) {
    console.error("create project failed:", e);
    return fail("server", 500);
  }
  return isJson
    ? Response.json({ id }, { status: 201 })
    : new Response(null, { status: 303, headers: { Location: `/app/p/${id}` } });
}
