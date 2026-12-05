# Spec 018-hosted-mode

## User story
As the owner of a channel whose web app runs on a public server, I want only my web app to be able to start jobs, to hand over a link to a recording instead of uploading the file, and to watch finished shorts from the public address, so that the service can be hosted without breaking how it works on my own machine.

## Acceptance criteria
1. **Given** no shared secret is configured, **when** I start a job exactly as I do today (upload the recording, locally), **then** it works as before with no extra header and no change in behaviour.
2. **Given** a shared secret is configured, **when** a start-job request arrives without the secret header or with a wrong value, **then** it is refused with HTTP 401 and a readable JSON error, and no job is created.
3. **Given** a shared secret is configured, **when** a start-job request carries the correct secret, **then** the job starts as usual; and checking a job's status or watching a finished video needs no secret.
4. **Given** the web app sends a JSON request with an `https` link to a recording and a file name (and optionally a title and terms), **when** the job is started, **then** the service downloads the recording itself and runs the same job as an upload would, and the response returns the job id immediately.
5. **Given** a JSON request whose link is not `https`, points to a private or loopback address, redirects more than 3 times, takes longer than 5 minutes, exceeds the size limit, or whose body is missing the link or file name, **when** it is submitted, **then** it is refused or the job fails with a readable error, and no partial file remains as a recording.
6. **Given** a link carrying a signature, **when** the job runs and finishes, **then** the link appears in no log, job file or result file.
7. **Given** a finished job, **when** anyone opens the video or subtitle address given in the job result, **then** the file plays or downloads from the public server (including seeking within the video), and any name that is not one of that job's own `.mp4` or `.vtt` files gets 404.
8. **Given** a public base address is configured, **when** a job result is returned, **then** the video and subtitle addresses are absolute on that address; otherwise they are relative paths. Browsers on another origin can call these routes, including the secret header.

## Out of scope
- Accounts, per-user keys, rate limiting, or any login screen.
- Uploading to a cloud storage service or a CDN.
- Changes to how shorts are planned, rendered or published.
- Letting the browser (rather than the web app's server) hold the shared secret.
- UI changes.
