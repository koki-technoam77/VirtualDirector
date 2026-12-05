import { useCallback, useEffect, useState } from "react";

import type { ProjectState } from "../lib/db.server";
import { describeResearch, RESEARCH_POLL_MS, shouldPoll, type StepRow } from "../lib/research-view";

type Proposal = ProjectState["proposals"][number];

const card = "space-y-3 rounded-2xl border border-stone-200 bg-white p-4";
const button = "rounded-full bg-accent px-5 py-2 text-sm font-bold text-stone-950 disabled:opacity-50";

async function readJson<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new Error(body?.error ?? `通信に失敗しました（${res.status}）`);
  return body;
}

function StepList({ steps }: { steps: StepRow[] }) {
  return (
    <ol className="space-y-2" aria-label="調査の進み具合">
      {steps.map((s, i) => (
        <li key={s.name} className={s.status === "todo" ? "text-stone-400" : "font-bold"} aria-current={s.status === "current" ? "step" : undefined}>
          {s.status === "done" ? "✓" : i + 1}. {s.name}
          {s.status === "current" && "（実行中）"}
        </li>
      ))}
    </ol>
  );
}

function ProposalCard({ proposal, criteriaNames }: { proposal: Proposal; criteriaNames: Map<string, string> }) {
  return (
    <li className={card}>
      <h3 className="text-base font-bold">{proposal.title}</h3>
      <p className="text-sm text-stone-700">{proposal.why}</p>
      {proposal.criteria.length > 0 && (
        <p className="text-xs text-stone-500">ねらう基準: {proposal.criteria.map(id => criteriaNames.get(id) ?? id).join("、")}</p>
      )}
      {proposal.talkingPoints.length > 0 && (
        <div>
          <p className="text-sm font-bold">話すポイント</p>
          <ul className="list-disc pl-5 text-sm">
            {proposal.talkingPoints.map(point => <li key={point}>{point}</li>)}
          </ul>
        </div>
      )}
      {proposal.script.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-bold">台本</p>
          {proposal.script.map((line, i) => (
            <p key={`${i}-${line.text}`} className="text-sm">
              {line.text}
              {line.factual && line.sourceUrl && (
                <span className="block text-xs text-stone-500">根拠: {line.sourceQuote ? `「${line.sourceQuote}」 ` : ""}{line.sourceUrl}</span>
              )}
            </p>
          ))}
        </div>
      )}
    </li>
  );
}

// Step 1 of the project page: runs/polls the research and shows what to film.
export function ResearchPanel({ projectId }: { projectId: string }) {
  const [state, setState] = useState<ProjectState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await readJson<ProjectState>(await fetch(`/api/projects/${projectId}/state`)));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "読み込めませんでした");
    }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const polling = shouldPoll(state);
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => void load(), RESEARCH_POLL_MS);
    return () => clearInterval(timer);
  }, [polling, load]);

  const restart = async (text?: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await readJson(await fetch(`/api/projects/${projectId}/description`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(text ? { description: text } : {}),
      }));
      setDescription("");
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "うまくいきませんでした");
    } finally {
      setBusy(false);
      await load();
    }
  };

  if (!state) return <p className="text-sm text-stone-600" role="status">{loadError ?? "読み込み中…"}</p>;

  const view = describeResearch(state);
  const criteriaNames = new Map((state.rubric?.criteria ?? []).map(c => [c.id, c.name]));
  return (
    <div className="space-y-4">
      {loadError && <p className="text-sm text-amber-700" role="status">{loadError}</p>}
      {view.kind === "researching" && (
        <div className={card} role="status">
          <p className="text-sm text-stone-700">サイトを調べて、撮る動画を考えています。</p>
          <StepList steps={view.steps} />
        </div>
      )}
      {view.kind === "needs_description" && (
        <div className={card}>
          <p className="text-sm text-stone-700">サイトから読み取れる情報が少なかったため、お店や事業の説明を教えてください。</p>
          <textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            rows={5}
            className="w-full rounded-lg border border-stone-300 p-2 text-sm"
            aria-label="お店や事業の説明"
          />
          <button type="button" className={button} disabled={busy || !description.trim()} onClick={() => void restart(description)}>
            この説明で提案を作る
          </button>
        </div>
      )}
      {view.kind === "failed" && (
        <div className={`${card} border-red-200`} role="alert">
          <p className="text-sm text-red-700">{view.message}</p>
          <button type="button" className={button} disabled={busy} onClick={() => void restart()}>もう一度</button>
        </div>
      )}
      {view.kind === "proposals" && (
        <ul className="space-y-4">
          {view.proposals.map(p => <ProposalCard key={p.id} proposal={p} criteriaNames={criteriaNames} />)}
        </ul>
      )}
      {view.kind === "empty" && <p className="text-sm text-stone-600">提案はまだありません</p>}
      {actionError && <p className="text-sm text-red-700" role="alert">{actionError}</p>}
    </div>
  );
}
