import { expect, test } from "vitest";
import { createDb } from "../app/lib/db.server";
import type { Proposal } from "../app/lib/types";
import { fakeD1 } from "./fake-d1";

const proposal = (id: string): Proposal => ({ id, title: `案${id}`, why: "w", criteria: ["hook"], talkingPoints: ["a"], script: [] });

async function twoProjects() {
  const db = createDb(fakeD1());
  await db.createProject({ id: "A", url: "https://a.example/" });
  await db.createProject({ id: "B", url: "https://b.example/" });
  await db.replaceProposals("A", ["a1", "a2", "a3"].map(proposal));
  await db.replaceProposals("B", ["b1", "b2", "b3"].map(proposal));
  return db;
}
const chosen = async (db: ReturnType<typeof createDb>, projectId: string) =>
  (await db.listProposals(projectId)).filter(p => p.chosen).map(p => p.id);

test("提案を選ぶと、そのプロジェクトでは選んだものだけが立ち、ほかのプロジェクトの選択はそのまま", async () => {
  const db = await twoProjects();
  expect(await db.chooseProposal("b2")).toBe("B");

  expect(await db.chooseProposal("a1")).toBe("A");
  expect(await chosen(db, "A")).toEqual(["a1"]);
  expect(await chosen(db, "B")).toEqual(["b2"]);

  expect(await db.chooseProposal("a3")).toBe("A");
  expect(await chosen(db, "A")).toEqual(["a3"]);
  expect(await chosen(db, "B")).toEqual(["b2"]);
});

test("無い提案を選ぶと null を返し、何も変えない", async () => {
  const db = await twoProjects();
  await db.chooseProposal("a2");
  expect(await db.chooseProposal("nope")).toBeNull();
  expect(await chosen(db, "A")).toEqual(["a2"]);
});

test("調査のやり直しは、指定した状態のときだけ通り、2回目は false", async () => {
  const db = createDb(fakeD1());
  await db.createProject({ id: "P", url: "https://p.example/" });
  await db.setProjectStep("P", "提案を作る");
  await db.markFailed("P", "「提案を作る」の途中で止まりました。");

  expect(await db.restartResearch("P", "needs_description")).toBe(false);
  expect((await db.getProject("P"))?.status).toBe("failed");

  expect(await db.restartResearch("P", "failed")).toBe(true);
  const p = await db.getProject("P");
  expect([p?.status, p?.step, p?.error]).toEqual(["researching", null, null]);

  expect(await db.restartResearch("P", "failed")).toBe(false);
  expect(await db.restartResearch("missing", "failed")).toBe(false);
});

test("提案の入れ替えは古い提案を消し、順番を保ち、プロジェクトを proposed にする。ほかのプロジェクトには触れない", async () => {
  const db = await twoProjects();
  await db.chooseProposal("a1");
  await db.markFailed("A", "x");

  await db.replaceProposals("A", ["n1", "n2", "n3"].map(proposal));
  const a = await db.listProposals("A");
  expect(a.map(p => [p.id, p.chosen])).toEqual([["n1", false], ["n2", false], ["n3", false]]);
  const project = await db.getProject("A");
  expect([project?.status, project?.step, project?.error]).toEqual(["proposed", null, null]);
  expect((await db.listProposals("B")).map(p => p.id)).toEqual(["b1", "b2", "b3"]);
});

test("状態の読み出し：保存済みの採点基準が無い業種は手書きの基準。調査中は採点基準を返さない", async () => {
  const db = await twoProjects();
  await db.saveSiteProfile("A", { industry: "歯科", area: "", summary: "", facts: [] });
  const state = await db.getProjectState("A");
  expect(state?.rubric?.source).toBe("handwritten");
  expect(state?.rubric?.benchmarks).toEqual([]);

  await db.createProject({ id: "C", url: "https://c.example/" });
  expect((await db.getProjectState("C"))?.rubric).toBeNull();
  expect(await db.getProjectState("missing")).toBeNull();
});
