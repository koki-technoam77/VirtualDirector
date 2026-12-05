import type { Gemini } from "../gemini.server";
import { MODELS } from "../gemini.server";
import type { Moment, PlaybookRule, Recipe, Rubric, Segment, Silence, Transcript } from "../types";
import { captionsFor } from "./captions";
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

// モデルが返すのは区間と文言だけ。字幕は返させず、コードが文字起こしから作る。
const RECIPE_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    hook: { type: "string" },
    description: { type: "string" },
    emphasis: { type: "array", items: { type: "string" } },
    cautions: { type: "array", items: { type: "string" } },
    segments: {
      type: "array",
      items: {
        type: "object",
        properties: { start: { type: "number" }, end: { type: "number" } },
        required: ["start", "end"],
      },
    },
    crop: {
      type: "object",
      properties: { aspect: { type: "string", enum: ["9:16"] }, x_offset: { type: "number" } },
      required: ["aspect", "x_offset"],
    },
  },
  required: ["segments", "title", "hook", "description", "emphasis", "cautions", "crop"],
};

type RecipeReply = {
  segments: Segment[]; title: string; hook: string; description: string;
  emphasis: string[]; cautions: string[]; crop: Recipe["crop"];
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
  moment: Moment; transcript: Transcript; rubric: Rubric; rules: PlaybookRule[]; clipId: string; silences: Silence[];
}): Promise<Recipe> {
  const { moment, transcript, rubric, rules, clipId, silences } = args;
  const editRules = rules.filter(r => r.target === "edit");
  const system = "あなたは短尺動画の編集者です。元動画のどの区間を、どの順に使うかを決める「編集レシピ」を作ります。";
  const text = [
    `次の場面（話題：${moment.topic}、元動画の ${moment.windowStart}〜${moment.windowEnd}秒）から、縦型（9:16）の短い動画の編集レシピを作ってください。`,
    "",
    "守ること：",
    "- 区間（segments）は元動画の秒で指定します。合計は20〜60秒。区間どうしは元動画の上で重ねません。",
    "- 区間の両端は、文字起こしの行の境目に自動で広げます。字幕はコードが文字起こしから作るので、あなたは字幕を書きません。",
    "- 見出し（title）は20文字以内。",
    "- フック（hook）は画面の冒頭に出す見出しで、28文字以内。話者の言葉の引用ではなく、見る人の手を止める短い見出しにします。",
    "- 説明（description）は、投稿に添える1〜2文。",
    "- 強調（emphasis）は最大3語。残した話の中にある言葉を、そのままの形で選びます。",
    "- 注意点（cautions）は1行ずつ。効果の約束、他院との比較、患者さんの体験談を残した場合だけ書き、なければ空にします。",
    "- crop は aspect を 9:16、x_offset を 0〜1 にします。",
    "",
    "採点基準（この基準で高く評価されるように編集する）：",
    rubricText(rubric),
    ...(editRules.length > 0 ? ["", "ノウハウ帳の編集向けの学び：", ...editRules.map(r => `- ${r.text}`)] : []),
    "",
    "文字起こし：",
    transcriptText(transcript),
  ].join("\n");

  const ask = async (prompt: string): Promise<Recipe> => {
    const r = await gemini.json<RecipeReply>({ model: MODELS.editor, system, text: prompt, schema: RECIPE_SCHEMA });
    const built = captionsFor({ segments: r.segments, transcript, silences, emphasis: r.emphasis });
    return {
      clip: clipId, version: 1, segments: built.ranges, title: r.title, captions: built.captions, crop: r.crop,
      hook: r.hook, description: r.description, cautions: r.cautions ?? [],
    };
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
