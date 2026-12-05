import { useCallback, useEffect, useState } from "react";

import type { ProjectState, ProposalWithChoice } from "../lib/db.server";
import type { Rubric, ScriptLine } from "../lib/types";

// プロジェクトの画面の「① 調査」「② 提案」「⑥ 参考にした動画」。

export const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-stone-900";
export const primaryButton =
  `rounded-full bg-accent px-6 py-3 text-base font-bold text-stone-950 hover:bg-[#f2c900] disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-600 motion-safe:transition-colors ${focusRing}`;
export const card = "rounded-3xl border border-stone-200 bg-white p-6 sm:p-8";

// workers/research-workflow.ts の RESEARCH_STEPS と同じ並び（画面の束にサーバーのコードを入れないため写している）
const STEPS = [
  { name: "サイトを読む", doing: "サイトを読んでいます…" },
  { name: "競合の動画を見る", doing: "競合の動画を見ています…" },
  { name: "提案を作る", doing: "提案を作っています…" },
] as const;
// workers/research-pages.ts の DESCRIPTION_URL と同じ値
const DESCRIPTION_URL = "about:description";
const DESCRIPTION_MAX = 6000;
const POLL_MS = 3000;

export function SectionHeading({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="flex items-center gap-3 text-xl font-bold">
      <span aria-hidden="true" className="h-1 w-6 rounded-full bg-accent" />
      {children}
    </h2>
  );
}

// 調査が動いているあいだだけ、3秒ごとに読み直す
export function useProjectState(projectId: string, initial: ProjectState) {
  const [state, setState] = useState(initial);
  useEffect(() => setState(initial), [initial]);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}/state`, { cache: "no-store" });
    if (res.ok) setState((await res.json()) as ProjectState);
  }, [projectId]);

  const running = state.project.status === "researching";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void refresh().catch(() => {}), POLL_MS);
    return () => clearInterval(timer);
  }, [running, refresh]);

  return { state, refresh };
}

async function post(url: string, body?: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.ok) return null;
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    return err?.error ?? `うまくいきませんでした（${res.status}）`;
  } catch {
    return "通信が途切れました。もう一度お試しください。";
  }
}

function StepList({ status, step }: { status: ProjectState["project"]["status"]; step: string | null }) {
  const current = STEPS.findIndex(s => s.name === step);
  return (
    <ol className="mt-5 space-y-3">
      {STEPS.map((s, i) => {
        const done = status === "proposed" || (status === "researching" && i < current);
        const active = status === "researching" && i === current;
        return (
          <li key={s.name} className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                done ? "bg-stone-900 text-accent" : active ? "bg-accent text-stone-950 motion-safe:animate-pulse" : "border border-stone-300 text-stone-500"
              }`}
            >
              {done ? "✓" : i + 1}
            </span>
            <span className={active ? "font-bold" : done ? "text-stone-700" : "text-stone-500"}>
              {s.name}
              <span className="sr-only">{done ? "（済み）" : active ? "（進行中）" : ""}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function DescriptionForm({ projectId, onSent }: { projectId: string; onSent: () => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="mt-5"
      onSubmit={async e => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const err = await post(`/api/projects/${projectId}/description`, { description: text });
        if (err) setError(err);
        else await onSent();
        setBusy(false);
      }}
    >
      <label htmlFor="description" className="text-sm font-bold">
        事業の説明
      </label>
      <textarea
        id="description"
        required
        rows={8}
        maxLength={DESCRIPTION_MAX}
        value={text}
        onChange={e => setText(e.target.value)}
        aria-describedby="description-hint"
        className="mt-2 block w-full rounded-xl border border-stone-500 bg-white px-4 py-3 text-base leading-7 text-stone-900 focus:border-stone-900 focus:outline-2 focus:outline-offset-2 focus:outline-stone-900"
      />
      <p id="description-hint" className="mt-2 text-sm text-stone-600">
        目安は400文字以上、{DESCRIPTION_MAX}文字までです（いま{text.length}文字）。
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm font-bold text-red-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || text.trim() === ""} className={`mt-5 ${primaryButton}`}>
        {busy ? "送っています…" : "この説明で調べる"}
      </button>
    </form>
  );
}

