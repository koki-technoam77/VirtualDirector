# Spec 013-bgm-and-effects

## User story
As a staff member making shorts for a busy expert, I want every finished short to come out with animated telops, a hook title, a progress bar, a gentle zoom, emphasised words and a channel end card, and I want our designer to tune the look in one place and preview it instantly, so that shorts look finished without anyone touching a video editor or rendering a whole video to check a colour.

## Acceptance criteria
1. **Given** a short whose transcript has word timings, **when** it plays, **then** each telop page pops in with a short animation and the word being spoken is drawn in the accent colour while the other words stay white.
2. **Given** a short whose transcript has no word timings, **when** it plays, **then** each telop page still pops in, and no word is highlighted as being spoken.
3. **Given** a short with a hook, **when** it plays, **then** the hook appears as a title card over the first 2 seconds only (or the whole short, if it is shorter than 2 seconds), and then disappears; a short without a hook shows no title card.
4. **Given** any short, **when** it plays, **then** a thin progress bar shows how far through the short the viewer is, empty at the start and full at the end.
5. **Given** any short, **when** it plays, **then** the picture slowly punches in between 1.00x and 1.06x, alternating from one caption page to the next, so it is never static, and the zoom never goes beyond 1.06x.
6. **Given** a short and a channel name, **when** it plays, **then** a 1.5 second end card with the channel name closes the short (the card is shortened if the short itself is shorter), and the spoken part and telops are not cut off by it.
7. **Given** the model marked up to three emphasis words for a short, **when** the short is made, **then** only words that actually occur in that short's kept transcript text are drawn in the accent colour, any other mark is ignored, and the telop text itself is never changed.
8. **Given** the designer wants to change font, colours, sizes, margins or zoom amount, **when** they edit the single look file and open the studio preview (`npm run studio`), **then** a sample clip with sample captions shows the new look immediately, without running the desk or rendering a full video.

## Out of scope
- Sound: loudness, music and sound effects (request 016).
- Changing how captions are split, timed or cut (existing rules stay).
- A UI for editing the look; the designer edits the look file.
- Choosing or uploading channel branding beyond the channel name text.
- Effects that depend on judging what the speaker says.
