"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { checkNewVideo } from "@/lib/video-form";

export function NewVideoForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const title = String(form.get("title") ?? "");
    const picked = form.get("recording");
    const file = picked instanceof File && picked.size > 0 ? picked : null;
    const problem = checkNewVideo(title, file?.size ?? null);
    if (problem || !file) return setError(problem ?? "");
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/desk/api/videos", {
        method: "POST",
        headers: {
          "content-type": file.type || "application/octet-stream",
          "x-title": encodeURIComponent(title),
          "x-filename": encodeURIComponent(file.name),
        },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.id) throw new Error(data.error ?? "The upload failed. Please try again.");
      router.push(`/desk/videos/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The upload failed. Please try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <p>
        <label>
          Working title <input name="title" type="text" />
        </label>
      </p>
      <p>
        <label>
          Recording <input name="recording" type="file" accept="video/*,audio/*" />
        </label>
      </p>
      <button type="submit" disabled={busy}>
        {busy ? "Uploading and transcribing…" : "Upload and transcribe"}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
