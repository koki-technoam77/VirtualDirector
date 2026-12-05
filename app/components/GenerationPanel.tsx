import { useCallback, useEffect, useRef, useState } from "react";

import type { ProjectState } from "../lib/db.server";
import { describeStep, formatSeconds, isTerminal, POLL_INTERVAL_MS, pollFailureAction } from "../lib/generation-view";
import type { Generation, GeneratedShort } from "../lib/shorts-pipeline.server";
import { focusRing, primaryButton } from "./Research";

// What the failed view's button does: start again (retry a failed job), read the status again, or nothing.
type FailedAction = { kind: "retry" } | { kind: "poll"; jobId: string } | null;

type View =
  | { kind: "waiting" }
  | { kind: "ready"; takeId: string }
  | { kind: "loading" }
  | { kind: "starting" }
  | { kind: "job"; generation: Generation }
  | { kind: "failed"; message: string; action: FailedAction };

const NO_TAKE_MESSAGE = "もう一度試すには、動画をもう一度送ってください。";
const GAVE_UP_MESSAGE = "進み具合を読み込めませんでした。通信を確かめて、もう一度お試しください";
const FALLBACK_MESSAGE = "動画づくりに失敗しました。もう一度お試しください";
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
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new RequestError("通信が途切れました。もう一度お試しください", 0);
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new RequestError(body?.error ?? FALLBACK_MESSAGE, res.status);
  return body;
}

function ShortCard({ short }: { short: GeneratedShort }) {
  return (
    <li className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
      <video controls playsInline preload="metadata" src={short.file} className="aspect-[9/16] w-full rounded-xl bg-stone-900">
        {short.vtt && <track kind="captions" src={short.vtt} srcLang="ja" label="日本語" default />}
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

const initialView = (saved: ProjectState["generation"]): View =>
  saved?.jobId ? { kind: "loading" } : saved ? { kind: "ready", takeId: saved.takeId } : { kind: "waiting" };

// takeId: a recording just sent from this page (starts generation). saved: the latest take and its job from the
// project state, so a reload picks the job up again without anything in the URL.
export function GenerationPanel({ projectId, takeId, saved }: { projectId: string; takeId: string | null; saved: ProjectState["generation"] }) {
  const [view, setView] = useState<View>(() => initialView(saved));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  // Only the poll loop holding the current token may update the view or schedule the next poll.
  const token = useRef(0);
  // Set while a start request is open, so a second click or StrictMode's double effect cannot start twice.
  const inFlight = useRef(false);
  const activeTake = takeId ?? saved?.takeId ?? null;

  const stopPolling = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const poll = useCallback(
    async (jobId: string, mine: number, failures: number) => {
      const current = () => alive.current && mine === token.current;
      let next = 0;
      try {
        const generation = await fetchJson<Generation>(`/api/projects/${projectId}/generation/${encodeURIComponent(jobId)}`);
        if (!current()) return;
        setView({ kind: "job", generation });
        if (isTerminal(generation.status)) return;
      } catch (e) {
        if (!current()) return;
        const error = e instanceof RequestError ? e : new RequestError(FALLBACK_MESSAGE, 0);
        next = failures + 1;
        const action = pollFailureAction(next, error.status);
        if (action === "not-configured") return setView({ kind: "failed", message: error.message, action: null });
        if (action === "lost") return setView({ kind: "failed", message: error.message, action: { kind: "retry" } });
        if (action === "give-up") return setView({ kind: "failed", message: GAVE_UP_MESSAGE, action: { kind: "poll", jobId } });
      }
      if (!current()) return;
      timer.current = setTimeout(() => void poll(jobId, mine, next), POLL_INTERVAL_MS);
    },
    [projectId],
  );

  const follow = useCallback(
    (jobId: string) => {
      stopPolling();
      token.current += 1;
      void poll(jobId, token.current, 0);
    },
    [poll, stopPolling],
  );

  const start = useCallback(
    async (id: string, retry: boolean) => {
      if (inFlight.current) return;
      inFlight.current = true;
      stopPolling();
      token.current += 1; // a poll still in the air for an older job can no longer touch the view
      setView({ kind: "starting" });
      try {
        const { jobId } = await fetchJson<{ jobId: string }>(`/api/projects/${projectId}/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(retry ? { takeId: id, retry: true } : { takeId: id }),
        });
        if (alive.current) follow(jobId);
      } catch (e) {
        if (!alive.current) return;
        const error = e instanceof RequestError ? e : new RequestError(FALLBACK_MESSAGE, 0);
        setView({ kind: "failed", message: error.message, action: error.status === NOT_CONFIGURED_STATUS ? null : { kind: "retry" } });
      } finally {
        inFlight.current = false;
      }
    },
    [projectId, follow, stopPolling],
  );

  // Pick up the saved job after a reload.
  const savedJob = saved?.jobId ?? null;
  useEffect(() => {
    alive.current = true;
    if (savedJob) follow(savedJob);
    return () => {
      alive.current = false;
      stopPolling();
    };
  }, [savedJob, follow, stopPolling]);

  // Start generation automatically when an upload finishes.
  useEffect(() => {
    if (takeId) void start(takeId, false);
  }, [takeId, start]);

  if (view.kind === "waiting") return <p className="leading-7 text-stone-700">動画を送ると、ショート動画づくりが自動で始まります。</p>;
  if (view.kind === "ready")
    return (
      <div className="space-y-4">
        <p className="leading-7 text-stone-700">送っていただいた動画から、ショート動画を作れます。</p>
        <button type="button" onClick={() => void start(view.takeId, false)} className={primaryButton}>
          ショート動画を作る
        </button>
      </div>
    );
  if (view.kind === "loading" || view.kind === "starting")
    return (
      <p role="status" className="text-lg font-bold">
        {view.kind === "loading" ? "進み具合を読み込んでいます…" : "ショート動画づくりを始めています…"}
      </p>
    );

  if (view.kind === "failed" || view.generation.status === "failed") {
    const message = view.kind === "failed" ? view.message : (view.generation.error ?? FALLBACK_MESSAGE);
    const action: FailedAction = view.kind === "failed" ? view.action : { kind: "retry" };
    return (
      <div role="alert" className="space-y-4">
        <p className="text-lg font-bold">{message}</p>
        {action?.kind === "poll" && (
          <button type="button" onClick={() => follow(action.jobId)} className={primaryButton}>
            もう一度読み込む
          </button>
        )}
        {action?.kind === "retry" &&
          (activeTake ? (
            <button type="button" onClick={() => void start(activeTake, true)} className={primaryButton}>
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
    return (
      <ul className="grid gap-6 sm:grid-cols-3">
        {shorts.map((s, i) => (
          <ShortCard key={`${i}-${s.id}`} short={s} />
        ))}
      </ul>
    );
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
      <p className="leading-7 text-stone-700">この画面を閉じても、このページを開き直せば続きから見られます。</p>
    </div>
  );
}
