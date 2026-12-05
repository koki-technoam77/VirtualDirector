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
- Never invent numbers. If there is no data, say so in the UI.

## LLM access
- Server-side only, through a single module `lib/llm.ts` (OpenAI-compatible chat endpoint).
- Base URL and model come from `factory/config.json`-independent app config in `lib/llm-config.ts`.
- The API key is read from `process.env.LLM_API_KEY`, injected at process start from the
  OS keychain. Never write keys to files. No `.env` files, no dotenv.
- Tests must mock `lib/llm.ts`; tests never call the network.

## Code conventions
- TypeScript, App Router. Pure logic lives in `lib/` with vitest unit tests next to it.
- Small files, early returns, no magic numbers, no new dependencies unless the spec needs one.
- UI copy in English. Article content may be Japanese or English.
