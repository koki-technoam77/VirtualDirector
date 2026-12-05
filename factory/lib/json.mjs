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

/** Normalise a reviewer verdict; anything malformed becomes a failure. */
export function normaliseVerdict(raw, { holdoutExpected }) {
  if (!raw || (raw.verdict !== "pass" && raw.verdict !== "fail")) {
    return { verdict: "fail", findings: ["Reviewer output was not a valid verdict JSON."], holdout: [] };
  }
  const findings = Array.isArray(raw.findings) ? raw.findings.map(String) : [];
  const holdout = Array.isArray(raw.holdout) ? raw.holdout : [];
  const unsatisfied = holdout.filter((h) => h?.satisfied !== true);
  let verdict = raw.verdict;
  if (holdoutExpected && holdout.length === 0) {
    verdict = "fail";
    findings.push("Reviewer returned no holdout results.");
  }
  if (unsatisfied.length > 0) {
    verdict = "fail";
    findings.push(`${unsatisfied.length} holdout scenario(s) not satisfied.`);
  }
  return { verdict, findings, holdout };
}
