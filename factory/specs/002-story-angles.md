# Spec 002-story-angles

## User story
As a first-time editor using the editor desk, I want to paste an interview transcript, name the interviewee and be offered three clearly different story angles, so that I can choose the direction of the story myself without anything being saved until I decide.

## Acceptance criteria
1. **Given** the desk is enabled, **when** I open the new-story page under `/desk`, **then** I see a field for the transcript, a field for the interviewee's name and a button to get angles. **Given** the desk is disabled, **when** I open any `/desk` route, **then** I get a 404.
2. **Given** the transcript or the interviewee's name is empty or only whitespace, **when** I ask for angles, **then** I see a message saying which one is missing and nothing is proposed or saved.
3. **Given** a transcript and a name, **when** I ask for angles, **then** I see exactly three angles, each showing a working headline, an opening sentence, the one lead quote and what the angle leaves out.
4. **Given** the angles are shown and I have not picked one, **when** I look at the content store, **then** no article or transcript file has been created.
5. **Given** a lead quote is word-for-word from the transcript (ignoring differences in whitespace, and starting and ending on whole words), **when** the angles are shown, **then** that angle can be picked. **Given** a lead quote is not in the transcript, is only part of a word, or is empty, **then** that angle is labelled "quote not verified" and cannot be picked.
6. **Given** the AI returns three angles whose lead quotes are the same after ignoring case, whitespace and punctuation, or returns something unusable or fails, **when** I ask for angles, **then** I see a message that the AI could not offer three different angles, with an invitation to try again, and nothing is saved.
7. **Given** a pickable angle, **when** I pick it, **then** a draft article is saved for that angle (headline, opening, lead quote, interviewee, and the transcript), marked as draft and without consent, and I am told it was saved. It is never published.
8. **Given** a pick that names no valid angle, or a quote that fails the check against the transcript held for that proposal, **when** the pick is processed, **then** it is refused with a message and nothing is saved, regardless of what the browser sends.

## Out of scope
- Writing the article body, editing the angle text, or publishing (including the consent step).
- Regenerating a single angle or choosing a different number of angles.
- Listing, opening or editing saved drafts.
- Uploading transcript files or fetching transcripts from audio.
- Statistics, scores or rankings of the angles.
- Judging whether the headline or opening text is factually supported by the transcript.
