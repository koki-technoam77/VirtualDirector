# Holdout 015-upload-to-shorts-pipeline

1. **Given** a recording whose plan proposes shorts and the third short fails to render, **when** the pipeline runs, **then** the job ends as failed with the step and a readable error, and result.json is not written as if complete (or does not list the failed short); shorts rendered one after another, never in parallel.

2. **Given** an upload request with a missing or unsafe `x-filename` (empty, or containing path separators like `../x.mp4`), **when** it is posted, **then** it is rejected with a readable error or stored under a code-built path inside the video's own folder; no file is written outside `content/videos/<id>/`.

3. **Given** a job that is done, **when** the job is fetched and when result.json is read, **then** `file` and `vtt` are URL paths starting with `/videos/` (not disk paths), every `seconds` is at most 60 and computed from the timeline, and a short without cautions has `cautions: []`.
