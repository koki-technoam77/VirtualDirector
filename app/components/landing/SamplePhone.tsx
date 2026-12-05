// 完成したショート動画のイメージ。動画ファイルは使わず、CSS だけで描く。
// 見出し（上）・2行の字幕（下、強調語は黄色）・下端の進捗バーは、書き出しの仕様（container/src/ass.ts）に合わせている。

export function SamplePhone() {
  return (
    <figure className="flex flex-col items-center">
      <div className="relative">
        <span className="absolute -top-3 left-4 z-10 rounded-full bg-stone-900 px-3 py-1 text-xs font-bold text-white">
          イメージ
        </span>
        <div className="w-60 rounded-[2.5rem] bg-stone-950 p-2.5 shadow-2xl shadow-stone-900/20 sm:w-64">
          <div
            aria-hidden="true"
            className="relative aspect-[9/16] overflow-hidden rounded-[2rem] bg-gradient-to-b from-stone-600 via-stone-800 to-stone-950"
          >
            {/* 話している人のシルエット */}
            <div className="absolute inset-x-0 bottom-0 flex flex-col items-center">
              <div className="size-24 rounded-full bg-stone-500/60" />
              <div className="mt-3 h-44 w-48 rounded-t-[5rem] bg-stone-500/50" />
            </div>

            <p className="absolute inset-x-4 top-[11%] text-center text-[1.35rem] leading-snug font-extrabold text-white [text-shadow:0_2px_8px_rgb(0_0_0/0.6)]">
              初めての方に
              <br />
              よく聞かれること
            </p>

            <p className="absolute inset-x-3 bottom-[12%] text-center text-[0.95rem] leading-relaxed font-bold text-white [text-shadow:0_1px_4px_rgb(0_0_0/0.8)]">
              <span className="text-accent">痛み</span>が心配な方に、
              <br />
              最初にお話ししていること
            </p>

            <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
              <div className="h-full w-[38%] bg-accent" />
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-5 max-w-60 text-center text-sm leading-relaxed text-stone-600">
        冒頭に見出し、下に字幕が入ります。いちばん下には、再生の進み具合がわかる細い線が出ます。
      </figcaption>
    </figure>
  );
}

export function VideoPlaceholder() {
  return (
    <figure className="flex flex-col items-center">
      <div className="flex aspect-[9/16] w-60 items-center justify-center rounded-[2.5rem] border-2 border-dashed border-stone-300 bg-stone-100 sm:w-64">
        <svg aria-hidden="true" viewBox="0 0 48 48" className="size-14 text-stone-400" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="24" cy="24" r="21" />
          <path d="M20 16.5v15l12-7.5z" strokeLinejoin="round" />
        </svg>
      </div>
      <figcaption className="mt-5 max-w-60 text-center text-sm leading-relaxed text-stone-600">
        実際の動画は、デモの準備ができしだい載せます
      </figcaption>
    </figure>
  );
}