function RetryButton({ projectId, onSent }: { projectId: string; onSent: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-5">
      <button
        type="button"
        disabled={busy}
        className={primaryButton}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const err = await post(`/api/projects/${projectId}/retry`);
          if (err) setError(err);
          else await onSent();
          setBusy(false);
        }}
      >
        {busy ? "始めています…" : "もう一度調べる"}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-sm font-bold text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function ResearchSection({ state, onChanged }: { state: ProjectState; onChanged: () => Promise<void> }) {
  const { id, status, step, error } = state.project;
  const doing = STEPS.find(s => s.name === step)?.doing ?? "調査を始めています…";
  return (
    <section aria-labelledby="research-heading" className={card}>
      <SectionHeading id="research-heading">① 調査</SectionHeading>

      {status === "researching" && (
        <>
          <p role="status" className="mt-4 text-lg font-bold">
            {doing}
          </p>
          <p className="mt-2 leading-7 text-stone-700">
            数分かかります。この画面を閉じても調査は続きます。このページのURLを控えておけば、あとで開き直して続きを見られます。
          </p>
          <StepList status={status} step={step} />
        </>
      )}

      {status === "proposed" && (
        <>
          <p className="mt-4 font-bold">調査が終わりました。下に、撮るとよい動画の案が3つあります。</p>
          <StepList status={status} step={step} />
        </>
      )}

      {status === "needs_description" && (
        <>
          <p className="mt-4 text-lg font-bold">サイトの文章を、ほとんど読み取れませんでした。</p>
          <p className="mt-2 leading-7 text-stone-700">
            画像が中心のサイト、表示に JavaScript が必要なサイト、自動での読み取りを断っているサイトでは、こうなることがあります。代わりに、事業の説明を貼り付けてください。サービスの内容、地域、強み、営業時間など、サイトに書いてある文章をそのまま貼り付けていただくのがいちばん確実です。
          </p>
          <DescriptionForm projectId={id} onSent={onChanged} />
        </>
      )}

      {status === "failed" && (
        <div role="alert">
          <p className="mt-4 text-lg font-bold">調査が途中で止まりました。</p>
          {error && <p className="mt-2 leading-7 text-stone-700">{error}</p>}
          <p className="mt-2 leading-7 text-stone-700">少し時間をおいてから、もう一度お試しください。</p>
          <RetryButton projectId={id} onSent={onChanged} />
        </div>
      )}
    </section>
  );
}

function isWebUrl(u: string | undefined): u is string {
  return !!u && /^https?:\/\//i.test(u);
}

function shortUrl(u: string): string {
  try {
    const x = new URL(u);
    return decodeURI(x.host + (x.pathname === "/" ? "" : x.pathname));
  } catch {
    return u;
  }
}

function ScriptLineView({ line }: { line: ScriptLine }) {
  return (
    <li className="leading-7">
      <p>{line.text}</p>
      {line.factual && line.sourceQuote && (
        <div className="mt-1.5 rounded bg-stone-100 px-2.5 py-1.5 text-xs leading-5 text-stone-700">
          <p>
            <span className="font-bold">もとにした文：</span>「{line.sourceQuote}」
          </p>
          {isWebUrl(line.sourceUrl) ? (
            <a
              href={line.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`mt-1 inline-block break-all font-bold text-stone-900 underline underline-offset-4 ${focusRing}`}
            >
              {shortUrl(line.sourceUrl)}
              <span className="sr-only">（新しいタブで開きます）</span>
            </a>
          ) : line.sourceUrl === DESCRIPTION_URL ? (
            <p className="mt-1">貼り付けていただいた説明より</p>
          ) : null}
        </div>
      )}
    </li>
  );
}

