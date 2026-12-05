import { expect, test } from "vitest";
import { MODELS } from "../../app/lib/gemini.server";
import { normalizeTranscript, transcribe } from "../../app/lib/factory/transcribe";
import { fakeGemini } from "../fakes";

test("文字起こしは時刻順に並び、範囲外と空の行は捨てる", () => {
  const t = normalizeTranscript(
    [{ start: 5, end: 8, text: "二つ目" }, { start: 0, end: 4, text: "一つ目" },
     { start: 700, end: 705, text: "範囲外" }, { start: 9, end: 10, text: " " }], 600);
  expect(t.lines.map(l => l.text)).toEqual(["一つ目", "二つ目"]);
  expect(t.duration).toBe(600);
});
test("文字起こしは音声だけを頼み、編集役のモデルを使う", async () => {
  const g = fakeGemini([{ lines: [{ start: 0, end: 4, text: "こんにちは" }] }]);
  await transcribe(g, { uri: "files/x" }, 600);
  expect(g.calls[0].videos?.[0].transcriptOnly).toBe(true);
  expect(g.calls[0].model).toBe(MODELS.editor);
});
