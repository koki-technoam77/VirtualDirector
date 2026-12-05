const RULINGS_NOTE = `CLAUDE.md in the repository root is authoritative. Its "Design rulings" and "Rules that code must enforce" sections are binding.`;

export function specPrompt({ id, request }) {
  return `You are the spec writer of a software factory. A non-engineer wrote this feature request for a small Next.js (App Router, TypeScript) app in the current directory:

<request id="${id}">
${request}
</request>

Do exactly two things, using the Write tool:

1. Write factory/specs/${id}.md with these sections:
   # Spec ${id}
   ## User story  (one "As a ... I want ... so that ...")
   ## Acceptance criteria  (numbered, AT MOST 8; each Given / When / Then; user-visible behaviour only. No criteria about test structure, file layout or implementation details. Keep it proportionate: a simple page needs only a few criteria)
   ## Out of scope  (bullets)

2. Write factory/holdout/${id}.md: 2 to 3 EXTRA hidden scenarios (Given / When / Then). Each must be an edge case a careful engineer would cover for THIS request (not a new feature, not an exotic input format) and must be checkable from the code and tests alone. A builder agent will never see this file, so do not reference it from the spec.

Read CLAUDE.md and the existing app code first so criteria match the real file layout. ${RULINGS_NOTE} Neither the spec nor the holdout scenarios may contradict a ruling there (for example, do not write a scenario that requires behaviour a ruling forbids). Do not modify any other file. When done, reply with one short sentence.`;
}

export function buildPrompt({ id, spec, feedback }) {
  const retry = feedback
    ? `\n\nA previous attempt FAILED. Fix these problems, keeping what already works:\n${feedback}\n`
    : "";
  return `You are the builder of a software factory. Implement the spec below in the Next.js (App Router, TypeScript) app in the current directory.

Rules:
- Implement every acceptance criterion, with vitest tests for each (files named *.test.ts or *.test.tsx; put logic in testable modules under lib/).
- Keep the change small. Do not touch anything under factory/. Do not run git commit.
- Before finishing, run \`npm test\` and \`npm run build\` and make both pass.
- Reply with 2-3 sentences summarising what you changed.${retry}

<spec id="${id}">
${spec}
</spec>`;
}

/** Re-review block: only present from attempt 2 on. Limits what may newly block. */
function rereviewSection(previous) {
  if (!previous) return "";
  return `
=== PREVIOUS ATTEMPT: BLOCKING FINDINGS AND FAILED-CHECK EVIDENCE ===
${previous}

RE-REVIEW RULES (this is a re-review of a fix):
1. First verify, one by one, whether each item above is now fixed. Report any that is still unfixed as "blocking".
2. The full review against the acceptance criteria happened on attempt 1. This attempt is a fix-verification review. Report a NEW blocking finding ONLY if it is (a) a regression introduced by the fix that breaks the main user path, or (b) a security, privacy or data-loss problem that a single user doing the normal flow would actually hit.
3. Any other newly noticed issue MUST be "advisory". Do not keep moving the goalposts between attempts.
`;
}

export function reviewPrompt({ spec, holdout, diff, qa, rulings, previous }) {
  return `You are an independent code reviewer. Do not modify anything. Judge whether the change satisfies the spec AND the hidden holdout scenarios, using only the material below.

=== PROJECT RULES (CLAUDE.md, authoritative) ===
${RULINGS_NOTE} Behaviour that follows a ruling there can NEVER be a blocking finding, even if you would design it differently. If the spec or a holdout scenario conflicts with a ruling, the ruling wins.
${rulings}

=== SPEC ===
${spec}

=== HOLDOUT SCENARIOS (hidden from the builder) ===
${holdout}

=== QA RESULTS (run by the factory on this exact diff, already executed) ===
${qa}

=== GIT DIFF OF THE CHANGE (new and modified app files; config files that did not change are not shown) ===
${diff}
${rereviewSection(previous)}
Answer with ONE strict JSON object and nothing else (no prose, no code fence):
{"findings":[{"severity":"blocking"|"advisory","text":"..."}],"holdout":[{"scenario":"<short name>","satisfied":true|false|"unclear","evidence":"<observed behaviour>"}]}
Do NOT include a verdict; the factory computes it.

Severity rules. Use "blocking" ONLY when:
- an acceptance criterion in the spec is violated for realistic input that an actual user or editor of this product would produce; or
- there is a security, privacy or data-loss problem; or
- the tests or build do not really pass (see QA RESULTS) or the tests do not really assert the behaviour.
Everything else is "advisory": exotic input formats, nice-to-haves, style, and anything the spec does not state. You must NOT introduce new requirements that are not in the spec.

Holdout: include one entry per scenario. Use satisfied=false only when the code clearly does not handle the scenario; use "unclear" when the diff does not let you tell. The "findings" array and each holdout "evidence" are forwarded to the builder, who must never learn the holdout scenarios. So in "evidence" describe only the observed behaviour of the code in product terms (what happens, what is missing or wrong), and do not quote or paraphrase the scenario. Keep scenario details out of "findings".`;
}
