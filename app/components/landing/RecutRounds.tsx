// 「作るたびに良くなる」の図。1回目→2回目→3回目で、切り出した部分の並びがどう変わるかを絵で見せる。
// 点数や割合は出さない（実測ではないため）。

type Piece = { grow: number; tone: "plain" | "key" | "filler" };

const ROUNDS: { label: string; title: string; text: string; pieces: Piece[] }[] = [
  {
    label: "1回目",
    title: "まず切り出す",
    text: "話した内容から、最初の形を作ります。",
    pieces: [
      { grow: 3, tone: "plain" },
      { grow: 2, tone: "plain" },
      { grow: 1, tone: "filler" },
      { grow: 3, tone: "key" },
      { grow: 2, tone: "plain" },
    ],
  },
  {
    label: "2回目",
    title: "順番を入れ替える",
    text: "いちばん伝わるひと言を、冒頭に持ってきます。",
    pieces: [
      { grow: 3, tone: "key" },
      { grow: 3, tone: "plain" },
      { grow: 2, tone: "plain" },
      { grow: 1, tone: "filler" },
      { grow: 2, tone: "plain" },
    ],
  },
  {
    label: "3回目",
    title: "むだを削る",
    text: "言いよどみや長い間を削り、短くまとめます。",
    pieces: [
      { grow: 3, tone: "key" },
      { grow: 3, tone: "plain" },
      { grow: 2, tone: "plain" },
    ],
  },
];

const TONE: Record<Piece["tone"], string> = {
  plain: "bg-stone-500",
  key: "bg-accent",
  filler: "bg-stone-700 bg-[repeating-linear-gradient(135deg,transparent_0_4px,rgb(255_255_255/0.15)_4px_6px)]",
};

export function RecutRounds() {
  return (
    <ol className="grid gap-4 lg:grid-cols-3 lg:gap-6">
      {ROUNDS.map((round, i) => (
        <li key={round.label} className="relative rounded-3xl border border-white/10 bg-white/5 p-6 sm:p-7">
          <p className="text-sm font-bold text-accent">{round.label}</p>
          <div aria-hidden="true" className="mt-5 flex h-10 gap-1">
            {round.pieces.map((p, j) => (
              <div key={j} className={`rounded-md ${TONE[p.tone]}`} style={{ flexGrow: p.grow, flexBasis: 0 }} />
            ))}
            {/* 削った分の余白を見せるため、3回目は右側を空ける */}
            {round.pieces.length < 5 && <div style={{ flexGrow: 3, flexBasis: 0 }} />}
          </div>
          <h3 className="mt-6 text-lg font-bold text-white">{round.title}</h3>
          <p className="mt-2 leading-relaxed text-stone-300">{round.text}</p>
          {i < ROUNDS.length - 1 && (
            <span
              aria-hidden="true"
              className="absolute -bottom-4 left-1/2 z-10 flex size-8 -translate-x-1/2 items-center justify-center rounded-full bg-accent text-stone-950 lg:top-1/2 lg:-right-5 lg:bottom-auto lg:left-auto lg:translate-x-0 lg:-translate-y-1/2"
            >
              <svg viewBox="0 0 24 24" className="size-4 rotate-90 lg:rotate-0" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
