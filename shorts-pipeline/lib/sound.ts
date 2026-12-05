// Pure sound helpers. Loaded by Remotion's bundler too, so only relative imports.
import { endCardWindow, hookWindow } from "./effects";

export const MIN_WHOOSH_SECONDS = 0.25;

export type EffectCues = { pop: number | null; whooshes: number[]; ding: number | null };

// Output frame where each kept range after the first starts (the cuts).
export function cutFramesOf(rangeFrames: number[]): number[] {
  const cuts: number[] = [];
  let at = 0;
  for (const [i, n] of rangeFrames.entries()) {
    if (i > 0) cuts.push(at);
    at += n;
  }
  return cuts;
}

export function effectCues(o: {
  hook?: string;
  channelName?: string;
  cutFrames: number[];
  totalFrames: number;
  fps: number;
  hookSeconds: number;
  endCardSeconds: number;
  effects: boolean;
}): EffectCues {
  if (!o.effects) return { pop: null, whooshes: [], ding: null };
  const hook = hookWindow(o.hook, o.totalFrames, o.fps, o.hookSeconds);
  const end = endCardWindow(o.channelName, o.totalFrames, o.fps, o.endCardSeconds);
  // A whoosh needs room to be heard: a cut within the last MIN_WHOOSH_SECONDS gets none.
  const room = Math.ceil(o.fps * MIN_WHOOSH_SECONDS);
  const whooshes = [...new Set(o.cutFrames)].filter((f) => f > 0 && f + room <= o.totalFrames).sort((a, b) => a - b);
  return { pop: hook ? hook.from : null, whooshes, ding: end ? end.from : null };
}
