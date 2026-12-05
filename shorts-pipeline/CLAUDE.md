# Architecture decisions (stage 02 — read before writing a spec or code)

## Product
"Anyone Can Be Editor-in-Chief" — YC RFS: The $15-an-Hour Expert.
It coaches a person with no newsroom experience through an editor's decisions
(angle, what to cut, quote verification, consent). The AI proposes; the human decides.
The AI never publishes on its own.

## Structure
- Public site: statically rendered from published articles only. No API keys, no server calls.
- Editor desk: routes under `/desk`. Enabled only when `DESK_ENABLED=1` (local use).
  When disabled, `/desk` routes return 404.
- Content store is the repo itself:
  - `content/articles/<slug>.json` — `slug, title, summary, body (markdown), quotes[],
    interviewee, angle, status ("draft" | "published"), consent (boolean), createdAt, publishedAt`
  - `content/transcripts/<slug>.txt` — the interview transcript the article is based on.

## Rules that code must enforce (not the model)
- A quote is valid only if it is an exact substring of the transcript after whitespace
  normalisation. Invalid quotes block publishing.
- Publishing requires `consent === true`.
- Numbers the app itself computes and displays (counts, analytics) must come from real data.
  If there is no data, say so in the UI.
- Ruling (after request 002 failed review six times): the rule above is about app-computed
  numbers only. Code must NOT try to judge whether prose is factually supported. Remove any
  heuristic that detects numbers or number words in AI-written or human-written text.
  AI-written text is always shown as a proposal; checking its claims is the editor's job,
  and the editor checklist is where the product asks for that check.
