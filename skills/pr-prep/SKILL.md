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

Invoke `watch-ci` with the published PR URL and wait for its final outcome. If the host cannot invoke another skill, locate its installed instructions and follow them directly (`../watch-ci/SKILL.md` in this collection).

Every human and bot comment on the PR requires a reply on GitHub, including feedback on unchanged code or failures reproduced on the base branch. Explain the decision even when no code changes. Resolve each review thread after replying. Before declaring prep complete, verify the replies and thread resolutions on GitHub. Include the final head, checks, exceptions, and review outcomes in the handoff. Link any blocked items and mark prep incomplete.
