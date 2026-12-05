# Holdout 004-review-consent-publish

1. **Given** a draft whose quotes were all verified when the page was shown, but whose transcript no longer contains one of the quotes when I submit Publish with consent ticked, **when** the publish action runs, **then** the server re-checks the quotes against the saved transcript, refuses to publish, names the failing quote, and the article file stays unchanged (still a draft, consent still false).

2. **Given** a draft with all quotes verified, **when** the publish action is submitted without consent (box not ticked, or the field absent from the submission), **then** it is refused with a message naming consent, and the saved article keeps `status: "draft"` and `consent: false`. Also, a submission that carries a client-sent "verified" flag or quote list is ignored: only the saved article and transcript are used.

3. **Given** a published article, **when** I unpublish it and then publish it again (re-ticking consent and passing all checks), **then** after unpublish it is absent from the public listing and `getPublishedArticleBySlug` returns nothing for it, the file and its content remain on disk, and after republishing it appears again with a fresh `publishedAt`.
