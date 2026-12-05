# Spec 003-draft-from-angle

## User story
As a first-time editor using the editor desk, I want to pick an angle and get a full article draft that I can check and edit, so that I can shape the story myself and be sure every quote is really in the transcript before anything could be published.

## Acceptance criteria
1. **Given** a pickable angle, **when** I pick it, **then** a draft is created and saved with a headline, a summary, a body and two pull quotes, marked as draft and without consent, and I am taken to that draft's page under `/desk`. It is never published automatically.
2. **Given** the AI fails, or returns a draft that is unusable (for example a missing headline, summary or body, or not exactly two pull quotes), **when** I pick an angle, **then** I see a message that the draft could not be written, with an invitation to try again, and nothing is saved.
3. **Given** the draft page is open, **when** I look at it, **then** I see the headline, summary, body and the pull quotes, and a note that the text was written by the AI as a proposal for me to check.
4. **Given** a pull quote is word-for-word in the transcript (ignoring whitespace differences, starting and ending on whole words), **when** the draft page is shown, **then** it is shown as verified. **Given** a pull quote is not in the transcript, is only part of a word, or is empty, **then** it is highlighted as a problem. This check is repeated each time the page is shown.
5. **Given** a pull quote on the draft page, **when** I remove it, **then** it disappears from the draft and the change is saved. This works the same for verified and problem quotes.
6. **Given** I select a passage of the transcript shown on the draft page, **when** I use it to replace a quote, **then** the quote is replaced with that passage and saved if the passage passes the quote check; otherwise I see a message that it is not a valid quote and the draft is unchanged.
7. **Given** the draft page, **when** I edit the headline, summary or body and save, **then** my edits are saved and shown when I reopen the page. Saving keeps the draft a draft, with consent and quotes unchanged. A headline or summary left empty is refused with a message, and the saved text is unchanged.
8. **Given** the desk is disabled or the draft does not exist, **when** I open its draft page, **then** I get a 404.

## Out of scope
- Publishing, setting consent, or the editor checklist.
- Listing drafts or opening drafts from a list.
- Regenerating the draft or choosing a different angle after picking.
- Adding a new quote without removing one, or having more or fewer than two quotes in the AI proposal.
- Enforcing the length or style of the summary or body, or judging whether any text is factually supported by the transcript.
- Editing the transcript, the interviewee or the angle.
