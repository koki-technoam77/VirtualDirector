// The single look file. A designer edits only this file; `npm run studio` shows the change live.
export const theme = {
  fontStack:
    '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", Meiryo, "Helvetica Neue", Arial, sans-serif',
  fontWeight: 900,
  sceneBackground: "#000000",
  textColor: "#ffffff",
  accentColor: "#ffd400", // spoken word and emphasis words
  outlineColor: "#111111",
  outlinePx: 10,
  sideMargin: 96,
  bottomMargin: 280, // above the buttons phone apps draw over the bottom of a video
  telopFontSize: 72,
  telopWordBreak: "auto-phrase", // never break inside a Japanese phrase such as から
  telopTextWrap: "balance", // even lines
  lineHeight: 1.3,
  telopPopFrames: 8, // spring length of the page pop-in
  telopPopFrom: 0.85, // starting scale of the pop
  hookSeconds: 2,
  hookFadeFrames: 6,
  hookFontSize: 96,
  hookTop: 360,
  progressBarHeight: 10,
  progressBarColor: "#ffd400",
  progressBarTrack: "rgba(255,255,255,0.25)",
  zoomMin: 1.0,
  zoomMax: 1.06,
  endCardSeconds: 1.5,
  endCardFadeFrames: 8,
  endCardBackdrop: "rgba(0,0,0,0.6)",
  endCardFontSize: 110,
  // Sound. The voice is 1.0 (normalised to -14 LUFS); everything else sits well below it.
  voiceVolume: 1,
  // Voice is normalised over the whole short, so a quiet phrase can sit several dB below -14 LUFS.
  // Each gain keeps a wide margin (at least 18 dB under the voice) so it cannot mask such a phrase.
  // Gains are at most 1/16 (-24 dB): even a word left 12 dB under the mean voice level stays 12 dB above them.
  musicVolume: 0.04,
  popVolume: 0.06,
  whooshVolume: 0.04,
  dingVolume: 0.06,
} as const;
