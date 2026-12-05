# Spec 015-upload-to-shorts-pipeline

## User story
As a product owner whose teammates are building the screens, I want an uploaded recording to turn into up to three finished short videos by itself, with a way to send the recording, check progress and fetch the results (from their screens or one command line), so that nobody has to click through steps to get shorts.

## Acceptance criteria
1. **Given** the desk is enabled, **when** a screen sends a recording to the upload endpoint, **then** it immediately gets back an id while the work continues in the background, and with no further action the recording is transcribed, up to three shorts are planned, and every planned short is made as a draft (no expert approval needed to make them).
2. **Given** a job is in progress, **when** a screen asks for the job by id, **then** it sees whether the job is queued, running, done or failed, and which step it is on; for a failed job it sees a readable error; an unknown id gives a not-found answer.
3. **Given** a job is done, **when** a screen asks for it, **then** it gets, for each short, the hook, title, description, length in seconds (computed from the recording's timing, never above 60 seconds), the paths to the video and subtitle files, and any cautions the AI gave (an empty list when none); it also gets the length of the source recording.
4. **Given** a job failed at some step (for example speech-to-text), **when** the failure happens, **then** the job shows as failed with the step and error, the command line exits with an error, and nothing is shown as a finished short that was not actually made.
5. **Given** a recording path, **when** I run the one command `npm run shorts -- <path> [--max 3] [--target 60]`, **then** it prints one progress line per step and the final result at the end, and exits with success only when the shorts were made; a missing file or missing key gives one clear line and a failing exit.
6. **Given** the desk is enabled, **when** I open the results page for a job id, **then** I see the job status, and once done, each short with a video player, hook, title, description, length, cautions and a download link; an unknown id gives 404.
7. **Given** the desk is not enabled, **when** anyone calls the upload endpoint, the job endpoint or the results page, **then** each answers 404 and nothing is stored or started.
8. **Given** the screens run on another local port, **when** they call the upload or job endpoint (including the browser's preflight check), **then** the calls are allowed, and the README states this is a local development API without accounts.

## Out of scope
- Building or polishing screens, editor-desk pages, accounts or sign-in.
- The steps before recording (site link, talking-point list).
- Expert approval, consent and publishing (these still gate publishing only).
- Uploading to YouTube or other platforms.
- Running several jobs in parallel for speed, or resuming a job after the server restarts.
