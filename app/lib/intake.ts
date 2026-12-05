// POST /api/projects の受け付け。ランディングページのフォーム（通常の送信）と JSON の両方を受ける。
// 画面からも読むので、サーバー専用のものは import しない。

export const INTAKE_ERRORS = {
  url: "URLは https:// から始まる形で入れてください。",
  server: "始められませんでした。時間をおいて、もう一度お試しください。",
} as const;
export type IntakeError = keyof typeof INTAKE_ERRORS;

// /?error=... のコードを画面の文に変える。in だと __proto__ などの継承したキーに当たるので、自分のキーだけ見る
export function intakeErrorMessage(code: string | null): string | null {
  return code && Object.hasOwn(INTAKE_ERRORS, code) ? INTAKE_ERRORS[code as IntakeError] : null;
}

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

type Deps = { create: (url: string) => Promise<string> };

export async function handleCreateProject(request: Request, deps: Deps): Promise<Response> {
  const isJson = (request.headers.get("Content-Type") ?? "").toLowerCase().includes("application/json");
  const fail = (error: IntakeError, status: number) =>
    isJson
      ? Response.json({ error: INTAKE_ERRORS[error] }, { status })
      : new Response(null, { status: 303, headers: { Location: `/?error=${error}#start` } });

  let fields: { url?: unknown } | null;
  if (isJson) {
    fields = (await request.json().catch(() => null)) as typeof fields;
  } else {
    const form = await request.formData().catch(() => null);
    fields = form ? { url: form.get("url") } : null;
  }
  if (!fields || typeof fields !== "object") return Response.json({ error: "url が必要です" }, { status: 400 });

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
