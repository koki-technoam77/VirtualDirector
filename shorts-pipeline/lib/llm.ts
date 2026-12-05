import { LLM_BASE_URL, LLM_MODEL, LLM_TIMEOUT_MS } from "@/lib/llm-config";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

// Server-side only. The key is injected into process.env.LLM_API_KEY from the OS keychain.
export async function chat(messages: ChatMessage[]): Promise<string> {
  const key = process.env.LLM_API_KEY;
  if (!key) throw new Error("LLM_API_KEY is not set");
  const res = await fetch(`${LLM_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: LLM_MODEL, messages }),
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`LLM request failed: ${res.status}`);
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("LLM returned no content");
  return content;
}