// 仕上がりの見本。完成したショート動画の見た目（shorts-pipeline/remotion/theme.ts：ヒラギノ角ゴ W9、黒の縁取り、
// 上に見出し、下に字幕、黄色の進捗バー）を縮めて写している。見出しは案の名前、字幕は台本の1文目。映像はまだ無い。
// 縮めると W9 では画数の多い字（歯・療）がつぶれるので、見本だけ W8 にしている
function ProposalPreview({ proposal }: { proposal: ProposalWithChoice }) {
  const first = proposal.script[0]?.text;
  const outlined = "font-extrabold text-white [paint-order:stroke_fill] [text-wrap:balance]";
  return (
    <div
      aria-hidden="true"
      className="relative aspect-[9/16] w-44 shrink-0 overflow-hidden rounded-[18px] bg-gradient-to-b from-[#2b2b2b] via-[#1f1f1f] to-[#262626] font-sans lg:w-52"
    >
      <p className={`absolute inset-x-3 top-[14%] text-center text-[19px] leading-[1.3] [-webkit-text-stroke:1.2px_#111] ${outlined}`}>
        {proposal.title}
      </p>
      <p className="absolute inset-x-6 top-[40%] bottom-[37%] grid place-items-center rounded-md border border-dashed border-[#5a5a5a] p-1 text-center text-[11.5px] leading-normal text-[#c4c4c4]">
        ここに、撮った映像が入ります
      </p>
      {first && (
        <p className={`absolute inset-x-2 bottom-[13%] line-clamp-3 text-center text-[15px] leading-[1.3] [-webkit-text-stroke:1.1px_#111] ${outlined}`}>
          {first}
        </p>
      )}
      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
        <div className="h-full w-[22%] bg-accent" />
      </div>
    </div>
  );
}

// 表の行。広い画面（lg 以上）では左のラベル列が見出しになり、狭い画面では各セルが自分の見出しを出す
const ROW_LABELS = ["勧める理由", "効く採点項目", "話すこと", "台本"] as const;
const cellClass = "border-b border-stone-200 px-4 py-3.5 last:border-b-0 lg:px-[18px]";
const cellLabel = "mb-1 text-[13px] font-bold text-stone-600";

