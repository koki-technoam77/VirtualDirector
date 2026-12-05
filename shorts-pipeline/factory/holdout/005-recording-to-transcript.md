# Holdout 005-recording-to-transcript

1. **Given** a working title written entirely in Japanese (e.g. "院長インタビュー") or with symbols and spaces, **when** I create the video, **then** the video gets an id matching `[a-z0-9-]+` (never empty, never containing the raw title characters), the title is stored unchanged in `video.json`, and no path outside `content/videos/<id>/` is written.

2. **Given** an upload that exceeds 300 MB while it is being streamed to disk, **when** the limit is hit, **then** the partial file is removed, no `video.json` is left behind, and the user sees the size-limit message.

3. **Given** two videos created with the same title, **when** both are created, **then** they get different ids and different folders, and neither overwrites the other's recording or transcript.
