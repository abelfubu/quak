# `@quak/review-core`

Provider-neutral review contracts and pure file-tree logic. GitHub and agent handoffs share sessions, comments, immutable revisions, capabilities, and submission types.

`buildReviewFileTree` creates real nested directories, sorts them before files, aggregates status and line counts, and rejects unsafe or conflicting paths. `filterReviewFileTree` retains ancestors. `flattenReviewFileTree` adapts expanded directories to the shared UI `Tree`.
