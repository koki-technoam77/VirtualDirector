import { expect, test } from "vitest";
import { buildFfmpegArgs, clipDuration, type RenderJob } from "../../container/src/ffmpeg-args";

const job: RenderJob = { sourceUrl: "https://r2/src", outputUrl: "https://r2/out", sourceWidth: 1920, sourceHeight: 1080,
  recipe: { clip: "c1", version: 1, title: "t", captions: [], crop: { aspect: "9:16", x_offset: 0.5 },
            segments: [{ start: 312.4, end: 318.9 }, { start: 95, end: 121.5 }] } };

test("長さは区間の合計", () => { expect(clipDuration(job.recipe.segments)).toBeCloseTo(33.0); });
test("区間ごとに入力を開き、レシピの順でつなぐ", () => {
  const a = buildFfmpegArgs(job, "/tmp/c.ass", "/tmp/o.mp4");
  expect(a.filter(x => x === "-i")).toHaveLength(2);
  expect(a.indexOf("312.4")).toBeLessThan(a.indexOf("95"));
  expect(a.join(" ")).toContain("concat=n=2");
  expect(a.join(" ")).toContain("1080:1920");
  expect(a.at(-1)).toBe("/tmp/o.mp4");
});
test("横位置は x_offset から決まる（0=左端、1=右端）", () => {
  const crop = (x: number) => buildFfmpegArgs({ ...job, recipe: { ...job.recipe, crop: { aspect: "9:16", x_offset: x } } }, "/a.ass", "/o.mp4")
    .join(" ").match(/crop=(\d+):(\d+):(\d+):(\d+)/)!;
  expect(crop(0)[3]).toBe("0");
  expect(crop(1)[3]).toBe(String(1920 - Number(crop(1)[1])));
  expect(crop(0.5)[1]).toBe("606");
});
