# Spec 009-remove-articles

## User story
As the owner of the video factory, I want every article feature removed so that the site and the desk only deal with videos.

## Acceptance criteria
1. Given the desk is enabled, When I open `/desk`, Then I see a list of the videos that exist (each linking to its video page) and a link to create a new video, and I see no story, angle, draft or article links.
2. Given the desk is enabled and no videos exist, When I open `/desk`, Then I see a friendly message saying there are no videos yet, plus the link to create a new video.
3. Given the old article addresses (`/articles/<slug>`, `/desk/new`, `/desk/drafts/<slug>`, `/desk/published/<slug>`), When I open any of them, Then the page is not found (404).
4. Given some videos are published, When I open the public home page, Then I see only those published videos, newest published first, each linking to its page; nothing is labelled "Article".
5. Given there are no published videos (even if articles or unpublished videos exist in the content folder), When I open the public home page, Then I see a friendly empty-state message and no list.
6. Given the removal is done, When I use the existing video flow (upload, transcript, cut plan, shorts pipeline, render, approve, publish, public video page, `/shorts/<id>`, `/api/shorts`), Then it behaves exactly as before.

## Out of scope
- Any change to video, shorts, pipeline, rendering or publishing behaviour.
- Deleting or migrating existing files in `content/articles/` and `content/transcripts/`.
- Changes to anything under `factory/` (history stays as evidence).
- New desk design or polish beyond listing videos.
