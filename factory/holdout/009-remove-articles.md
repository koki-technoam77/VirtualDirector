# Holdout 009-remove-articles

1. Given `content/articles/` contains a published article and `content/videos/` contains one published short, When the home page items are computed and rendered, Then only the video appears and the article title is nowhere in the output.
2. Given two published shorts with different `publishedAt` values (including one from a different video), When the home page is rendered, Then the later one is listed first, and a short that is not published is absent.
3. Given the article code is removed, When the project is type-checked and the full test suite runs, Then there are no dangling imports (for example `formatPublishedDate` / `parseIsoDate` used by the home page and video code still resolve) and all video-related tests still pass.
