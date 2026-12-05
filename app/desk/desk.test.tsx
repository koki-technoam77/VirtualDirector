import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/llm", () => ({ chat: vi.fn() }));

import DeskLayout from "./layout";
import NewStoryPage from "./new/page";
import { AngleList } from "./new/angle-list";
import { pickAngleAction, proposeAnglesAction } from "./new/actions";
import { chat } from "@/lib/llm";
import { getProposal } from "@/lib/proposals";

// Drafts are written under process.cwd(); point it at a temp dir so tests never touch content/.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "desk-test-"));
beforeEach(() => {
  vi.spyOn(process, "cwd").mockReturnValue(tmp);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const fd = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const transcript = "We cannot afford it.\nBut we try.";
const reply = (quotes: string[]) =>
  JSON.stringify({
    angles: quotes.map((q, i) => ({ headline: `h${i}`, opening: `o${i}`, leadQuote: q, leavesOut: "l" })),
  });

describe("desk gating", () => {
  it("is not found when disabled", () => {
    vi.stubEnv("DESK_ENABLED", "");
    expect(() => DeskLayout({ children: null })).toThrow();
  });
  it("renders when enabled", () => {
    vi.stubEnv("DESK_ENABLED", "1");
    expect(() => DeskLayout({ children: null })).not.toThrow();
  });
});

describe("new story page", () => {
  it("shows transcript, interviewee and propose button", () => {
    const html = renderToStaticMarkup(<NewStoryPage />);
    expect(html).toContain('name="transcript"');
    expect(html).toContain('name="interviewee"');
    expect(html).toContain("Propose angles");
  });
});

describe("AngleList", () => {
  it("shows each part and offers pick only for verified quotes, without the transcript", () => {
    const base = { headline: "H", opening: "O", leadQuote: "Q", leavesOut: "L" };
    const html = renderToStaticMarkup(
      <AngleList
        angles={[{ ...base, quoteVerified: true }, { ...base, quoteVerified: false }]}
        proposalId="p1"
        pickAction={pickAngleAction}
      />,
    );
    expect(html.match(/Pick this angle/g)).toHaveLength(1);
    expect(html).toContain('name="proposalId"');
    expect(html).not.toContain('name="leadQuote"');
    expect(html).not.toContain('name="transcript"');
    expect(html).toContain("quote not verified");
    expect(html).toContain("Leaves out: L");
  });
});

describe("proposeAnglesAction", () => {
  it("proposes nothing and stores nothing for empty fields", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    const r = await proposeAnglesAction(null, fd({ transcript: " ", interviewee: "Ann" }));
    expect(r?.ok).toBe(false);
    expect(chat).not.toHaveBeenCalled();
  });
  it("returns three angles and holds the transcript on the server", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    vi.mocked(chat).mockResolvedValue(reply(["We cannot afford it.", "But we try.", "nope"]));
    const r = await proposeAnglesAction(null, fd({ transcript, interviewee: "Ann" }));
    expect(r?.ok && r.angles).toHaveLength(3);
    if (!r?.ok) throw new Error("expected angles");
    expect(JSON.stringify(r)).not.toContain("afford it.\\nBut");
    expect(getProposal(r.proposalId)?.transcript).toBe(transcript);
  });
  it("reports the retry message when the AI fails", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    vi.mocked(chat).mockRejectedValue(new Error("down"));
    const r = await proposeAnglesAction(null, fd({ transcript: "some text", interviewee: "Ann" }));
    expect(r && !r.ok && r.error).toMatch(/try again/i);
  });
  it("creates no files in the content store when proposing", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    const dir = path.join(process.cwd(), "content", "transcripts");
    const before = fs.existsSync(dir) ? fs.readdirSync(dir).length : 0;
    vi.mocked(chat).mockResolvedValue(reply(["a", "b", "c"]));
    await proposeAnglesAction(null, fd({ transcript: "a b c", interviewee: "Ann" }));
    expect(fs.existsSync(dir) ? fs.readdirSync(dir).length : 0).toBe(before);
  });
});

