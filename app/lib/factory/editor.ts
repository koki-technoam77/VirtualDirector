import type { Gemini } from "../gemini.server";
import { MODELS } from "../gemini.server";
import type { Moment, PlaybookRule, Recipe, Rubric, Transcript } from "../types";
import { checkCaptions, validateRecipe } from "./recipe";

const MOMENT_COUNT = 3;

const MOMENTS_SCHEMA = {
  type: "object",
  properties: {
    moments: {
      type: "array",
      items: {
        type: "object",
        properties: {
          slot: { type: "integer", enum: [1, 2, 3] },
          topic: { type: "string" },
          windowStart: { type: "number" },
          windowEnd: { type: "number" },
        },
        required: ["slot", "topic", "windowStart", "windowEnd"],
      },
    },
  },
  required: ["moments"],
};

const RECIPE_SCHEMA = {
  type: "object",
  properties: {
    clip: { type: "string" },
    version: { type: "integer" },
    title: { type: "string" },
    segments: {
      type: "array",
      items: {
        type: "object",
        properties: { start: { type: "number" }, end: { type: "number" } },
        required: ["start", "end"],
      },
    },
    captions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          start: { type: "number" },
          end: { type: "number" },
          text: { type: "string" },
          emphasis: { type: "array", items: { type: "string" } },
        },
        required: ["start", "end", "text"],
      },
    },
    crop: {
      type: "object",
      properties: { aspect: { type: "string", enum: ["9:16"] }, x_offset: { type: "number" } },
      required: ["aspect", "x_offset"],
    },
  },
  required: ["clip", "version", "title", "segments", "captions", "crop"],
};

function transcriptText(t: Transcript): string {
  return t.lines.map(l => `[${l.start}〜${l.end}秒] ${l.text}`).join("\n");
}

function rubricText(r: Rubric): string {
  return r.criteria.map(c => `- ${c.name}：${c.good}`).join("\n");
}

function momentProblems(moments: Moment[], duration: number): string[] {
  const problems: string[] = [];
  if (moments.length !== MOMENT_COUNT) problems.push(`場面が${moments.length}つです。ちょうど${MOMENT_COUNT}つにしてください。`);
  const slots = moments.map(m => m.slot).sort();
  if (slots.join(",") !== "1,2,3") problems.push("slot は1、2、3を1つずつ使ってください。");
  for (const m of moments) {
    if (!(m.windowStart >= 0 && m.windowStart < m.windowEnd && m.windowEnd <= duration)) {
      problems.push(`slot ${m.slot} の範囲（${m.windowStart}〜${m.windowEnd}秒）が、動画の長さ（${duration}秒）の中に収まっていません。`);
    }
  }
  return problems;
}

// 素材の場面を3つ選ぶ。ノウハウ帳は受け取らない（編集だけを変えて比べるため）。
export async function selectMoments(gemini: Gemini, transcript: Transcript, rubric: Rubric): Promise<Moment[]> {
  const system = "あなたは短尺動画の編集者です。長い撮影素材の文字起こしから、縦型の短い動画に向く場面を選びます。";
  const text = [
    `次の文字起こし（動画の長さ ${transcript.duration}秒）から、短い動画にできる場面をちょうど${MOMENT_COUNT}つ選んでください。`,
    "それぞれ slot（1〜3）、topic（話題）、windowStart と windowEnd（元動画の秒）を返してください。",
    "場面は20〜60秒の動画に編集できる話のまとまりを含み、範囲は動画の長さの中に収めてください。",
    "",
    "採点基準（この基準で高く評価される場面を選ぶ）：",
    rubricText(rubric),
    "",
    "文字起こし：",
    transcriptText(transcript),
  ].join("\n");

  let problems: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = attempt === 0 ? text
      : `${text}\n\n前回の答えには次の問題がありました。直して、もう一度答えてください。\n${problems.map(p => `- ${p}`).join("\n")}`;
    const reply = await gemini.json<{ moments: Moment[] }>({ model: MODELS.editor, system, text: prompt, schema: MOMENTS_SCHEMA });
    problems = momentProblems(reply.moments, transcript.duration);
    if (problems.length === 0) return [...reply.moments].sort((a, b) => a.slot - b.slot);
  }
  throw new Error(`場面の選び直しでも問題が残りました: ${problems.join(" / ")}`);
}

// 1版目の編集レシピを作る。使えない場合は、問題を添えて1回だけ作り直させる。
export async function draftRecipe(gemini: Gemini, args: {
  moment: Moment; transcript: Transcript; rubric: Rubric; rules: PlaybookRule[]; clipId: string;
}): Promise<Recipe> {
  const { moment, transcript, rubric, rules, clipId } = args;
  const editRules = rules.filter(r => r.target === "edit");
  const system = "あなたは短尺動画の編集者です。元動画のどの区間を、どの順に使うかを決める「編集レシピ」を作ります。";
  const text = [
    `次の場面（話題：${moment.topic}、元動画の ${moment.windowStart}〜${moment.windowEnd}秒）から、縦型（9:16）の短い動画の編集レシピを作ってください。`,
    "",
    "守ること：",
    "- 区間（segments）は元動画の秒で指定します。合計は20〜60秒。区間どうしは元動画の上で重ねません。",
    "- 字幕（captions）は、書き出したクリップの中の秒で指定します。字幕は、話した言葉だけで作ります。文字起こしにない言葉は書きません。言いよどみは抜いてかまいません。",
    "- 字幕はクリップの長さの中に収め、互いに重ねず、空にしません。",
    "- 見出し（title）は20文字以内。crop は aspect を 9:16、x_offset を 0〜1 にします。",
    `- clip は "${clipId}"、version は 1 にします。`,
    "",
    "採点基準（この基準で高く評価されるように編集する）：",
    rubricText(rubric),
    ...(editRules.length > 0 ? ["", "ノウハウ帳の編集向けの学び：", ...editRules.map(r => `- ${r.text}`)] : []),
    "",
    "文字起こし：",
    transcriptText(transcript),
  ].join("\n");

  const ask = async (prompt: string): Promise<Recipe> => {
    const r = await gemini.json<Recipe>({ model: MODELS.editor, system, text: prompt, schema: RECIPE_SCHEMA });
    return { ...r, clip: clipId, version: 1 };
  };
  const check = (r: Recipe) => [...validateRecipe(r, transcript.duration), ...checkCaptions(r, transcript)];

  const first = await ask(text);
  let problems = check(first);
  if (problems.length === 0) return first;

  const second = await ask(`${text}\n\n前回のレシピには次の問題がありました。直して、もう一度作ってください。\n${problems.map(p => `- ${p}`).join("\n")}`);
  problems = check(second);
  if (problems.length === 0) return second;
  throw new Error(`レシピの作り直しでも問題が残りました: ${problems.join(" / ")}`);
}
