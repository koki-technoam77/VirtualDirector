import { totalScore } from "../app/lib/types";
const s = (score: 1|2|3|4|5) => ({ criterion: "x", score, reason: "", fix: "" });
test("合計点は平均×20の四捨五入", () => {
  expect(totalScore([s(5), s(5)])).toBe(100);
  expect(totalScore([s(3), s(4), s(4)])).toBe(73);
  expect(totalScore([s(1)])).toBe(20);
});
