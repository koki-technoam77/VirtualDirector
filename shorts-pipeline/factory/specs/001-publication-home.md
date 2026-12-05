# Spec 001-publication-home

## User story

As a reader of the publication, I want a home page that introduces the publication and lists its latest published articles so that I can quickly find a story and open it.

## Acceptance criteria

1. **Given** a visitor, **When** they open the home page (`/`), **Then** they see the publication name as the main heading and a one-line tagline beneath it.
2. **Given** one or more published articles exist, **When** the visitor opens the home page, **Then** each published article is listed with its title, one-sentence summary, publication date, and interviewee name.
3. **Given** several published articles with different publication dates, **When** the visitor opens the home page, **Then** the articles appear newest first.
4. **Given** the content contains both draft and published articles, **When** the visitor opens the home page, **Then** no draft article (title, summary or link) appears anywhere on the page.
5. **Given** a published article is listed, **When** the visitor clicks its title, **Then** they land on that article's own page (`/articles/<slug>`), which shows the article's title, interviewee, date and body.
6. **Given** no published articles exist (none at all, or only drafts), **When** the visitor opens the home page, **Then** they still see the name and tagline plus a friendly "no articles yet" message instead of a blank list.
7. **Given** an article is a draft or does not exist, **When** a visitor goes directly to its article URL, **Then** they see a "not found" page and none of the draft's content.

## Out of scope

- Search, filtering, tags or categories.
- Pagination or "load more" for long article lists.
- Images, thumbnails or visual branding beyond basic readable layout.
- Editing, publishing or previewing articles (the editor desk).
- Comments, sharing buttons, newsletters or analytics.
- Changing the publication name or tagline through the UI.