describe("pickAngleAction", () => {
  it("saves a verified pick and refuses an unverified one", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    vi.mocked(chat).mockResolvedValue(reply(["We cannot afford it.", "We can", "But we try."]));
    const r = await proposeAnglesAction(null, fd({ transcript, interviewee: "Ann" }));
    if (!r?.ok) throw new Error("expected angles");
    vi.mocked(chat).mockResolvedValueOnce(
      JSON.stringify({
        headline: "Hard Times",
        summary: "One sentence.",
        body: "Body.",
        quotes: ["We cannot afford it.", "But we try."],
      }),
    );
    let digest = "";
    try {
      await pickAngleAction(null, fd({ proposalId: r.proposalId, angleIndex: "0" }));
    } catch (e) {
      digest = (e as { digest?: string }).digest ?? "";
    }
    expect(digest).toContain("NEXT_REDIRECT");
    const saved = fs.readdirSync(path.join(tmp, "content", "articles"));
    expect(saved).toHaveLength(1);
    expect(digest).toContain(`/desk/drafts/${saved[0].replace(".json", "")}`);
    const article = JSON.parse(fs.readFileSync(path.join(tmp, "content", "articles", saved[0]), "utf8"));
    expect(article).toMatchObject({ status: "draft", consent: false, interviewee: "Ann", body: "Body." });
    expect(article.quotes).toHaveLength(2);
    const bad = await pickAngleAction(null, fd({ proposalId: r.proposalId, angleIndex: "1" }));
    expect(bad?.ok).toBe(false);
  });
  it("shows a retry message and saves nothing when the AI draft fails", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    vi.mocked(chat).mockResolvedValueOnce(reply(["We cannot afford it.", "But we try.", "We cannot"]));
    const r = await proposeAnglesAction(null, fd({ transcript, interviewee: "Ann" }));
    if (!r?.ok) throw new Error("expected angles");
    const dir = path.join(tmp, "content", "articles");
    const before = fs.existsSync(dir) ? fs.readdirSync(dir).length : 0;
    vi.mocked(chat).mockRejectedValueOnce(new Error("down"));
    const res = await pickAngleAction(null, fd({ proposalId: r.proposalId, angleIndex: "0" }));
    expect(res?.ok).toBe(false);
    expect(res?.message).toMatch(/could not be written.*try again/i);
    expect(fs.existsSync(dir) ? fs.readdirSync(dir).length : 0).toBe(before);
  });
  it("refuses a missing, blank or malformed angle index and writes nothing", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    vi.mocked(chat).mockResolvedValue(reply(["We cannot afford it.", "But we try.", "We cannot"]));
    const r = await proposeAnglesAction(null, fd({ transcript, interviewee: "Ann" }));
    if (!r?.ok) throw new Error("expected angles");
    const count = () => {
      const dir = path.join(tmp, "content", "articles");
      return fs.existsSync(dir) ? fs.readdirSync(dir).length : 0;
    };
    const before = count();
    const tDir = path.join(tmp, "content", "transcripts");
    const tBefore = fs.existsSync(tDir) ? fs.readdirSync(tDir).length : 0;
    const inputs: Record<string, string>[] = [
      { proposalId: r.proposalId },
      { proposalId: r.proposalId, angleIndex: "" },
      { proposalId: r.proposalId, angleIndex: "   " },
      { proposalId: r.proposalId, angleIndex: "abc" },
      { proposalId: r.proposalId, angleIndex: "-1" },
      { proposalId: r.proposalId, angleIndex: "1.5" },
      { proposalId: r.proposalId, angleIndex: "9" },
    ];
    for (const input of inputs) {
      const res = await pickAngleAction(null, fd(input));
      expect(res?.ok).toBe(false);
    }
    expect(count()).toBe(before);
    expect(fs.existsSync(tDir) ? fs.readdirSync(tDir).length : 0).toBe(tBefore);
  });
  it("refuses an unknown proposal id", async () => {
    vi.stubEnv("DESK_ENABLED", "1");
    const r = await pickAngleAction(null, fd({ proposalId: "nope", angleIndex: "0" }));
    expect(r?.ok).toBe(false);
  });
});
