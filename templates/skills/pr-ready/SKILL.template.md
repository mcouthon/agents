---
name: pr-ready
description: "Drive an open PR to ready: description per the framework's contract (an environment PR-description skill's conventions come first), every failing check fixed, every review comment answered and its thread resolved. Ready means green checks, no unresolved threads and a current description — never said over a red check or an open thread. Triggers on: 'pr-ready', 'make the PR ready', 'drive the PR', 'finish the PR', after land opens a PR."

cc:
  allowed-tools: [Read, Bash, Skill]
---

# PR-Ready — drive a PR to ready

A PR is not done when it opens. It is done when its checks are green and every
review thread is resolved — you drive it there before anyone hears "ready".

Run each step with your own tools. A seat without the shell dispatches instead:
the builder seat runs the gh commands and fixes, pushes go through the engine's
`land` — the caller's dispatch pattern names the seats.

## Description

Where the setup provides a PR-description skill, apply it — it carries conventions this
framework must not bake in. What it leaves uncovered — and the whole body where no skill
exists — follows the contract below, one baseline for every agent that opens or rewrites
a PR description.

Write for a colleague with less context than you: someone reviewing between other
things, not the author. Brief — lead with what changes, then why.

- One-line summary of the change, in plain words.
- **Why:** the problem it fixes or the decision behind it, with the concrete trigger
  where there is one — "Google returned 429 at ~2 requests/s from one IP, so the job
  now paces requests at 1/s."
- **What changes:** short bullets.
- **Examples** where judgement is involved: a few cases in and out at the line — a
  threshold, a classifier — real-looking but anonymised (title @ company, no names).
  Reviewers judge examples far faster than rules.
- **How this was tested**, only for substantial testing: counts, replays, scoring
  runs, a local check against the real service — "26/48 failed before, 0/48 after".
  Never the routine checks; CI shows those.
- Screenshots for UI changes: saved locally, dragged into the PR by a human, never
  committed.

Short sentences, plain words, specifics over adjectives — numbers, file names,
before→after. Bullets only for parallel items. No filler ("This PR aims to…"), no
internal task or phase numbers — say why instead. Derive it from the commits and the
diff, and update it whenever the design changes, so it never goes stale.

Set it with `gh pr edit <number> --body-file -`, stdin as at creation.

## Checks

`gh pr checks`. A failing check is yours to fix: find the failure, fix it, push,
re-check. Wait as below. After 5 failed fix attempts on one
check, report what remains and stop.

## Review comments

Every unresolved thread gets an answer:

- **Agree** — fix, push, reply with what changed, resolve the thread.
- **Disagree** — one-line reply saying why; resolve only when the exchange is
  settled. Never resolve a thread you did not answer.
- **Needs the owner's call** — an ask, in their terms: the effect of each way,
  no history, no internals. Not a silent resolve.

**A fix on a stacked PR** (head `<task branch>.<letter>`) goes into the PR the comment is on.
`git fetch origin`, then that PR's commits are `<baseRefName>..<headRefName>` on the local layer branches
(`origin/<baseRefName>` for the lowest PR; `gh pr view <pr> --json state,headRefName,baseRefName`). While it is open, the target is the
newest of them that touched the commented file (`git log -1 --format=%H <range> -- <file>`), else
the range's newest; stage the fix by path and commit `git commit -m "fixup! <full target sha>"`
(the hash, not the title — two commits can share a title). A fix touching two PRs is one fixup
each. A merged PR's fix is a plain commit, which lands on the top PR. The next `land` folds each
fixup into its PR and restacks the PRs above; one that clashes with a PR above is refused with the
way to make it a plain commit.

Unresolved threads: `gh pr view --json comments,reviews`. Reply: `gh api
repos/{owner}/{repo}/pulls/{n}/comments -f body="..." -F in_reply_to=<comment-id>`.
Resolve: `gh api graphql -f query='mutation{resolveReviewThread(input:{threadId:"<thread-id>"}){thread{isResolved}}}'`
— thread ids via the pull request's `reviewThreads` field.

**A stacked task** has one PR per group (`prime`'s `prs`, `land`'s `layers`). Drive every open one
to the bar on its own: its checks, its threads, its description written from its own range
(`<baseRefName>..<headRefName>`, its group's phases) and set with `gh pr edit`. On a linked stack
(`land`'s `stack`) every PR is checked against base's rules and the owner merges the whole stack from
its top PR; a lower PR merged alone makes GitHub rebase the ones above, and the next `land` takes them as
they are. Without a stack, a PR based on another PR's branch may show no CI until it is retargeted, and
`land` restacks.

## Wait

Wait on a schedule, never by polling inside a turn. When `prime` says `drive`:

1. Run one check (Checks, Review comments, Description). A relayed line that wakes you
   runs exactly this one check, nothing more.
2. Then `CronList`. A task listed as `/steward --tend` means the owner's watch drives:
   schedule nothing (your own `ScheduleWakeup` would silently end it); so does a pending
   check of yours. Otherwise `ScheduleWakeup` the next, its prompt carrying the PR url(s)
   and "quiet checks so far: <k>".
3. Delay, by what `gh pr checks` shows: any check pending, about 3 minutes; all checks green
   or none required, 55 minutes (60 or more cools the cache). Never schedule to wait for the
   owner's own input (approvals, answers, merging a stack).
4. A check that found work (red check, new thread, stale description, a fix landed) sets
   k to 0; any other check makes it k+1.
5. When `prime` says `close` (every PR merged or closed) or k reaches 24, end the loop
   with `ScheduleWakeup {"stop": true}` and say so in the report.

A relayed line does not cancel the pending check. After a restart or `--resume` the pending
check is gone: on the first `drive` advice, check and schedule again. Report ready once, at
the bar; a later check reports only new work.

The owner may type `/steward` in a Courier pane to hand the PR to Claude's watch (it ends your
pending check, and step 1 keeps you from scheduling while it runs); a Conductor pane cannot host
it: it has no shell, so the watch only stalls.

## Done

Green checks, no unresolved threads, description current — for every open PR of the task. Until
all three hold, the PR — and the task behind it — is not ready.
