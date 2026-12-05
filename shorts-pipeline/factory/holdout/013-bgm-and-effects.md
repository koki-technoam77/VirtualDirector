# Holdout 013-bgm-and-effects

1. **Given** a very short clip (for example 1 second, 30 frames) with a hook and an end card, **when** the composition's overlay timings are computed, **then** the hook window and end card window never extend beyond the clip's last frame, no window has zero or negative duration, and nothing throws.

2. **Given** an emphasis word that differs from the kept text only by case, is a fragment inside a longer word, or appears only in a segment that is not kept, **when** emphasis marks are accepted, **then** it is rejected, at most three marks are accepted when the model sends more, and an empty or whitespace-only mark is rejected.

3. **Given** word timings where a word's time range falls in a gap, overlaps the next word, or lies outside its caption page, **when** the spoken-word highlight is computed for each frame, **then** at most one word is highlighted at a time, no word outside the current page is highlighted, and a frame before the first word or after the last word highlights nothing without error.
