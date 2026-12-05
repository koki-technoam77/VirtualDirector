# Spec 017-japanese-quality

## User story
As the owner of a channel whose expert speaks Japanese, I want to give the pipeline the important words of a recording (on top of the video's title) and get Japanese telops that break at natural places within two lines, and never get a short under 20 seconds, so that terms like 更年期 are spelled correctly and every published short looks polished.

## Acceptance criteria
1. **Given** a recording with a title, **when** it is transcribed, **then** the speech-to-text request carries a vocabulary hint built from the title, so spelling of what was said is biased toward the title's words; the hint changes nothing else in the pipeline.
2. **Given** I supply important words with the command line (`--terms "更年期,ホルモン"`) or the upload API (the `x-terms` header, URL-encoded, comma separated), **when** the recording is transcribed, **then** those words are added to the vocabulary hint together with the title.
3. **Given** I supply more than 20 words or more than 200 characters in total, **when** the hint is built, **then** only words that fit within both limits are used (no word is cut in half), and the job still runs normally.
4. **Given** I supply no words, an empty list, or blank entries, **when** the pipeline runs, **then** it works as before using the title alone, with no error.
5. **Given** Japanese speech without spaces, **when** telops are drawn, **then** a line does not break inside a phrase (for example, a particle such as から is not split from the phrase before it), and lines are balanced.
6. **Given** any Japanese or English caption text, **when** a telop page is shown, **then** it fits within two lines at the theme font size (never three), and the words shown are still exactly the transcript text.
7. **Given** the AI proposes a short whose length (computed from the recording's timing) is under 20 seconds, **when** the plan is checked, **then** that short is not produced as proposed; the AI is asked once to extend it or merge topics, and if it is still under 20 seconds that short is dropped.
8. **Given** a plan, **when** shorts are finished, **then** every short produced is between 20 and 60 seconds long, and a short of exactly 20 seconds or exactly 60 seconds is accepted.

## Out of scope
- Correcting misspellings after transcription (find-and-replace, dictionaries, AI proofreading of the transcript).
- Guaranteeing the speech service spells every hinted word correctly.
- Screens for entering words (teammates build those).
- Changing telop look, music, effects or loudness.
- Languages other than Japanese and English.
