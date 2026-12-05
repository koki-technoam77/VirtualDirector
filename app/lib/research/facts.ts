import type { Gemini } from "../gemini.server";
import { MODELS } from "../gemini.server";
import type { ScriptLine } from "../types";
import type { Page } from "./site";
import { timed } from "./timing";

export const VERIFY_TIMEOUT_MS = 90_000;

const norm = (s: string) => s.replace(/[\s\p{P}\p{S}]/gu, "");

// 引用が、空白と句読点を除いて、サイトの本文にひと続きで現れるか
export function quoteExists(quote: string, pages: Page[]): boolean {
  const q = norm(quote);
  if (!q) return false;
  return pages.some(p => norm(p.text).includes(q));
}

// 事実の文のうち、引用が無いもの・引用がサイトに無いものを外す（プログラムで行う）
export function dropUnsupported(script: ScriptLine[], pages: Page[]): { kept: ScriptLine[]; dropped: ScriptLine[] } {
  const kept: ScriptLine[] = [];
  const dropped: ScriptLine[] = [];
  for (const line of script) {
    const ok = !line.factual || (!!line.sourceQuote && quoteExists(line.sourceQuote, pages));
    (ok ? kept : dropped).push(line);
  }
  return { kept, dropped };
}

const VERDICT_SCHEMA = {
  type: "object",
  properties: {
    verdicts: {
      type: "array",
      items: {
        type: "object",
        properties: { index: { type: "integer" }, supported: { type: "boolean" } },
        required: ["index", "supported"],
      },
    },
  },
  required: ["verdicts"],
};

// 2段で確かめる。1) dropUnsupported  2) 残った事実の文が、引用から言える範囲を超えていないかを評価役が判定
export async function verifyScript(gemini: Gemini, script: ScriptLine[], pages: Page[], deadlineAt?: number): Promise<{ kept: ScriptLine[]; dropped: ScriptLine[] }> {
  const first = dropUnsupported(script, pages);
  const factual = first.kept.filter(l => l.factual);
  if (factual.length === 0) return first;

  const items = factual.map((l, index) => `${index}. 台本の文：${l.text}\n   引用：${l.sourceQuote}`).join("\n");
  const { verdicts } = await timed("verify", () => gemini.json<{ verdicts: { index: number; supported: boolean }[] }>({
    model: MODELS.judge,
    system: "あなたは事実確認の担当です。台本の文が、添えられた引用から言える範囲に収まっているかだけを判定します。",
    text:
      "各項目について、台本の文が引用に書かれていることだけを述べていれば supported を true、" +
      "引用に無い断定（程度・保証・数字・範囲の言い過ぎ）を含むなら false にしてください。index は項目の番号です。\n\n" + items,
    schema: VERDICT_SCHEMA,
    timeoutMs: VERIFY_TIMEOUT_MS,
    deadlineAt,
  }));
  // 判定が返らなかった項目は、確かめられなかったので外す
  const supported = new Set(verdicts.filter(v => v.supported).map(v => v.index));
  const rejected = new Set(factual.filter((_, i) => !supported.has(i)));
  return {
    kept: first.kept.filter(l => !rejected.has(l)),
    dropped: [...first.dropped, ...first.kept.filter(l => rejected.has(l))],
  };
}
