# quak review

Keyboard-first pull request review for GitHub and local coding agents.

## GitHub loading

The initial PR request loads metadata without patches. GraphQL file pages contain up to 100 files and continue until the complete file tree is available. Selecting a file loads REST patch pages with `per_page=100`; the provider caches every scanned patch and cursor, so revisiting files does not repeat requests. REST patch pages preserve `previous_filename` for renames. Submitted review comments are still loaded during the initial PR request.

## Comment threads and replies

GitHub review threads use nested `ReviewCommentReply` values and retain reply counts, timestamps, resolved state, outdated state, and orphan comments whose parent was deleted. Threads load lazily through paginated GraphQL queries and merge into the existing review by thread ID. Focus a thread and press `r` to reply; `r` outside a thread refreshes the review, and `Shift+R` always refreshes. `Cmd+Enter` posts through the `in_reply_to` API. Failed replies keep their editor and body. Unsent replies persist in `quak.review.reply-drafts.v1` and restore with the workspace; successful or cancelled replies clear their draft. Other pending comments remain isolated during replies and refreshes.

## Safe refresh and outdated comments

Refreshing compares the old and new patches for files with pending comments or an in-progress editor. An anchor moves only when its exact text and change kind still match or one unique candidate remains. Missing or ambiguous lines become **Needs review** without changing the comment body. Stale comments cannot be saved or submitted; delete and recreate them on the current diff. Submitted and GitHub-outdated comment states are never remapped locally. A refresh loads only the patches needed for anchor verification and invalidates stale file selections.

## Workspace restoration

Open tabs, the active tab, selected files, split/unified mode, whitespace preference, file-list layout, and expanded folders persist in `localStorage` under `quak.review.workspace.v1`. Reloading restores review references and reloads their source. PR mutations and submitted comments are not stored as a new source of truth. Pending comments remain isolated in `quak.review.comments.v1`. In-progress comment editors are isolated per review in `quak.review.drafts.v1`, including the anchor, body, and editing target; switching tabs cannot leak drafts between reviews.

The file sidebar can be resized from its right edge. Drag the separator, or focus it and use Left/Right (Shift for larger steps), Home/End, or double-click to reset to 340 px. The width is stored in the same workspace and restored after restart.

Large diffs use measured virtual rows instead of mounting every line. Navigation and `gg` / `G` use logical row IDs, so off-screen lines receive focus when revealed. The renderer measures expanded comment rows and preserves focus after saving an inline comment.

## Appearance

Open **Settings** with the header button, command palette, or `Cmd+,`. Appearance, GitHub theme, and accent color use the same form as the other Quak apps and persist to `~/.config/quak/global.yml`. Focus changes and a two-second poll synchronize changes between running apps. Diff syntax highlighting follows the resolved light or dark appearance.

For a normal Git range, let the CLI create and validate the artifact automatically:

```bash
quak review create --base main --head HEAD --id fix-login --open
```

This is equivalent to generating the JSON below, including file metadata and patches. Use `--force` to replace an existing artifact. The manual JSON contract remains useful for custom or remote handoffs.

## Agent handoff contract

An agent writes one JSON artifact to:

```text
~/.quak/reviews/<review-id>.json
```

`review-id` must match `[A-Za-z0-9._-]+`. Agents must use a unique ID per review. The Rust backend reads only this directory; a deep link cannot select an arbitrary filesystem path. Set `QUAK_REVIEW_DIR` to use an isolated review directory in tests.

See `agent-handoff.example.json` for a complete artifact. Its main fields are:

- `id`: `agent:<review-id>`
- `title`: review title
- `source`: `{ "kind": "agent", "reviewId": "...", "origin": "..." }`; an optional `title` can override the artifact title
- `base` / `head`: `{ "sha": "...", "label": "..." }`
- `files`: the shared review-file schema
- `comments`: existing comments, normally an empty array for a new handoff
- `capabilities`: agent metadata; the provider forces comment-only submission
- `patches`: an object mapping each file path to its unified diff

Open the artifact with the unified CLI:

```bash
quak review agent my-review my-agent
```

Inside Rex this automatically uses `rex open` on the client computer. Use `QUAK_REX_CLIENT=CLIENT quak review agent my-review my-agent` to select a client. The artifact must already exist on that client; opening the URL does not transfer it.

For a remote agent, run `quak review serve --host HOST --id REVIEW_ID` on the remote machine, then run the printed `quak review agent --remote ...` command on the client. Paired Rex clients discover the one-time token automatically; the server exits after one download or five minutes. After submitting, run `quak review feedback --id REVIEW_ID --to HOST` to return the feedback artifact.

`title` is optional. Without it, the tab uses the artifact's `title`. GitHub tabs show `#PR · title`.

The app uses the same file tree, diffs, pending comments, and keyboard navigation as GitHub reviews. Pending comments use localStorage key `quak.review.drafts.v1` under `agent:<review-id>`.

Submit feedback with `Shift+Return`. Agent reviews support **Comment** only. Submission writes a result to:

```text
~/.quak/reviews/<review-id>.feedback.json
```

The result has this shape:

```json
{
  "id": "agent-feedback:my-review",
  "reviewId": "my-review",
  "body": "Please address these comments.",
  "event": "comment",
  "commitId": "head-sha",
  "comments": [
    {
      "id": "pending-comment-id",
      "path": "src/App.tsx",
      "side": "RIGHT",
      "line": 42,
      "body": "Handle the empty state."
    }
  ]
}
```

The agent reads this file to receive the review. There is no daemon, network service, or automatic agent execution. While an agent review is active and the window is visible, the app polls its handoff every two seconds. Changed artifacts reload in place without clearing pending comments, the active editor, viewed files, or the selected file. Press `R` to refresh any active review manually.

To use an artifact during frontend development, start the Vite app with:

```bash
VITE_AGENT_ARTIFACT="$(cat apps/review/agent-handoff.example.json)" pnpm dev
```
