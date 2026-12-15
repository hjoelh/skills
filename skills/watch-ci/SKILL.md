---
name: watch-ci
description: Watch an existing pull request's CI and review feedback through completion. Use for “watch CI”, “babysit this PR”, or the final step of PR prep. Fix related failures and reply to every comment and resolve review threads unless the user requests monitoring only.
---

# Watch CI

Start with the PR URL or number the caller supplied. Otherwise resolve the checked-out branch with `gh pr view`. Confirm the target repository and head branch before making changes. For a status-only request, report the current state; for a monitor-only request, watch and report without modifying the PR.

## Wait for changes

Use [the watcher](scripts/watch.ts) from the installed skill directory with Bun and an authenticated GitHub CLI. Pass the base repository (including for fork PRs) and PR number. The first call returns immediately. It reports the current head, pending and failed checks, and a token identifying this observation. The first snapshot includes all current feedback in `feedback.items`, with author, ID, URL, and a text preview. Read the full comment when its preview is truncated.

```sh
bun scripts/watch.ts OWNER/REPO NUMBER
bun scripts/watch.ts OWNER/REPO NUMBER --since TOKEN
```

While work is pending, use the second form with the **last token you processed**. The process polls every 30 seconds and stays silent between changes. Let the host wait for process completion or a background notification. Use `--interval SECONDS` to change the cadence. Each wait returns after 10 minutes by default (`--timeout SECONDS`); refresh and continue if work is outstanding. A timeout or API error is never a CI verdict.

Every poll reads all pages of conversation comments, inline findings and replies, and submitted reviews. A review with an empty body can still have inline findings. Inspect returned items before advancing the token: `all` means reconcile the full list (including after a restart), `delta` contains new or edited items since the observed baseline, and `unchanged` omits repeat feedback. Use the source and ID to avoid replying twice.

The watcher wakes on a different head or PR state, a changed set of failing checks, changes in feedback, or a transition between absent, pending, and settled checks. Passing intermediate jobs in a still-pending run need no model turn. If the helper is unavailable, use the host's available CLI or event tools to monitor the same PR checks and feedback. Keep waiting in the current task.

## Act on each update

- Inspect the named failing jobs and their logs. For GitHub Actions use `gh run view RUN_ID --log-failed`; follow the check URL for external CI. Fix failures attributable to the PR, run affected local checks, and push verified fixes to its head branch. Retry transient jobs when justified. If logs or a base comparison establish an unrelated failure, record its evidence and continue with every other check and comment. Investigate unexplained failures.
- After every push, inspect the new head. Check for newly registered workflows if no checks appear yet. Use the repository's workflow triggers and path filters to distinguish an expected run from a PR with no applicable CI. A merged or closed PR ends the watch; report outstanding items without pushing further changes.

## Reply to every comment

Handle existing, new, and edited comments before waiting again. Read each full conversation against the current code. Include humans and bots, even Vercel, duplicates, outdated or resolved threads, and findings outside the diff. Evidence that a check also fails on the base branch only affects the CI verdict. It never excuses skipping a comment.

1. Track each comment by source and ID. Count an existing reply only if it covers the latest text. Exclude your own responses from the reply queue. A fix, resolved flag, or PR description alone never counts as a reply.
2. Reply on GitHub in each inline thread. Answer questions, cite verified pushed fixes, or explain why a change was declined, deferred, or only partly applied. Acknowledge informational comments briefly. For review bodies and conversation comments, link the originals in a PR comment covering each item. Keep the PR description current.
3. After confirming the reply, resolve each open review thread with GitHub's `resolveReviewThread` mutation. Check all pages of `pullRequest.reviewThreads` for thread IDs and `isResolved`. Leave already resolved threads resolved. Standalone comments have no resolve action.

## Finish

After the last action, refresh the head and checks and run a full snapshot without `--since`. Verify every reply and recheck all thread resolutions on GitHub. Continue if the head changed, an applicable check or automated review is pending, a reply is missing, or a thread remains open. If blocked, link each outstanding item, explain why, and report the review as incomplete. Return the PR link, final head, checks and review outcomes. Only call CI green when the applicable checks passed. Report confirmed unrelated failures with evidence, or explicitly say when there was no applicable CI. If outside help is needed, finish independent work first and name the blocker.
