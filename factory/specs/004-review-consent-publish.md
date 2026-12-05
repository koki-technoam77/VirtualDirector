# Spec 004-review-consent-publish

## User story
As a first-time editor using the editor desk, I want to see a checklist for my draft, confirm myself that the interviewee agreed, and then publish (or unpublish) with one click, so that nothing goes public with an unverified quote or without the interviewee's consent.

## Acceptance criteria
1. **Given** a draft's page under `/desk`, **when** I open it, **then** I see an editor's checklist with three items: all quotes are verified, the article names the interviewee and shows when the interview was done (the date comes from the draft's saved record), and the interviewee agreed to be published. Each item is clearly marked as done or missing.
2. **Given** the checklist, **when** I look at the consent item, **then** it is an unticked box labelled "the interviewee agreed to be published" that only I can tick. It is never ticked for me, and the AI never sets it.
3. **Given** any quote is unverified (not in the transcript, only part of a word, or empty), **when** I look at the page, **then** the checklist says which quote is the problem, and the Publish button does not publish.
4. **Given** the interviewee name is empty, the date is missing, or the consent box is not ticked, **when** I try to publish, **then** nothing is published and the page tells me exactly which items are missing. Several missing items are all listed at once.
5. **Given** every quote is verified, the interviewee and date are present, and I have ticked the consent box, **when** I click Publish, **then** the article becomes published with consent recorded and the publication time saved, and I see a confirmation.
6. **Given** an article was just published, **when** I open the public home page, **then** it appears there (and its public article page opens).
7. **Given** a published article, **when** I click Unpublish once, **then** it goes back to being a draft, disappears from the public home page, and its public article page returns 404. I can open it again as a draft on the desk.
8. **Given** the desk is disabled, or the draft does not exist or is already published, **when** I open the page or try to publish, **then** I get a 404 or a clear "could not be found" message, and nothing changes.

## Out of scope
- Judging whether the article's text is accurate or well written; the checklist only shows the facts above and the editor decides.
- Listing all drafts or published articles.
- Editing the interviewee, the angle or the transcript.
- Scheduling publication, republishing workflows, or notifying anyone.
- Multiple editors or multiple tabs.
