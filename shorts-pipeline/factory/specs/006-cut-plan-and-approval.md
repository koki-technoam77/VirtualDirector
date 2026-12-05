# Spec 006-cut-plan-and-approval

## User story
As a staff member working for a busy clinic expert, I want the AI editor-in-chief to propose a cut of the transcribed video (what to keep, what to cut, a title, a description and chapters, within an optional target length) and the expert to approve it on a phone one card at a time, so that nothing can be rendered until the expert has personally said "I approve this video".

## Acceptance criteria
1. **Given** a transcribed video, **when** I ask the AI editor-in-chief for a cut plan, **then** the video page shows it as a proposal: the kept segments in order, each with its spoken text exactly as transcribed and a one-line reason, the segments it would cut, a proposed title, description and chapter list, the total length of the kept segments (computed from the transcript times), and the video's status becomes "cut-proposed".
2. **Given** an AI response that refers to a segment that does not exist in the transcript, **when** the plan is proposed, **then** it is not accepted: I see a readable message, the plan is not stored, and I can ask again.
3. **Given** a video page, **when** I enter a target length in seconds and propose or re-propose the plan, **then** the plan is accepted only if the kept segments add up to no more than the target; otherwise I see by how many seconds it is over, and a "Tighten" button asks the AI editor-in-chief for a shorter plan that is checked in the same way. With no target set, there is no length check.
4. **Given** a kept segment that the AI editor-in-chief marked as a possible publishing problem (for example a promise of results, a comparison with other clinics, or a patient's story), **when** it is shown on the desk or on the expert's card, **then** it displays the one-line caution; segments without a caution show none, and a caution never prevents approval.
5. **Given** a proposed cut plan, **when** the expert opens the approval page on a phone-width screen, **then** they see one card per kept segment showing what was said, its reason and any caution, and can answer "OK to publish" or "Cut this" by tapping a button, swiping, or pressing the right/left arrow key; the answer is saved and the next card appears.
6. **Given** the expert has answered every kept segment, **when** the last card appears, **then** it reads "I approve this video" and shows how many segments were kept and the resulting length; pressing it sets the video to approved with the expert's approval recorded. If every segment was cut, the approval is refused with a message.
7. **Given** a video whose expert has not given the final approval (or has not answered every card), **when** anyone tries to render it, **then** rendering is refused with a readable message; only segments marked "OK to publish" are ever used.
8. **Given** the desk is disabled, or the video does not exist or has no transcript, **when** I open the cut plan or approval pages, **then** I get a 404 (or, for a video with no transcript, a message that it must be transcribed first).

## Out of scope
- Actually rendering the video, subtitles and publishing (later requests).
- Editing segment text, or reordering segments by hand.
- Expert accounts, logins or sending the approval link by email or chat.
- Multiple tabs, concurrent editors and stale-form races.
- Code judging whether a caution is correct or whether any content is risky.
