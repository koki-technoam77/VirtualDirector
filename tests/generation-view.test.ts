import { describeStep, formatSeconds, isTerminal, jobIdFromSearch } from "../app/lib/generation-view";

describe("describeStep", () => {
  test("maps the fixed steps to Japanese labels", () => {
    expect(describeStep("transcribe").label).toBe("文字起こし中");
    expect(describeStep("plan").label).toBe("編集案を作成中");
    expect(describeStep("finalize").label).toBe("仕上げ中");
  });

  test("maps render steps with index and total", () => {
    expect(describeStep("render s2").label).toBe("ショート 2/3 を書き出し中");
    expect(describeStep("render s1/3").label).toBe("ショート 1/3 を書き出し中");
  });

  test("progress rises with each step", () => {
    const percents = ["transcribe", "plan", "render s1", "render s2", "render s3", "finalize"].map(s => describeStep(s).percent);
    expect(percents).toEqual([...percents].sort((a, b) => a - b));
    expect(new Set(percents).size).toBe(percents.length);
  });

  test("done is 100 percent and queued is 0", () => {
    expect(describeStep("done", "done")).toEqual({ label: "完成しました", percent: 100 });
    expect(describeStep("", "queued").percent).toBe(0);
  });

  test("unknown steps fall back to a generic label", () => {
    expect(describeStep("mystery").label).toBe("処理中");
  });
});

describe("isTerminal", () => {
  test("only done and failed stop polling", () => {
    expect(isTerminal("done")).toBe(true);
    expect(isTerminal("failed")).toBe(true);
    expect(isTerminal("queued")).toBe(false);
    expect(isTerminal("running")).toBe(false);
  });
});

describe("jobIdFromSearch", () => {
  test("reads a valid job id", () => {
    expect(jobIdFromSearch("?job=v-abc123")).toBe("v-abc123");
  });
  test("rejects missing or malformed ids", () => {
    expect(jobIdFromSearch("")).toBeNull();
    expect(jobIdFromSearch("?job=../x")).toBeNull();
  });
});

describe("formatSeconds", () => {
  test("rounds to whole seconds", () => {
    expect(formatSeconds(29.6)).toBe("30秒");
  });
});
