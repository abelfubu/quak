---
name: quakgh
description: Manage quak gh and GitHub pull requests with gh. Use for opening PRs in the native inbox, inspecting PR state, handing work to quak review, and explicitly requested PR actions.
---

# quakgh

Use the authenticated `gh` CLI for GitHub data and mutations. Use quak gh for inbox selection and native handoff. The app does not expose a general scripting API.

## Inspect and open a PR

1. Check the exact repository and PR:

   ```bash
   gh pr view owner/repo#123 --json number,title,url,state,isDraft,author,headRefName,baseRefName
   ```

2. Select it in Quak GH with the unified CLI:

   ```bash
   quak gh owner/repo#123
   ```

   This selects a PR in **Quak GH**. It does not open the review editor and never mutates GitHub.

3. Open the same PR in Quak Review when review work is requested:

   ```bash
   quak review gh owner/repo#123
   ```

Use `QUAK_REX_CLIENT=CLIENT` before either command when running in Rex and the client must be selected. Inside a Rex session the CLI automatically uses `rex open`; outside Rex it uses explicit macOS bundle IDs.

The handoff is complete when the intended app is targeted and the exact PR is identified. Report launch failures instead of claiming that the app opened.

## GitHub actions

Read operations such as `gh pr view`, `gh pr checks`, `gh pr diff`, and `gh api` are appropriate for inspection.

Use mutations only when the user explicitly requests the action and target. This includes approval, merge, ready-for-review, labels, reviewers, comments, and assignment. State the repository, PR, and action before running a direct CLI mutation. Native confirmation dialogs do not protect direct `gh` commands.

Prefer `quak review` for inline review comments and complete reviews. Use `quak gh` for inbox triage and confirmed PR actions.

## Authentication and errors

Run `gh auth status` when authentication is uncertain. Ask the user to run `gh auth login` if needed. Do not print tokens, copy credentials, or install software silently.

A missing PR in the inbox does not prove that it does not exist. Inspect it with `gh pr view` before reporting absence.
