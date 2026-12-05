// ヒーローの図。URL → 提案と台本 → ショート動画3本 の流れを絵で見せるだけの飾り。
// 同じ内容は本文の「はじめ方」に文章で書いてあるので、読み上げからは外す。

function Chevron() {
  return (
    <svg viewBox="0 0 24 24" className="mx-auto my-3 size-5 text-stone-400" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MiniPhone({ tilt }: { tilt: string }) {
  return (
    <div className={`aspect-[9/16] w-full rounded-xl bg-stone-900 p-1.5 shadow-lg ${tilt}`}>
      <div className="relative flex h-full flex-col justify-between overflow-hidden rounded-lg bg-gradient-to-b from-stone-700 to-stone-900 px-2 py-3">
        <div className="space-y-1">
          <div className="h-1.5 w-4/5 rounded-full bg-white/90" />
          <div className="h-1.5 w-3/5 rounded-full bg-white/90" />
        </div>
        <div className="space-y-1 pb-1">
          <div className="mx-auto h-1 w-3/4 rounded-full bg-white/70" />
          <div className="mx-auto flex w-2/3 gap-1">
            <div className="h-1 w-1/3 rounded-full bg-accent" />
            <div className="h-1 flex-1 rounded-full bg-white/70" />
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/25">
          <div className="h-full w-2/5 bg-accent" />
        </div>
      </div>
    </div>
  );
}

export function HeroFlow() {
  return (
    <div aria-hidden="true" className="mx-auto w-full max-w-sm rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-center gap-2 rounded-full border border-stone-300 bg-stone-50 px-4 py-2.5 text-sm">
        <span className="font-medium text-stone-600">https://</span>
        <span className="truncate text-stone-700">あなたのサイト</span>
      </div>

      <Chevron />

      <div className="rounded-2xl bg-stone-100 p-4">
        <p className="text-xs font-bold text-stone-700">撮るとよい動画と台本</p>
        <ul className="mt-3 space-y-2">
          {["w-11/12", "w-4/5", "w-3/5"].map((w) => (
            <li key={w} className="flex items-center gap-2">
              <span className="size-1.5 shrink-0 rounded-full bg-stone-900" />
              <span className={`h-1.5 rounded-full bg-stone-300 ${w}`} />
            </li>
          ))}
        </ul>
      </div>

      <Chevron />

      <div className="grid grid-cols-3 gap-3 px-2">
        <MiniPhone tilt="-rotate-2" />
        <MiniPhone tilt="-translate-y-1" />
        <MiniPhone tilt="rotate-2" />
      </div>
    </div>
  );
}