function ProposalColumn({
  proposal, index, criteria, decided, busy, onChoose,
}: {
  proposal: ProposalWithChoice; index: number; criteria: { id: string; name: string }[];
  decided: boolean; busy: boolean; onChoose: () => void;
}) {
  const helps = new Set(proposal.criteria);
  return (
    <div
      role="group"
      aria-label={`案 ${index + 1}`}
      className={`w-[80%] flex-none snap-start border border-stone-200 border-t-2 border-t-stone-900 lg:row-span-5 lg:grid lg:w-auto lg:grid-rows-subgrid lg:border-0 lg:border-l lg:border-l-stone-200 ${
        proposal.chosen ? "bg-chosen shadow-[inset_0_5px_0_var(--color-stone-900)]" : ""
      }`}
    >
      <div className={`${cellClass} flex flex-col items-center gap-3 pt-4 pb-5`}>
        <p className={`self-start text-[13px] font-bold ${proposal.chosen ? "text-stone-900" : "text-stone-600"}`}>案 {index + 1}</p>
        <h3 className="sr-only">{proposal.title}</h3>
        <ProposalPreview proposal={proposal} />
        {proposal.chosen ? (
          <p className="flex items-center gap-2 py-2.5 font-bold">
            <span aria-hidden="true" className="flex size-[22px] items-center justify-center rounded-full bg-accent text-xs text-stone-950">✓</span>
            この案を撮ります
          </p>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={onChoose}
            className={`rounded-full border-2 px-6 py-2.5 text-[15px] disabled:cursor-not-allowed disabled:opacity-60 motion-safe:transition-colors ${focusRing} ${
              decided
                ? "border-stone-300 bg-transparent font-medium text-stone-900 hover:border-stone-900"
                : "border-stone-900 bg-stone-900 font-bold text-white hover:bg-stone-700"
            }`}
          >
            これを撮る
          </button>
        )}
      </div>

      <div className={cellClass}>
        <h4 className={`${cellLabel} lg:sr-only`}>勧める理由</h4>
        <p className="text-sm leading-7">{proposal.why}</p>
      </div>

      <div className={cellClass}>
        {/* 広い画面（lg 以上）では透明にして、左のラベル列と点の行の高さをそろえる */}
        <h4 className={`${cellLabel} lg:text-transparent lg:select-none`}>効く採点項目</h4>
        <ul className="mt-1.5">
          {criteria.map(c => {
            const on = helps.has(c.id);
            return (
              <li
                key={c.id}
                className={`${on ? "flex" : "hidden lg:flex"} h-7 items-center justify-between border-b border-dashed border-stone-200 text-[13px] last:border-b-0`}
              >
                <span className="lg:sr-only">{c.name}</span>
                <span className="sr-only">{on ? "：効く" : "：効かない"}</span>
                <span
                  aria-hidden="true"
                  className={`size-3 shrink-0 rounded-full border-[1.5px] ${on ? "border-stone-900 bg-stone-900" : "border-stone-500"}`}
                />
              </li>
            );
          })}
        </ul>
      </div>

      <div className={cellClass}>
        <h4 className={`${cellLabel} lg:sr-only`}>話すこと</h4>
        <ol className="list-decimal space-y-1 pl-5 text-sm leading-7">
          {proposal.talkingPoints.map((t, i) => <li key={i}>{t}</li>)}
        </ol>
      </div>

      <div className={cellClass}>
        <h4 className={`${cellLabel} lg:sr-only`}>台本</h4>
        {proposal.script.length > 0 ? (
          <details open={proposal.chosen} className="group">
            <summary className={`flex cursor-pointer list-none justify-between text-sm font-bold [&::-webkit-details-marker]:hidden ${focusRing}`}>
              台本（{proposal.script.length}文）
              <span aria-hidden="true" className="text-stone-500 group-open:hidden">＋</span>
              <span aria-hidden="true" className="hidden text-stone-500 group-open:inline">－</span>
            </summary>
            <ol className="mt-2.5 list-decimal space-y-2 pl-5 text-sm">
              {proposal.script.map((l, i) => <ScriptLineView key={i} line={l} />)}
            </ol>
          </details>
        ) : (
          <p className="text-sm text-stone-600">台本はありません。</p>
        )}
      </div>
    </div>
  );
}

