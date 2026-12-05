import { handleRestartResearch, type ResearchStarter } from "../app/lib/research-start.server";
import type { ProjectRow } from "../app/lib/db.server";

const makeDeps = (status: ProjectRow["status"] | null, opts: { restartOk?: boolean; fail?: boolean } = {}) => {
  const created: Array<{ id?: string; params: { projectId: string; description?: string } }> = [];
  const failed: string[] = [];
  const workflow: ResearchStarter = {
    async create(o) {
      if (opts.fail) throw new Error("boom");
      created.push(o);
    },
  };
  const db = {
    async getProject() { return status ? ({ id: "p", status } as ProjectRow) : null; },
    async restartResearch() { return opts.restartOk ?? true; },
    async markFailed(_id: string, message: string) { failed.push(message); },
  };
  return { created, failed, workflow, db };
};
const post = (body: unknown) => new Request("http://app/x", { method: "POST", body: JSON.stringify(body) });
const run = (deps: ReturnType<typeof makeDeps>, request: Request) =>
  handleRestartResearch({ request, db: deps.db, workflow: deps.workflow, projectId: "p", instanceId: "p-r1" });

describe("handleRestartResearch", () => {
  test("restarts with the pasted description", async () => {
    const deps = makeDeps("needs_description");
    const res = await run(deps, post({ description: " 説明 " }));
    expect(res.status).toBe(202);
    expect(deps.created).toEqual([{ id: "p-r1", params: { projectId: "p", description: "説明" } }]);
  });
  test("needs_description without a description is rejected", async () => {
    const deps = makeDeps("needs_description");
    expect((await run(deps, post({}))).status).toBe(400);
    expect(deps.created).toEqual([]);
  });
  test("failed restarts without a description", async () => {
    const deps = makeDeps("failed");
    expect((await run(deps, post({}))).status).toBe(202);
    expect(deps.created[0].params).toEqual({ projectId: "p" });
  });
  test("404 for unknown project, 409 when not restartable or already restarted", async () => {
    expect((await run(makeDeps(null), post({}))).status).toBe(404);
    expect((await run(makeDeps("proposed"), post({}))).status).toBe(409);
    expect((await run(makeDeps("failed", { restartOk: false }), post({}))).status).toBe(409);
  });
  test("workflow start failure marks the project failed", async () => {
    const deps = makeDeps("failed", { fail: true });
    expect((await run(deps, post({}))).status).toBe(500);
    expect(deps.failed).toHaveLength(1);
  });
});
