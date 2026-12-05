import { MAX_SOURCE_SECONDS, buildPrepArgs, parseProbe, parseSilences } from "../../container/src/prep-parse";

describe("parseProbe", () => {
  it("reads duration and size of the first video stream", () => {
    const json = JSON.stringify({
      streams: [{ codec_type: "audio" }, { codec_type: "video", width: 1920, height: 1080 }],
      format: { duration: "40.021000" },
    });
    expect(parseProbe(json)).toEqual({ durationSec: 40.021, width: 1920, height: 1080 });
  });

  it("swaps width and height for a phone video rotated by 90 degrees", () => {
    const json = JSON.stringify({
      streams: [{ codec_type: "video", width: 1920, height: 1080, side_data_list: [{ rotation: -90 }] }],
      format: { duration: "10" },
    });
    expect(parseProbe(json)).toMatchObject({ width: 1080, height: 1920 });
  });

  it("also understands the older rotate tag", () => {
    const json = JSON.stringify({
      streams: [{ codec_type: "video", width: 1920, height: 1080, tags: { rotate: "270" } }],
      format: { duration: "10" },
    });
    expect(parseProbe(json)).toMatchObject({ width: 1080, height: 1920 });
  });

  it("throws when there is no video stream or no duration", () => {
    expect(() => parseProbe(JSON.stringify({ streams: [{ codec_type: "audio" }], format: { duration: "3" } }))).toThrow();
    expect(() => parseProbe(JSON.stringify({ streams: [{ codec_type: "video", width: 1, height: 1 }], format: {} }))).toThrow();
  });
});

describe("parseSilences", () => {
  it("pairs silence_start and silence_end lines", () => {
    const stderr = [
      "[silencedetect @ 0x1] silence_start: 12.5",
      "[silencedetect @ 0x1] silence_end: 14.51 | silence_duration: 2.01",
      "[silencedetect @ 0x1] silence_start: 30",
      "[silencedetect @ 0x1] silence_end: 31.2 | silence_duration: 1.2",
    ].join("\n");
    expect(parseSilences(stderr, 40)).toEqual([{ start: 12.5, end: 14.51 }, { start: 30, end: 31.2 }]);
  });

  it("closes a silence that runs to the end of the file", () => {
    expect(parseSilences("[silencedetect @ 0x1] silence_start: 38.4", 40)).toEqual([{ start: 38.4, end: 40 }]);
  });

  it("clamps a negative start to zero and returns [] for no silence", () => {
    expect(parseSilences("silence_start: -0.02\nsilence_end: 1 | silence_duration: 1.02", 40)).toEqual([{ start: 0, end: 1 }]);
    expect(parseSilences("nothing here", 40)).toEqual([]);
  });
});

describe("buildPrepArgs", () => {
  const args = buildPrepArgs("https://src.test/a", "/tmp/p.mp4", "/tmp/a.m4a");
  const joined = args.join(" ");

  it("reads the source once and writes proxy, audio and a null silence output", () => {
    expect(args.filter((a) => a === "-i")).toHaveLength(1);
    expect(args).toContain("/tmp/p.mp4");
    expect(args).toContain("/tmp/a.m4a");
    expect(args.at(-1)).toBe("-");
  });

  it("uses the shared silence constants and a 360 high proxy", () => {
    expect(joined).toContain("silencedetect=noise=-35dB:d=0.45");
    expect(joined).toContain("scale=-2:360");
  });

  it("limits the maximum length to 15 minutes", () => {
    expect(MAX_SOURCE_SECONDS).toBe(900);
  });
});
