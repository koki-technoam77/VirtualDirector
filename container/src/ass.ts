import type { Recipe } from "../../app/lib/types";
import { clipDuration } from "./ffmpeg-args";

const FONT = "Noto Sans JP";
// ASS colours are &HBBGGRR&
const EMPHASIS_COLOUR = "&H0000E6FF&"; // yellow
const NORMAL_COLOUR = "&H00FFFFFF&"; // white

function timestamp(sec: number): string {
  const cs = Math.round(sec * 100);
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${h}:${p(m)}:${p(s)}.${p(c)}`;
}

function escapeText(text: string): string {
  return text.replace(/[{}]/g, "").replace(/\r?\n/g, "\\N");
}

// Wraps each emphasised word in a colour override; only the word itself changes colour.
function styledText(text: string, emphasis: string[] = []): string {
  const words = emphasis.filter((w) => w.length > 0);
  let out = "";
  let rest = text;
  while (rest.length > 0) {
    let best: { index: number; word: string } | undefined;
    for (const word of words) {
      const index = rest.indexOf(word);
      if (index >= 0 && (!best || index < best.index || (index === best.index && word.length > best.word.length))) {
        best = { index, word };
      }
    }
    if (!best) { out += escapeText(rest); break; }
    out += escapeText(rest.slice(0, best.index));
    out += `{\\c${EMPHASIS_COLOUR}}${escapeText(best.word)}{\\c${NORMAL_COLOUR}}`;
    rest = rest.slice(best.index + best.word.length);
  }
  return out;
}

export function buildAss(recipe: Recipe): string {
  const total = clipDuration(recipe.segments);
  const lines = [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Caption,${FONT},68,${NORMAL_COLOUR},${NORMAL_COLOUR},&H00000000&,&H80000000&,1,0,0,0,100,100,0,0,1,5,1,2,60,60,300,1`,
    `Style: Title,${FONT},80,${NORMAL_COLOUR},${NORMAL_COLOUR},&H00000000&,&H80000000&,1,0,0,0,100,100,0,0,1,6,1,8,60,60,160,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  if (recipe.title) {
    lines.push(`Dialogue: 0,${timestamp(0)},${timestamp(total)},Title,,0,0,0,,${escapeText(recipe.title)}`);
  }
  for (const c of recipe.captions) {
    lines.push(`Dialogue: 1,${timestamp(c.start)},${timestamp(c.end)},Caption,,0,0,0,,${styledText(c.text, c.emphasis)}`);
  }
  return lines.join("\n") + "\n";
}
