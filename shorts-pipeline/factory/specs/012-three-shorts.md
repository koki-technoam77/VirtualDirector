# Spec 012-three-shorts

## User story
As a staff member working for a busy clinic expert, I want one ten-minute recording to be turned into up to three separate short videos that the expert approves one by one on their phone and that I can make and publish one by one, so that the clinic gets several ready-to-post shorts without anyone editing video by hand and without one rejected short spoiling the others.

## Acceptance criteria
1. **Given** a transcribed recording, **when** I ask the AI editor-in-chief for a plan, **then** I see up to three shorts, each with its own hook title (at most 28 characters), title, description and list of kept segments with reasons (and cautions where the AI gave one), each marked as an AI proposal.
2. **Given** a proposed plan, **when** the desk shows each short, **then** it shows a length computed from the transcript times, and a plan is refused with a readable message, nothing saved, if any short is longer than 60 seconds, if a segment is used by more than one short, or if it refers to a segment that does not exist.
3. **Given** a proposed plan, **when** the expert opens the approval page on a phone, **then** each short appears as its own card showing the hook (as an on-screen title, not as something the expert said), the title, description and kept segments, and the expert can approve or reject each short separately.
4. **Given** the expert has rejected one short and approved another, **when** they finish, **then** the approved short stays approved and can proceed, the rejected short is clearly shown as rejected and cannot be made or published, and no other short is changed.
5. **Given** an approved short, **when** I press "Make the video" for that short, **then** only that short is made (1080x1920 vertical, from its approved segments only, with the hook title card and subtitles that match the transcript text), and the other shorts' state and files are unchanged. A short that is not approved is refused with a readable message.
6. **Given** a made short, **when** I try to publish it without the expert's agreement to be published, **then** it is refused with a message; once agreed, publishing that short alone makes it public while other shorts of the same recording stay unpublished.
7. **Given** published shorts, **when** anyone opens the public home page, **then** every published short is listed as its own item, each linking to its own page with the player, hook-free title, description and subtitles; unpublished, rejected and missing shorts are not listed and give a 404 on their own page.
8. **Given** a published short, **when** I unpublish it on the desk, **then** only that short disappears from the public site and can be published again, and the other published shorts remain visible.

## Out of scope
- The steps before recording (site or channel link, talking-point list or script).
- Uploading to YouTube or any other platform.
- Letting the expert edit the hook, title or segments (they can only approve or reject each short).
- Accounts, multiple users, multiple tabs and concurrent editing.
- Code judging whether the video content is safe or accurate.
