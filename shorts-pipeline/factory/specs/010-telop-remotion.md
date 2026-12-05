# Spec 010-telop-remotion

## User story
As a staff member making videos for a busy clinic expert, I want the words the expert says to appear on screen as big, bold telops in a vertical phone-sized video, so that viewers can follow the video on a phone, with or without sound, and I can check it on the desk before publishing.

## Acceptance criteria
1. **Given** a video the expert has approved, **when** I press "Make the video", **then** the finished video is vertical (tall, phone format) with the words burned into the picture, even when the recording was made sideways.
2. **Given** a finished video, **when** I watch it, **then** each telop shows only words taken from the transcript text of the approved segments, with no words from the AI added or changed.
3. **Given** a finished video, **when** I watch it, **then** each telop appears while those words are being spoken in the joined video (the first approved segment starts at 0:00, and cut material leaves no gaps), and a telop never stays on screen across a cut or shows words from removed material.
4. **Given** a segment whose text is long, **when** the video is made, **then** its words are split across several telops one after another, each at most two lines, big and bold at the bottom centre, inside safe margins, and readable at phone size, for both Japanese and English text.
5. **Given** a finished video, **when** I open its desk page, **then** I can watch the version with telops before I publish it, and the subtitles file (accessibility) lists the same text.
6. **Given** a video I publish, **when** anyone opens its public page, **then** the video they play is the one with telops, and the desk controls are not shown.
7. **Given** adding telops fails (for example the video tool or the telop renderer reports an error), **when** I press "Make the video", **then** I see a readable message, the video's status stays as it was, no half-made video is left behind, and I can try again.

## Out of scope
- Choosing fonts, colours or telop positions on the desk.
- Editing telop text (the words come only from the transcript; fix the transcript or the cut plan instead).
- Emphasis words, sound effects, music, title cards and transitions.
- Uploading to YouTube or any other platform.
- Accounts, multiple users, multiple tabs and concurrent editing.
- Code judging whether the spoken content is safe or accurate.
