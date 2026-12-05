import { useSearchParams } from "react-router";

import type { Route } from "./+types/home";
import { INTAKE_ERRORS, type IntakeError } from "../lib/intake";
import { HeroFlow } from "../components/landing/HeroFlow";
import { RecutRounds } from "../components/landing/RecutRounds";
import { SamplePhone, VideoPlaceholder } from "../components/landing/SamplePhone";

// プロジェクトを作る API（POST /api/projects）を受け付けるか。
export const INTAKE_OPEN = true;

const REPO_URL = "https://github.com/koki-technoam77/VirtualDirector";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Video Factory｜URLを入れるだけで、ショート動画づくりが始まる" },
    {
      name: "description",
      content:
        "サイトのURLを入れると、何を撮ればいいかの提案と台本が届きます。撮った動画からショート動画を切り出し、次に直すところまでお伝えします。動画を始めたいけれど、まだ始められていない方のためのサービスです。",
    },
  ];
}

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-stone-900";

const marker = "bg-[linear-gradient(transparent_62%,var(--color-accent)_62%)]";

const h2Class =
  "mt-4 text-2xl leading-snug font-bold text-balance [font-feature-settings:'palt'] sm:text-4xl sm:leading-tight";

function Eyebrow({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <p className={`flex items-center gap-3 text-sm font-bold ${dark ? "text-stone-300" : "text-stone-600"}`}>
      <span aria-hidden="true" className="h-1 w-6 rounded-full bg-accent" />
      {children}
    </p>
  );
}

function Logo() {
  return (
    <span className="flex items-center gap-2.5 text-base font-extrabold tracking-wide">
      <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-lg bg-stone-900">
        <svg viewBox="0 0 12 12" className="size-3 text-accent" fill="currentColor">
          <path d="M3 1.8v8.4L10 6z" />
        </svg>
      </span>
      Video Factory
    </span>
  );
}

const REASONS = [
  {
    title: "何を話せばいいか、分からない",
    text: "カメラを前にしても、何から話せばいいかが決まりません。動画の知識も、割ける時間も、相談できる専任の担当者もいません。",
  },
  {
    title: "出来が良いのか、自分では分からない",
    text: "撮ってはみたものの、これで良いのか判断がつきません。どこを直せばいいかも分からないまま、止まってしまいます。",
  },
];

const STEPS = [
  {
    title: "URLを入れる",
    text: "サイトのURLを入れると、どんな動画を撮るとよいかの提案と、話すことをまとめた台本が届きます。",
  },
  {
    title: "10分ほど撮って、アップロードする",
    text: "台本を見ながら、スマートフォンで10分ほど撮ってください。撮った動画は、そのまま送れます。",
  },
  {
    title: "ショート動画3本と、次に直すところが届く",
    text: "話した内容からショート動画を3本切り出します。あわせて、次に撮るときに直すとよいところをお伝えします。",
  },
];

