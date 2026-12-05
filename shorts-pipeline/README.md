# shorts-pipeline — a recording goes in, finished short videos come out

Part of VirtualDirector, built at c0mpiled-15 (2026-12-05) for the YC request
**The $15-an-Hour Expert**: a clinic wants to post videos but the doctor has ten minutes a
week. The doctor only talks to a phone; the staff member who uploads the recording gets up to
three finished vertical shorts back. Planning the cut, captions, effects and sound is done by
the pipeline. The credentialed person is asked for one thing only: approval before publishing.

This folder is two things, and both are the submission:

1. **The product part**: recording → transcript with word timings → cut plan → up to three
   1080x1920 shorts with burned-in telops, hook title, progress bar, zoom, end card, evened
   voice loudness, optional music and CC0 sound effects.
2. **The software factory that built it** (`factory/`): every feature came in as a
   plain-language request and went through spec → build → tests → review by a different model
   with hidden checks → commit. The full record is in `factory/ledger.jsonl`.

## Try it

```
npm ci
npm run shorts -- path/to/recording.mp4      # prints progress, then the result JSON
```

Needs Node 22, ffmpeg, and an OpenAI API key in the macOS keychain
(service `c0mpiled15-llm`, account `openai`) or in `LLM_API_KEY`. Nothing is read from files.
The HTTP API used by the app at the repository root is described in `../docs/integration.md`.

## What was measured today

All on the development Mac, with a synthetic test recording (text-to-speech voice, no real
person, no patient data). Single runs, not averages.

| What | Result | How it was measured |
|---|---|---|
| 90.2 s recording → 3 shorts (14.2 s, 16.9 s, 18.5 s) | 103 s, 106 s and 175 s wall clock in three runs | `npm run shorts`, timed by the shell; the slowest run had other jobs on the machine |
| Same flow through the root app's endpoints (upload → generate → poll → fetch video) | done in about 100 s, video fetched with HTTP 200 | curl against both local servers |
| Retake, off-topic remark and a "we guarantee you will feel better" line in the test script | all three were left out of the cut plan | read from the plan printed by the run |
| Voice loudness of one rendered short | -14.3 LUFS (target -14) | ffmpeg `loudnorm` measurement pass |

Not verified: nobody has listened to the audio mix; music has never been mixed in a real run
(the music folder was empty); the editor-desk pages were never clicked through in a browser;
shorts below the team's 20-second minimum are not rejected yet.

## The factory's record

Counted from `factory/ledger.jsonl` at the time of writing (script-free: one line per event).

| | |
|---|---|
| Plain-language requests taken to an integrated commit | 14 |
| Factory runs needed (a run = up to three build/review attempts) | 20 |
| Reviews by the second model | 48 (34 failed, 14 passed) |
| Blocking findings raised by the reviewer | 67 |
| Hidden checks the builder's own tests missed | 32 |
| Times the factory itself had to be changed | 5 (`fix(factory)` commits) |
| Advisory findings parked in `factory/backlog.md` | 17 |
| Tests in the product today | 163 |

What the record shows, including what went wrong:

- **Green tests were not enough.** With tests passing, the reviewer still found a button with
  no handler, quotes verified against words that were never said, and a transcription call that
  would have sent the recording and the API key to the wrong provider.
- **A strict reviewer shipped nothing.** The first real request failed three attempts on
  exotic findings. The factory was then changed in steps to converge: severity gating, a
  re-review that only verifies fixes, binding design rulings, an advisory backlog.
- **Ambiguous design stops the line; a human ruling restarts it.** Request 002 failed six
  reviews over two runs (about 18 minutes of wall clock). After a few lines of design rulings
  were written into `CLAUDE.md`, the third run integrated it in two and a half minutes.
- **"Passed" still lied once.** The request to remove an old feature passed review, but the
  builder had no permission to delete files and only removed the links. It was caught by
  looking at the tree and fixed by hand (commit `db80277`).
- **Hidden checks are sometimes undecidable.** Several runs passed with a hidden check marked
  "unclear" rather than satisfied. That is recorded, not hidden.

A small Next.js seed app plus a **software factory**: a plain Node script that drives
coding agents through SDLC stages and writes a machine-generated evidence trail.
The factory builds the product features; humans only write plain-language requests.

