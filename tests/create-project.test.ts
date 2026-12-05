import { handleCreateProject, parseSiteUrl } from "../app/lib/create-project.server";

const formRequest = (fields: Record<string, string>, method = "POST") =>
  new Request("http://app/api/projects", { method, ...(method === "POST" ? { body: new URLSearchParams(fields) } : {}) });

const makeDb = () => {
  const created: Array<{ id: string; url: string }> = [];
  return { created, async createProject(args: { id: string; url: string }) { created.push(args); } };
};

describe("parseSiteUrl", () => {
  test("accepts http and https only", () => {
    expect(parseSiteUrl("https://example.com")).toBe("https://example.com/");
    expect(parseSiteUrl("ftp://example.com")).toBeNull();
    expect(parseSiteUrl("javascript:alert(1)")).toBeNull();
    expect(parseSiteUrl("")).toBeNull();
    expect(parseSiteUrl(undefined)).toBeNull();
  });
});

describe("handleCreateProject", () => {
  test("creates a project and redirects to its page", async () => {
    const db = makeDb();
    const res = await handleCreateProject({ request: formRequest({ url: "https://example.com", passcode: "x" }), db, env: {}, newId: () => "p-1" });
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("/app/p/p-1");
    expect(db.created).toEqual([{ id: "p-1", url: "https://example.com/" }]);
  });

  test("rejects an invalid URL without writing", async () => {
    const db = makeDb();
    const res = await handleCreateProject({ request: formRequest({ url: "nope" }), db, env: {} });
    expect(res.status).toBe(400);
    expect(db.created).toEqual([]);
  });

  test("enforces the passcode only when configured", async () => {
    const db = makeDb();
    const env = { INTAKE_PASSCODE: "secret" };
    const bad = await handleCreateProject({ request: formRequest({ url: "https://example.com", passcode: "wrong" }), db, env });
    expect(bad.status).toBe(403);
    const good = await handleCreateProject({ request: formRequest({ url: "https://example.com", passcode: "secret" }), db, env });
    expect(good.status).toBe(303);
  });

  test("rejects non-POST requests", async () => {
    const res = await handleCreateProject({ request: formRequest({}, "GET"), db: makeDb(), env: {} });
    expect(res.status).toBe(405);
  });
});
