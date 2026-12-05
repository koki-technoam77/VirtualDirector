# Holdout scenarios 016-sound

1. Given a short made of a single kept range (no cuts) and effects on, When effect cues are computed, Then there are no cut effects at all, and a cut at frame 0 or at/after the last frame never produces one.

2. Given a short with no hook text or no channel name, When effect cues are computed, Then no hook pop or end-card chime is scheduled for it, while cut effects still are.

3. Given the AI's music pick is whitespace-padded, differently cased from the real file name, a non-string, or the folder holds non-mp3 files only, When the pick is validated, Then a padded exact name is accepted, a differently cased or non-existent name and non-strings are rejected, and non-mp3 files are never offered as tracks.
