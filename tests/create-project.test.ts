import { handleCreateProject, parseSiteUrl } from "../app/lib/create-project.server";

const formRequest = (fields: Record<string, string>, method = "POST") =>
  new Request("http://app/api/projects", { method, ...(method === "POST" ? { body: new URLSearchParams(fields) } : {}) });

const makeDb = () => {
  const created: Array<{ id: string; url: string }> = [];
  const failed: Array<{ id: string; message: string }> = [];
  return {
    created,
    failed,
    async createProject(args: { id: string; url: string }) { created.push(args); },
    async markFailed(id: string, message: string) { failed.push({ id, message }); },
  };
};

const makeWorkflow = (fail = false) => {
  const started: Array<{ id?: string; params: { projectId: string } }> = [];
  return {
    started,
    async create(options: { id?: string; params: { projectId: string } }) {
      if (fail) throw new Error("boom");
      started.push(options);
    },
  };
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
    const res = await handleCreateProject({ request: formRequest({ url: "https://example.com", passcode: "x" }), db, env: {}, workflow: makeWorkflow(), newId: () => "p-1" });
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("/app/p/p-1");
    expect(db.created).toEqual([{ id: "p-1", url: "https://example.com/" }]);
  });

  test("rejects an invalid URL without writing", async () => {
    const db = makeDb();
    const res = await handleCreateProject({ request: formRequest({ url: "nope" }), db, env: {}, workflow: makeWorkflow() });
    expect(res.status).toBe(400);
    expect(db.created).toEqual([]);
  });

  test("enforces the passcode only when configured", async () => {
    const db = makeDb();
    const env = { CREATE_PASSCODE: "secret" };
    const workflow = makeWorkflow();
    const bad = await handleCreateProject({ request: formRequest({ url: "https://example.com", passcode: "wrong" }), db, env, workflow });
    expect(bad.status).toBe(403);
    const good = await handleCreateProject({ request: formRequest({ url: "https://example.com", passcode: "secret" }), db, env, workflow });
    expect(good.status).toBe(303);
  });

  test("starts the research workflow with the project id", async () => {
    const db = makeDb();
    const workflow = makeWorkflow();
    await handleCreateProject({ request: formRequest({ url: "https://example.com" }), db, env: {}, workflow, newId: () => "p-2" });
    expect(workflow.started).toEqual([{ id: "p-2", params: { projectId: "p-2" } }]);
    expect(db.failed).toEqual([]);
  });

  test("marks the project failed but still redirects when the workflow cannot start", async () => {
    const db = makeDb();
    const res = await handleCreateProject({ request: formRequest({ url: "https://example.com" }), db, env: {}, workflow: makeWorkflow(true), newId: () => "p-3" });
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("/app/p/p-3");
    expect(db.failed).toHaveLength(1);
    expect(db.failed[0].id).toBe("p-3");
    expect(db.failed[0].message).toMatch(/調査を始められませんでした/);
  });

  test("ignores the old INTAKE_PASSCODE name", async () => {
    const res = await handleCreateProject({
      request: formRequest({ url: "https://example.com", passcode: "x" }), db: makeDb(), env: { INTAKE_PASSCODE: "secret" } as never, workflow: makeWorkflow(),
    });
    expect(res.status).toBe(303);
  });

  test("rejects non-POST requests", async () => {
    const res = await handleCreateProject({ request: formRequest({}, "GET"), db: makeDb(), env: {}, workflow: makeWorkflow() });
    expect(res.status).toBe(405);
  });
});
