// Gemini 呼び出し1回の所要時間をログに出す。出すのはラベルとミリ秒だけ（本文・URL・キーは出さない）
export async function timed<T>(label: string, run: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    return await run();
  } finally {
    console.log(`gemini ${label}: ${Date.now() - start}ms`);
  }
}
