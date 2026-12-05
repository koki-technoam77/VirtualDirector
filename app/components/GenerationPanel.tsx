import { useCallback, useEffect, useRef, useState } from "react";

import { describeStep, formatSeconds, isTerminal, jobIdFromSearch, POLL_INTERVAL_MS } from "../lib/generation-view";
import type { Generation, GeneratedShort } from "../lib/shorts-pipeline.server";
import { focusRing, primaryButton } from "./Research";

type View =
  | { kind: "waiting" }
  | { kind: "starting" }
  | { kind: "job"; generation: Generation }
  | { kind: "failed"; message: string; retryable: boolean };

const NO_TAKE_MESSAGE = "もう一度試すには、動画をもう一度送ってください。";
// 503: the generation service is not configured on this server; retrying will not help.
const NOT_CONFIGURED_STATUS = 503;

class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new RequestError(body?.error ?? `通信に失敗しました（${res.status}）`, res.status);
  return body;
}

function setJobInUrl(jobId: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set("job", jobId);
  window.history.replaceState(null, "", url);
}

function ShortCard({ short }: { short: GeneratedShort }) {
  return (
    <li className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
      <video controls playsInline preload="metadata" src={short.file} className="aspect-[9/16] w-full rounded-xl bg-stone-900">
        <track kind="captions" src={short.vtt} srcLang="ja" label="日本語" default />
      </video>
      <p className="font-bold leading-7">{short.hook}</p>
      <h3 className="text-sm font-bold text-stone-600">{short.title}</h3>
      <p className="text-sm leading-6 text-stone-700">{short.description}</p>
      <p className="text-sm text-stone-600">長さ：{formatSeconds(short.seconds)}</p>
      {short.cautions.length > 0 && (
        <div className="rounded-xl bg-accent/20 px-4 py-3 text-sm leading-6 text-stone-700">
          <p className="font-bold text-stone-900">公開する前に確かめてください</p>
          <ul className="mt-1 list-disc pl-5">
            {short.cautions.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      <a href={short.file} download className={`inline-block rounded-full border border-stone-900 px-4 py-2 text-sm font-bold ${focusRing}`}>
        ダウンロード
      </a>
    </li>
  );
}

export function GenerationPanel({ projectId, takeId }: { projectId: string; takeId: string | null }) {
  const [view, setView] = useState<View>({ kind: "waiting" });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);

  const stopPolling = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const poll = useCallback(
    async (jobId: string) => {
      try {
        const generation = await fetchJson<Generation>(`/api/projects/${projectId}/generation/${encodeURIComponent(jobId)}`);
        if (!alive.current) return;
        setView({ kind: "job", generation });
        if (isTerminal(generation.status)) return;
      } catch (e) {
        if (!alive.current) return;
        if (e instanceof RequestError && e.status === NOT_CONFIGURED_STATUS) {
          setView({ kind: "failed", message: e.message, retryable: false });
          return;
        }
        // A single failed poll is not fatal; keep trying.
      }
      timer.current = setTimeout(() => void poll(jobId), POLL_INTERVAL_MS);
    },
    [projectId],
  );

  const start = useCallback(
    async (id: string) => {
      stopPolling();
      setView({ kind: "starting" });
      try {
        const { jobId } = await fetchJson<{ jobId: string }>(`/api/projects/${projectId}/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ takeId: id }),
        });
        if (!alive.current) return;
        setJobInUrl(jobId);
        void poll(jobId);
      } catch (e) {
        if (!alive.current) return;
        const retryable = !(e instanceof RequestError && e.status === NOT_CONFIGURED_STATUS);
        setView({ kind: "failed", message: e instanceof Error ? e.message : "ショート動画づくりを始められませんでした", retryable });
      }
    },
    [projectId, poll, stopPolling],
  );

  // Resume a job after a reload.
  useEffect(() => {
    alive.current = true;
    const jobId = jobIdFromSearch(window.location.search);
    if (jobId) void poll(jobId);
    return () => {
      alive.current = false;
      stopPolling();
    };
  }, [poll, stopPolling]);

  // Start generation automatically when an upload finishes.
  useEffect(() => {
    if (takeId) void start(takeId);
  }, [takeId, start]);

  if (view.kind === "waiting") return <p className="leading-7 text-stone-700">動画を送ると、ショート動画づくりが自動で始まります。</p>;
  if (view.kind === "starting")
    return (
      <p role="status" className="text-lg font-bold">
        ショート動画づくりを始めています…
      </p>
    );

  if (view.kind === "failed" || view.generation.status === "failed") {
    const message = view.kind === "failed" ? view.message : (view.generation.error ?? "ショート動画を作れませんでした");
    const retryable = view.kind === "failed" ? view.retryable : true;
    return (
      <div role="alert" className="space-y-4">
        <p className="text-lg font-bold">{message}</p>
        {retryable &&
          (takeId ? (
            <button type="button" onClick={() => void start(takeId)} className={primaryButton}>
              もう一度試す
            </button>
          ) : (
            <p className="leading-7 text-stone-700">{NO_TAKE_MESSAGE}</p>
          ))}
      </div>
    );
  }

  const { generation } = view;
  if (generation.status === "done") {
    const shorts = (generation.result?.shorts ?? []).slice(0, 3);
    return <ul className="grid gap-6 sm:grid-cols-3">{shorts.map((s) => <ShortCard key={s.id} short={s} />)}</ul>;
  }

  const info = describeStep(generation.step, generation.status);
  return (
    <div role="status" className="space-y-3">
      <p className="text-lg font-bold">{info.label}</p>
      <div
        role="progressbar"
        aria-label="進み具合"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={info.percent}
        className="h-2 overflow-hidden rounded-full bg-stone-200"
      >
        <div className="h-full rounded-full bg-accent motion-safe:transition-[width]" style={{ width: `${info.percent}%` }} />
      </div>
      <p className="leading-7 text-stone-700">この画面を閉じても、このページのURLを開き直せば続きから見られます。</p>
    </div>
  );
}
