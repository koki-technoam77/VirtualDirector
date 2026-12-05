# Spec 005-recording-to-transcript

## User story
As a staff member with no video experience, I want to start a new video on the editor desk by giving it a working title and uploading one phone recording, and then see what was said as numbered segments with start and end times, so that the expert's weekly ten minutes can go to approving a plan instead of making the video.

## Acceptance criteria
1. **Given** the editor desk is enabled, **when** I open the desk, **then** I can reach a "new video" page with a working-title field and a file chooser for one video or audio file.
2. **Given** the new video page, **when** I submit with an empty (or blank) title or without a file, **then** nothing is created and I see a message saying which of the two is missing.
3. **Given** a title and a valid recording, **when** I submit, **then** the recording is uploaded and transcribed, and I land on that video's page, which shows the title and the recording's status as "recorded".
4. **Given** a transcribed video, **when** I open its page, **then** I see every segment as a numbered row with its start and end time (in minutes and seconds) and the spoken text exactly as transcribed.
5. **Given** a recording larger than 300 MB, **when** I upload it, **then** it is refused with a message that states the size limit, and no video is created.
6. **Given** the upload succeeded but transcription fails (for example the speech service is unreachable or rejects the request), **when** the failure happens, **then** the video page shows a readable error message and a "Try transcription again" button, and the uploaded recording is kept.
7. **Given** a video whose transcription failed, **when** I click "Try transcription again", **then** transcription runs again on the already-uploaded recording without asking me to upload it again, and on success the segments appear.
8. **Given** the transcription finishes but contains no spoken text, **when** I open the video page, **then** I am told that no speech was found and I can retry, rather than seeing an empty list.
9. **Given** the desk is disabled or the video does not exist, **when** I open any of these pages, **then** I get a 404.

## Out of scope
- Planning, cutting, approving, rendering or publishing the video (later requests).
- Editing or correcting the transcript text.
- Uploading more than one recording per video, or replacing a recording.
- Listing all videos, accounts, multiple users or multiple tabs.
- Progress bars, resumable uploads, or uploading to YouTube.