- A pick without an explicit, valid angle index is rejected.
- Ruling (after request 003 failed review three times): the same principle covers style.
  Code must not enforce sentence counts, length or style of prose (for example "one-sentence
  summary" is a prompt instruction and a hint shown to the editor, not a validation rule).
  Code only checks that required fields are non-empty.
- Ruling: the editor desk is a local, single-user, single-tab tool. Multi-tab races,
  concurrent editors, double submissions of a stale form and disk-full conditions are out of
  scope and can never be blocking. Normal sequential use must work.

## Design rulings (added after request 002 failed review three times)
- Quote verification has ONE implementation: `lib/quote.ts`. A quote is verified when,
  after whitespace normalisation, it is an exact substring of the transcript AND both ends
  of the match fall on word-segment boundaries of the transcript as computed by
  `Intl.Segmenter(undefined, { granularity: "word" })`. No hand-written word-boundary or
  punctuation heuristics. This must work for Japanese and English
  ("We can" is not a quote of "We cannot"; "続けます。" is a quote of "続けます。明日も。").
- Three angles count as different only if their three lead quotes are different after
  normalisation (case, whitespace and punctuation ignored). Otherwise show a retry message.
- The server never trusts a transcript or quote sent back from the browser. A proposal is
  stored server-side under an id; picking sends only the proposal id and the angle index.
- File names for new content use a random id suffix, so two saves can never collide.

## LLM access
- Server-side only, through a single module `lib/llm.ts` (OpenAI-compatible chat endpoint).
- Base URL and model name live in `lib/llm-config.ts`.
- The API key is read from `process.env.LLM_API_KEY`, injected at process start from the
  OS keychain. Never write keys to files. No `.env` files, no dotenv.
- Tests must mock `lib/llm.ts`; tests never call the network.

## Code conventions
- TypeScript, App Router. Pure logic lives in `lib/` with vitest unit tests next to it.
- Small files, early returns, no magic numbers, no new dependencies unless the spec needs one.
- UI copy in English. Article content may be Japanese or English.

## Product direction update (16:40): "Anyone Can Be a Video Editor-in-Chief"
Seed: a busy expert (for example a clinic director) wants a video channel but has no time.
The AI is the editor-in-chief and editor: it plans the video, tells a staff member exactly
what to record, turns the recording into a cut, and asks the expert only for quick approvals.
The article flow already built stays; videos are a second content type on the same site.

### Video structure
- `content/videos/<id>/video.json` — `id, title, description, chapters[], status
  ("recorded" | "cut-proposed" | "approved" | "rendered" | "published"), consent,
  expertApproved, createdAt, publishedAt, brief?`
- `content/videos/<id>/transcript.json` — `segments: [{ index, start, end, text }]` (seconds).
- `content/videos/<id>/cutplan.json` — `keep: [{ segmentIndex, reason, approved: true|false|null }]`,
  plus the proposed title, description and chapters.
- `content/videos/<id>/source.*` — the uploaded recording. Git-ignored.
- `public/videos/<id>.mp4` and `public/videos/<id>.vtt` — the rendered video and subtitles.

### Rules that code must enforce for video
- A cut plan may only reference segment indexes that exist in the transcript.
- Words shown or subtitled for a segment are always the transcript text, never AI rewrites.
- Rendering uses only segments with `approved === true`, and requires `expertApproved === true`.
- Publishing requires a rendered file, `expertApproved === true` and `consent === true`.

### Media and speech rules
- ffmpeg/ffprobe are called only from `lib/media.ts`, with `execFile` and argument arrays
  (never a shell string). File paths are built by code from the video id (id pattern
  `[a-z0-9-]+`), never taken from user input.
- Uploads go through a route handler under `app/desk/api/` that streams to disk
  (limit 300 MB). Do not send recordings through server actions.
- Speech-to-text goes only through `lib/asr.ts`: extract mono 16 kHz MP3 with ffmpeg, then
  `POST https://api.shisa.ai/asr/srt/audio_llm` with JSON `{ audio: <base64>, vad: "segments" }`
  and `Authorization: Bearer <LLM_API_KEY>`; the response has `segments: [{ start, end, text }]`.
  (Endpoint shape is from the provider's docs and not yet exercised with a real key: keep the
  parser tolerant and the error message readable.)
- LLM: set `LLM_BASE_URL` to `https://api.shisa.ai/openai/v1` and `LLM_MODEL` to
  `shisa-ai/shisa-v2.1-llama3.3-70b` in `lib/llm-config.ts`.
- Unit tests mock `lib/asr.ts`, `lib/llm.ts` and `lib/media.ts`. One integration test may run
  real ffmpeg on a generated test tone and must skip itself when ffmpeg is missing.
- Out of scope: uploading to YouTube, accounts, multi-user, mobile-specific layouts beyond
  a single-column card that works at phone width.
- Target length: a cut plan with a target length is valid only if the summed duration of its
  kept segments is less than or equal to the target. Code computes the sum from the transcript
  times; the model's own claim about length is never used.
- Positioning (16:50): a video factory for clinics that want to post videos as marketing but
  have no time. Cautions about publishing risk are produced by the model, stored as an optional
  `caution` string on a kept segment, and shown to the expert. Code never blocks on a caution
  and never tries to detect such content itself.

## Direction update (17:05): video only, telops with Remotion
- This product is a video factory. Article features are removed (request 009). Everything
  above that describes articles, angles, drafts or quote verification is history, not a rule.
  Do not touch `factory/` history (requests, specs, holdouts, ledger of 001-004 stay as evidence).
- After removal: the public home lists published videos only; `/desk` lists videos only.

### Telop (burned-in caption) rules
- Pipeline: ffmpeg (`lib/media.ts`) cuts and joins the approved segments into
  `content/videos/<id>/cut.mp4` (git-ignored); Remotion then burns telops onto it and writes
  `public/videos/<id>.mp4`. The `.vtt` file is still produced for accessibility.
- Telop text is always the transcript text of the approved segments, mapped onto the cut
  timeline. Splitting a long segment into pages is done by a pure function in `lib/telop.ts`
  (split on sentence punctuation, then by a maximum character count; time is shared between
  pages in proportion to their character count because the speech API gives no word timings).
  Captions are passed to Remotion as `{ text, startMs, endMs }[]`.
- Remotion code lives in `remotion/` (`index.ts`, `Root.tsx`, composition id `TelopVideo`).
  Composition size, fps and duration come from the input props via `calculateMetadata`.
  Render each caption page in a `<Sequence>`; use only frame-based animation
  (`useCurrentFrame`, `interpolate`/`spring`), never CSS transitions or timers.
- Rendering is called only from `lib/telop-render.ts` using `@remotion/bundler` (`bundle`) and
  `@remotion/renderer` (`selectComposition`, `renderMedia`, codec h264). Read the installed
  package docs/types for the exact API and for how a local video file must be exposed to the
  composition (public dir + `staticFile`, or a local URL) — do not guess.
- Telop look: bottom centre, bold, white text with a dark outline, at most two lines, inside
  safe margins, readable at phone size. A font stack that renders Japanese and English.
- Unit tests mock `lib/telop-render.ts`. Add `npm run telop:smoke`, a script that really renders
  a 3-second generated clip with two caption pages and prints the output path. It is not part
  of `npm test`.
- Add a README line: Remotion has its own licence terms (see remotion.dev/license).

### Silence trimming rules (request 011)
- Silences are detected only in `lib/media.ts` with ffmpeg `silencedetect`
  (named constants: noise threshold -35 dB, minimum silence 0.45 s, padding kept 0.12 s per side).
- A pure, unit-tested module `lib/timeline.ts` builds the final timeline: for each approved
  segment in plan order, remove detected silences longer than the minimum (keeping the padding),
  giving a list of source ranges plus a function that maps a source time to an output time.
  Rendering, VTT and telop timing all use this one timeline; nothing else computes output times.
- The desk shows three numbers computed by code: original length, length after the editor's
  cuts, length after silence trimming.
- Trimming never changes what is said: no speech range is dropped, only silence.

## Direction update (17:10): the output is short vertical videos
Team flow: (1) the user gives a site or channel link, (2) the product proposes what to record
and a talking-point list or script, (3) the expert records about ten minutes, (4) the product
returns three good short videos. This repo's job is step 4: recording in, finished shorts out.
Steps 1-2 are built by teammates and are out of scope here.

### Short video rules
- Output format is fixed: 1080x1920, 30 fps, h264 + aac. The source is fitted with
  `objectFit: "cover"` (centre crop for landscape recordings).
- One recording produces up to three shorts. `cutplan.json` becomes
  `shorts: [{ id, hook, title, description, keep: [{ segmentIndex, reason, caution?, approved }] }]`.
  Each short is at most 60 seconds (computed by code from the timeline), a segment may be used
  by at most one short, and each short is approved, rendered and published on its own.
  Files: `public/videos/<videoId>-<shortId>.mp4` and `.vtt`.
- `hook` is a short on-screen title written by the model (max 28 characters). It is shown as a
  title card, never as something the expert said, and the expert sees it before approving.
- Effects are template features in the Remotion composition, all frame-based: hook title card
  over the first 2 seconds, a thin progress bar, a gentle punch-in zoom (scale 1.00 to 1.06)
  that alternates per caption page, and a 1.5 second end card with the channel name.
- Background music: files in `assets/bgm/*.mp3`. The repo ships exactly one loop that is
  synthesised by our own script (`npm run bgm:make`, ffmpeg tone generator), so there is no
  third-party music in the repo. Music is looped under the voice at a fixed low volume
  (named constant) and can be switched off per short. Never download music.

## Provider update (17:15): OpenAI for speech-to-text and the LLM
- This replaces the earlier provider lines above. Key: `process.env.LLM_API_KEY` (unchanged name).
- `lib/llm-config.ts`: `LLM_BASE_URL = "https://api.openai.com/v1"`; the chat model and the
  transcription model are named constants in that file (a human sets the exact ids after
  listing `/v1/models` with the real key; keep whatever ids are there, do not invent new ones).
- `lib/asr.ts`: extract mono 16 kHz MP3 at 48 kbps with ffmpeg, then
  `POST {LLM_BASE_URL}/audio/transcriptions` as multipart form data with `file`, `model`,
  `response_format=verbose_json`, `timestamp_granularities[]=segment` and
  `timestamp_granularities[]=word`. Parse `segments[{start,end,text}]` and, when present,
  `words[{word,start,end}]`. Store words in `transcript.json` as an optional `words` array.
  Keep the parser tolerant (missing `words` is fine) and error messages readable.
- Telop pages use real word timings when `words` exist; otherwise the proportional split.
- Add `npm run desk`: starts the dev server with `DESK_ENABLED=1` and `LLM_API_KEY` read from the
  macOS keychain (`security find-generic-password -s c0mpiled15-llm -a openai -w`); if the key
  is missing it prints one clear line and exits. The key is never written to a file or logged.

### Quality rules for the finished short (requests 013 and later)
- Voice loudness is normalised with ffmpeg `loudnorm` to a named-constant target (-14 LUFS)
  before music is mixed in.
- Emphasis: the model may mark up to three emphasis words per short. Code accepts a mark only
  if that exact word occurs in the short's kept transcript text; accepted words are drawn in the
  accent colour. Emphasis never changes the text.
- All look-and-feel values (font, sizes, colours, margins, zoom amount, music volume) live in
  one file, `remotion/theme.ts`, so a designer can change the look without touching logic.
- `npm run studio` opens Remotion Studio on the `TelopVideo` composition with a bundled sample
  (generated clip + sample captions), so the look can be tuned live without running the desk.

### Rulings after request 010 failed review three times
- Caption pages never cross a cut. Each page's frame range is clamped inside the kept range it
  belongs to (start frame floored, end frame not after the range's last frame). A page that is
  shorter than 3 frames after clamping is merged into its neighbour in the same range.
- Leading and trailing whitespace of a caption page is trimmed on purpose; the width budget
  counts visible characters only. Neither is a defect.
- `lib/asr.ts` must follow the OpenAI provider ruling above now (not in a later request): no
  request and no credential is ever sent to any other host.

## Scope update (17:55): this repo is the generation pipeline
Teammates build the product UI. This repo's job: a recording is uploaded, finished shorts come
out. Do not add or polish editor-desk UI. Existing desk pages may stay as they are.

### Pipeline rules (request 015)
- `lib/pipeline.ts` exposes one function that takes a recording and produces up to three
  shorts: store the recording, transcribe, propose the shorts plan, then render every proposed
  short automatically. Steps run in order; progress is written to
  `content/videos/<id>/job.json` as `{ status: "queued"|"running"|"done"|"failed", step, error?, updatedAt }`.
- Ruling change: rendering no longer needs expert approval. Shorts are generated as drafts
  right after upload. Approval and consent gate PUBLISHING only (unchanged there).
- Result file `content/videos/<id>/result.json`: `{ id, sourceSeconds, shorts: [{ id, hook,
  title, description, seconds, file, vtt, cautions: string[] }] }` where `file` and `vtt` are
  URL paths under `/videos/`.
- CLI: `npm run shorts -- <path-to-recording> [--max 3] [--target 60]` runs the pipeline,
  prints one progress line per step and the result JSON at the end, and exits non-zero on failure.
- HTTP API for the teammates' UI (enabled only when `DESK_ENABLED=1`, otherwise 404):
  - `POST /api/shorts` — raw recording in the body, `x-filename` and optional `x-title`
    headers; returns `{ id }` immediately and continues in the background.
  - `GET /api/shorts/<id>` — returns the job (`status`, `step`, `error`) and, when done, the result.
  - Both send `Access-Control-Allow-Origin: *` and answer `OPTIONS`, because the UI may run on
    another local port. This is a local development API with no accounts; say so in the README.
- A minimal results page `/shorts/<id>` (also only when `DESK_ENABLED=1`): shows the job status
  and, when done, each short with a video player, hook, title, description, length, cautions
  and a download link. Plain markup; teammates will replace it.
- Remotion robustness: pass `timeoutInMilliseconds: 240000` to `selectComposition` and
  `renderMedia`; bundle once per process and reuse the bundle for all shorts; render shorts one
  after another, never in parallel.
- `npm run desk` and `npm run shorts` read `LLM_API_KEY` from the macOS keychain
  (`security find-generic-password -s c0mpiled15-llm -a openai -w`) when the variable is not
  already set; if missing, print one clear line and exit. Never log or store the key.
- Unit tests mock transcription, the LLM and rendering. No test calls the network or Remotion.

## Effects and sound (requests 013 and 016) — replaces the earlier music rule
- No synthesised loop and no `bgm:make` script. Music comes from `assets/bgm/*.mp3`, which are
  user-supplied, git-ignored tracks named by mood (`calm-warm.mp3`). The model picks one file
  name per short from the list of files that exist; code accepts the pick only if that file
  exists, otherwise the short has no music. An empty folder is normal and must not fail.
- Sound effects are the CC0 files in `assets/sfx/` (see `index.json`, kinds: pop, click, whoosh,
  ding). Use them from the Remotion composition: one pop when the hook title appears, a quiet
  whoosh at each cut between kept ranges, one ding on the end card. Volumes are named constants
  in `remotion/theme.ts`; effects are quieter than the voice.
- Word-level telop: when word timings exist, the word being spoken is drawn in the accent colour
  and each caption page pops in with a short spring. Without word timings the page still pops in.
- Request 013 is visuals only (telop animation, hook title card, progress bar, zoom, end card,
  emphasis colour, `remotion/theme.ts`, `npm run studio`). Request 016 is sound only
  (loudness normalisation, music pick and mix, sound effects).
- Defect seen in a real render (fix in request 016's build if touched, otherwise leave): a
  caption page rendered on three lines. A page must fit two lines at the theme font size; the
  splitter's maximum characters per page must be derived from the width budget so this holds.
- Shorts are 20 to 60 seconds (team rule). A proposed short under 20 seconds is rejected by code
  and the model is asked once to extend it or merge topics; if it still fails, that short is dropped.
- Ruling (after request 016 failed review three times): "the voice stays clearly louder" is
  defined by fixed levels, not by a per-word guarantee. The voice is normalised to the target
  loudness; music plays at a fixed gain of -22 dB or lower and effects at -16 dB or lower relative
  to full scale (named constants in `remotion/theme.ts`). Meeting those constants satisfies the
  requirement. Per-word ducking or measuring individual words is out of scope and can never be a
  blocking finding.

### Japanese quality rules (request 017)
- Vocabulary hints: the transcription request carries a `prompt` built by code from the video
  title plus optional user terms (CLI `--terms "a,b"`, API header `x-terms`, URL-encoded,
  comma separated; at most 20 terms, 200 characters in total). This only biases spelling of
  what was said; nothing else in the pipeline changes. Seen in a real run: 更年期 was
  transcribed as 高年期 without a hint.
- Telop line breaking for Japanese: the telop text style uses `wordBreak: "auto-phrase"` and
  `textWrap: "balance"` (values live in `remotion/theme.ts`), so a line never breaks inside a
  phrase such as から. The two-line limit still holds: the per-page character budget for
  text without spaces is a named constant sized for two lines at the theme font size.
- The 20 to 60 second rule above is implemented in this request if it is not yet enforced.
- Ruling (after request 017 failed review three times): a caption page shorter than 3 frames
  that cannot be merged with a neighbour inside the character budget is allowed to stay as it
  is. No words may be dropped to avoid it. This can never be a blocking finding.

## Hosted mode rules (request 018) — so the pipeline can run behind a public URL
The local flow must keep working exactly as it does now when none of the new variables are set.
- Shared secret: when `PIPELINE_TOKEN` is set, `POST /api/shorts` requires the header
  `x-pipeline-token` with the same value (constant-time comparison); otherwise 401 with a
  readable JSON error. `GET` routes stay open (they only expose job state and finished videos).
  When the variable is not set, nothing changes. The token is never logged.
- Pull mode: `POST /api/shorts` also accepts `content-type: application/json` with
  `{ "sourceUrl": "https://…", "filename": "take-1.mov", "title"?: string, "terms"?: string[] }`.
  The pipeline downloads the recording itself (https only, streamed to disk, the existing size
  limit applies, 5 minute timeout, redirects followed at most 3 times, private/loopback hosts
  refused) and then runs the same job. The URL is never logged or stored in result files
  because it may carry a signature.
- Serving finished files in production: `next start` does not serve files written to `public/`
  after the build. Add `GET /api/shorts/<id>/files/<name>` that streams
  `public/videos/<id>-<shortId>.mp4|.vtt` from disk with correct content type and HTTP Range
  support (206), 404 for anything that does not match `^[a-z0-9-]+\.(mp4|vtt)$` or does not
  belong to that job. `result.json` and the API responses use these URLs for `file` and `vtt`.
- `PUBLIC_BASE_URL` (optional): when set, `file`/`vtt` in API responses are absolute URLs on it.
- CORS stays `*` on these routes; `OPTIONS` allows the `x-pipeline-token`, `x-filename`,
  `x-title`, `x-terms` and `content-type` headers.
- Unit tests cover: token required/accepted/absent-variable, pull mode validation and refusal
  of private hosts, file route name validation and Range. No test calls the network.
