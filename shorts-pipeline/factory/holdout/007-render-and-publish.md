# Holdout scenarios 007-render-and-publish

1. **Given** a video whose cut plan has segments with approved values true, false and null, and `expertApproved` is true, **when** rendering runs (media layer mocked), **then** only the segments with `approved === true` are passed to the media layer, in the plan's order, and the generated subtitle cues number exactly those segments with cumulative timings starting at 0.

2. **Given** a video with status "rendered", `expertApproved` false (for example hand-edited video.json) or `consent` false, **when** the publish function is called, **then** it is refused, `status` and `publishedAt` are unchanged, and the home page does not list it. Likewise, a video with status "approved" and no rendered file in `public/videos` cannot be published.

3. **Given** one published article and two published videos, one of which has a `publishedAt` between the other two items, **when** the home page list is built, **then** the three items are sorted strictly by `publishedAt` descending across both types, and an unpublished (draft, or video not "published") item is excluded; with none published, the page shows an empty-state message instead of a blank list.
