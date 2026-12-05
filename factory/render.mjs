#!/usr/bin/env node
// Render factory/dashboard.html from factory/ledger.jsonl (data embedded, opens from file://).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { FACTORY_DIR, readLedger } from "./lib/ledger.mjs";

const events = readLedger();
// Advisory findings that survived a passing review (one "- " line each in factory/backlog.md).
const backlogPath = path.join(FACTORY_DIR, "backlog.md");
const backlogCount = existsSync(backlogPath)
  ? readFileSync(backlogPath, "utf8").split("\n").filter((l) => l.startsWith("- ")).length
  : 0;
// Escape "<" so embedded JSON can never close the script tag.
const data = JSON.stringify(events).replace(/</g, "\\u003c");

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Software factory dashboard</title>
<style>
  :root { --bg:#fff; --fg:#1b1f24; --muted:#656d76; --line:#d0d7de; --card:#f6f8fa; --pass:#1a7f37; --fail:#cf222e; --idle:#8c959f; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#0d1117; --fg:#e6edf3; --muted:#8d96a0; --line:#30363d; --card:#161b22; --pass:#3fb950; --fail:#f85149; --idle:#6e7681; }
  }
  body { font: 15px/1.5 system-ui, sans-serif; background: var(--bg); color: var(--fg); margin: 0; padding: 2rem; }
  h1 { margin: 0 0 .25rem; font-size: 1.4rem; }
  .subtitle { color: var(--muted); margin: 0 0 1.5rem; }
  .request { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 1rem 1.25rem; margin-bottom: 1.25rem; }
  .request-header { display: flex; gap: .75rem; align-items: baseline; flex-wrap: wrap; }
  .request-id { font-weight: 600; font-size: 1.05rem; }
  .request-status { font-weight: 600; }
  .request-status.passed { color: var(--pass); } .request-status.failed { color: var(--fail); }
  .timeline { display: flex; gap: .5rem; margin: 1rem 0; flex-wrap: wrap; }
  .stage { flex: 1 1 140px; border: 2px solid var(--idle); border-radius: 6px; padding: .5rem .75rem; background: var(--bg); }
  .stage.passed { border-color: var(--pass); } .stage.failed { border-color: var(--fail); } .stage.started { border-style: dashed; }
  .stage-name { font-weight: 600; text-transform: capitalize; }
  .stage-meta { color: var(--muted); font-size: .85rem; }
  .attempts { width: 100%; border-collapse: collapse; font-size: .85rem; margin-top: .5rem; }
  .attempts th, .attempts td { text-align: left; padding: .25rem .5rem; border-bottom: 1px solid var(--line); vertical-align: top; }
  .attempts .passed { color: var(--pass); } .attempts .failed { color: var(--fail); }
  .holdout h3, .commit { font-size: .95rem; margin: .75rem 0 .25rem; }
  .holdout li.satisfied { color: var(--pass); } .holdout li.unsatisfied { color: var(--fail); }
  .holdout .evidence { color: var(--muted); }
  code { font-family: ui-monospace, monospace; }
