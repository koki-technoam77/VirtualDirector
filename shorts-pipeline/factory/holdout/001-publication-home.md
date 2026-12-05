# Holdout scenarios 001-publication-home

1. **Given** a published article whose `publishedAt` is a date-only value (e.g. `2026-03-05`) or a late-evening UTC time, **When** the home page renders its date, **Then** the displayed calendar day matches the stored UTC day (no off-by-one from the server's local timezone).

2. **Given** the `content/articles` directory is missing, empty, or contains a malformed/non-JSON file alongside valid articles, **When** the home page renders, **Then** it does not crash: valid published articles are still listed, and if none are valid the empty state is shown.

3. **Given** a published article whose `publishedAt` is missing or not a valid date, **When** the home page renders, **Then** that article is omitted rather than shown with "Invalid Date", and the remaining articles keep their newest-first order.
