# Spec 007-render-and-publish

## User story
As a staff member working for a busy clinic expert, I want to press "Make the video" once the expert has approved, check the result on the desk, and publish it to the public site once the expert has agreed to be published, so that the clinic gets a finished video page with subtitles without anyone editing video by hand.

## Acceptance criteria
1. **Given** a video the expert has approved, **when** I press "Make the video", **then** the desk produces one video made only from the segments marked "OK to publish", joined in the planned order, the video's status becomes "rendered", and I can watch the result and see its subtitles on the video's desk page.
2. **Given** a rendered video, **when** I look at its subtitles, **then** each cue shows exactly the transcript text of its segment, timed to where that segment sits in the joined video (the first kept segment starts at 0:00 and cues follow one after another with no gaps for cut material).
3. **Given** a video that the expert has not approved, or that has no segment marked "OK to publish", **when** I try to make the video, **then** it is refused with a readable message and nothing is created.
4. **Given** making the video fails (for example the recording is missing or the video tool reports an error), **when** I press "Make the video", **then** I see a readable message, the video's status stays as it was, no half-made video is left behind, and I can try again.
5. **Given** a rendered video, **when** I try to publish without ticking "The expert agreed to be published", **then** publishing is refused with a message and the video stays unpublished; once I tick it and publish, the video's status becomes "published" and the desk shows its public link.
6. **Given** a published video, **when** anyone opens its public page, **then** they see the title, description, chapters, the video player and its subtitles, with no desk controls; a video that is not published (or does not exist) gives a 404 on the public site.
7. **Given** published articles and published videos, **when** anyone opens the public home page, **then** both are listed together, newest published first, each linking to its own page and clearly labelled as an article or a video; unpublished videos never appear.
8. **Given** a published video, **when** I press "Unpublish" on the desk, **then** it returns to "rendered" in one click, its public page gives a 404 and it disappears from the home page, while the rendered video stays on the desk so it can be published again.

## Out of scope
- Uploading to YouTube or any other platform.
- Burned-in subtitles, transitions, music, title cards or any editing beyond joining the approved segments.
- Re-ordering or editing segments at this stage (done in the cut plan).
- Accounts, multiple users, multiple tabs and concurrent editing.
- Code judging whether the video content is safe or accurate.
