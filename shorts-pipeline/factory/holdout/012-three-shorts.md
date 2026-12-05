# Holdout scenarios 012-three-shorts

1. **Given** a model reply with four shorts, or with a short whose kept segments sum to exactly 60 seconds in one case and 60.01 seconds in another (summed from transcript times, whatever length the model claims), **when** the plan is parsed, **then** more than three shorts is rejected (or only the first three are kept, consistently), exactly 60 seconds is accepted, 60.01 is rejected with a readable error, and in every rejected case nothing is written to disk.

2. **Given** a plan where two shorts both keep segment 4, or where a short's hook is empty or longer than 28 characters, **when** the plan is parsed, **then** the plan is refused with a readable error and nothing is saved; a Japanese hook of exactly 28 characters is accepted.

3. **Given** three shorts where short A is approved, short B is rejected and short C is unanswered, **when** the render function is called for each (media layer mocked), **then** A renders and writes only its own files (`<videoId>-<shortId>.mp4` and `.vtt`) using only its approved segments, B and C are refused with a readable message and the media layer is not called for them, and the stored state of B and C is unchanged after A is rendered and published.