## Stages

```
request.md
   |
   v
01 spec ----> 03 build ----> 04 qa ----> 05 review ----> 06 integrate
(claude)      (claude        (npm test    (codex,         (git commit,
 spec +        sonnet,        npm run      read-only,      deploy hook =
 holdout       holdout        build)       different       no-op)
 scenarios     hidden)                     model)
                 ^                |            |
                 +---- findings --+------------+   (max 2 retries, then `failed`)
```

- **01 spec**: headless Claude Code writes `factory/specs/<id>.md` (user story, Given/When/Then
  criteria, out of scope) (max 8, user-visible) and 2-3 hidden **holdout scenarios** in `factory/holdout/<id>.md`.
- **03 build**: headless Claude Code (sonnet) implements the spec with tests.
- **04 qa**: `npm run test` then `npm run build`; exit codes and output tails are recorded.
- **05 review**: `codex exec --sandbox read-only` receives spec + holdout + git diff and returns a
  JSON object: findings tagged `blocking` or `advisory`, plus one holdout result per scenario
  (`true` / `false` / `"unclear"` with evidence). The **runner** computes the verdict and ignores
  any model-supplied one: fail iff at least one blocking finding or one holdout with `false`.
  `"unclear"` does not fail the run and is recorded as advisory. Parsing is defensive (old plain-string
  findings count as advisory; malformed output fails). Blocking is reserved for violated spec
  criteria on realistic input, security/privacy/data-loss problems, and tests/build that do not
  really pass.
  **Re-review convergence rule:** from attempt 2 on, the reviewer also receives the previous
  attempt's blocking findings and failed-holdout evidence. It must first verify each is fixed, and
  may report a NEW blocking finding only if it is (a) a regression introduced by the fix, (b) a
  security/privacy/data-loss problem, or (c) a direct violation of an acceptance criterion on the
  main user path; every other newly noticed issue is `advisory`. This deliberately trades
  strictness for convergence: request 002 failed three attempts because each re-review found new
  issues (a moving target). Advisory findings of a passing run are appended to `factory/backlog.md`
  (request id + text, shown as a count on the dashboard) so they stay visible instead of being
  dropped. **`CLAUDE.md` is binding:** both the spec writer and the reviewer are told that its
  "Design rulings" are authoritative; behaviour that follows a ruling cannot be a blocking
  finding, and specs/holdouts must not contradict one. QA (stage 04) and holdouts are unchanged.
- **loop**: on qa or review failure the findings go back to the builder. Maximum 2 retries
  (3 attempts), then the request ends as `failed`.
- **06 integrate**: `git commit` referencing the request id, then a second small commit with the
  ledger and dashboard. The `deploy` hook in `factory/config.json` is `null` (no-op).

## Run a request

```bash
npm install
node factory/run.mjs factory/requests/000-smoke.md   # needs `claude` and `codex` CLIs logged in
node factory/render.mjs                              # regenerate factory/dashboard.html
open factory/dashboard.html
```

The runner refuses to start if the working tree has uncommitted changes outside `factory/`, unless
`--allow-dirty` is passed (used to resume on top of an earlier attempt's uncommitted implementation).

## Holdout isolation

The builder must never see `factory/holdout/**`. Two layers:

1. **Physical (the real boundary):** during the build stage `factory/holdout/` is moved out of
   the working tree into a random temp directory and restored in a `finally` block
   (`factory/lib/holdout.mjs`). The holdout files are also not committed until the integrate
   stage, so they are not in git history while the builder runs.
2. **Permission deny rules:** the builder runs with `--settings` and `--disallowedTools` denying
   Read/Edit/Write/Grep on `factory/holdout/**`.

Retry feedback: attempt 1 is fully blind. After a failed review the builder receives the blocking
findings in full and, for each failed holdout scenario, only the reviewer's `evidence` text (the
behaviour it observed to be wrong), never the scenario text itself. This is deliberate and not
airtight: the evidence is written by the reviewer, who is instructed not to quote the scenario, but
it can still hint at what the hidden check probes. Advisory findings are recorded in the ledger and
dashboard but are not sent to the builder.

