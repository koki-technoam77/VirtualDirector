export const SWIPE_PX = 60;

// true = "OK to publish", false = "Cut this", null = not an answer.
export function answerFromKey(key: string): boolean | null {
  if (key === "ArrowRight") return true;
  if (key === "ArrowLeft") return false;
  return null;
}

export function answerFromSwipe(dx: number): boolean | null {
  if (dx > SWIPE_PX) return true;
  if (dx < -SWIPE_PX) return false;
  return null;
}
