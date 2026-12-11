---
name: pr-prep
description: Prepare a branch for a pull request with a context-aware maintainability review, an independent code review, verified fixes, and a new or updated PR. Follow its CI and review feedback through completion. Use when asked to run PR prep.
---

# PR prep

Run these steps in order. The main agent owns edits, verification, and publishing. The two reviews produce suggestions. Keep a short record of each suggestion, what you applied, and why you left anything out.

## 1. Review the design with context

Identify the intended change, the repository, and the PR base. Use the existing PR's base or the user's chosen base when available. Otherwise use the repository default. In a new chat, recover relevant context from the ticket, PR, and code. Ask about a missing requirement only when it would change a decision.

Invoke the installed `thermo-nuclear-code-quality-review` skill with the implementation context. If your host cannot invoke a skill from another skill, locate its `SKILL.md` and follow it directly (in this collection, `../thermo-nuclear-code-quality-review/SKILL.md`). Wait for its findings. Check them against the requirements and apply the worthwhile changes before starting the next review.

## 2. Get an independent review of the updated code

Start a **new subagent with no parent conversation history**. In Codex, pass `fork_turns: "none"` when the spawn tool exposes it. In Claude Code, request a new non-fork subagent. In Cursor, request a new subagent. A fresh standalone session with the same code and a way to return findings also works.

Give the reviewer the [review prompt](references/code-review.md) and access to the code under review. Supply only the location and comparison needed to identify the change. Include task-related staged, unstaged, and new files from step 1. A base-to-HEAD diff alone omits those edits. If the reviewer's checkout cannot see them, provide the scoped updated diff and new file contents. Leave unrelated user changes alone.

Keep the ticket, original requirements, PR description and comments, implementation discussion, and first review's findings out of the handoff. Wait for the reviewer to return findings. If a fresh review cannot run, preserve the fixes, explain the blocker, and pause before invoking `pr`.

## 3. Decide and verify

Evaluate each finding against the code and original requirements. Apply the fixes you accept. Verify the resulting behavior using the repository's required checks and tests relevant to the change. Investigate failures, fix what you can within scope, and rerun the affected checks. If any test still fails, even on the base branch, preserve the fixes, report the failure and what you tried, and wait for the user's decision before invoking `pr`. The main agent verifies its edits directly; no automatic follow-up review is needed.

## 4. Open or update the PR

Invoke the `pr` skill (or read its installed instructions directly, `../pr/SKILL.md` in this collection). Pass the intended base, final change set, and review decisions. Use its branch handling and title/body formatting. Update the matching open PR and preserve its draft or ready status, or open a draft if none exists.

If either review made a suggestion you declined, deferred, or only partly applied, include a **Review suggestions left out** section in the PR description. For each distinct suggestion, state what was proposed, what remains undone, and the concrete reason. Combine duplicates across reviews. Omit the section when every suggestion was applied. Continue watching the published PR.

## 5. Watch CI and address review feedback

After opening or updating the PR, monitor checks and comments together. Read the current head SHA and check results (for example, with `gh pr view --json headRefOid,statusCheckRollup`). Include lint, tests, builds, and other CI jobs. Fetch all pages of inline review threads and replies, review bodies, and PR conversation comments. Recheck both while jobs or automated reviews are pending; an early failure must not end the watch.

- **Triage each failing check.** Read the failing job or external check logs. Fix regressions attributable to the change, run the affected local checks, and push the verified fix to the same PR branch. Retry a transient run when the evidence warrants it. Leave an unrelated failure alone only when you can show why, such as the same error on the base revision or a confirmed service outage. Record the evidence and keep working on the other checks and comments. An unexplained failure remains open.
- **Address actionable feedback from people and bots.** Read the full conversation and check it against the current code. Apply and verify worthwhile fixes, answer questions, and explain declined or partial suggestions. Reply where the feedback was raised, cite the pushed fix when applicable, and resolve inline threads once addressed. Avoid duplicate replies and skip status-only notices. Keep the PR description and its list of omitted suggestions current.
- **Recheck after every push.** Follow the new head and its checks. Before finishing, refresh the head, checks, and feedback together. Continue if the head changed, a relevant check or automated review is pending, or new actionable feedback appeared. Investigate expected checks that never reported. If the repository has no applicable CI, report that explicitly.
- **Report the actual outcome.** Return the PR link, final head, checks, and review outcomes. Call CI green only when the applicable checks passed. If only verified unrelated failures remain, finish with those exceptions and their evidence. If a relevant failure, unavailable check, or review decision genuinely needs outside help, finish the other work first, then report the blocker and what is needed.