</style>
</head>
<body>
<h1>Software factory dashboard</h1>
<p class="subtitle" id="subtitle"></p>
<main id="requests"></main>
<script id="ledger-data" type="application/json">${data}</script>
<script>
(function () {
  var BACKLOG_COUNT = ${backlogCount};
  var events = JSON.parse(document.getElementById("ledger-data").textContent);
  var STAGES = [["01-spec", "spec"], ["03-build", "build"], ["04-qa", "qa"], ["05-review", "review"], ["06-integrate", "integrate"]];
  var root = document.getElementById("requests");

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function secs(ms) { return ms == null ? "-" : (ms / 1000).toFixed(1) + "s"; }

  var order = [], byRequest = {};
  events.forEach(function (e) {
    if (!byRequest[e.request]) { byRequest[e.request] = []; order.push(e.request); }
    byRequest[e.request].push(e);
  });
  document.getElementById("subtitle").textContent =
    order.length + " request(s), " + events.length + " ledger event(s), " + BACKLOG_COUNT + " advisory item(s) in backlog.md. Generated from ledger.jsonl.";

  order.forEach(function (id) {
    var evs = byRequest[id];
    var loop = evs.filter(function (e) { return e.stage === "loop"; }).pop();
    var card = el("section", "request");
    var head = el("div", "request-header");
    head.appendChild(el("span", "request-id", id));
    var status = loop ? loop.status : "running";
    head.appendChild(el("span", "request-status " + status, status));
    if (loop) head.appendChild(el("span", "stage-meta", loop.summary));
    card.appendChild(head);

    var timeline = el("div", "timeline");
    STAGES.forEach(function (s) {
      var done = evs.filter(function (e) { return e.stage === s[0] && e.status !== "started"; });
      var last = done[done.length - 1];
      var box = el("div", "stage " + (last ? last.status : "idle"));
      box.appendChild(el("div", "stage-name", s[1]));
      box.appendChild(el("div", "stage-meta", last ? last.status + " - " + done.length + " attempt(s)" : "not run"));
      var total = done.reduce(function (a, e) { return a + (e.duration_ms || 0); }, 0);
      if (last) box.appendChild(el("div", "stage-meta", secs(total) + " total"));
      timeline.appendChild(box);
    });
    card.appendChild(timeline);

    var table = el("table", "attempts");
    var hr = el("tr");
    ["stage", "attempt", "agent", "status", "duration", "summary"].forEach(function (h) { hr.appendChild(el("th", "", h)); });
    table.appendChild(hr);
    evs.filter(function (e) { return e.status !== "started" && e.stage !== "loop"; }).forEach(function (e) {
      var tr = el("tr");
      [e.stage, String(e.attempt), e.agent, e.status, secs(e.duration_ms), e.summary || ""].forEach(function (v, i) {
        tr.appendChild(el("td", i === 3 ? e.status : "", v));
      });
      table.appendChild(tr);
    });
    card.appendChild(table);

    var reviews = evs.filter(function (e) { return e.stage === "05-review" && e.details && e.status !== "started"; });
    var rev = reviews[reviews.length - 1];
    if (rev) {
      var box = el("div", "holdout");
      var fnd = rev.details.findings || [];
      var nBlock = fnd.filter(function (f) { return f.severity === "blocking"; }).length;
      var nAdv = fnd.filter(function (f) { return f.severity !== "blocking"; }).length;
      box.appendChild(el("h3", "", "Reviewer findings (attempt " + rev.attempt + ", " + rev.agent + "): " + nBlock + " blocking, " + nAdv + " advisory"));
      var fl = el("ul");
      fnd.forEach(function (f) {
        fl.appendChild(el("li", f.severity === "blocking" ? "unsatisfied" : "evidence", f.severity + ": " + f.text));
      });
      box.appendChild(fl);
      box.appendChild(el("h3", "", "Reviewer holdout results"));
      var ul = el("ul");
      (rev.details.holdout || []).forEach(function (h) {
        var li = el("li", h.satisfied === true ? "satisfied" : h.satisfied === false ? "unsatisfied" : "evidence");
        li.appendChild(document.createTextNode((h.satisfied === true ? "satisfied: " : h.satisfied === false ? "NOT satisfied: " : "unclear: ") + h.scenario + " "));
        li.appendChild(el("span", "evidence", "- " + (h.evidence || "")));
        ul.appendChild(li);
      });
      if (!ul.children.length) ul.appendChild(el("li", "", "No holdout results recorded."));
      box.appendChild(ul);
      card.appendChild(box);
    }

    var integ = evs.filter(function (e) { return e.commit; }).pop();
    if (integ) {
      var c = el("p", "commit", "Commit: ");
      c.appendChild(el("code", "", integ.commit));
      card.appendChild(c);
    }
    root.appendChild(card);
  });
  if (!order.length) root.appendChild(el("p", "stage-meta", "Ledger is empty."));
})();
</script>
</body>
</html>
`;

const out = path.join(FACTORY_DIR, "dashboard.html");
writeFileSync(out, html);
console.log(`wrote ${path.relative(process.cwd(), out)} (${events.length} events)`);
