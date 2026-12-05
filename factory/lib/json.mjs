/**
 * Defensively extract the first parseable JSON object from model output.
 * Handles code fences and prose around the object. Returns null on failure.
 */
export function extractJsonObject(text) {
  const cleaned = text.replace(/```(?:json)?/gi, "");
  for (let start = cleaned.indexOf("{"); start !== -1; start = cleaned.indexOf("{", start + 1)) {
    const end = matchingBrace(cleaned, start);
    if (end === -1) continue;
    try {
      const value = JSON.parse(cleaned.slice(start, end + 1));
      if (value && typeof value === "object" && !Array.isArray(value)) return value;
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

function matchingBrace(text, start) {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i;
  }
  return -1;
}

const asText = (v) => String(typeof v === "string" ? v : (v?.text ?? JSON.stringify(v)));

/** Normalise one finding. Legacy plain strings and unknown severities count as advisory. */
function normaliseFinding(f) {
  const severity = f && typeof f === "object" && f.severity === "blocking" ? "blocking" : "advisory";
  return { severity, text: asText(f) };
}

/** Normalise one holdout entry: satisfied is strictly true | false | "unclear". */
function normaliseHoldout(h) {
  const raw = h?.satisfied;
  const satisfied = raw === true || raw === "true" ? true : raw === false || raw === "false" ? false : "unclear";
  return { scenario: String(h?.scenario ?? "?"), satisfied, evidence: String(h?.evidence ?? "") };
}

/**
 * Compute the review verdict in the runner. Any model-supplied `verdict` field is ignored.
 * Fails iff there is at least one blocking finding or one holdout scenario with satisfied === false.
 * "unclear" holdout results never fail the run; they are recorded as advisory.
 * Malformed reviewer output (or missing holdout results when expected) fails.
 */
export function computeReview(raw, { holdoutExpected }) {
  if (!raw) {
    const finding = { severity: "blocking", text: "Reviewer output was not a valid JSON object." };
    return { verdict: "fail", findings: [finding], blocking: [finding.text], advisory: [], holdout: [], failedHoldout: [] };
  }
  const findings = (Array.isArray(raw.findings) ? raw.findings : []).map(normaliseFinding);
  const holdout = (Array.isArray(raw.holdout) ? raw.holdout : []).map(normaliseHoldout);
  if (holdoutExpected && holdout.length === 0) {
    findings.push({ severity: "blocking", text: "Reviewer returned no holdout results." });
  }
  for (const h of holdout.filter((x) => x.satisfied === "unclear")) {
    findings.push({ severity: "advisory", text: `Holdout result unclear: ${h.scenario}${h.evidence ? ` (${h.evidence})` : ""}` });
  }
  const blocking = findings.filter((f) => f.severity === "blocking").map((f) => f.text);
  const advisory = findings.filter((f) => f.severity === "advisory").map((f) => f.text);
  const failedHoldout = holdout.filter((h) => h.satisfied === false);
  const verdict = blocking.length > 0 || failedHoldout.length > 0 ? "fail" : "pass";
  return { verdict, findings, blocking, advisory, holdout, failedHoldout };
}

/**
 * Build the retry feedback for the builder. Blocking findings are sent in full. For failed
 * holdout scenarios ONLY the reviewer's evidence (observed behaviour) is sent, never the scenario text.
 */
export function reviewFeedback(review) {
  const lines = review.blocking.map((t) => `- ${t}`);
  for (const h of review.failedHoldout) {
    lines.push(`- Observed behaviour reported by an independent check: ${h.evidence.trim() || "a hidden behavioural check failed (no detail given)"}`);
  }
  return `Independent review failed:\n${lines.join("\n")}`;
}
