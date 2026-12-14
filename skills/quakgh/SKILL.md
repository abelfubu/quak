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

2. Select it in quak gh on macOS:

   ```bash
   open -b com.quak.gh 'quak://review/owner/repo/123'
   ```

   This URL selects a PR in **quak gh**. It does not open the review editor and never mutates GitHub.

3. Open the same PR in quak review when review work is requested:

   ```bash
   open -b com.quak.review 'quak://review/open?source=github&repo=owner%2Frepo&pr=123'
   ```

Use an explicit bundle ID because the apps share the `quak://` scheme. For a remote agent, use an established Rex client handoff such as `rex -C CLIENT open 'URL'`; the PR must be accessible to the client's authenticated `gh` account.

The handoff is complete when the intended app is targeted and the exact PR is identified. Report launch failures instead of claiming that the app opened.

## GitHub actions

Read operations such as `gh pr view`, `gh pr checks`, `gh pr diff`, and `gh api` are appropriate for inspection.

Use mutations only when the user explicitly requests the action and target. This includes approval, merge, ready-for-review, labels, reviewers, comments, and assignment. State the repository, PR, and action before running a direct CLI mutation. Native confirmation dialogs do not protect direct `gh` commands.

Prefer `quak review` for inline review comments and complete reviews. Use `quak gh` for inbox triage and confirmed PR actions.

## Authentication and errors

Run `gh auth status` when authentication is uncertain. Ask the user to run `gh auth login` if needed. Do not print tokens, copy credentials, or install software silently.

A missing PR in the inbox does not prove that it does not exist. Inspect it with `gh pr view` before reporting absence.