export default function Home() {
  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 [color-scheme:light] [line-break:strict] [word-break:auto-phrase]">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo />
        <a href="#start" className={`rounded-full px-4 py-2 text-sm font-bold text-stone-900 underline-offset-4 hover:underline ${focusRing}`}>
          始める
        </a>
      </header>

      <main>
        {/* 1. ヒーロー */}
        <section className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-10 pb-20 sm:px-8 sm:pt-16 sm:pb-28 lg:grid-cols-[1.25fr_1fr] lg:gap-16">
          <div>
            <p className="text-sm font-bold text-stone-600">クリニックやスモールビジネスのオーナーの方へ</p>
            <h1 className="mt-5 text-[1.75rem] leading-[1.45] font-extrabold tracking-[0.01em] [font-feature-settings:'palt'] sm:text-5xl sm:leading-[1.35] lg:text-[3.4rem]">
              <span className="inline-block">動画を始めたいけれど、</span>
              <span className="inline-block">まだ始められていない</span>
              <span className="inline-block">会社のための、</span>
              <span className={`inline-block ${marker}`}>ショート動画づくり</span>
              <span className="inline-block">サービス。</span>
            </h1>
            <p className="mt-7 max-w-xl text-base leading-8 text-stone-700 sm:text-lg sm:leading-9">
              サイトのURLを入れるだけです。何を撮ればいいかをお伝えし、撮った動画からショート動画を切り出して、次はどこを直すともっと良くなるかまでお届けします。
            </p>
            <a
              href="#start"
              className={`mt-9 inline-flex items-center gap-3 rounded-full bg-accent px-7 py-4 text-base font-bold text-stone-950 shadow-sm hover:bg-[#f2c900] motion-safe:transition-colors ${focusRing}`}
            >
              URLを入れて始める
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M12 5v14M6 13l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </a>
          </div>
          <HeroFlow />
        </section>

        {/* 2. 始められない理由 */}
        <section className="border-y border-stone-200 bg-white">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
            <Eyebrow>つまずくところ</Eyebrow>
            <h2 className={`${h2Class} max-w-2xl`}>始められない理由は、編集よりも手前にあります</h2>
            <div className="mt-12 grid gap-5 md:grid-cols-2 md:gap-6">
              {REASONS.map((r, i) => (
                <div key={r.title} className="rounded-3xl bg-stone-50 p-7 sm:p-9">
                  <p className="text-sm font-bold text-stone-600">理由 {i + 1}</p>
                  <h3 className="mt-3 text-xl leading-snug font-bold sm:text-2xl">「{r.title}」</h3>
                  <p className="mt-4 leading-8 text-stone-700">{r.text}</p>
                </div>
              ))}
            </div>
            <p className="mt-10 text-lg leading-8 font-bold sm:text-xl">
              Video Factoryは、この2つを<span className={marker}>代わりに引き受けます。</span>
            </p>
          </div>
        </section>

        {/* 3. はじめ方 */}
        <section className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
          <Eyebrow>使い方</Eyebrow>
          <h2 className={h2Class}>はじめ方は、3つの手順です</h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
            {STEPS.map((s, i) => (
              <li key={s.title} className="border-t-2 border-stone-900 pt-6">
                <span
                  aria-hidden="true"
                  className="flex size-11 items-center justify-center rounded-full bg-accent text-lg font-extrabold text-stone-950"
                >
                  {i + 1}
                </span>
                <h3 className="mt-5 text-xl leading-snug font-bold">{s.title}</h3>
                <p className="mt-3 leading-8 text-stone-700">{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* 4. 作るたびに良くなる */}
        <section className="bg-stone-950 text-white">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
            <Eyebrow dark>しくみ</Eyebrow>
            <h2 className={h2Class}>作るたびに、良くなっていきます</h2>
            <p className="mt-6 max-w-2xl leading-8 text-stone-300 sm:text-lg sm:leading-9">
              切り出した動画は、同じ業種でよく見られている動画と見比べながら、主にAIが評価します。評価をもとに作り直し、もう一度評価します。
            </p>
            <div className="mt-12">
              <RecutRounds />
            </div>
            <p className="mt-6 text-sm text-stone-400">図は直し方の一例です。</p>
            <div className="mt-10 rounded-3xl border border-accent/40 p-7 sm:p-9">
              <p className="leading-8 text-stone-200 sm:text-lg sm:leading-9">
                うまくいった直し方は残しておき、次の台本と次の切り出しに使います。良くならなかった直しは採用せず、前の形を残します。
              </p>
            </div>
          </div>
        </section>

        {/* 5. 見本 */}
        <section className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
          <Eyebrow>見本</Eyebrow>
          <h2 className={h2Class}>仕上がりは、縦長のショート動画です</h2>
          <div className="mt-14 flex flex-col items-center gap-14 sm:flex-row sm:items-start sm:justify-center sm:gap-12 lg:gap-20">
            <SamplePhone />
            <VideoPlaceholder />
          </div>
        </section>

        {/* 6. 始める */}
        <section id="start" className="scroll-mt-6 border-t border-stone-200 bg-white">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8 sm:py-28 lg:grid-cols-2 lg:gap-16">
            <div>
              <Eyebrow>はじめる</Eyebrow>
              <h2 className={h2Class}>URLを入れて、始めましょう</h2>
              <p className="mt-6 max-w-md leading-8 text-stone-700">
                サイトのURLを入れてください。いまは試作中のため、うまく動かないことがあります。
              </p>
            </div>
            <StartForm />
          </div>
        </section>
      </main>

      <footer className="border-t border-stone-200">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-10 text-sm text-stone-600 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>ハッカソンで制作中のプロトタイプです</p>
          <a href={REPO_URL} className={`self-start rounded font-bold text-stone-900 underline underline-offset-4 sm:self-auto ${focusRing}`}>
            GitHub のリポジトリを見る
          </a>
        </div>
      </footer>
    </div>
  );
}

const fieldClass =
  "mt-2 block w-full rounded-xl border border-stone-500 bg-white px-4 py-3 text-base text-stone-900 placeholder:text-stone-500 focus:border-stone-900 focus:outline-2 focus:outline-offset-2 focus:outline-stone-900";

function StartForm() {
  const formProps = INTAKE_OPEN ? { method: "post" as const, action: "/api/projects" } : {};
  // POST /api/projects が受け付けなかったときは /?error=... に戻ってくる
  const code = useSearchParams()[0].get("error");
  const error = code && code in INTAKE_ERRORS ? INTAKE_ERRORS[code as IntakeError] : null;
  return (
    <form {...formProps} className="rounded-3xl border border-stone-200 bg-stone-50 p-6 sm:p-8">
      <div>
        <label htmlFor="intake-url" className="text-sm font-bold">
          サイトのURL
        </label>
        <input
          id="intake-url"
          name="url"
          type="url"
          required
          autoComplete="url"
          placeholder="https://"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "intake-error" : undefined}
          className={fieldClass}
        />
        {error && (
          <p id="intake-error" role="alert" className="mt-3 text-sm font-bold text-red-700">
            {error}
          </p>
        )}
      </div>
      <button
        type="submit"
        disabled={!INTAKE_OPEN}
        aria-describedby={INTAKE_OPEN ? undefined : "intake-status"}
        className={`mt-8 w-full rounded-full bg-accent px-6 py-4 text-base font-bold text-stone-950 hover:bg-[#f2c900] disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-600 motion-safe:transition-colors ${focusRing}`}
      >
        動画づくりを始める
      </button>
      {!INTAKE_OPEN && (
        <p id="intake-status" className="mt-4 text-center text-sm font-bold text-stone-700">
          まもなく使えるようになります
        </p>
      )}
    </form>
  );
}