export function ProposalsSection({ state, onChanged }: { state: ProjectState; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (state.project.status !== "proposed" || state.proposals.length === 0) return null;

  async function choose(proposalId: string) {
    setBusy(true);
    setError(null);
    const err = await post(`/api/proposals/${proposalId}/choose`);
    if (err) setError(err);
    else await onChanged();
    setBusy(false);
  }

  // 採点基準が無いときは、案が挙げた項目のIDをそのまま並べる
  const criteria = state.rubric
    ? state.rubric.criteria.map(c => ({ id: c.id, name: c.name }))
    : [...new Set(state.proposals.flatMap(p => p.criteria))].map(id => ({ id, name: id }));
  const decided = state.proposals.some(p => p.chosen);

  return (
    <section id="proposals" aria-labelledby="proposals-heading" className="space-y-5 font-ud">
      <SectionHeading id="proposals-heading">② 提案</SectionHeading>
      <p className="max-w-3xl leading-7 text-stone-700">
        撮るとよい動画の案です。1つ選んで<span className="whitespace-nowrap">「これを撮る」</span>を押してください。台本のうち事実を述べる文は、サイトの文と照らし合わせて確かめています。確かめられなかった文は、台本から外しています。
      </p>
      {error && (
        <p role="alert" className="text-sm font-bold text-red-700">
          {error}
        </p>
      )}
      <div className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-2.5 overflow-x-auto px-5 pb-2 sm:-mx-8 sm:scroll-px-8 sm:px-8 lg:scroll-px-0 lg:mx-0 lg:grid lg:grid-cols-[172px_repeat(3,minmax(0,1fr))] lg:grid-rows-[repeat(5,auto)] lg:gap-0 lg:overflow-visible lg:border-t-2 lg:border-stone-900 lg:px-0 lg:pb-0">
        <div aria-hidden="true" className="hidden text-[13px] font-bold text-stone-600 lg:row-span-5 lg:grid lg:grid-rows-subgrid">
          <div className={`${cellClass} pl-0 lg:pl-0`} />
          {ROW_LABELS.map(label => (
            <div key={label} className={`${cellClass} pl-0 lg:pl-0`}>
              {label}
              {label === "効く採点項目" && (
                <ul className="mt-1.5 font-normal text-stone-900">
                  {criteria.map(c => (
                    <li key={c.id} className="flex h-7 items-center border-b border-dashed border-stone-200 whitespace-nowrap last:border-b-0">{c.name}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
        {state.proposals.map((p, i) => (
          <ProposalColumn
            key={p.id}
            proposal={p}
            index={i}
            criteria={criteria}
            decided={decided}
            busy={busy}
            onChoose={() => void choose(p.id)}
          />
        ))}
      </div>
    </section>
  );
}

export function BenchmarksSection({ rubric }: { rubric: ProjectState["rubric"] }) {
  if (!rubric) return null;
  const strong = rubric.benchmarks.filter(v => v.tier === "strong");
  const weak = rubric.benchmarks.filter(v => v.tier === "weak");
  return (
    <section aria-labelledby="benchmarks-heading" className={card}>
      <SectionHeading id="benchmarks-heading">⑥ 参考にした動画</SectionHeading>

      {rubric.source === "handwritten" ? (
        <>
          <p className="mt-4 font-bold">手書きの基準を使っています</p>
          <p className="mt-2 leading-7 text-stone-700">
            今回は、同じ業種の競合の動画から採点基準を作れなかったため、あらかじめ用意した基準を使っています。
          </p>
        </>
      ) : (
        <>
          <p className="mt-4 leading-7 text-stone-700">
            同じ業種でよく見られた動画と、あまり見られなかった動画を見比べて、採点基準を作りました。
          </p>
          {[{ label: "よく見られた動画", videos: strong }, { label: "あまり見られなかった動画", videos: weak }].map(group =>
            group.videos.length === 0 ? null : (
              <div key={group.label} className="mt-6">
                <h3 className="text-sm font-bold text-stone-600">{group.label}</h3>
                <ul className="mt-2 space-y-2">
                  {group.videos.map(v => (
                    <li key={v.videoId} className="leading-7">
                      <a
                        href={`https://www.youtube.com/watch?v=${encodeURIComponent(v.videoId)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`font-bold underline underline-offset-4 ${focusRing}`}
                      >
                        {v.title || v.videoId}
                        <span className="sr-only">（YouTube を新しいタブで開きます）</span>
                      </a>
                      <span className="ml-2 text-sm text-stone-600">再生数が登録者数の {v.ratio.toFixed(1)} 倍</span>
                    </li>
                  ))}
                </ul>
              </div>
            ),
          )}
        </>
      )}

      <h3 className="mt-8 text-sm font-bold text-stone-600">採点基準</h3>
      <dl className="mt-2 space-y-3">
        {rubric.criteria.map(c => (
          <div key={c.id}>
            <dt className="font-bold">{c.name}</dt>
            <dd className="leading-7 text-stone-700">{c.good}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
