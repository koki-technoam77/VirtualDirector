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