`node factory/check-isolation.mjs` tests this with a canary file against the real builder flags
and writes `factory/evidence/isolation-check.json` with the agent's own account of each attempt
(Read, Glob, Grep, and a `node -e` file read). The canary token is generated per run and only
counts as leaked if it appears in the agent's answer. Layer 1 exists because the allow-list
permits `Bash(node *)`, so path-based deny rules on the Read tool alone are not a complete boundary.

## Where the evidence lives

| Path | What |
|------|------|
| `factory/ledger.jsonl` | One JSON line per stage event: `ts, request, stage, attempt, agent, status, duration_ms, summary, artifacts, commit` (+ `details` for qa/review) |
| `factory/specs/`, `factory/holdout/` | Generated specs and holdout scenarios |
| `factory/dashboard.html` | Static timeline view rendered from the ledger (opens from `file://`) |
| `factory/evidence/` | Isolation check output |
| `git log` | One feature commit per request plus one evidence commit |

## Configuration

`factory/config.json`: models per stage, per-stage timeouts, retry count, hooks. API keys are not
stored in the repo; the `apiKeyHelper` hook is a placeholder for macOS Keychain lookup.
There are no `.env` files and no runtime dependencies in the factory (Node 22 built-ins only).

## Known limitations

- Claude Code runs with `--permission-mode acceptEdits` and an allow-list of tools, not with
  skip-all-permissions. On SIGINT/SIGTERM the runner restores the holdout directory
  from the temp stash; after a SIGKILL or crash it stays in `/tmp/factory-stash-*` and must be
  restored by hand.
- No real deployment; the review diff is truncated at 60,000 characters.

## Recorded history of the smoke request

`factory/evidence/run-1-failed.ledger.jsonl` is the unedited ledger of the first smoke run. It ended
with status `failed` after 3 attempts: QA passed every time, but the reviewer rejected the change
because it was not shown the QA results (criterion "tests and build pass" was unverifiable from the
diff alone). The runner was then changed to pass QA output to the reviewer, the failed attempt's
working-tree changes were discarded, and the request was run again; `factory/ledger.jsonl` holds that run.

### Post-run edits to the evidence (disclosure)

After the second smoke run the repository history was rewritten once to (a) set a neutral commit
identity and (b) redact the local absolute path (it contained an OS username) from the ledger,
dashboard and evidence files; `factory/lib/ledger.mjs` now redacts paths when writing. Redaction
replaced only that path string with `<repo>`. Because history was rewritten, the commit hash in the
ledger (`162e7d7`, recorded at run time) no longer exists; the same commit is
`git log --grep "feat(000-smoke)"`. No other ledger content was changed.

## Telops

"Make the video" cuts the approved segments with ffmpeg and burns telops onto a 1080x1920 video with Remotion (`remotion/`). Remotion has its own licence terms (see remotion.dev/license). `npm run telop:smoke` really renders a 3-second test clip.

## Shorts pipeline (upload to finished shorts)

A recording goes in, up to three finished 1080x1920 shorts come out (transcribe, plan, render each as a draft).
Approval and consent gate publishing only.

- CLI: `npm run shorts -- <path-to-recording> [--max 3] [--target 60]` prints one line per step and the result JSON; the exit code is non-zero on failure. `LLM_API_KEY` is read from the macOS keychain (`security find-generic-password -s c0mpiled15-llm -a openai -w`) when it is not set.
- HTTP (only when `DESK_ENABLED=1`, otherwise 404): `POST /api/shorts` (raw recording body, `x-filename` and optional `x-title` headers) returns `{ id }` at once; `GET /api/shorts/<id>` returns `status`, `step`, `error` and, when done, the `result`. Results page: `/shorts/<id>`.
- This is a **local development API without accounts**: it answers `OPTIONS` and sends `Access-Control-Allow-Origin: *` so screens on another local port can call it. Do not expose it to a network.

## Google Cloud Run

The pipeline also runs on Cloud Run (an API service plus one render job per recording, sharing a
bucket), so the Cloudflare app can call it without a tunnel. Setup, keys, the token and the
link-based upload for recordings over 32 MiB are in `DEPLOY.md`.
