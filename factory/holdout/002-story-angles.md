# Holdout scenarios 002-story-angles

1. **Given** the transcript contains "We cannot go on" and the AI's lead quote is "We can", **when** angles are proposed, **then** that angle is "quote not verified" and picking it is refused. In the same way, a lead quote "続けます。" is verified against a transcript containing "続けます。明日も。".

2. **Given** a proposal has been shown and the browser later sends a pick with a tampered transcript, quote or headline (or an unknown proposal id, a missing angle index, or an angle index outside 0–2), **when** the pick is processed, **then** the server uses only the stored proposal and the index, refuses unknown ids and invalid indexes with a message, and writes no files.

3. **Given** two picks are saved in the same second with the same headline, **when** both are written, **then** they get different file names (random id suffix), neither overwrites the other, and the article and transcript for each share the same slug.
