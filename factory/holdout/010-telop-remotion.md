# Holdout 010-telop-remotion

1. **Given** a segment whose text has no sentence punctuation and is much longer than the maximum characters per telop page (for example 100 Japanese characters without "。"), **when** it is split into telop pages, **then** every page is within the maximum character count, joining the pages in order gives back the original text (ignoring leading and trailing whitespace of pages), and the page times are contiguous and exactly cover the segment's time on the cut timeline.

2. **Given** a very short segment, an empty or whitespace-only segment text, or text ending in punctuation (e.g. "はい。"), **when** telop pages are built, **then** no page with empty text is produced, no page has zero or negative duration, and no empty trailing page is created after the final punctuation.

3. **Given** an approved plan whose segments are in a different order than in the recording, with silences trimmed from inside a segment, **when** telop captions are mapped onto the cut timeline, **then** each caption's start and end come from the single shared timeline (not from the original recording times), captions are in plan order, no two captions overlap, and no caption extends past the end of the kept range it belongs to.
