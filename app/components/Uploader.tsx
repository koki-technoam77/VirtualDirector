import { useRef, useState } from "react";

type State =
  | { kind: "idle" }
  | { kind: "uploading"; percent: number }
  | { kind: "registering" }
  | { kind: "done"; takeId: string }
  | { kind: "failed"; message: string };

function putFile(url: string, file: File, contentType: string, onProgress: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`送信に失敗しました（${xhr.status}）`)));
    xhr.onerror = () => reject(new Error("通信が途切れました"));
    xhr.onabort = () => reject(new Error("送信が中断されました"));
    xhr.send(file);
  });
}

async function postJson(url: string, body: unknown): Promise<Response> {
  return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export function Uploader({ projectId, onUploaded }: { projectId: string; onUploaded?: (takeId: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<State>({ kind: "idle" });

  async function send(target: File) {
    setState({ kind: "uploading", percent: 0 });
    try {
      // 署名に Content-Type を含めるので、URL を頼むときも送るときも同じ値を使う
      const contentType = target.type || "video/mp4";
      const res = await postJson(`/api/projects/${projectId}/upload-url`, { size: target.size, contentType });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error ?? `送信の準備に失敗しました（${res.status}）`);
      }
      const { takeId, uploadUrl } = (await res.json()) as { takeId: string; uploadUrl: string };
      await putFile(uploadUrl, target, contentType, (percent) => setState({ kind: "uploading", percent }));
      setState({ kind: "registering" });
      const reg = await postJson(`/api/projects/${projectId}/takes`, { takeId });
      if (!reg.ok) throw new Error(`登録に失敗しました（${reg.status}）`);
      setState({ kind: "done", takeId });
      onUploaded?.(takeId);
    } catch (e) {
      setState({ kind: "failed", message: e instanceof Error ? e.message : "送信に失敗しました" });
    }
  }

  const busy = state.kind === "uploading" || state.kind === "registering";

  return (
    <div className="space-y-3">
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          setFile(f);
          if (f) void send(f);
        }}
      />
      <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="rounded bg-black px-4 py-2 text-white disabled:opacity-50">
        動画を選ぶ
      </button>
      {state.kind === "uploading" && (
        <div>
          <progress value={state.percent} max={100} className="w-full" />
          <p>{state.percent}% 送っています。この画面を開いたままにしてください。</p>
        </div>
      )}
      {state.kind === "registering" && <p>登録しています…</p>}
      {state.kind === "done" && <p>送れました。</p>}
      {state.kind === "failed" && (
        <div role="alert">
          <p>{state.message}</p>
          {file && (
            <button type="button" onClick={() => void send(file)} className="rounded border px-4 py-2">
              もう一度送る
            </button>
          )}
        </div>
      )}
    </div>
  );
}
