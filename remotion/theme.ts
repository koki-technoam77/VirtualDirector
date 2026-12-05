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
} as const;
