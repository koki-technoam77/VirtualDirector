# Spec 016-sound

## User story
As an expert who records a video and gets shorts back, I want each short to have an even voice level, fitting background music (when I have supplied tracks) and small sound effects, with the voice always clearly on top, and I want to be able to switch music or effects off, so that the shorts sound finished without me doing any audio work.

## Acceptance criteria
1. Given a recording where some passages are spoken much more quietly than others, When shorts are generated, Then the voice in each finished short is at a consistent loudness (the same target level in every short).
2. Given the music folder contains one or more tracks, When shorts are generated, Then for each short the AI editor picks one track from the files that actually exist, and that track plays quietly under the voice for the whole short (looped if shorter than the short).
3. Given the AI names a track that does not exist in the music folder (or names none), When the short is made, Then that short is made without music and nothing fails.
4. Given the music folder is empty or missing, When shorts are generated, Then every short is produced successfully without music.
5. Given a short with a hook title and an end card, When it plays, Then a small effect sounds when the hook title appears, a quiet effect at each cut between kept parts, and a chime on the end card.
6. Given music and effects are both present, When a short plays, Then the voice is clearly louder than both music and effects (music and effects are fixed at lower levels than the voice).
7. Given I switch music off (for the whole recording or for named shorts), When shorts are generated, Then those shorts have no music but keep their effects and voice.
8. Given I switch effects off (for the whole recording or for named shorts), When shorts are generated, Then those shorts have no effect sounds but keep their music, if any, and voice.

## Out of scope
- Downloading, generating or recommending music.
- Measuring or ducking the music against individual words.
- Editing, trimming or previewing sound in a UI; adding new desk pages.
- Choosing or uploading custom sound effects.
- Per-short volume sliders.
