# Holdout 006-cut-plan-and-approval

1. **Given** a cut plan whose kept segments sum to exactly the target length (for example 90 seconds against a 90-second target), **when** the plan is validated, **then** it is accepted; at 90.5 seconds it is rejected with the overage reported as computed by code from the transcript start/end times, ignoring any length the model claims in its response.

2. **Given** a plan whose `keep` list contains the same segment index twice, or a segment index of 0 or a non-integer, **when** it is validated, **then** it is rejected like any other reference to a segment that does not exist, nothing is stored, and the previous plan (if any) is left untouched.

3. **Given** a video where the expert answered "Cut this" on some cards and "OK to publish" on others, **when** the render-readiness check runs after the final approval, **then** only the segments with `approved === true` are listed for rendering (in plan order), segments with `approved === null` or `false` are excluded, and a video with `expertApproved === false` is refused even if every segment is marked true.
