# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **The big agents can reach the built-in Slack, Drive, Docs, Sheets, Slides, Glean, Calendar and Granola connectors.** The Conductor, Courier, Explorer, Builder and Coordinator now list the `mcp__claude_ai_*` wildcards for those eight claude.ai connectors; a connector the owner has not signed in to simply answers nothing.
- **`a doctor --backfill-lands` fills the land history once for what the engine never recorded.** It records each land PR's merge (`pr_merged` with `merged_at`) from GitHub (one `gh pr list` per repo, a `gh pr view` for the rest; open PRs record nothing) and each archived task's status (`task_status` with `status_source: "backfill"`), so `a lands` shows merge dates and `done`/`open` instead of `closed` for past tasks. It writes only what is unrecorded, never replaces a status recorded at archive, and a second run writes nothing; `--dry-run` counts and writes nothing, and `--json` prints the counts. A backfilled status is computed after the task's branch was reaped: it reads `done` when every phase is checked and the last land's PRs (every layer of a stack) are all recorded merged, else `open`; a merged PR proves that PR landed, not commits made after the last land. `a lands` itself never asks GitHub or writes, a live task included; `status_source: "backfill"` lets a consumer discount it. The `a lands` contract stays `schema_version: 1`; `backfill` joins the documented `status_source` values.
- **The engine records PR merges and a task's outcome at archive, and `a lands` reads both.** When a task read, `a next`, a landing check or archiving a task (a task close) already asks GitHub, a merged PR is now recorded as a `pr_merged` event (`pr_url`, `number`, `merged_at`), once per PR; `a lands` shows it as `merged: true` with `merged_at`. `a task close` (archive) asks GitHub whether a stacked task's PRs merged (a failed or slow answer reads as not merged and never fails the archive), so a merged stack archives as `done` with its merge dates, and records the task's `done` or `open` while its branch still exists (`task_status`), so an archived task's land reads that status with `status_source: "close"` instead of `closed`; `--delete` records none. Neither event moves a task's recency. `a lands` itself still writes nothing and makes no network call; a PR the engine never asked about stays `merged: false`, and a task archived earlier stays `closed`.
- **`a lands` lists the land history of live and archived tasks in one call.** `a lands --json [--since D] [--until D] [--repo KEY]` returns `{ schema_version: 1, generated_at, data_version, since, until, lands }`, one entry per land event, oldest first: the task (repo key, number, slug, title, live `task_dir`, `archived`, `status`), the policy, branch and landed head, and the PR (`url`, `number`, `merged`, `merged_at`) with each layer of a stacked land. It reads the database without writing an event or calling the network; a bad date exits 2, no match is `{ lands: [] }`, and `--repo` is a repo key rather than a path. `merged: false` means not recorded merged. Without `--json` it prints one line per land. A machine verb: listed by `a --help --all`, the README now counts twelve verbs.
- **`a stop <task|session>` keeps the coordinator down until you start one.** It ends the coordinator seat the way `a restart` ends one (the same turn, prompt, helper-view and draft refusals first, the live one asked to flush to the records, then `/exit` and a zmx kill) with nothing replacing it, and sets a hold in `~/.agents/coordinator.held` that survives a reboot; `a start <home> --coordinator` or `a restart` lifts it, `a resume` does not. The CLI has thirteen verbs, and `a doctor` shows a `coordinator_held` row while the hold stands. The end flow `restart` used is now one shared function. If the end fails after the guards passed, the hold stays and the failure reads "held; the end failed: <reason>; run a stop again"; a refused `restart` or `start --coordinator` no longer lifts the hold. The hold is the owner's by convention (no agent template names a stop or the lift), not enforced: an agent with shell file writes can still change the file.

- **The roster runs one coordinator.** `a start --coordinator`, `a resume` of an ended coordinator and `a restart` of a coordinator refuse with `coordinator_live`, naming the live session and `a restart <id8>`, while another coordinator is live; an ended or crashed one never blocks, and restarting the one live coordinator still replaces it. A hand-launched second coordinator is told to stop in its SessionStart context line (silent while hooks are off), and `a doctor` shows a `coordinator_double` row when two are live.

- **`a start --no-setup` (`-s`) skips the worktree bootstrap.** The start launches no Setup pane and waits for no environment; its JSON `setup` object reports `state: "skipped"` (`setup_mux` null), `a setup status` says `skipped`, no `setup-complete` marker is written and `a setup wait` exits 0. The choice is sticky: a later plain `a start` on that worktree keeps skipping, and `a resume` never bootstrapped; `a setup run <worktree>` bootstraps by hand and leaves the state `complete`. `a restart` accepts the flag for its cold start. `repos[key].setup_on_start: false` makes skipping the repo's default. Teardown is unchanged: it still runs at removal. An `.envrc` that needs the bootstrap's venv still refuses as before.

- **`status-feed`, the checked writer of the coordinator's status file.** A helper shim (installed like `task-probe`) that is the one writer of `status.json` in the coordinator's directory: one short command per change (`task`, `keep`, `drop`, `track`, `landed`, `headline`), every value checked (enums, length caps, no control characters), a bad value refused with exit 2 and the file left byte for byte unchanged. It stamps the times itself, prunes only on engine evidence (a closed task's old row, landed lines older than last week, an empty old track), sets an unreadable file aside as `status.invalid.json`, and `show` prints the rows while `--check` names every row whose task moved after the row was written (`stale=<dir>`, `unknown=<dir>`). `--help` prints the whole contract. Nothing calls it yet: the coordinator's instructions are unchanged.

- **The coordinator starts every session holding the owner's approved rules, and each seat it launches gets the ones that seat may see.** A new state-manager tool, `brief`, compiles the standing judgments into the coordinator's `brief.md` (every boundary rule in full, the strongest wording-and-ranking rules up to a 4KB cap, each line naming its judgment, a contested or unexercised-for-90-days rule listed for review and still in force); the coordinator calls it at spawn, re-reads the file after a compaction and recompiles it after any judgment write, and the Lookout checks it is fresh on every return. The tool finds the coordinator's home itself (no folder to name, so one allowlist line covers it) and refuses when no coordinator is live or coordinators are live in more than one home; its `slice` mode prints the slice for one seat, filtered by the label map against the task's repo, dropping coordinator-only and other-repo rules, and the launch brief carries it verbatim; a line with no label counts as the most restrictive and never blocks, and a task the engine does not know refuses. Pending items now carry a trigger and an expiry, position.md keeps no per-task status, and the coordinator's precedence order is the engine, the owner's recorded words, its records, its brief, a compaction summary. A generation test guards the wiring and the coordinator stays within its size budget.

- **The Conductor and the Courier can schedule their own next turn.** Both now list Claude Code's `CronCreate`, `CronList`, `CronDelete` and `ScheduleWakeup`, so a seat can set a one-shot or recurring prompt in its own session or pace a self-paced loop; it schedules only when asked, as no instruction asks yet. The Coordinator gets none (engine-wait and the Lookout wake it), nor do the subagents (Claude Code strips the tools from them). A generator test pins both grants and the Coordinator's absence.

- **A Lookout holds the coordinator's poll, so its pane shows only what the owner should read.** The coordinator no longer arms `engine-wait` or reads panes in its own turns: it dispatches a cheap background Lookout (sonnet, low effort, `dontAsk` so a command outside the allowlist is denied rather than prompting) that sits on the poll, makes every pane read itself, and returns only on news, a met wait-for condition, an outside wake or a 30-minute rollover. A wake with nothing in it (a seat working on, waiting on its own agents, the owner in conversation, routine internals) never becomes a coordinator turn. A news turn ends on the asks line; a rollover with nothing new prints nothing. `engine-wait` gains `--state <file>` (a poll keeps its place between arms: a change between one exit and the next arm is reported by the next, exactly once) and `--for <secs>` (a quiet poll ends cleanly under a tool's time cap). The away watcher counts a seat's background subagents' transcripts as the seat hearing, so a quiet pane is not read as deaf.

- **The coordinator keeps a judgment ledger, and relays composed prose.** A new `judgments/`
  Records bullet: one file per area of concern, one JSON line per judgment (what the owner
  decided, why, when it applies, an optional sensitivity label, pointers to the evidence, never
  their words copied), written in the same action as the answer: nothing for a bare operational
  yes, a pointer for a repeat, a provisional line for something new, a superseding line for a
  contradiction. Provisional judgments shape wording and ranking only; none widening what the
  coordinator may do alone stands except through the owner's fold. The decision relay changes
  with it: decide, write the judgment, then send composed instructions, so the owner's shorthand
  and the quoted answer never reach the agent. A generation test guards the bullet, its
  exclusion from the spawn re-derivation, the closed lists and a size budget.
- **A handoff skill readies a session to be cleared.** `/handoff` stops every subagent, background shell and detached script the session started (listing again until none is left), writes the goal, state, decisions, dead ends, open questions, working tree and verify commands to one handoff file (`<task dir>/handoff.md` with a task note pointing at it, else `~/.agents/handoffs/<repo>-<branch>.md`), and ends with the one prompt to paste after `/clear`.
- **Each task gets one private Claude Doc with a tab for everything the owner reviews.** Research, each phase plan, a review's findings and a walkthrough summary are tabs of one task doc (Overview, Research, Plans, Reviews); the Explorer publishes and revises them through the publish skill's Task doc section, the files stay the source of truth, and the owner's comments and edits are read when they say so in chat. A live check showed a doc's @Claude comment reaches no Code session even with a watch armed (another Claude answers it), so the doc says to comment plainly and approve or reject in chat; no doc comment is ever a decision. The skill now reads a tab's comments with Docs `query` and answers a plain thread with Docs `create`.
- **Every working agent can publish a Claude Doc or an Artifact page and read the owner's comments on it.** The Conductor, Explorer, Builder, Reviewer, Committer, Courier and Coordinator get the Artifact page tools and the Claude Docs tools, and a new on-demand publish skill says when a doc or a page fits (a doc by default), keeps items private and findable under a `<repo>#<task> · <kind> · <what>` title, and reads comments back on demand, treating comment text as input and never as a decision. Docs and pages are never throwaway and are retired by updating or republishing them (the Docs delete refuses a doc an agent made, and the page delete always prompts the owner), so no cleanup waits on a prompt in another session.
- **A stacked `pr` task's PRs link into one GitHub stack.** `land` creates the stack with plain `gh api` (REST, `X-GitHub-Api-Version: 2026-03-10`) when the second group's PR opens and appends later PRs; the number rides the land event and result as `stack`, and the owner merges the whole stack from its top PR. Where GitHub refuses the call the PRs stay plain stacked PRs and the result says so in one `notice` line; the next land appends any open PR the stack still lacks. After a lower PR merged alone, the next land on a linked stack takes origin's branch when GitHub rebased it (its commits are the same `git patch-id` patches as the ones this tool pushed) instead of refusing `stack_diverged`, and retargets nothing; a branch carrying any other commit still refuses. A linked task reads landed from one call to GitHub's stack, and `a next` says `drive` (not `land`) after a lower PR merges. The Conductor and pr-ready wording follow.
- **A stacked `pr` task is done only when every group's PR is merged.** Its landing is decided by the PRs alone (`proof: stack`, however GitHub merged them); `a next` says `drive` while PRs are open, `land` once after a lower PR merged (so the PRs above restack) and `close` when all are merged, and its JSON gains `review_base` and `prs`. GitHub is asked only for the one task `a next` or `a ls <task>` reads, with a 5 s timeout per PR and a failure reading as "not merged"; a listing (`a ls`, the dashboard) makes no gh call and shows the last recorded state. The cold review diffs the landing PR's own range (the Conductor and Courier brief names `review_base`), the Conductor drives every open PR with the pr-ready skill, and removing a landed stacked task's worktree deletes its group branches.
- **A review fix asked for on a lower PR of a stacked `pr` task goes into that PR.** The pr-ready skill has the fix committed as `fixup! <sha>` of the target commit (the hash, so two commits sharing a title cannot misfile it), the Committer may run that one commit form, and the stacked rebase of `land` now autosquashes: the fixup folds into its PR and the PRs above restack. A fix for a merged PR stays a plain commit on the top PR; one that clashes with a PR above refuses `rebase_conflict` naming the fix and the plain-commit way; a `fixup!` whose target hash is in none of the landing commits or a merged PR (a stale hash after a rewrite) refuses `fixup_unplaced` before any push, with the way to re-target or reword it; a `squash!` commit no longer waits on an editor.
- **A stacked `pr` task survives a merge of its lower PR.** The next land after a group's PR merges (squash, merge or rebase) rebases the layers above onto base without the merged commits, retargets the PR right above to base (`gh pr edit --base`, skipped when GitHub already did it; a closed PR refuses `pr_closed`, remedy: reopen it), records the merged layer as `merged` in `layers` and never pushes it again; a PR gh cannot read refuses `pr_failed`. A layer someone pushed to on GitHub since the last land, a layer a rewrite moved, or an upper PR merged before the one below it refuses `stack_diverged`, naming the git commands to fold their commits in; a new group is no longer cut on a group with unchecked phases, and `pr_groups_mixed` now refuses before the rebase, leaving the tree untouched; a land on a fully merged stack says nothing is left to land instead of asking for a new letter.
- **A `pr` task with two or more PR letters lands one stacked PR per group.** Each group goes on its own branch `<task branch>.<letter>` (the task branch is never pushed); its PR opens once every phase of the group is checked, based on the group below's branch while that PR is unmerged, else on base; the 1000-line check counts the group's own diff, and a rebase moves the lower layers along (`--update-refs`) and pushes them. A land carrying phases of two groups refuses `pr_groups_mixed`. The result and land event carry `layers`; a task with no letters or one letter lands exactly as before.
- **A `pr` land over 1000 changed lines refuses `pr_too_big`.** It counts the added + deleted lines of the PR's own diff after the rebase, leaves out lockfiles and `linguist-generated` paths, and names the count with two ways out: split the group (a new PR letter through `add_phases`) or the owner's `land_anyway`, which lifts the cap for one land. A failed count refuses `pr_size_failed`. `direct` lands are unchanged, and the result carries `pr_lines` (null on a direct land).
- **Phases carry an optional PR group letter.** `add_phases`, `a task add-phases` and
  `a task new --phases-json` take `pr` (one capital letter; omitted keeps it, `null`
  clears it), `task_read` and `prime` return it, and task.md shows it as `· PR B` on
  the phase line. The column is added in place on first open with no schema version
  change, so older engines keep working: they ignore it, keep it on rename and render
  without it.
- **`a check --no-record` runs a full suite on an uncommitted tree through a
  test slot, recording nothing; the testing skill now says a full suite goes
  through `a check`.** Before the commit the Builder, Courier and Coordinator
  verify through `--no-record` (the result reads `recorded: false`, `tree:
  null`); the Conductor runs the phase's suites through a plain `a check` on
  the committed tree so land's skip fires. Without the flag a dirty tree is
  still refused. A single test file stays a direct run.
- **`a check` and `a land` run their tests through a pool of machine-wide test
  slots, so several worktrees' full suites no longer run at once.** A run takes
  one of N slots (lock directories under `~/.agents/test-slots/`) before its
  test command; N is `tests.slots` in `~/.agents/config.json` (default 2,
  shipped in `defaults/config.json`, read live; anything but a positive whole
  number refuses `test_slots_invalid`). A run that finds every slot taken
  queues, printing which tasks hold them and since when; waiters take freed
  slots oldest first through waiting markers, so none is passed over, and a
  dead holder or marker never blocks the line. A run that waited returns
  `slot_wait` in its `--json` result (a land's `checks` entry) and on stderr; a
  wait past 300 s (`AGENTS_SLOT_WAIT_MS`) refuses `test_slot_busy` with a
  remedy — the run is never silently skipped. Land's matching-tree skip takes
  no slot. `lock.js` gains the non-waiting `tryAcquireLock` the pool shares
  with `withNamedLock`.
- **The month's spend against the configured cap is an engine fact the owner
  can see coming.** A new `scripts/lib/spend.js` keeps a machine-wide ledger
  beside the engine's database: the watcher's tick refreshes it — an
  incremental per-transcript memo (a stat-walk plus only changed files;
  the first pass under a configured cap reads the month's transcripts once),
  assistant records deduped by message id, bucketed by each record's own UTC
  timestamp — and prices the month's tokens with the config's own
  `spend.prices_per_mtok` table. `a doctor`'s state line carries
  `spend $X of $Y this month (Z%)`, one action row fires when the cap is
  coming — by the warn threshold (`spend.warn_pct`, default 80) or by the pace
  projection (past a 3-day guard, the cap trips before month end), whichever
  fires first, with the trip estimate in the line — and the away digest
  carries the same warn as one fact line. Models the table does not price are
  named under `info.spend.unpricedModels`, never silently smoothed; with no
  `spend.cap_usd` configured, or no ledger, or no month data, every surface is
  silent. Nothing is enforced anywhere — no refusal, no renewal gating:
  visibility only. The defaults gain the empty `spend` block shape; real rates
  and the cap live only in the owner's local config.

- **`big-think` — the divergent pass, on tap from every thinking seat.** A new skill
  for the moments the owner wants to go all out — 10x-not-10% leaps, new UX,
  reimagining the whole setup — that generates options at three altitudes (clever
  incremental, reframe, moonshot) with quantity before judgment, names each idea's
  kill reasons separately, and ends in a 2-3 pick for the owner to choose from,
  never one recommendation. Both channels ship: the skill itself — preloaded into
  Explorer, invocable by Coordinator, which gains the Skill tool, and already
  invocable by Conductor, Courier and Builder — and `Task(Oracle, "Use big-think
  mode: …")`, where Oracle Reads the installed skill and follows it, so the mode
  text lives in one place. Each dispatching seat's Oracle paragraph gains the leap
  trigger and the mode sentence; install.sh's hardcoded skill list gains `big-think`
  and the `pr-ready` entry that had drifted out of it; README's counts catch up
  (What You Get 21→23, File Structure 22→23) and its skills table gains a row.
  Tests 100-101 guard the registration and every channel.

- **`a land` opens the PR with the description it is given.** The land tool and
  `a land --body <text>` accept the PR description; the PR opens with it, titled
  from the branch's first commit subject — gh's --fill derivation only when no body
  came, so old callers change nothing. The Courier and Conductor templates pass the
  pr-ready contract body at the land call: a PR is born with the shape instead of
  being rewritten minutes later, and pr-ready's rewrite keeps it current after that.

- **A linked session knows its worktree's setup state.** While a task
  worktree's bootstrap is pending, the session's injected context carries the
  pane and the instruction to wait — at SessionStart and on every prompt; when
  the bootstrap died, the exit code and its tail, with the re-run pointer;
  once complete, nothing is injected. The line rides the two context hooks
  (SessionStart's task binding and UserPromptSubmit), so it is inert while
  hooks are disabled, reaches only task-bound, engine-linked sessions, and
  the launch flow itself is unchanged — the session still opens immediately
  while the bootstrap runs in its own pane.

- **One PR-description contract across every agent.** The pr-ready skill now carries the
  framework's baseline contract for PR bodies: written for a colleague reviewing between
  other things — one-line summary in plain words, the why with its concrete trigger, short
  what-changes bullets, examples at the judgement line (real-looking but anonymised),
  substantial-testing numbers only ("26/48 failed before, 0/48 after" — never the routine
  checks), screenshots dragged in by a human, and no internal task or phase numbers. An
  environment PR-description skill still applies first; the contract fills what it leaves
  uncovered and is the whole body where none exists. The Conductor, Courier, Coordinator,
  Committer and README all name that one contract instead of each paraphrasing "the
  environment's PR conventions", so a PR description reads the same whichever agent opened
  it.

- **Every worktree removal leaves a receipt.** No removal may vanish silently: each
  engine path — `a start`'s sweep, `a doctor --clean`, `a task close`'s and `a land`'s
  reap, `a worktree remove`, the start's failure rollback — writes a `worktree_removed`
  event and a receipt file at `~/.agents/worktrees/<repo>/.removed/<name>.json` naming
  path, branch, repo, actor (the session, or "unattributed") and reason, so a removal
  can be attributed from disk with no database. The receipt lives in the repo's
  worktrees root, never inside the removed worktree; the removal gates are unchanged
  (a receipt is added, no rule is); and raw `git worktree remove` cannot be intercepted
  — receipts cover engine paths only, a limit the README states.

- **A kept close still releases the repo's resources — the teardown retries until it succeeds.**
  Closing a task whose worktree is held (dirty, or kept by the removal rule)
  now runs the repo's teardown anyway — closed tasks only: the files stay,
  the resources go. Each worktree records its last teardown run in
  `<gitdir>/teardown.json`; only an exit-0 run is terminal, and a failed or
  unfinished one is retried by every later visit (the daily `a doctor
  --clean` included) until it exits 0, with a re-run bootstrap voiding the
  record because the resources came back. A live session inside holds the
  teardown itself (the daily clean self-heals once it ends), an open or done
  task's worktree releases nothing, and a removal is still never blocked by
  a finished teardown failure — the hold keys on unfinished runs exactly as
  before. The kept lines carry the run: `; teardown ran`, `; teardown already
  ran`, or the failed/incomplete warn naming the next clean's retry.
- **The pr-ready skill: a PR is done when it is ready, not when it opens.** One skill
  now carries the whole PR-lifecycle procedure — the description follows the
  environment's PR conventions where the local setup provides a PR-description skill
  (the framework itself stays company-agnostic and names none), every
  failing check is fixed and pushed until green (5 attempts on one check, then report
  and stop), and every review comment is answered with its thread resolved — agree means
  fix, reply, resolve; disagree means one line saying why; only a comment that needs the
  owner's call becomes an ask. Ready means green checks and no unresolved threads, and
  no seat says "done" over a red check or an open thread. The Courier folds its former
  verify-CI and address-reviews steps into it; the Conductor gains the `Skill` tool and,
  after `land` opens a PR, runs it — dispatching the Reviewer for the shell side and the
  Builder, Committer and `land` for fixes — instead of handing the PR and its checks to
  the owner at close; and the Coordinator's may-do list grows the leg the owner kept
  asking for: drive a watched task's open PR to ready with a same-day Courier, where
  pushing fixes to an already-open PR is procedural and only landing new work stays the
  owner's word.

### Fixed

- **The full check no longer fails a timing bar because of its own load.** `scripts/check.sh` now runs the suites gated on `AGENTS_TEST_TIMING` (`lib-derive`, `lib-ls-timing`, `lib-roster`, `engine-wait`, `pane-send`) one at a time after the parallel batch and the extras have finished, so `lib-ls-timing`'s 300 ms median-CPU bar is measured on a quiet machine. The bar is unchanged.

### Changed

- **The Coordinator drives a PR only when no seat is on its task.** A task with a live Conductor or Courier drives its own PR on its loop, so the Coordinator's same-day Courier starts only when none is bound. The wait loop also says where the owner may type `/steward`: in a Courier pane, where the seat stands aside while the watch runs, and not in a Conductor pane, which has no shell, so the watch only stalls.
- **After a PR opens, the Conductor and the Courier check it by themselves.** Short waits while checks run, an hour while it waits on people, fixes and answers on every check, until the PR merges or closes or a quiet day passes (24 checks in a row with nothing to do). A seat never schedules while the owner's `/steward` watch is running, and schedules again after a restart. The Conductor's check dispatches the Builder instead of the Reviewer, and the Builder may run the `gh` PR commands (never commit or push).
- **The coordinator no longer runs `a check`, and its `mv` is rooted at the tasks root.** A mid-build test result comes from a Reviewer the coordinator dispatches (which runs `a check --no-record` in its own seat), and the records idiom writes `mv` with an absolute task dir. The narrowed allowlist (`Bash(mv <tasks root>/:*)`, no `Bash(a check:*)`) shrinks the coordinator's routes to `a stop`'s hold file without closing them: the hold is the owner's by convention, and an agent with shell file writes can still change it.

- **The away watcher starts a fresh coordinator whenever none runs, in one home only.** It already renewed a down home on its next tick; now it acts only in the home of the newest coordinator registration, starts nothing while a coordinator is live anywhere or while the `a stop` hold stands (the deaf-seat replacement too), waits 15, 30, 60 minutes and so on up to four hours between tries when the start itself fails, and sends one relay line per attempt. `/exit` in the pane is still a crash it renews.

- **A pr task with one PR reads `drive` while its PR is open**, as a stacked task does. It said `land` from the first land on, because the engine counted commits ahead of base, which a PR branch always has, and a land on an open PR changed nothing while a land after a squash merge opened a fresh PR. Now it says `land` only when the branch holds commits its pushed copy lacks, and `close` once the PR is merged.

- **A pr land no longer sets the pushed branch's upstream.** `land` pushed with `-u`, which wrote `branch.<b>.remote` and `.merge` into the git config that every worktree of a repo shares, and Claude Code's `/steward` watch ends on any change to git's settings, so a land in one worktree ended a watch in another. Nothing in the framework reads the upstream, and `gh pr view` still finds the branch's PR. Branches pushed earlier keep theirs. A start's best-effort cleanup of spent local task branches now also deletes a branch whose tip origin already holds, so a squash-merged PR's branch still goes without an upstream.

- **The Conductor template declares `permissionMode: auto`**, the mode its sessions already run in; the `plan` value never took effect and would have held doc work and forced its subagents into plan mode.

- **land's PR step is split into named helpers, with no behaviour change.** Rebase,
  branch push, PR lookup, find-or-open PR and the PR's commit range each live in one
  small function in `scripts/lib/land.js`, so later stacking work changes a helper
  instead of growing `land()`.

- **Plans cut multi-phase work into PR groups.** The Explorer groups consecutive phases so each group ends at something the user sees and stays under ~1000 changed lines (research rides with the next group, a refactor may go first), puts a line estimate on every phase and a total on every group; the Conductor shows the groups at the plan ask and passes each letter to `add_phases` as `pr`. The plan table's PR column replaces the unused Parallel column.

- **The watcher renews a dead home on the next tick, owner present or away,
  and every coordinator launch starts itself.** The tick's new down-renewal
  fires when a home has no live coordinator row and its task stays active —
  independent of the away flag and of relay-worthy events (the 2026-11-17
  incident's whole shape: a dead seat with the owner at the laptop renewed
  nothing) — through the same guarded verbs as the away launch (one shared
  launch leg: the per-hour spawn cap, the newest-registration restart or the
  cold start, the `lastLaunch` record). A closed home task silences every
  renewal leg, refusals retry at most once per `AGENT_WATCHER_DOWN_RETRY_MINS`
  (15 min by default, never counted against the spawn cap), and the launch
  belt rises above the restart's recomputed worst case (300 s → 420 s). A
  restart now resumes the old conversation when its transcript ended clean —
  the same session id, `--resume` in the launch argv, `resumed: true` in the
  JSON; a mid-turn or transcript-less one cold-starts with
  `previous_session_id` as before — and every coordinator launch (start or
  restart, attended or not) submits the seat's first move through pane-send
  (text plus the Enter, a bounded readiness wait, never fatal, never
  retried), so a renewed coordinator works unattended instead of sitting
  idle. The watcher verifies the outcome — the newest assistant row in the
  renewed seat's transcript within `AGENT_WATCHER_KICK_SECS` (90 s) of the
  launch — records it in `lastLaunch.kick`, warns on its own stderr and the
  digest carries it while away; a zombie seat reads live in the roster and
  is never re-launched in a loop.

- **A restart never strands the seat it means to replace.** The restart verb
  now runs the fresh start's checkable refusals before anything is ended — a
  closed task, an unlanded side branch, a worktree's failed fetch all refuse
  while the old seat still runs (the 2026-11-17 parking-lot defect: the
  restart ended the coordinator first and only then found the start's gate
  refusing, leaving the home dead). The end flow it then runs asks a live
  seat to flush its working context to the task records first — one line
  through pane-send, the one shared send path, then a bounded wait
  (`AGENTS_RESTART_FLUSH_TIMEOUT_MS`, 120 s by default) for the hand-off turn
  to end; a refused flush (a pending gate is itself a durable record) or a
  deaf seat proceeds without blocking, so a renewal never waits on an
  unresponsive pane — the kill that follows is preceded by the ask by
  construction. The kill fallback escalates: a pane that ignores `/exit` and
  a plain `zmx kill` (the wedged-pane shape of the 2026-11-17 incident) is
  force-killed (`zmx kill --force`, each rung polled for
  `AGENTS_RESTART_KILL_GRACE_MS`, 5 s by default) before the by-hand refusal,
  which now names the whole ladder it tried. The watcher's launch belt rises
  with it (120 s → 300 s): the belt sat exactly on the flush budget, so an
  away-renewal of a wedged seat would have been killed by its own watcher
  mid-flush — the belt now sits above the restart verb's whole worst case
  (the flush 120 s, the /exit poll 10 s, both kill graces, the fresh start)
  and stays what it was meant to be, a kill-switch for a true hang.
- **A start into the tasks registry is never refused for a dirty checkout.**
  The registry's resting state is dirty — the watcher rewrites its heartbeat
  file every 15 s while the snapshot job commits only every 900 s — and the
  start gate's `dirty_tree` refusal fired on exactly that, which is how a
  dead coordinator's replacement start got blocked (2026-11-17: the owner
  unblocked it by hand with a snapshot commit). The gate now recognizes the
  tasks root by the engine's own canonical resolution (`AGENTS_TASKS_ROOT`-
  honoring, so redirected fixture roots get the behavior for free) and runs
  the engine's own snapshot commit there — the same `snapshot <iso>` commit
  the maintenance job makes, so its next run sees a clean tree and skips —
  then proceeds; the refusal survives for every other repo and for a registry
  whose snapshot itself fails (the same `dirty_tree` type, the remedy naming
  the by-hand fix). Commit-only by design: the start path stays network-free,
  the 900 s job keeps owning the push. A live session in the root still
  waives the gate whole, so no snapshot ever fires beside a running session.
- **The asks panel always answers with its ask's number; the pane and the owner-channel
  thread keep the bare form.** Replies from the asks panel now always name their ask:
  the Yes/No buttons send `yes 46` even when it is the one open ask, and a reply typed
  in the panel's composer delivers with the ask's number ahead of the owner's own
  words (`46 ship it`), the words verbatim after it. Replies typed in the pane or the
  thread keep the standing shape — the bare token when exactly one ask is open, the
  numbered form when several are — and both forms resolve the same way. The ground: a
  bare `yes` from the panel's button arrived after the asks file had churned — the ask
  it answered was moot, a newer one open — so it matched nothing, cost a clarifying
  round, and the second `yes` landed on the newer ask.
- **The coordinator's boundary recalibrated — asks narrow to the irreversible.** Per the
  owner's word, the may-do-alone column widens: a task's first launch still asks — once
  the owner has approved it, its re-launches, follow-on blocks and same-day blocker-fix
  Couriers run alone; the coordinator's own stalled, deaf or ended seat restarts itself
  alone through the guarded verb; done and empty-duplicate tasks close alone; watching
  follows the standing rules recorded in the watch set. The ask-gates narrow to the
  genuinely irreversible: design-shaped calls and new directions, a task's first launch,
  production services and data, installs, kills, deletes, and spend past the ceiling.
  Every boundary action still gets a progress row; low confidence still degrades to
  asking.
- **The check battery's wall drops from ~5 minutes to ~2.5: both mega-suites split, the launch order recalibrated, the extras overlapped, the pool measured.** test-lib-start (252 s solo, one suite at 97% of the battery's wall) is four suites now — start, start-resume, start-sweep, start-setup — carved along scenario-family lines, and test-install-snapshot (231 s) is three — install-snapshot, install-node, install-shims — every one of the 359 + 126 checks preserved across the shards, each shard self-contained with its own harness, stubs and per-suite temp root, and the real-HOME fingerprint guard in every install shard. The longest serial chain drops 252 s → 59 s, restoring the 600 s ceiling's healthy-suite margin: the worst twin-battery demand now sits ~3.3x below the ceiling, where a landing under ambient load used to push the old chain to it and fail the battery at ~10 minutes. SERIAL_SECONDS is regenerated from a 55-suite solo calibration (the 2026-11-07 table read 1.2-3.1x low and listed 47 of 55 suites — three had never been tabled). The extras (a --help, the generate dry-run, tests/test-generate.sh, tests/test-migrate-config.sh, the surface guard) run while the suite pool drains instead of as a sequential tail — they share nothing with the suites, and a signal during the extras kills the pool too. The pool default keeps half the cores, now as the measured wall-minimizer of the post-split sweep (CHECK_JOBS 7/5/4 back-to-back: 150/160/174 s walls), not a borrowed convention. The full battery at the default pool: 55 suites, fails=0, guard hits=0, 150 s idle — and 138 s with a second full battery running beside it.
- **Reports say what the user will notice; asks are effects; no step dumps.** The three
  seats the owner reads — Coordinator, Conductor, Courier — share one tightened output
  contract: a report carries only what changes for the user and only if they will notice
  (never how it was built, which checks ran, or how many), an ask states its options as
  effects — A does this, B does that, no history, no internals, no environment variables
  — and no agent hands the owner a list of steps to run: the walkthrough skill is the one
  path (the Reviewer offers it for manual checks instead of a runbook checklist, and the
  Coordinator sends it to the seat that owns the check). The Courier's final report
  shrinks to two lines — the user-visible change and the PR's CI state — dropping its
  Verified, Tried-it and Changes sections, and the Conductor's acceptance ask is one
  line.
- **Small findings fix silently; only decision-shaped findings reach the owner.** The
  Conductor no longer relays every review finding: NEEDS_WORK findings that fix without
  changing anything the owner would notice cycle Builder → Reviewer until clean with no
  ask, and a cold-review fail fixes first and asks second — only a finding that changes
  what users see, adds risk, or rewrites the plan is asked about, as its effect. The
  Reviewer gains a worth-fixing bar: an Issue changes behavior, breaks a check, or
  risks data, security or compatibility — everything else is a Note, because a finding
  the Builder should not act on is noise, not thoroughness. The Coordinator's wake
  summary follows the same bar: only what the owner can see or must decide on earns a
  line, and when nothing waits its one line names the coordinator's own next move —
  acting, not just watching.
- **The check battery's serial time drops 548.6 → ~472 s (ambient 7-12; the idle floor sits lower still) with every one of the 2,386 assertions kept — 2,272 `check()` + 113 `ok()` + 1 `assert()`, per-suite counts exact, no suite gated, no scenario deleted: the waits that exist to elapse are knobbed or event-driven, and the fixture worlds clone one template per suite.** Two env knobs join the existing `AGENTS_DIRENV_TIMEOUT_MS` precedent — `AGENTS_DIRENV_PROBE_TIMEOUT_MS`/`…_RETRY_TIMEOUT_MS` and `AGENTS_ZMX_LIST_TIMEOUT_MS`/`…_RETRY_TIMEOUT_MS` — read at call time, defaulting to today's production constants, so real direnv and zmx never see them; the sleeping-stub scenarios (checkout-env's three, the six slow-zmx scenarios across roster/launch/start) set them small and sleep their stubs past the knobbed bounds, proving the same refusal ladder in ~1 s instead of the production 12 s and 7 s burns: checkout-env 20 → 3.3 s, roster 39 → 14.4 s, launch 29 → 20.3 s. The ST30d/ST30g fixed `sleep 3` mid-flight tails become release latches the suite drops after its mid-flight assertions — the "still mid-flight" guarantee is causal now, a never-dropped latch fails at the exit-poll's cap, never hangs — and their exit-polls wait on the completion marker instead of `runner.exitCode`, which can never dispatch in a fully synchronous script (the polls had been burning their full 10 s caps since the shard's birth; the marker is the event): start-setup 59 → 36.7 s. Engine-wait's ten "prove nothing happens" windows shrink 2500/1000/800 → 1200/600/500 ms — six, three and ~two whole poll cycles at the 0.2 s interval, the same silence proof at a quarter of the wait — and its settle scaffolding scans at 100 ms steps (48 → 38.3 s, now the longest chain where setup held the title at 59). The db lock paddings become event-driven: A16's second opener marks its own start so the lock's release follows the recorded attempt (the timeline asserted, not slept past), and A17 awaits the child directly (7 → 4.0 s). One template world per suite — `scripts/fixture-world.js`, the hang-guard precedent (a shared module in scripts/, never a test-*.js suite itself) — replaces ~130 per-fixture re-initializations of the same repository across the start family, roster, engine-wait and land: each fixture clones (a local clone shares the object store), the per-fixture temp roots and env re-points unchanged (start 40 → 35.1 s). tests/test-generate.sh asserts one idempotency run's code and output from the same boot. SERIAL_SECONDS regenerated from the post-fix solo sweep; the ceiling comment's longest-chain reference moves 59 → 38 s. The battery at the default pool: 56 suites, fails=0, guard hits=0, `check: ok`, 141.2 s and back-to-back 151.6 s on a machine carrying crowdstrike, a stuck analyzer and a neighbor's battery all afternoon (the pre-fix quiet pool-7 walls were 123-150 s; like-for-like at the same ambient the pre-fix battery would sit far higher — the serial sum it drains dropped 76 s). Determinism probes: the never-answering direnv stub refuses `direnv_timeout` in 0.7 s and the zmx one `zmx_timeout` in 1.05 s at the knobbed bounds, and the latch holds to the suite's 10 s cap and releases in one 0.1 s step. pane-send's projected flag pass landed nothing: every unflagged invocation is a pre-send refusal that never reaches the pacing, and the one default-pacing payer (the 2 s report-only paste verify) has no CLI flag — the audit counted refusals as pacing payers; the suite keeps its 32 s unchanged.
- **A done task's worktree goes once it goes quiet — one quiet day.** The one
  removal rule gains the sweep's dormancy leg: a task that is done (every
  phase checked, the landing landed) keeps its worktree only while it stays
  fresh — once its newest intent event is older than one quiet day (the
  removal rule's own wait, cut from 3 days, apart from `a tasks sweep`'s
  3-day archive default) and no live session runs inside, the worktree is
  removable on every automatic path (`a start`'s sweep,
  `a doctor --clean`, the reap funnels), the repo's teardown command first,
  the branch deleted when merged. This is why teardowns never ran
  automatically before: removal waited on a close, and nothing ever closed a
  task by itself, so worktrees of landed-but-open tasks piled up — and a
  hand-removed worktree skipped its teardown entirely. A freshly done task
  keeps the old keep ("task … is done, not closed"), so a just-landed session
  stays resumable for the one-day grace window and every start, resume, note
  or decide on the task refreshes it. `a task close` remains the one act that
  takes a done worktree at once; the task's records stay the owner's — the
  sweep still archives only on `--apply`.
- **Oracle dispatch becomes a positive trigger, not a confession gate.** The five
  seats that can dispatch Oracle — Conductor, Explorer, Builder, Courier, and now
  Coordinator, which previously held the grant with zero prose — name the questions
  that deserve a harder pass (architecture forks with heavy tradeoffs, gnarly
  cross-cutting debugging, design choices where being wrong is expensive, plan-risk
  stress tests) instead of gating dispatch on admitting a question "exceeds your
  reasoning capacity" and stacking three discounts ("sparingly", "most expensive
  model", "the default is to figure things out without it"). One honest cost note
  stays everywhere: Oracle runs the fleet's most expensive model — make the question
  count. Oracle's own description and the README's Oracle paragraph follow suit,
  and Test 89 grows to cover Coordinator while guarding Reviewer's Oracle-less
  stance as deliberate.

### Added

- **The coordinator's away judgement layer (template rules).** While the owner is away,
  the owner-channel section carries the reply contract end to end: each ask names its
  reply tokens — bare when one ask is open, prefixed with its number when several are —
  and an unqualified reply maps to the one open ask, with ambiguity answered by one
  clarifying line in the thread, never a guess. Only the owner's own replies count, and
  gate, install and kill words in the thread are the owner's per-instance words,
  recorded verbatim and run as their hands. A watched seat's permission prompt relays
  with the command and a risk read, its option keys as the tokens, and the owner's reply
  answers through the pane-send answer path pinned by the relayed prompt's hash, and the
  reply contract is stated as one for every surface — the owner channel thread, the
  asks panel's reply buttons, the pane — every reply recorded the same way. The
  prompt-block primitive that answer path hashes now anchors the bottom-most marker line
  in a pane (a pane carrying both markers no longer yields the earlier line's block).
- **A daily cleanup launchd job ships with the install.** The maintenance
  family gains a second job beside the 15-minute backup snapshot:
  `com.mcouthon.agents.cleanup` runs `a doctor --clean` once a day at local
  noon (a `StartCalendarInterval`, so a Mac asleep through the tick runs the
  job once on wake), removing worktrees the one removal rule lets go — the
  repo's teardown command first — and purging repo rows whose checkout is
  gone, with the day's action rows in `~/.agents/logs/cleanup.log`. launchd
  runs without a shell, so the plist carries its own PATH with the Homebrew
  prefixes; without it `a doctor`'s zmx check and the worktree teardowns would
  false-fail on the default `/usr/bin:/bin`. `./install.sh` rewrites and
  reloads the job on every install (the watcher's own plist contract:
  isolated installs write it without loading, fixture roots skip it whole).
- **Pr-policy main checkouts get a task branch.** A start that will run on the
  main checkout of a pr-policy repo cuts the task's own branch there —
  `t/<NNN>-<slug>`, created from base or the surviving branch checked out to
  continue a task — before the agent runs, so the work never sits on base and
  a land has its PR branch to open from (the failure mode where a Conductor
  committed on `main` and `a land` refused `no_branch`). The task's own branch
  is the main-checkout gate's side-branch exception: a start continues on it,
  and once its work is fully landed the start switches the checkout back to
  base and deletes the merged branch. A squash-merged PR leaves no ancestry
  git can show — a done or closed task's `t/` branch switches back on its
  landing record alone, the ref staying behind inert. A live session sharing
  the checkout waives the cut (HEAD may not move under it) with one warning,
  direct and unlisted repos keep working on base, and a failed launch rolls
  the cut back.
- **`a land` rescues work stranded on base in a pr repo.** A pr land whose
  tree is the main checkout on base with commits ahead of origin cuts the
  task's `t/<NNN>-<slug>` branch at HEAD, moves the checkout onto it and
  rewinds local base to origin's tip — every local-only commit rides the
  branch, so the rewind loses nothing — then pushes and opens the PR as
  usual. The `no_branch` refusal stays for a tree with genuinely nothing to
  open a PR from; a `t/` branch already sitting at another commit refuses
  `branch_exists` with the by-hand remedy.

### Fixed

- A checked phase counts the commits authored before its own checkmark, so lands no
  longer make every earlier phase warn "checked but has no commits".

- **`pane-send send|paste` and `a restart` refuse a pane that shows a helper's view.** The
  placeholder `Message @<name>` reads as an empty input box, so text meant for the main
  conversation went to the helper. The refusal (exit 2; `helper_view` for restart, before
  `/exit`) names the helper and the way back — ↓ to the agent list, select main, Enter; Esc
  stops a running helper — and nothing is typed. `answer` is unchanged: a visible permission
  prompt owns the keyboard whatever the view.
- **`a ls --json` serves the model a live session really runs, also after a
  resume.** A CLI `--resume` carries no model in its SessionStart payload,
  and the registration kept the previous process's model forever — a session
  moved to another launcher kept reading the old one. A SessionStart that
  starts a process (startup, resume, fork, compact) now records exactly what
  its payload says, `null` when it names none (`/clear` keeps the stored
  one), and the live row takes the model of the newest main-thread answer in
  the transcript written since this process started, so an in-session
  `/model` switch follows too. Before the first answer after a resume the row
  reads `null` — unknown, never stale.
- **The away watcher survives a served home whose folder is gone.** The tick
  ran every served home in one process with no per-home catch, so a home
  whose task dir was trashed mid-lifecycle (`a task close --delete` while the
  session rows still point at the old path) threw on its state write, killed
  the process before every later home's heartbeat, and launchd relaunched it
  into the same throw each interval — a dead tick for as long as the stray
  rows lived. One home's failure now skips that home with a logged line
  naming it and the error; the homes after it keep their beats, and the
  process exits 0.
- **The worktree bootstrap leaves the worktree born clean.** A completed setup
  run restores the tracked files the command itself dirtied (an installer
  rewriting a lockfile, `npm ci` on an out-of-sync one), recorded as
  `restored` in the setup record, the runner's return and the log. Setup dirt
  held the worktree at close under the one removal rule — the reap kept the
  tree and the teardown never ran, leaking the worktree's private resources
  (its database) with no verb left that would ever drop them. Pre-existing
  dirt is never touched (it is the owner's), untracked files are left alone,
  and a run that did not complete leaves the tree untouched.
- **The removal rule reads the cut's ref, not the checkout's.** A task branch
  is cut from the fetched `origin/<base>` tip, but the one removal rule judged
  landed-ness against the local base ref — so in any repo whose checkout sat
  behind origin, every fresh task's worktree read as "unlanded commits" at
  close, the reap kept it, and the teardown never ran (found driving a real
  task's close in another repo through the engine: its checkout sits behind
  origin, and the reap refused a branch with no work on it as unlanded). The
  merged-into-base leg and the branch deletion now carry a two-ref proof —
  local base (a hand merge may sit unpushed) or `origin/<base>` (the ref the
  cut rode) — and a branch git's own `-d` cannot see as merged is deleted on
  the engine's proof.
- **A worktree removal killed mid-flight heals.** `git worktree remove`
  deletes every file in the tree (node_modules and all) and shared the 10 s
  git budget with every status probe; under load it was killed mid-deletion,
  and the half-deleted tracked files then read as uncommitted changes on
  every later pass — wedging the worktree exactly like an owner's dirty tree,
  forever. The removal carries its own 120 s budget
  (`AGENTS_WORKTREE_REMOVE_TIMEOUT_MS` overrides) and a failed first attempt
  is retried once with `--force` at the full budget — the rule already
  decided the tree may go.
- **The roster fixture records its repos row before any probe can die.** A
  battery's parallel load can kill a fresh repo's first origin probe (the 2 s
  budget in repo.js) before any repos row exists; the degraded path-hash key
  then becomes the identity of record, and later CLI runs — calm, deriving the
  true slug — disagree with it, flipping task resolution and the roster's
  order (the L5c/L10/L13 storm flakes). The row written up front is what a
  killed probe falls to on either side of a process line, so the fixture's own
  key can no longer degrade either.

### Changed

- **pane-send enforces the gate binding; the owner-only word list is gone.** A send
  or paste into a gate-awaiting session (a fresh needs-input signal plus the task's
  pending question) is now refused unless it carries `--decision-id` naming a decide
  row at most 5 minutes old with the owner's words on the target's task — the interim
  advisory is flipped to a refusal and the `OWNER_ONLY_WORDS` text list is deleted:
  the helper never reads the text, the gate state alone decides. PAV's post-decide
  notify, the coordinator's relays and a hand-run send all bind the same way (PAV's
  call sites landed with the coordinator's place on /coding). An answer without
  `--expect-prompt-hash` keeps its advisory (the caller's best-effort fallback); a
  mismatch still refuses.
- **A start on the main checkout is a gate, not a best-effort pull.** A dirty
  tracked tree refuses the start (untracked files never block; `--worktree` is
  the escape), a fully-landed side branch — merged into the freshly fetched
  `origin/<base>` tip, its task closed — is switched back to base by the start
  itself and the base then fast-forwards on that fresh tip, and a branch that
  is not fully landed refuses naming why and the remedy. The pull never rides
  the ≤10-minute-stale fetch window: it fetches fresh, and a fetch that fails
  skips the fast-forward with one warning. `--here` beside a live session
  keeps working exactly as before — the gate yields to occupancy, dirt
  included.
- **Every new worktree begins at origin's fetched tip.** `a start --worktree`
  (and `a task worktree`'s create arm) cuts `wt/<NNN>-<slug>` from
  `origin/<base>` instead of the local base, so fresh tasks carry the latest
  landed commits even when the local checkout is behind; a worktree start
  whose fetch ran and failed refuses instead of cutting from a stale local
  base. While the local base sits behind origin, the removal checks that
  compare branches against it may hold worktrees or leave branches undeleted
  until the next heal — a transient, accepted window.
- **A killed repo-identity probe under load no longer degrades the repo silently.**
  The main-root and base-derivation git probes in scripts/lib/repo.js rose from
  2s and 1s to 10s, the zmx budget: a killed main-root probe under a loaded
  battery made the fallback return the candidate as the main root and log one
  hint, and a start then refused its own task ("No task 001 in <repo>"). The
  origin-slug probe keeps its 2s budget on purpose — a killed probe there falls
  to the recorded repos row, the identity of record, and waiting would defeat
  that fallback. The install suite's shim-death observation windows widen 5s
  to 8s for the same storm.
- **The restart suite enters the runner's SERIAL_SECONDS table.** The
  launch-order metadata in scripts/check-suites.js gains `"test-lib-restart":
  17` (its solo duration) — the table sorts the suite pool longest recorded
  first, and a suite missing from it launches after every tabled suite,
  alphabetical; no budget, belt or suite changes with it.
- **A slow HEAD probe under load no longer mis-records a landing fact.** The
  `git()` budget in scripts/lib/db-migrate.js rose from 5s to 10s, the zmx
  budget (`ZMX_TIMEOUT_MS`): a killed HEAD probe under a loaded battery made
  the pre-pass answer `git failed` and drop a real landing fact, and a
  one-shot migration should wait out the load rather than mis-record.
- **The pane-read helpers live in scripts/lib/pane.js.** The read-only pane-state
  helpers moved out of scripts/bin/pane-send into a shared lib — the vt tail read
  (`zmx history --vt`), the escape stripper, and the input-box and permission-prompt
  heuristics; pane-send rewires to them with byte-identical behavior (a failed read
  still refuses exit 2 with the same message, now through the lib's fail-shaped
  throw), and `DEFAULTS.zmxTimeoutMs` sources from the lib's single `ZMX_TIMEOUT_MS`.
  No CLI output, exit code or exported API changes; a new suite locks the pure
  parsers and the throw.
- **The sweep removes worktrees of closed tasks only.** A task that is done
  (every phase checked, the landing landed) but not yet closed keeps its
  worktree and branch on every automatic path: another task's `a start` leaves
  it silently, `a land`'s reap reports the keep ("task … is done, not closed")
  while the land still succeeds, and `a doctor --clean` lists the survivor as
  kept instead of removing it. `a task close` stays the one act that removes a
  task worktree, so a landed session remains resumable until the owner closes
  it; `a worktree remove` keeps its manual semantics, and worktrees with no
  task in the database keep the merged-into-base leg.
- **The coordinator's pane goes quiet on no-news wakes.** The template routes every
  wake's reads through a single Tier 2 triage subagent (conclusions into the
  coordinator's context, its tool calls never in the pane) and collapses no-news wakes
  to re-arm, one progress row and a one-line ending that names open asks by id and
  age — the machinery rows the owner scrolled through to find each ask drop from 25-35
  per wake to a handful, and the coordinator's own context stops carrying the pane
  walls it read itself.
- **The worktree bootstrap runs concurrently with the session, always in the
  engine's own `Setup-<id8>` zmx session.** `a start <task> --worktree` no
  longer blocks on the repo's setup command: the session opens immediately
  while the bootstrap streams in the engine's own zmx session (`zmx attach`
  reaches it), or in the caller's terminal when zmx is absent — the blocking
  form that remains now streams instead of piping to silence, and a launch
  whose spawn itself fails falls back to it. The PAV-pane hosting rung and
  its terminal API client are gone; the launch is verified instead of
  fire-and-forget (see Added: `setup_mux` and the launch belt), and the
  runner recognizes its own launch record through the zmx session it runs
  in, so a hosted bootstrap never refuses itself. The start waits only
  until the worktree's `.envrc` can load and yields the venv variables the
  main checkout's `.envrc` names (retried once a second while the bootstrap
  is pending — typically the first seconds of a venv-creating install; a
  bare `source <venv>/activate` evaluates green without the venv, so the
  names, not the exit code, are what the wait reads); a bootstrap that fails
  or dies before then still refuses `setup_failed`, now with the output
  tail, and the failed-start rollback kills the setup session before the
  force remove, so no bootstrap writes into a removed tree; a start that
  adopts an already-running bootstrap never kills its pane — and now names
  the pane it adopted on stderr.
- **A teardown that did not complete holds the worktree.** A timed-out,
  unspawnable or signal-killed teardown no longer removes the worktree anyway
  on any automatic path (`a start`'s sweep, land/close's reap,
  `a doctor --clean`): the worktree is reported as held with the reason, and
  the next sweep or `a doctor --clean` retries the teardown from scratch.
  `a worktree remove` refuses with `TEARDOWN_INCOMPLETE` until `--force`,
  which the failed-start rollback already uses. A completed teardown — any
  exit code — never blocks, as before.
- **The per-repo worktree commands live in `repos[origin] = {setup, teardown}`.**
  The flat maps `setup.repos[origin]` / `teardown.repos[origin]` (one string
  each, no teardown twin possible) became one object per origin, leaving room
  for additive fields without another migration. `install.sh` moves existing
  entries once at install time, before the defaults backfill, reporting each
  as a `Moved …` line; a value already in the new shape wins over the legacy
  one; only values that exist move. `a start --worktree` now warns once on
  stderr when a repo resolves a setup command but no teardown, naming the
  config line to add — an explicit `""` teardown opt-out warns too (the engine
  cannot tell it from unconfigured).
- **A suite is killed for silence, never for slowness.** The check runner's
  per-suite wall budget — the backstop that kept killing load-slowed suites
  (test-lib-start died at it five times in two days, every time with zero
  failing scenarios) — is replaced by two belts: a suite that produces no
  output for three minutes is killed (a hung suite's signature, which machine
  load cannot fake), and a ten-minute outer ceiling bounds any single suite
  inside `a check`'s cap. A suite that keeps streaming results is never
  killed, at any load. The former test-lib-start suite is split into
  test-lib-start and test-lib-launch (the launch/env half), halving the
  battery's wall floor; both halves launch first in the pool.

### Removed

- **The framework's `ship` skill.** Claude Code reserves the name for its built-in command, so the skill no longer loaded and `/ship` already ran the built-in, which commits every uncommitted file and opens a PR outside `land`. build-phase, plan-phase and session-checkpoint now name the Conductor's Committer for the commit step, and reinstalling removes the installed copy. The Committer's PR-creation section, its `gh pr create` rule and its `AskUserQuestion` tool go too: `land` opens every PR.

- **The global `setup.command` / `teardown.command` defaults.** Command
  resolution is per-repo only: `repos[origin].setup` / `.teardown`, where a
  value runs, `""` opts out, and absent means nothing is configured. An install
  leaves a legacy `setup.command` / `teardown.command` in place untouched —
  the engine simply stops reading it (it passes through as an unknown key).

### Added

- **The away watcher: the roster's safety net while the coordinator cannot.** A tiny
  deterministic launchd job (the backup job's pattern, installed by `./install.sh`)
  relays, launches and reports while the owner is away. Every watched task's pending
  reaches the owner over their private channel while the coordinator is down, deaf, or
  stuck on its own permission prompt — one message per pending, labelled, once per
  `(session_id, needs_input.at)`, never for the coordinator's own idle row. A deaf or
  ended coordinator is replaced through the guarded restart verb (`a restart`'s
  turn/prompt/draft refusals bound every false read); a never-started home is
  cold-started by plain `a start`; all under a per-hour spawn cap. A daily digest names
  the pendings that stayed open, and a heartbeat plus one PAV health fact land in each
  coordinator's records for `a doctor`, the position summary and PAV to surface. The
  repo stays channel-blind: delivery is the owner's private relay command
  (`watcher.relay` in `~/.agents/config.json` — a message on stdin, exit 0 = delivered),
  and the away flag is the coordinator's own record (`away.md` in its task dir).

- **`engine-wait --external` — a generic external wake source, and the coordinator's
  owner-channel section.** Armed with the flag, the poll also runs the wake
  command from the private config (`engine_wait.external_wake` in
  `~/.agents/config.json` — the owner's setup, never the repo's): a command that
  blocks until an outside event, prints, and exits. The poll exits 0 on either
  source — its engine-fact wake or the external line — printing
  `wake=external <the source's last stdout line>` first when both fire in one
  tick, engine facts that landed mid-window riding the same exit. The loop never
  yields the event loop: the child runs detached in its own process group,
  observed through an output file the loop tail-reads plus liveness probes,
  never streams; an empty-exiting child is the long-poll timeout's normal shape
  and re-arms, at most once a second; and each arm carries a leash — a detached
  shell watching the poll's pid that group-kills the child and unlinks the
  output file when the poll dies by any signal, SIGKILL included. Without the
  flag the poll is byte-identical. The W20-W28 scenarios pin it end to end: the
  external wake alone, the unconfigured warn (never a refusal), the flag as the
  on/off, the engine wake winning while the source blocks, the crashing and
  empty-exit re-arms, the TERM'd and KILL'd poll leaving nothing behind, both
  sources in one tick, and the payload's last-line rule. The coordinator
  template gains "The owner channel (while away)": on when the owner says they
  are leaving, off when they are back; one thread, a new one after 50 replies;
  posts are asks and answers to the owner's questions only, never status — one
  message per ask in the `ASK-N · task · title` shape; a reply in the thread is
  the owner's words, recorded verbatim through the translator; an owner
  question is answered first from the records — naming what is unverified —
  then verified. The template's one channel-product mention is gone with it —
  the translator's "anywhere" list now names the owner channel, and the repo
  names no product.
- **`a restart` replaces a coordinator with a fresh session in one command.** `a restart
  <task|session> [--json]` ends the live one cleanly (`/exit` in its pane, a zmx kill after
  `AGENTS_RESTART_EXIT_TIMEOUT_MS`, 10 s by default), records the end once observed, and
  starts a fresh coordinator on the same task and flags — the new session reloads its
  installed rules and re-derives from its records. `--json` prints the start's session
  JSON plus `previous_session_id` (the replaced session's id, the field PAV's Restart
  action codes against). Coordinator-only; a running turn, an unsent draft, an open
  permission prompt, a non-coordinator or another live session on the task refuses with
  nothing ended; an already-ended coordinator proceeds as a plain replacement. The
  original start's `--` passthrough is not recorded and does not carry over — a
  restart's own `--` passthrough forwards instead.
- **A coordinator launch opens its /coding tab automatically.** The coordinator template
  pins the launch's closing step: after `a start --json`, one best-effort
  `POST :8043/api/coding/terminals/attach` with the start's session id (the owner's standing
  word, "a launched task's tab is open by the time they look"), in a byte-pinned curl shape
  matched by one scoped allowlist line in the owner's tasks-root settings. A non-201 is a
  progress row, never a retry or a launch blocker.
- **The coordinator's open asks live in one machine-readable file.** The coordinator
  template moves open asks out of the position file into `asks.jsonl` — one JSON line
  per open ask (id, opened date, target, the ask, optional recommendation and context)
  holding only open asks; answered asks leave the file the same turn, and wake summaries
  name an ask by id and age instead of re-stating it. The file is the read contract for a
  dedicated asks interface in PAV (a new PAV task; render-only at first).
- **The coordinator's eyes and self-care (template rules).** The coordinator template gains
  the roster's-eyes rule — a seat running a GLM-family model cannot see images; the
  coordinator reads its rendered checks and screenshots itself (or through its Vision
  subagent) and relays what they show, never asking a blind seat to look — and a standing
  self-care duty: per-wake spend/cache/context in the position file's self line, plus an
  independent between-turns compaction of its own session at the half-window threshold
  through a delayed pane-send of /compact (a background job that lands only while the pane
  waits; refusals are safe and bounded).
- **The setup state is a record, three verbs and a prime field.** The
  bootstrap's state lives in the worktree's git dir beside the completion
  marker — `<gitdir>/setup.json` (state, pane, pid, exit code, log tail) and
  `<gitdir>/setup.log` (the merged output) — dying with the worktree; the
  marker keeps its run-once semantics (deleted marker → relaunch) and a live
  bootstrap is adopted, a dead one relaunched. `a setup status [--json]
  <worktree>` always exits 0, `a setup wait [--timeout <s>]` exits 0/1/3
  (complete/failed-with-tail/budget) and is the agent's build gate,
  `a setup run <worktree>` runs the bootstrap by hand, streaming, refusing a
  live second bootstrap. `prime` (and `a next`, its text line naming the
  hosting pane) carry the worktree's setup state with a warning while
  pending or failed, and the start's JSON gains a `setup` key naming the
  pane and a `setup_mux` field — `{kind: "zmx", name: "<session>"}` while a
  live, attachable session hosts the pending bootstrap, else `null` — the
  contract a PAV-side pane task builds against. `AGENTS_SETUP_TIMEOUT_MS`
  overrides the 850 s bootstrap budget (the runner and the environment
  wait), and `AGENTS_SETUP_LAUNCH_BELT_MS` the 10 s setup launch belt.
- **The setup launch is verified — belt, one retry, honest failure.** zmx's
  run contract is fire-and-forget (exit 0 means the line was sent, never
  that it ran), so the engine verifies its own launches: the belt polls the
  record for the runner's pid — or the record leaving pending, a bootstrap
  that finishes inside the belt still proves the launch took — for up to the
  belt budget, retries the launch once with the same pane name, and a launch
  that still did not take reconciles the record to `failed` with the launch
  error and warns on stderr; the start continues, every surface says failed,
  and no line ever claims a running pane for a launch that did not take. A
  spawn failure falls back to the in-terminal bootstrap, streaming.
- **The teardown run rides in every removal result.** `a start --worktree
  --json`'s swept rows (beside a new `held` array), `a land` / `a task close`'s
  `worktree` field and `a doctor --clean --json`'s `clean.removed` /
  `clean.kept` rows carry the run as `{command, exit_code}` (present only when
  a teardown actually ran; an incomplete one also carries `error`, why it did
  not complete), like `a worktree remove` always did.
  `AGENTS_TEARDOWN_TIMEOUT_MS` overrides the 120 s per-worktree teardown
  budget, read per call.
- **Main-session agents carry the toolchain spend tool.** The `Conductor`,
  `Courier` and `Coordinator` templates (and their re-rendered agents) now list
  `mcp__toolchain-agentcore__toolchain___my-claude-spend` in their `cc: tools:`
  allowlist. The spend-status plugin calls that tool over the session's MCP
  connection to draw the cost line; without the entry every refresh failed
  silently ("no connected MCP tool") and engine (`--agent`) sessions never
  showed the line that shell-launched claude does.
- **`.env*` copies heal on every attach.** `a start` and `a resume` re-run the
  untracked `.env*` copy into an existing worktree (it was creation-only, so a
  worktree rebuilt by raw git — as task 217's Builder did — stayed env-less
  forever). A heal names what it copied on stderr; a copy that fails warns
  instead of passing silently. `ensureTaskWorktree` is the one creation path
  behind `a start`'s ensure and the new verb.
- **`a task worktree --task-dir <dir>`.** The restore path: reuse the task's
  worktree (healing its `.env*` copies and `.tasks` links), check out its
  surviving branch, or create it — what an agent runs when its worktree
  directory is gone, instead of `git worktree add`, which drops the copies.
- **W15-W18 and SH5 — the orphaned-poll regression scenarios.** The engine-wait
  suite gains an `ENGINE_WAIT_ONLY` scenario selector (a label or comma list;
  unset runs every block in order; an unknown label throws to the catch path),
  four kill-the-suite scenarios — TERM'd suite exits 143 with its poll swept and
  root removed; a SIGKILLed suite's poll self-reaps within one interval; the
  direct self-reap with its stderr line observable through a fd that outlives
  the parent; root removal on the green and catch paths — and the install
  suite's SH5 plants a long-sleeping engine-wait behind a generated shim and
  pins the supervisor contract, SH6 one that traps TERM and pins the SIGKILL
  belt. Every red run self-cleans (the scenarios kill
  their stragglers and remove the child's root in `finally`); `test-engine-wait`
  enters the runner's SERIAL_SECONDS table (47 s solo).
- **`a doctor --verbose` (short `-v`).** Prints the standing facts beside the
  action rows, each once: the a-via line, the db describe (with the v1
  backups), the node line, the hook log and outcomes, one line per worktree
  row, and one line per stray-notes location with its central destination.
  The default output stays the verdict, the action rows and one state line
  of counts.
- **`scripts/test-doctor.js` — the `doctor` suite.** The output contract
  (the two default lines on a fresh install, action rows with their remedies,
  exit 1 iff any, nothing on both streams, the `--json` shape, the `--clean`
  purge with its `repos.write -1` event) and the drift mechanism (a
  config-driven install matches, a hand-edit differs, a missing file flags,
  a broken config is one row, an engine copy without agent templates skips)
  through the CLI under fixture HOMEs.
- **`a start --coordinator` — the Coordinator joins the roster as a first-class agent.**
  `--coordinator` (short `-o`) registers lowercase "coordinator" under the
  `Coordinator-<hash>` zmx name exactly like its siblings, the resumable lookup
  names it, and `a-coordinator` is its launch shim; a coordinator-started new
  task gets the defaults, not the courier's fast/minor shaping. The ~100-line
  Coordinator template lands through the existing generator (readers and
  runners as subagents, Bash as the main tool, Edit/Write excluded so every
  records write is a visible shell command; the watch set, the boundary tiers,
  the translator and the records are its rules). The Conductor gains one rule:
  an answer that arrives already recorded — a coordinator relay or a /coding
  click names its decision id — is not recorded again. AGENTS.md gains the
  no-shared-services-from-worktrees convention (never start, stop or restart
  PAV or anything on a shared port from a worktree).
- **`engine-wait` — the coordinator's background poll.** One process, started
  by the coordinator through the harness's run-in-background mode: one readonly
  SELECT per 5 s, a full roster build only on change or once per minute (a
  plan-file write flips a task's advice with no event, so a data_version-only
  loop would miss it). It exits 0 on the first fact that concerns a watched
  task — decide/check_run/land rows, a session going needs_input or ending, an
  advice change — or on a task with no watch-set entry coming online (the ask,
  a diff-derived output kind, not an event). The watch set (`watch-set.md` in
  the coordinator's home task: Watched/Unwatched/Log, absolute dirs, only the
  owner's word changes it) is re-read every loop; unwatched tasks stay silent
  across relaunches, the home task and the own session never wake, and no wake
  line ever carries message text. Installs as a helper shim alongside
  pane-send and task-probe.
- **The backup job retries a held `.git/index.lock` once.** The snapshot
  commit wraps `git add -A` plus the commit; a failed attempt waits 5 s and
  tries once more, and a second failure names both attempts in the logged
  error instead of silently waiting for the next 15-minute window.
- **The notification kind and the session model, recorded.** The Notification
  hook passes the payload's `notification_type` through, so a `needs_input`
  block is `{message, at, kind}` (`idle_prompt`, `permission_prompt`, ...);
  SessionStart passes the payload's `model` when the harness names one, a
  register that omits it keeps the previous value, and `a ls --json` session
  rows serve `model`. Both are additive; consumers (away mode, the
  coordinator's idle filter) are later phases — this records only.
- **`--expect-prompt-hash` for `pane-send answer`.** After the TOCTOU re-read
  pane-send hashes the prompt block it is about to keystroke — the marker
  line plus the consecutive blank/option lines, escapes stripped, joined by
  `\n`, SHA-256 hex — and refuses exit 2 on a mismatch, before the keystroke:
  the prompt changed since it was shown. Without the flag the answer
  proceeds with one advisory line on stderr (interim; the caller half that
  computes and passes the hash is the separate PAV task).
- **`/walkthrough` — self-execute first, guided handoff second.** A new
  skill for multi-step testing and verification asks. Instead of answering
  with a list of commands for the owner to run alone, the agent runs every
  step it can itself and hands over only the steps that genuinely need the
  owner — one command at a time, copy-pasteable, with the expected output
  and wait time, verifying each result against the expectation before the
  next. When a result diverges, it diagnoses and fixes what it can itself,
  then resumes from the current step instead of restarting. Skills: 20 → 21.
- **`pane-send paste` keeps newlines; a verified `answer` unlights the row.**
  Paste mode now wraps the whole text once in bracketed-paste markers
  (`ESC[200~ … ESC[201~`) around its chunks and sends the raw body — newlines
  preserved, no flatten (the flatten stays `send`-only) — so the pane receives
  the same byte stream a terminal paste produces (PAV `paste_input`'s payload,
  byte for byte) and multi-line first messages and drafts keep their shape in
  the input box. The empty-input-box, `/clear` (now also behind leading blank
  lines) and owner-only-word preconditions still run on the raw text.
  `answer` mode, once its keystroke is verified (the prompt left the pane and
  new output appeared), clears the session's `needs_input` through the same
  `clearSignal` the `prompt-submit` hook uses — the roster row unlights within
  seconds of a permission answer instead of waiting for the next prompt; a
  refused or unverified answer never touches the signal.
- **The worktree teardown command — the `setup` opposite.** `teardown.command` in
  `~/.agents/config.json` (`teardown.repos` per-repo overrides keyed by origin
  slug; `""` opts out) runs once immediately before a worktree is removed, on
  every removal path: `a worktree remove` (including `--force` and a failed
  start's rollback), `a start`'s sweep, `a land`, `a task close`, and `a doctor
  --clean`. It runs in the worktree with the clean-base env and a 120 s
  timeout; a failure warns on stderr with the exit code and never blocks the
  removal. `a worktree remove` reports the run as `teardown: {command, exit_code}`.
- **The fourth registered hook — UserPromptSubmit (`prompt-submit`).** Clears the
  `needs_input` signal when the session's user speaks, so the row unlights within seconds
  of an answer (the M4b acceptance behavior). The hook fires on every prompt-submit event —
  owner-typed prompts and machine-injected agent messages/task notifications alike — and
  never denies (null output). Cap-legal at 4 of 5 registered hooks. Supersedes the 2026-11-01
  three-hook acceptance (phase-31 OQ4): the 2026-11-03 stress-test confirmation found
  `needs_input` is write-once today (the only clear is a re-register), while the PAV attention
  hooks M4b will delete already clear on answer — M4b would replace a clearing mechanism with
  a non-clearing one.
- **`a launch` gains the live-session occupancy refusal.** Refuses when a live registered
  session's cwd realpath equals the target the new session will run in (the `--cwd`, or
  the harness worktree path when `--worktree` is passed), with code `checkout_busy` and the
  occupant detail. `--here` shares the checkout (the escape `a start` offers). Under a
  zmx timeout it refuses with `zmx_timeout` (spawn-class, like start and resume — never
  degrades). Exact-target matching: a main-root occupant does not block a worktree launch.
- **`a decide` grows three behaviors plus the (relayed) marker.** `--expect-plan-hash <hash>`
  refuses `plan_changed` when the on-disk plan hash differs (a relayed "looks good" must not
  approve a revised body) and `expect_hash_unworthy` for choices that hash no plan. `--recorded-by
  <id>` overrides the recorded_by authorship (empty refuses). Identical decides within a
  10-minute collapse window return the existing row without inserting a second (the
  coordinator-plus-Conductor double record closes). The scan and insert run under the task's
  lock. `render.js` appends ` (relayed)` to a non-waived decision whose `recorded_by` resolves to
  agent "coordinator" — agent-name matching only, never origin-based (decision 315, the owner,
  recorded 2026-11-04: origin "pav" marks every PAV-launched session, Conductors included).
- **The session launch environment builder** (`scripts/lib/checkout-env.js`): computes the
  clean base (the launcher's env minus Python activation and venv-bin `PATH` entries, with the
  launcher's direnv load undone), evaluates the folder's `.envrc` through real direnv, and
  writes the self-removing per-session `launch.sh` (mode 0600) with a names-only
  `launch.env-names` debugging copy. The typed zmx line becomes `exec sh <script>` (≈70 bytes).
  `AGENTS_DIRENV_TIMEOUT_MS` overrides the 30 s direnv evaluation timeout; a deny recorded at a
  worktree's `.envrc` path is respected before auto-allow; the direnv-undo temp dir is removed in
  a finally.
- **`pane-send` — the one shared send path for zmx panes.** `scripts/bin/pane-send` ships the
  productized `zmx-send-chunked` behavior with three modes: `send` (chunks of 200 chars with
  0.3 s pauses, both flag-overridable, a separate `\r`, then a transcript verify poll — up
  to 10 s for a user message at least as long as what was sent; a mismatch or timeout exits
  non-zero with the pane tail and the expected/found lengths, never a silent retry), `paste`
  (chunks, no `\r` — first messages and drafts are offered unsent; the pane-tail check is
  report-only), and `answer` (one keystroke to a permission prompt: read, re-read unchanged,
  send, verify the prompt left and output appeared). Preconditions in order, each refusing
  with exit 2 and its cause: the session resolves in zmx and the engine registry; the engine
  state is `needs_input` or the pane is fresh-empty (mid-turn is refused — the TUI queues);
  the input box is empty; `/clear` is refused always; an owner-only first word (the decide
  choices plus install/restart/kill words, one exported constant) needs a `--decision-id`
  decide row that exists, is at most 5 minutes old and has a non-empty quote. The prompt
  markers live in one exported constant (the 129-watch reference set). Not named `a-*`:
  that prefix is the launch-shim namespace.
- **`task-probe` — the coordinator's deterministic probe strip.** `scripts/bin/task-probe`
  emits one `key=value` line per fact and exits 0, no judgement and no model: `origin`,
  `tree` (the task's worktree, else the main checkout), `worktrees` with a per-worktree
  behind-main count, `advice`/`advice_question` from the engine's own derivation, `checks`
  (the three newest `a check` rows, `command:exit@tree`, truncated), and — with
  `--verb <name>` — `callers`: rg across every repo row's existing checkout for textual
  callers of that verb (the ledger-55 class: a plan deleted `a worktree remove` that PAV
  still called). Read-only; facts that cannot be derived degrade to `-`.
- **`./install.sh helpers` installs `pane-send` and `task-probe`** as snapshot-running shims
  beside the `a-*` shims. Like the `a` CLI, they spawn the installed snapshot's engine code
  under the recorded node, never the checkout's. `writeShim` generalizes to a per-script
  source; `install.sh`'s link loops are replaced by marker-based install and uninstall. A
  symlink at the destination from the old install is replaced without touching its target.
- **`a check` and land's skip.** `a check --task-dir <dir> -- <cmd>` runs a command in the
  task's tree and records a `check_run` event with `{command, tree, exit}`. `a land` skips
  a check whose recorded pass matches its tree hash. The nine verbs: `a --help --all` lists
  `start, doctor, ls, next, resume, task, decide, land, check`.
- **The harness adapter.** `scripts/lib/adapter/` is the only place outside tests, templates
  and the installer that names the harness. The core calls five functions (`launch`, `resume`,
  `register`, `end`, `transcript`) and boundary exports (`ownSessionId`, `droppedEnvNames`,
  `agentProcessLooksLive`, `harnessWorktrees`, etc.) instead. The surface guard bans harness
  names in `scripts/lib` outside the adapter directory.
- **The Notification hook and `needs_input`.** The third registered hook writes a
  `needs_input` signal into the session registration; `a ls --json` serves
  `session_state: "needs_input"`. Three hooks (cap is 5).
- **The `.tasks` symlink.** `a start --worktree` symlinks `.tasks/<NNN-slug>` in the main
  checkout and the worktree, pointing at the central task folder, with `/.tasks/` in the
  shared `info/exclude`.
- **The worktree setup command.** `setup.command` in `~/.agents/config.json` runs once after
  a worktree is created (never on reuse); `setup.repos` overrides per repo; `""` opts out.
- **`a doctor --clean`.** Removes stale worktrees across repos, including harness worktrees.
- **`a task close --delete`.** Trashes the task folder instead of archiving.
- **`parent_session_id` in `a ls --json` sessions.**
- **`check.sh` runs suites in parallel**, each under its own temp root.

### Fixed

- **A child's stderr can no longer vanish between a test child and its
  check.** The start/launch suites' cli helper captured engine children's
  stderr through spawnSync's default pipes — a macOS sync-spawn race that
  under load intermittently returns an empty stderr while the child exits 0
  (it bit the suites' bootstrap-waiting check twice in two days, and again in
  this fix's own preflight draw). Every child whose stderr a check reads is
  now spawned with fd 2 pointed at a per-call file the suite reads after exit
  — no pipe in the path, no window to lose — and each suite carries a capture
  probe whose child reports its own fd 2 type, so the mechanism cannot
  silently regress to a pipe.
- **The bootstrap-waiting fixtures no longer race the start child's first
  environment eval.** ST30d and ST30g's bootstraps created the worktree's
  venv a fixed 1-2 s into their run, so under load the start child's first
  eval could land after the venv existed — the eval came back green, the
  engine's wait never engaged, and the checks' waiting line legitimately
  never printed (the same empty-parens signature the capture race wore, a
  different mechanism). Each fixture's .envrc now marks its own evaluation
  (one appended line in a probe file beside it), and the bootstrap creates
  the venv only after that mark appears: the venv's existence causally
  follows the first eval, at any load, with no engine change. The checks
  themselves are unchanged — they still lock the waited path.
- **An idle seat reads waiting again.** A session compacted while idle (Claude
  Code's prompt-cache-preserving compaction) no longer reads live forever at an
  empty prompt: the compact-summary row in the transcript no longer shadows the
  needs-input signal — freshness now keys on turns (a typed prompt, an assistant
  row, a tool result), so harness bookkeeping (compact summaries, machine
  messages, task-notification echoes) is irrelevant by definition. A seat whose
  signal never re-lit (the harness's 60-second idle notification does not always
  fire) now derives waiting from the turn-end markers the transcript already
  holds: a completed turn with no newer turn reads needs_input. pane-send, the
  roster, and engine-wait's wakes all read the same two functions and are fixed
  together.
- **A hosted bootstrap no longer refuses itself.** The launcher writes the
  pending record naming the hosting pane before the pane's process exists;
  when the runner then started inside that very pane, its own double-run
  guard read the record back — pending, no pid, inside the launch grace, the
  pane listed — as a competing bootstrap and exited before its first write,
  silently, on every hosting rung (twice out of two adapter starts). The
  fire-and-forget zmx launch and the unverified "running in" line could not
  notice: a start printed the pane's name for a session that had already
  died, and the session it opened lacked the bootstrap's artifacts. The
  runner now recognizes its own record through the zmx session it runs in,
  every launch is verified by the belt, and a launch that does not take
  reconciles the record to failed.

### Changed

- **`a start` fast-forwards a clean main checkout's base branch.** When the
  session will run on the main checkout (not a worktree, and not `--here`
  sharing a checkout a live session already occupies), the checkout is on
  the base branch, no tracked file is modified (untracked files don't
  block), and origin is ahead on the same line, `a start` moves the base
  to `origin/<base>` after its fetch — one stderr line names the base and
  the commit count. Any other case keeps today's behavior exactly: the
  behind warning fires and nothing is touched; a pull that cannot run
  (dirty, diverged, blocked) warns once and the start continues. The rule
  mirrors what `a land` already does to the main checkout after a direct
  land.
- **`defaults/config.json` no longer seeds a `models` map; the generator's
  unknown-key pass-through is locked.** The map has been dead since the
  generator emits model names unchanged (tier alias, alias chain, or literal
  string — `models` was read, warned about, and consumed by nothing); a fresh
  install's config now carries only what generation consumes. Existing configs
  keep whatever `models` they have — the migrator only adds keys, never
  removes. The seed's `aliases`/`agents` oracle entries stay: they are what
  resolves the oracle template's declared `oracle` model to `fable`. A new
  generate test locks that unknown top-level keys such as `profiles` (the
  machine-local profile definitions the dotfiles `agents-profile` switcher
  keeps in `~/.agents/config.json`) pass through silently with no warnings.
- **The engine's recorded node is the repo's pin, not the invoking shell's.**
  A new `mise.toml` pins `node = "22.20.0"`; `./install.sh` runs the snapshot
  step through `mise x -C <checkout>`, so `~/.agents/bin/node` — the node the
  `a` shim, the hook stubs and the state server re-exec through — is the
  committed version. When mise is absent the install silently records the
  ambient node and the summary's node line keeps the fallback visible; when
  mise is present but cannot honor the pin — its config not yet trusted
  (`mise trust`, once per clone) — it also warns.
- **Plain words and the end-user line.** All owner-facing output gains two rules. Plain
  words: things are named by what they do — internal vocabulary ("the decide row", "manifest
  matched", "count-1 guard") becomes what the thing does on relay; commands, tool names,
  hashes and file paths stay as written, and numbers, exit codes and command output stay
  exact. The end-user line: every phase close, land message and PR summary carries one line
  on what changed for the end user — or plainly that nothing they will notice changed and
  why it was worth doing anyway; one line, never narration. The three output contracts fold
  both rules in by replacement — the evidence clause carries plain words, one new clause
  names the end-user line — and stay lean; the Conductor's plan ask, verdict relay and
  cold-verdict relay render their slices in plain words (issue and fix included); the
  Coordinator's wake summary is plain words with the end-user line on anything it reports
  done; the Courier's delivery report gains an `End user:` line and plain-words Changes;
  the Builder's Changes bullets, the Reviewer's issue and fix and the Explorer's return
  format follow the same rule.
- **Right-sized test generation — tests follow exposure.** The testing skill gains the
  How Many Tests doctrine: count follows what execution or a finding actually exposed —
  every bug or exercise finding gets its regression test (no exceptions); new behavior
  gets what the request exercises — the plan's `## Tests` section where one exists; edge
  cases only where failure is plausible and costly. The multiplying pressure is
  flipped across the stack: the Builder and Courier write forward tests only for
  behaviors the plan (or request) names on top of the always-owed regression tests, and
  the UI/Playwright rule and both TDD triggers follow; the Explorer's `## Tests` section
  names the behaviors to lock, never a coverage census; the Reviewer's Tests checklist
  requires every named behavior tested and no diff-restating padding, replacing "Tests
  exist"/"Edge cases covered"; the global instruction's "Write tests alongside new
  functionality" becomes match-tests-to-exposure — the line that carried the blanket
  default into every repo the owner touches. The doctrine governs its own change: the
  only suite edits are the one guard whose pinned literal changed and a new value-level
  guard holding the six surfaces.
- **Cold review before the PR goes out.** On `pr`-policy repos the Conductor and the
  Courier dispatch one cold Reviewer pass over the whole task diff before `land`. The
  brief is a template-level contract the dispatching agent fills verbatim (worktree, base,
  the diff command, the severity rubric, a stranger's-PR framing — no plan, no task dir, no
  builder evidence), and the Reviewer template gains the cold-review mode that overrides its
  plan-anchored steps. `prime` now returns the repo's landing `policy` and `base` — the same
  values `a land` resolves — so the agent's gate decision matches the engine's. A fail
  verdict is the owner's fix-or-`land_anyway` call; after two failing cold reviews in a row
  the loop stops at the owner. The per-phase Reviewer pass is slimmer, not gone: it reads
  the phase plan instead of the whole task file, audits check and exercise evidence in one
  pass, reports plan-completion gaps only, and keeps the two-pass structure. `direct`-policy
  repos skip the cold review. The Courier's fix loop commits before its re-review (the cold
  diff reads committed refs only), the brief contract names the null-`worktree` case (a
  main-checkout session fills the slot with its own checkout), and a value-level suite test
  pins the `pr`/`unlisted` policy inputs with the entry's base.
- **The coordinator's records writes — the standing word, folded and pinned.** The records
  section now carries the owner's standing word for the seat (shell writes, this seat only)
  and pins the one write idiom — `printf` first, `printf '%s\n' … > <dir>/.<name>.tmp && mv
  <dir>/.<name>.tmp <dir>/<name>` — because a variable-first command prefix matches no allow
  rule, with the tmp file beside its target so the rename is atomic (the poll re-reads
  watch-set.md every few seconds). The word covers the seat's own records only; writing
  another task's records stays the owner's word per instance. Two rules the live seat
  already follows, now written: re-arm at the start of the wake's turn, before investigating
  (a poll running while the seat works loses no wake), and every progress row carries the
  poll's `wake=…` line verbatim plus the re-arm job id.
- **The bound-task SessionStart line is agent-aware.** A coordinator seat is told its real
  first action — re-derive from `a ls --json --all` and its records — instead of `prime`, a
  state-manager tool its seat deliberately does not carry; every other seat's line is
  byte-identical (the pinned test keeps it so, beside the new coordinator variant).
- **Terse, actionable agent output.** Conductor, Coordinator and Courier each get an
  owner-facing output contract: decisions, blockers and answers only; no restating what
  was said, planned or happens next; no narration, throat-clearing or intensifiers;
  lists only for list-shaped content; evidence as a path or a one-line summary (the
  full error only on failure); every turn ends with the one thing waiting on the owner.
  The Conductor relays the Reviewer's verdict and every reported finding one line each
  instead of the whole report (the full report stays in the session transcript); the
  Coordinator's wake summary is what changed since the last wake plus what waits on
  the owner, never the re-derivation; the Courier's delivery report drops its
  verification table for a one-line pointer (`a check` records each suite against the
  tree) and folds PR URL, CI status and commits into one line; the Builder's delivery
  report drops its verification table the same way — the phase plan's
  `## Verification Evidence` is the durable record, which the Reviewer now audits there.
  docs/cc-quickstart.md's checkpoint description follows the slimmed relay.
- **The doctor's zmx probe gets a 5 s budget** (was 2 s). The check pool's own
  suite spawns have been observed past 2 s; a loaded machine must not turn a
  healthy zmx into a false "not installed" action row.
- **`a doctor` prints signal, not noise.** `ok` if and only if nothing needs
  the owner's action; every row left in the default output is an action row
  carrying its remedy (verdict, rows, one `state:` line of counts — tasks,
  sessions, worktrees kept, hooks, snapshot age) and exit is 1 exactly when
  rows exist. Nothing prints twice: the informational header, the per-worktree
  lines and the stray paths move behind `--verbose`, the duplicated WARN/issue
  tail and the full JSON dump in text mode are gone, and `--json` serves
  `{ok, actions, info}` (the `db`, `node`, `hook_outcomes` and `worktrees`
  fields keep their names under `info`). The fourteen stray-notes lines
  collapse to one count row. HOOKS ARE OFF becomes an action row.
- **The agent drift check expects what a fresh install would write.** The
  reference flips from the repo's `generated/` stock (default config) to the
  engine's templates regenerated under the install's own config resolution
  (`~/.agents/config.json`, else the engine's `defaults/`) — the four standing
  false rows on config-tuned files vanish, a hand-edit still differs and a
  stale install still flags missing files, with the remedy naming both
  `./install.sh` and the config as the designed home for tuning. Engine
  snapshots freeze `templates/` and `defaults/` so the installed doctor can
  regenerate; an engine copy without agent templates (a snapshot predating
  this) skips the leg with a `--verbose` note.
- **`a doctor --clean` also purges gone repo rows.** A `repos` row whose
  checkout is gone and holds no active task is deleted (`deleteRepo`, the
  existing `repos.write` event counting -1) with one `repo row purged: …`
  line; task, session and event rows stay — history. The plain run carries
  one action row per gone repo with the purge remedy.
- **The check runner runs a bounded pool, not a fan-out.** `check.sh` no
  longer backgrounds every suite at once; `scripts/check-suites.js` runs
  them in a pool of half the machine's cores (a convention, not a
  measurement — `CHECK_JOBS` can only lower it, and the effective number
  prints on every run), launching the longest recorded suites first and
  printing each suite's result line — with its observed spawn latency — as
  it finishes. TERM/INT/HUP list and kill the still-running suites instead
  of taking the whole check down with them. Test child-spawn timeouts
  become one shared 30 s hang guard, and a timed-out spawn reports
  "timed out after N ms" instead of surfacing as a product-looking
  assertion failure. The load-sensitive ls-timing and D16 timing assertions
  run only under `AGENTS_TEST_TIMING=1`, and D16's bracket widens to
  tolerate firing delay.
- **`pane-send` reads the pane through `--vt` and discriminates the grey
  suggestion.** `zmx history <name> --vt` is the one read; the plain lines are
  derived by stripping escapes (CSI with `>`-params, OSC, two-char escapes),
  so the marker/prompt-block/TOCTOU logic keeps its semantics. The input
  box's emptiness is judged on the raw vt line: the suggestion renders inside
  SGR 2 (dim) and reads as an empty box; typed text renders non-dim and
  refuses — the first-message paste refusal and the 15-minute after-turn
  refusal are gone. Only the live box starts with a bare glyph at column 0,
  so scrollback echoes no longer read as the box. The fresh-empty path
  additionally requires the registration's transcript to hold no typed user
  entry — the empty box alone cannot tell a fresh pane from a mid-turn one
  whose suggestion rendered.
- **`needs_input` is staleness-aware.** A lit row goes stale when the
  transcript's newest timestamped user-or-assistant entry (a bounded 256 KiB
  tail read, untimestamped rows of any kind ignored, sidechain not filtered)
  is newer than the signal's `at`: `sessionState` falls through to `live`,
  `a ls --json` serves `needs_input: null`, and pane-send refuses as
  mid-turn. The owner's own keystroke on a permission prompt fires no hook,
  so a row used to stay lit while the session worked. Ties, empty windows,
  absent transcripts and stat failures read fresh; mtime is never consulted
  (Claude Code rewrites bookkeeping into waiting sessions' transcripts, so
  file times carry no waiting/working signal).
- **`--decision-id` is validated, not just looked up.** When the flag is
  present — whatever the pane's state — the row must exist, be at most 5
  minutes old, quote the owner's words, decide the target session's task,
  not be a waived row, and be recorded by nobody or the invoking session
  (`CLAUDE_CODE_SESSION_ID`). A send or paste into a gate-awaiting session
  (fresh `needs_input` + the task's pending question) without the flag
  passes with one advisory line on stderr, exit 0 — no caller passes the flag
  today; the enforcement flip and the `OWNER_ONLY_WORDS` deletion are a
  later phase.
- **Worktrees copy the main checkout's untracked `.env*` files.** `a worktree add` (and so
  `a start --worktree` on a new branch) copies each root-level `.env*` entry that git does not
  track into the new worktree as a regular file and lists them as `env_copies` in its result
  (was `env_links`), so an edit inside a worktree no longer edits the main checkout's file.
  Tracked names arrive with git and names already present are kept; directory entries are
  skipped. Existing worktrees keep their symlinks; a launch into one whose `.envrc` drifted
  from the main checkout's still refuses `worktree_envrc_untrusted`/`bytes_differ`, with the
  remedy now naming the `cp` that refreshes the copy.
- **The clean base drops every CLAUDE_CODE_* and CLAUDECODE marker.** `droppedEnvPrefixes()`
  returns `[CLAUDE_CODE_MESSAGING_, CLAUDE_CODE_, CLAUDECODE]` — mirroring PAV's allowlist tuple
  exactly. A session launched from inside another Claude Code session (start, resume or launch)
  no longer inherits the parent's markers (CHILD_SESSION, SESSION_ID, ENTRYPOINT, MESSAGING_*, …),
  and an .envrc exporting one cannot inject it (the post-direnv engine drop covers the class).
- **The session launch environment.** Every `a start`, `a resume`, and `a launch` session now
  runs in its folder's own environment: the launcher's Python activation (`VIRTUAL_ENV`,
  `POETRY_ACTIVE`, `UV_PROJECT_ENVIRONMENT`, etc.) and venv-bin `PATH` entries are stripped, the
  launcher's direnv load is undone, and the folder's `.envrc` is evaluated by the engine through
  real direnv before registration. A blocked, denied, failing, or missing-direnv `.envrc` refuses
  with a named code (`envrc_blocked`, `envrc_denied`, `envrc_failed`, `envrc_timeout`,
  `direnv_missing`, `direnv_undo_failed`, `direnv_timeout`, `env_file_failed`) and a remedy; a worktree whose `.envrc`
  activates a venv outside the worktree refuses `worktree_venv_outside`; a worktree whose `.envrc`
  differs from the main checkout's refuses `worktree_envrc_untrusted` (reasons: `bytes_differ`,
  `main_not_allowed`, `main_missing`).
- **The worktree setup command** now runs on the clean base (no `VIRTUAL_ENV`, no venv-bin `PATH`)
  with a completion marker in the worktree's gitdir — it re-runs when the marker is missing,
  including on a reused worktree.
- **The one worktree removal rule** replaces the merged-into-base policy: a worktree is
  removable when its tree is clean, no live session runs inside it, it holds no stray task
  notes, and either its task is done or closed. Applied in `a land`, `a task close`, and
  `a start`'s sweep.
- **The policy file moves** from `~/.claude/repo-policies.json` to `~/.agents/repo-policies.json`.
  Move the file on install day before the first land.
- **`a start` and `a resume` go through the adapter** with no `--add-dir`; the `.tasks`
  symlink replaces it.
- **`a start` skips the network fetch when the last one succeeded under 10 minutes ago.**
  A quiet start drops from ~2 s to ~0.3 s; the "local main is behind" warning reflects
  the last fetch and can be up to 10 minutes stale. `a land` still fetches before
  landing, and a failed fetch never suppresses the next one. A worktree-creating start
  also reuses the liveness it just computed instead of walking the session registry a
  second time.

### Fixed

- **`npm test` runs green on a real machine again.** Three repairs: the
  `test:migrate` step no longer points at `scripts/test-migrate.js` (deleted
  in schema 2 with the suite reborn as `test-lib-db-migrate.js`, which
  `test:lib` already runs); the check suite injects its own `GIT_AUTHOR`/
  `GIT_COMMITTER` identity like its seven siblings instead of crashing on
  "Author identity unknown" outside CI's pool; and the db suite's A11 export
  check runs under its sandbox env instead of reading — and on export,
  rewriting — the machine's real `~/.agents/agents.db`.
- **A broken environment fails the check in seconds, not hours.** A hand-recreated
  worktree without node_modules made the state-server suite wait forever for a server
  that had already exited — silent, the real error (the missing module) never printed.
  Every response wait in that suite is now bounded by the shared 30 s hang guard, and a
  server that exits rejects its waiters at once with the server's stderr tail, so the
  suite fails in milliseconds carrying the actual error. The check pool gained the
  matching backstop: a suite that outlives its per-suite budget (3 minutes — the slowest
  legitimate suite walls ~2 minutes under a full pool, and `a check`/`a land` cap the
  whole battery at 850 s) is killed and fails the battery with its name and captured
  output. The battery's slowest suite was never slow: the worktree suite kept its
  database in the machine-wide temp dir, so every run scanned every previous run's
  leftovers — minutes of scanning that grew run over run (a 209 s "solo" calibration
  was all scan); the suite now keeps its database inside its own throwaway base, and
  the whole battery halved (~2 minutes) with zero behavior change.
- **A repo's identity survives a probe the pool's load starves.** `repoKey`'s origin probe
  (a 2 s `git remote get-url`) treated a timeout as "no origin": a loaded machine could
  silently re-key a repo to `path-<hash>`, and every relative task lookup then answered
  "No active task" (`a ls <task>` exiting 4, seen in the roster suite under the check
  pool). A probe that never answers is now the unknown it is: the recorded repos row keys
  the repo, and only with no row does the path hash stand — a local repo's own row carries
  that same hash, so those repos are unchanged. A value-level test pins it with a probe
  that never answers.
- **The backup suite no longer pins the clock.** B3 asserted the uncontended snapshot
  finished under 400 ms, and B1 staged its retry through a 0.15 s lock-release window —
  both moved by the check pool's parallel load (measured 400 and 744 ms; under load a B1
  run could commit without ever meeting the lock). B3 now sets the retry wait above the
  child's 60 s kill timer, so a clean exit is itself the proof the happy path took no
  retry; B1's first failure is causal now — a pre-commit hook that fails exactly one
  commit — so the retry is proven by the consumed fail-once flag and a clean tree; B2's
  no-loop guard is its twice-error with exit 2, since a loop could never exit inside the
  child's timer.
- **Child-suite fixture roots nest under the spawning suite's sweep.** A suite
  that re-runs itself as a child (the engine-wait kill-the-suite scenarios)
  now spawns the child with `TMPDIR` inside its own fixture root: the parent's
  recursive root removal takes every child root down on every teardown path —
  including the interrupt path where the child dies to the sweep's SIGKILL and
  its own exit belt never runs. Closes the residual engine-wait fixture-root
  escape (a TERM mid-child-suite, recorded 2026-11-13 as a ledger candidate
  and fixed instead).
- **The engine-wait suite waits on observed state, not wall-clock sleeps — and
  its residue pins know their own roots.** The fixed 1200 ms settle before
  each world change gambled that a spawned poll's boot and baseline
  (measured 1.6 s+ under load) were done; a change landing pre-baseline (the
  event cursor included) is invisible to the poll forever — red for the wake
  scenarios, vacuously green for the silent ones. The settle is now a bounded
  wait on what the poll's first completed turn leaves: a `/bin/sleep` child of
  its pid (the loop's first act after the baseline, matched by ppid through
  ps — no false positive possible), and the kill-the-suite scenarios gate
  their interrupts on the same arming (a poll orphaned mid-boot cannot
  self-reap; it never captured its parent chain). Each built world is derived
  once before a poll is armed over it, so a self-reaping poll's exit flush —
  a recursive mkdir beside its database — never resurrects a swept fixture
  root. The residue scans tag every child suite with the run's nonce (minted
  once, inherited at every generation): a fresh `agents-engine-wait-*` dir in
  the shared os.tmpdir counts only when it carries this run's tag, so a
  concurrent sibling worktree's battery roots can never false-red the no-leak
  pins. The gates fire in hundreds of milliseconds, so the suite runs ~14 s
  faster; SERIAL_SECONDS 48 → 34.
- **The engine-wait negatives assert the arming their settle observed.** The
  bounded settle consumed its arming proof as a plain wait, so a poll whose
  boot outlasted the 10 s bound — the change landing pre-baseline, invisible
  to it forever — still passed every negative site vacuously green: silent
  over a world it had never seen. settle now returns whether the arming was
  observed, and the stillRunning-negative verdicts (W2, W3, W4b, W5b, W8, W9,
  W10, W11 and W14's negated give-up) assert it: an un-armed poll reads a
  loud FAIL, never a vacuous green. The wake scenarios' exit budgets already
  judge an un-armed poll honestly, so their sites keep the plain wait.
- **The orphaned engine-wait poll: a killed suite no longer strands its polls.**
  A signal-killed `test-engine-wait` run used to orphan every tracked poll (the
  sweep ran only on the promise path — the pinned leak: a poll that survived its
  suite by 1.2 s and polled for 12 h+ at ppid 1) and leave its mkdtemp fixture
  root behind (~72 dirs). The suite now runs one idempotent teardown from
  SIGTERM/SIGINT/SIGHUP handlers and the exit hook — killing every tracked child
  and removing the root on every exit path, exiting 128+signum under the
  runner's convention; `engine-wait` itself self-reaps (exit 3,
  `engine-wait: parent gone, self-reaping`, within one interval of its parent
  chain dying); and the installed helper shims became watching supervisors that
  TERM their command when their own parent dies — a 2 s belt SIGKILLs one that
  traps TERM — and exit 3 once the command closes — required in the live
  3-pid chain, where a zsh-only kill leaves the shim alive as the script's
  parent so the script-side check alone never fires. Helper behavior is
  unchanged while the parent lives. The runner's kill semantics are untouched
  by design (it shares a process group with the `a check` chain).
- **The engine-wait suite stops leaking poll children.** Every spawned child is registered;
  `waitExit` kills a poll that outlives its budget (the check still fails with the captured
  output), and a final sweep kills whatever is still open on either exit path. A new
  scenario pins it: a quiet world, a tiny `waitExit` budget — the abandoned child is dead
  shortly after.
- **Every `a task import` remedy names what exists.** The dead verb M3 deleted is no longer named
  as a runnable remedy at any of its eight sites: doctor's three output strings (pending-fold and
  stray-notes warnings, the db-missing line) and five non-doctor sites (the worktree-remove refusal,
  `noDbError`, closeBatch's two remedies, the `--batch` help row, and the README tasks paragraph).
  Each names a real verb or an honest manual step with the engine-computed destination — no promise
  the pending-fold warning clears (the row outlives the move).
- **`launch.sh` is removed on every failure path.** A failed `zmx run`, a foreground spawn
  error, or a script-write failure in `a start` or `a resume` previously left the 0600
  `launch.sh` (holding the full computed environment) at rest. Every failure path now removes
  it and the names-only `launch.env-names`: `writeLaunchScript` unlinks `launch.sh` when the
  `launch.env-names` write fails after it; the resume catches bind the session dir before the
  write so they clean up regardless of where it threw. A slow `direnv version` probe retries
  at a larger budget and refuses `direnv_timeout` (never `direnv_missing`) if it still times
  out — the same shape as the zmx list probe.
- **CI runs on Node 22.** The workflow pinned Node 20, but the engine's database has needed
  `node:sqlite` (Node 22.5+) since the central database landed — every push to main since
  Oct 29 failed the CLI contract step with `this is Node v20.20.2` on the runner.
- **derive's git budget is 15 s, not 5.** Under check.sh's parallel pool on a loaded
  machine, a trivial `git rev-list` can queue-stall past 5 s, and the landing then read
  `no branch` — a timeout is not a git answer (same precedent as the zmx list budget's
  2000→5000 raise under the same pool).
- **The transcript fallback encodes the cwd like the harness.** When a registration
  lacks `transcript_path`, the failed-resume rule recomputes it under the harness's
  `~/.claude/projects` — the cwd now maps every non-alphanumeric character (not just
  `/`) to `-`, one per character, as the harness itself does. A worktree session under
  `~/.agents/worktrees` (whose `.agents` doubles the dash) previously computed a path
  that never exists and would have been refused as "never had a turn".
- **`a start` no longer treats a slow `zmx list` as no zmx.** A timeout (zmx is there but
  slow — the machine is loaded) is retried once at a larger budget, and if it still times
  out, refused with a `zmx_timeout` code naming the transient cause — instead of collapsing
  into `null` and silently launching the agent in the foreground. `a resume` refuses the
  same way. The read views (`a ls`, `a ls <task>`, `a task read`) degrade instead: they
  answer exit 0 with pid-only liveness and a `zmx_timeout` warning in the JSON and text,
  so PAV's roster stays up under load. The sweeps fail safe — nothing is removed when
  liveness is unknown. Absent or failing zmx still means `null` (no zmx facts).
- **The archived `.lock`** is removed from the moved folder in both close branches.
- **The failed resume** refuses when no transcript exists (exit 4), leaving the registration
  unchanged.
- **`not_in_repo`** wraps the `repoKey` throw into a refusal with a remedy.

### Removed

- **The `VIRTUAL_ENV`/`POETRY_ACTIVE` unset** from the launch line (`VENV_VARS` and the dead
  `scrubbedEnv` in `session.js`). The session environment is now computed by the engine
  (`scripts/lib/checkout-env.js`), not by `env -u` in the typed line.
- **`a cc`, `a attach`, `a worktree add`, `a worktree clean`** verb cases. Creation is
  `a start`'s; cleaning is `a doctor --clean`'s. `a worktree` survives with `remove` and
  `list` for PAV until its tracker deletes it. `cc.js` and `test-lib-cc.js` are deleted;
  the zmx helpers move to `start.js`. `taskCheckout` is deleted (dead since M1).
- **The seven RETIRING verbs** (`repo key`, `trash ls|purge`, `plan lint`, `export`,
  `task import`, `policy`, `hook`). The hook stubs exec `scripts/lib/adapter/hook.js`
  directly. The RETIRING table keeps only the five verbs marked PAV 295 phases 4-5.
  `lint.js` is deleted (callerless after the `plan lint` case is removed).

### Added (M1–M2)

- **`check_phase` / `a task check` is the one writer of phase progress.** It marks a phase
  `done` with `checked_at` and `checked_by`, is idempotent, and refuses an unknown phase id
  naming the existing ids with an `add_phases` remedy. `a task close` is the only other
  status writer. New tasks carry `knobs.approvals: "ask"`; `a task set --knob approvals`
  takes `ask` or `none`.
- **Seven state tools and eight verbs.** The server lists `prime`, `task_read`, `add_phases`,
  `check_phase`, `decide`, `land` (900 s) and `note`, plus the two code-index tools. `a --help`
  shows `start` and `doctor`; `a --help --all` lists `ls`, `next`, `resume`, `task
  new|close|read|check|add-phases|set|note`, `decide` and `land` and one `retiring:` line.
  `a task new` is `a task create` under its new name; `a task note` replaces the top-level
  `a note`. `a start --help` and `a doctor --help` list every failure message they can print.
- **The Conductor runs a prose loop** (`prime` → Explorer plans → owner's `decide approve` →
  Builder → Reviewer → `decide accept` → Committer → `check_phase` → `land`). The Courier
  marks its own phase with `check_phase` after its commit and before `land`. The non-convergence bound
  (stop and ask the owner after the second failing review in a row) is prose only: no `maxTurns`
  or other mechanical limit backs it.
- **`scripts/surface-guard.js`** (in `check.sh rest`) fails on any emitted string that names a
  hand-edit verb or a `state.json` edit, and on any `fail(` or bare `throw` in `land.js`,
  `decide.js`, `advise.js` or the new `task.js` functions that is not `refusal(code, message,
  remedy)` with a remedy.
- **Retiring, hidden from help:** attach (deleted by phase 31), session (deleted by PAV 295
  phases 4–5), worktree (deleted by PAV 295 phases 4–5), cc (deleted by phase 31), launch
  (deleted by PAV 295 phases 4–5), repo key (deleted by phase 31), tasks (deleted by PAV 295
  phases 4–5), trash (deleted by phase 31), plan lint (deleted by phase 31), export (deleted by
  phase 31), task import (deleted by phase 31), task create (deleted by PAV 295 phases 4–5),
  policy (deleted by phase 31), hook (deleted by phase 31). All still run.
- **`./install.sh --mcp`** registers `state-manager` at user scope through `claude mcp`,
  pointing at `~/.agents/bin/current/scripts/state-server.js` (nothing when the entry already
  matches; an entry naming the checkout is replaced; a failure is reported in the summary and
  install still exits 0).
- **`a next --phases`** adds the task's phases to the JSON; **`a run wait|resume --task-dir`**
  refuse a run of another task (`wrong_task`); **`a run wait`'s JSON carries the agent's
  `report`**.
- **`a land` and `a task close` remove the worktree they are done with.** Right after a
  landing, the landed branch's worktree goes when the branch is merged into the base, the
  tree is clean, no live session's cwd is inside it and no phase still to finish runs on
  that branch; `a task close` does the same for the task's worktree. Removal is `git
  worktree remove` then `git branch -d`, never forced. Each prints one line, `worktree
  removed: <path>` or `worktree kept: <path> (<why>)`, and reports `worktree` in its JSON.
- **`a doctor` lists the worktrees under the worktrees root** that are removable or belong
  to a closed task, each with why it stays, and the `a worktree clean --repo <repo>` line
  to run (`worktrees` in its JSON).
- **`a decide` records the owner's answer on a phase in their own words.** `approve`,
  `reject`, `skip`, `answer`, `override`, `land_anyway` and `abort`; each is a `decisions`
  row with the quote verbatim and applies its move (`approve` approves a plan, or at the fix
  cap accepts the code as reviewed so the phase goes on to commit; `reject` and `answer` send
  the plan back to the Explorer, whose next run's brief carries the quote, and `reject` at a
  code block sends the phase back to the Builder; `skip` and `abort` end the phase at any
  step; `override` lets one `a run start` past the next-step check; `land_anyway` lets one
  `a land` past the evidence gate and the re-run, recorded on the phase with its commits). `a decide` refuses
  an agent started by `a run`. `a note` sets a phase's note.
- **The next step is stored on every task write**, with `awaiting` (`owner`, `agent` or the
  step) and `call` (the `a run start`, `a run resume` for a stopped run, `a land` or, at an
  owner step, `a decide` command that performs it), in `tasks.next_json` and `tasks.awaiting`; `a run` start, reap and `a
  next` refresh it, and `a next --json` prints both plus `live_run_id` and `computed_at`.
- **`task.md`'s phase table is rendered from the database** between `<!-- phases:start -->`
  and `<!-- phases:end -->` on every write; the markers are added once under `## Phases`
  (replacing the empty template table), and nothing outside them changes.
- **`scripts/check.sh` runs the test suites under a throwaway HOME** with guard stubs for
  `zmx` and `claude` (`full`, `lib`, `rest` or named suites) and exits non-zero when any
  suite fails, a named suite is missing or a guard stub was called, so the command a
  Builder records is one the land gate can re-run.
- **`a run` starts an agent headless on a phase and records its result.** `a run start`
  registers a session bound to the task, runs `claude -p` with the agent's report schema,
  `acceptEdits`, Bash and a dollar cap per agent, and streams to `runs/` inside the run's
  session dir (`~/.agents/sessions/<session id>/runs/`, outside every git tree); `a run
  wait`, `reap`, `resume` and `tail` follow it. A finished run's structured result is
  stored exactly as `a report` stores it, and `a next` reaps first. The database gains a
  `runs` table (the schema version stays 1). Hooks and `a start|resume|attach <task>` skip
  dispatched sessions.
- **Short flags and verb aliases.** Every visible flag of `start`, `ls`, `attach`,
  `resume`, `next`, `report`, `land`, `doctor` and `task create|import|close` has a
  one-letter form beside the long one (`-t --title`, `-w --worktree`, `-e --here`,
  `-c --conductor`, `-k --courier`, `-n --no-attach`, `-j --json`, `-r --repo`, `-a --all`
  or `--agent`, `-d --task-dir`, `-p --phase-id`, `-c --continue` on `land`, `-y --apply`,
  `-s -m -T -D -P` on `task create`), and the verbs answer to `s l a r n t d` (`report`
  and `land` stay long). `-t x` and `-t=x` both work; short flags do not combine (`-wn`
  is refused, naming `-w` and `-n`); `--report-json` has no short form. Help prints
  `-t, --title` and `start, s`.
- **Worktrees link the main checkout's untracked `.env*` files.** `a worktree add` (and so
  `a start --worktree` on a new branch) symlinks each root-level `.env*` entry that git
  does not track, such as `.env` and `.envrc`, into the new worktree and lists them as
  `env_links` in its result. Tracked names arrive with git and names already present are
  skipped. No ignore rule is written; the links rely on the repo's own ignore rules.
- **`a ls` lists active tasks with their next step and their live sessions.** One line
  per task that has a live session, or is not done, was written in the last 7 days and
  has its repo's checkout present, grouped by repo, then the live sessions bound to no
  task. `--all` lists every active task (done, stale and gone-checkout ones too) and
  `--json` follows the same default. A task whose checkout is gone shows only while a
  session is live on it, under a repo header marked `missing`. `a ls <task>` shows one task's phases,
  next step and session; `--json` prints `{ tasks, sessions }` with the roster fields
  (`repo_key`, `main_root`, `number`, `slug`, `dir`, `title`, `status`, `tier`, `mode`,
  `next`, `checkpoint`, `attention`, `warnings`, `live`, `branch`, `worktree`,
  `landed_sha`, `disposition`, `updated`). A session counts as live when its claude
  process runs or its zmx session is listed and not ended, so a launcher entry stays
  visible while the hooks are off.
- **`a start`, `a attach` and `a resume` run sessions in zmx.** `a start [task | --title T]`
  fetches the base branch, binds a task (creating one for a title), registers a session and
  runs `claude` in a detached zmx session, then attaches; `--courier` runs the Courier on a
  fast, minor task, `--worktree` and `--here` choose the checkout (a busy main checkout
  asks, or refuses without a terminal), `--no-attach` and `--json` start detached, and
  everything after `--` goes to claude. `a attach <task|session>` attaches to the live zmx
  session; `a resume <task|session>` reopens an ended one with `claude --resume` in a new
  zmx session (`-r1`, `-r2`, …), and attaches when it is live. A relative
  `launch.env_file` resolves against the config file's directory.
- **`a-courier`** runs `a start --courier`.
- **Every move to `landed` checks the evidence.** A phase lands only with a passing plan
  review (unless `review_plan` is off or the task is fast), test evidence whose
  verification commands all exited 0, a passing code review (unless `review_code` is off)
  and recorded commits. `a land`, the prime hook's auto-advance, `a state update` and the
  `ship` checkpoint refuse with one sentence that names what is missing and how to get it,
  `a next` says `blocked` with that sentence instead of offering `land` or `done`, and the
  refusal holds under `enforcement: warn`. A `ship` answer the engine refuses is logged
  by `checkpoint-capture` as `not_recorded`. The test evidence is the last Builder report
  that ran checks, kept in its own `tests` slot, so a later Builder that ran none (resolving
  conflicts, replying to PR comments) does not erase it. A phase whose commits are already
  on base is marked `landed` by `a land` with no merge, push or PR, on every repo; a
  selection that mixes on-base and branch phases is refused, to be landed with `--phase-id`.
  Recorded commits are now required: `a land` no longer derives them for a phase that has
  none.
- **Five hooks that never refuse, each in its own small module.** `session-register`,
  `session-end`, `prime`, `report-capture` and `checkpoint-capture` have stubs
  that check the kill switch before anything else, run `a` under the node
  `install.sh` recorded (`~/.agents/bin/node`; the `a` shim re-executes under it,
  and `a doctor` reports it) and exit 0 whatever happens. `a hook <name>` loads
  only those five, from `scripts/lib/hooks/<name>.js` (at most 120 lines each, shared
  helpers in `common.js`); any other name exits 0 and loads nothing. Identity and
  task binding come from the hook payload: `agent_type` for who reported,
  `session_id` for the registry entry that names the task. `report-capture`
  persists through `report.submitReport` (never forced) and writes exactly one
  five-field `hooks.log` line per hand-back: `recorded`, a named `not_recorded`
  reason that carries the payload's `session_id` and `agent_id`, or `error`.
  `checkpoint-capture` opens a
  checkpoint only in the approve step with exactly one phase, never on a guessed
  phase; `prime` prints an open checkpoint as its question. `a doctor` reports
  `hooks_registered` and `hook_outcomes`; `a doctor hooks off|on` flips the kill
  switch. `./install.sh --hooks` backs up
  `settings.json` (`settings.json.agents-backup-<timestamp>`), registers only the
  five, removes the retired AGENTS entries and leaves foreign hooks alone
  (`install-global-hooks.js --home <dir>`).
- **Reports name their phase.** Report schemas take an optional integer `phase_id`
  (missing or 0 means not stated). `report-capture` files a report on the phase it
  names, else on the phase `a next` gives that agent, never on the first unfinished
  phase in array order; a stated phase that does not exist is declined. `a report`
  and the hook refuse a stated `phase_id` that differs from the target phase. The
  agent templates ask for `phase_id` (no numeric placeholder in the skeleton), the
  Conductor passes each subagent `Phase id: <N>`, and the report prose no longer
  claims a SubagentStop validator.

- **One database: `~/.agents/agents.db`.** SQLite holds tasks, phases, reports,
  checkpoints, sessions and repos. DB mode switches on when the file exists; every
  `a` write then goes to the database first and `task.json`, `state.md` and
  `INDEX.md` are rendered from it. `a task import` (dry run; `--apply` loads and
  moves originals to a trash bundle) and `a export` (`--out`, `--check`) are new.
  `a doctor` reports the database, its backup age and the node version;
  `a tasks backup` keeps a daily `agents.db.bak`; `package.json` pins Node >=22.5.
- **Trash: every destructive op moves to `~/.agents/trash/` (D40).** `trashDir`
  renames task directories to a recoverable trash location; `a trash ls` lists
  them with age; `a trash purge --older-than 30d` is the only code path that
  deletes. A static test asserts no `rmSync` remains in `scripts/lib` outside
  `trash.js`.
- **Snapshot: `a tasks backup --init` (D40).** Makes the central root a git
  repo with a launchd agent that commits every 15 minutes. `a tasks backup`
  commits on change and pushes when an `origin` remote exists. `a doctor`
  checks trash-writable and snapshot-age (warn, not fail).
- **Plan reviews can be revoked (D56).** `reviewed → planned` is a legal,
  unconditional transition (`a state update --phase-status planned`); it
  clears the stored reviewer report so a wrong or fabricated verdict cannot
  carry the phase forward. Added after a subagent wrote a test `pass`
  through `a report` onto a live task.
- **Failing plan reviews lead to a revision, not a deadlock (D55).** A
  reviewer report with `needs_work` or `fail` on a `planned` phase is stored,
  counted in `review_passes`, and leaves the phase `planned`; `a next` then
  returns `plan` so the Conductor spawns the Explorer to revise. A new
  Explorer report on a `planned` phase clears the stale verdict. Previously
  `persistReport` tried `planned → reviewed`, the verdict guard threw, the
  report was dropped, the Reviewer's stop was blocked, and `a next` kept
  demanding another review while the Explorer's spawn was denied.
- **Blocked phases defer instead of halting (D53).** `a next` picks the
  first open phase whose `blocked_by` deps are complete; an earlier phase
  waiting on a later one no longer freezes the task at `blocked`. Only when
  no open phase is eligible does the earliest blocked phase come back as
  `blocked` with its deps. Phase order is therefore state (`blocked_by`),
  not prompt text.
- **Hook kill switch.** `~/.agents/hooks.disabled` makes every hook exit 0 before it evaluates anything; `a doctor hooks off|on` writes and removes it, `a doctor hooks` shows it.

- **One report format per agent (D47).** `generate.js` renders a single
  `## Final report` section at the end of every agent file that has a schema
  in `report-schemas.json` (explorer, builder, reviewer, committer; Courier
  uses builder + committer). The section contains the human-readable report
  shape and the JSON block skeleton with every required key and a one-line
  comment per key. All prior report-format descriptions in the templates
  (Courier "Delivery Report", Builder/Explorer/Reviewer/Committer "JSON
  Report") are deleted — one source of truth per agent.
- **Trash root at `~/.agents/trash/` (D47/D40).** `a task close` moves deleted
  tasks to `~/.agents/trash/<date>/<repo-key>/<slug>/` (was
  `~/.agents/tasks/trash/`), so nothing under the tasks root walks into it.
- **`a next` completeness (D54).** For every reachable cell, `a next` returns
  one of three shapes: an agent step, a checkpoint with resolvable options, or
  a `how` command. Fast-mode tasks (`mode: fast`) skip planning and review;
  `a next --explain` prints the full cell decomposition. A generated table test
  asserts every cell is actionable.
- **Checkpoint resolvers (F14/F15).** Every checkpoint option (`approve_anyway`,
  `force_replan`, `skip`, `force_retry`, `abort`, `replan`) has a resolver case
  that prepares the state before its transition, so it holds under
  `enforcement: deny`.
- **Report attribution (F8).** `persistReport` records `written_by: {session_id, agent}` on every stored report.

- **Reviewer schema aliases (F9).** `severity: "blocking"` and `"warning"` are
  accepted as aliases for `"red"` and `"yellow"`; `description` maps to `text`;
  `summary` defaults to `""` when missing.
- **Auto-advance committed-on-base (F16).** `a next` auto-advances
  `committed → landed → done` for phases on the base branch, with a
  `git push` under a 60s timeout when policy is `direct` and the SHA is not on
  origin. `computeNext` stays pure — the advance runs in the CLI and prime
  paths, never inside the pure function.
- **Doctor drift detection (F19).** `a doctor` compares installed agent files
  and hook stubs against `generated/` and `hooks/`, ignoring the `model:`
  frontmatter line. Reports drift as an issue.
- **Root isolation static test (F20).** Every state-touching test file sets
  the corresponding `AGENTS_*_ROOT` env var to a tmpdir.

### Fixed

- **A zmx pane ends with its claude session.** `a start`, `a resume` and the `a cc` launch
  typed their launch line into the pane's login shell, so closing claude left the shell —
  and the pane — alive; a terminal PAV opens closes at once. Both `zmx run` sites now type
  `exec` first (`exec sh -c <line>`, `exec env AGENTS_SESSION_DIR=<dir> <launch>`), so the
  login shell is replaced by the agent process and the zmx session ends when it ends. The
  completion marker zmx appends to the same typed line is consumed by the shell's parser
  and never runs, so nothing may `zmx wait` on engine panes (nothing does).
- **A launch registration binds only to the session id its launcher chose.** A registration
  with no pid yet (the entry `a start`/`a resume` wrote, still waiting for its first
  SessionStart) is no longer claimed by any other session id arriving on the pointer — the
  headless probe a claude wrapper runs first registered as the task's session, bound the task
  to a six-second probe and left the real Conductor nested and unbound. A foreign id now
  registers under its own id, unbound (origin `external`, no task, a `parent_session_id`
  only when the pointer holds a live foreign pid), and the chosen id claims the entry when
  it starts. Same id, /clear, fork, crash-restart (a recorded pid that is dead), nested
  sessions under a live parent and registrations without a pointer are unchanged.
- **`zmxSessions` reads zmx 0.8.1's `zmx list` lines.** zmx indents every session line with
  two spaces and prefixes the current session's line with `→ `, so no field started with
  `name=` and every live session read `mux: null` in `a ls --json` — PAV could not attach to
  any session. Lines and fields are now trimmed (the marker tolerated), keeping the 2 s
  timeout, the `ended=` flag and the null-on-failure contract.
- **`a ls --json`'s `repos` lists only repos that exist**: a repo whose `main_root` is gone
  on disk drops out (one stat per row, no git) unless it holds an active task, so a moved
  checkout's work stays visible; no row is deleted. `a doctor` names the repos left out
  (`repo <key>: main_root <path> is gone`), one issue line each, and its JSON carries them
  in `issues`.
- **`a next`'s text prints the checkpoint's question** (and its options), not `[object Object]`.
- **`force_replan` at the review cap sends the plan back to the Explorer** instead of
  re-reviewing it unchanged.
- **Two processes opening an older database no longer race on a new column**: the column
  is added in one transaction after re-reading the table, and an open of a current database
  takes no write lock.
- **`a run resume` of a run whose phase was removed refuses before re-opening the session**
  (exit 4, naming the phase).
- **`a start --json` without zmx refuses instead of running claude in the foreground**
  (`zmx_unavailable`); without `--json` the foreground path is unchanged.
- **`a start` and `a resume` refusals carry a JSON error object under `--json`**: `{ error,
  message, … }` on stdout with a code (`checkout_busy` with the occupant, `zmx_unavailable`,
  `spawn_failed` with what was rolled back), the message still on stderr, exit codes as
  before. `a resume --json` on a live session prints it with `already_live: true` and
  attaches nothing.
- **`a start` reads its occupancy and task prompts from the terminal.** It decides whether
  it is interactive with `tty.isatty` on stdin and stdout instead of `process.stdin.isTTY`,
  which put stdin in non-blocking mode and made the prompt's read fail with `EAGAIN`.
- **`a start` and `a resume` start claude in zmx again.** The launch line reached `zmx run` as
  one word, so zmx looked for a program by that name and the session exited 127 at once; it now
  runs as `sh -c <line>`.
- **A resumed session reads live again.** `session-register` stamps `pid_at` beside the
  pid, and the liveness check compares the process start with it instead of the entry's
  `created_at`, which a resumed session's new process always starts after. Registering an
  id whose entry has `ended_at` (`claude --resume`, `a session register`) clears
  `ended_at`: a register for a known id means the session runs again. `a session register`
  writes no `pid_at`, so its JSON is unchanged.
- **`mux` is stored on the registration.** `session.register` kept no `mux`, so
  `a cc`'s zmx name never reached disk. It is stored when given and kept by later
  registers. As a result `a cc attach` runs `zmx attach` for entries that carry a zmx
  mux instead of attaching to a tmux session that never existed.
- **`a cc ls` no longer reports live zmx sessions as exited.** `zmx list` prints more than
  the name on each line, and the name comparison never matched. It now compares the parsed
  names, and marks nothing when zmx is not installed.
- **`a cc kill` stops the zmx session of an `a cc` entry.** With `mux` now stored on the
  registration, `a cc kill` runs `zmx kill <name>` for entries that carry a zmx mux, as
  the command was always meant to; before, it fell through to the tmux path and never
  reached the zmx session.
- **The state server runs under the recorded node.** The `claude mcp add` line in the
  README, `docs/cc-quickstart.md` and `scripts/state-server.js` names `~/.agents/bin/node`,
  the Node 22 `install.sh` records, instead of PATH's `node`, so a repo that pins an older
  Node no longer breaks the user-scoped `state-manager` entry. An existing entry keeps its
  old command until re-registered: `claude mcp remove --scope user state-manager`, then the
  new `add` line.

- **One report vocabulary.** A report is recorded when it uses the words agents already
  write: verdicts `APPROVED`, `APPROVED WITH SUGGESTIONS` and `BLOCKING` (any case, with an
  optional ` — reason`, ` - reason` or `: reason` suffix), severities `High`, `Medium` and `Low`,
  a numeric `line`, commit SHAs as bare strings, and `files_touched` grouped by key. They map
  onto the schema words; a value that matches nothing is still refused. Reports may carry extra
  keys. The Committer skeleton now names `sha`.

- **Plan paths resolve against the repo root.** A `plan_path` is found when it is absolute,
  relative to the task's files dir, relative to the task dir, or relative to the repo root.

- **Engine checkpoints take only their own options and can all be answered.** At the approve
  step the answer must be `approve` or `reject` (any case, surrounding spaces ignored); at a
  capped review, failed fix loop or failed code review it must be one of that checkpoint's
  options, and the checkpoint is opened from the answer. Any other answer is logged as
  `not_an_option` and changes nothing. `prime` lists the options after the `Checkpoint:`
  question and, at a blocked step, tells the Conductor to show the Reviewer's findings before
  asking.

- **Hook mode fails open on a crash.** `a hook <name>` used to exit 2 on any throw (a bad session id, a
  library that fails to load). It now exits 0 with one stderr line. With the database on, a node without
  `node:sqlite` skips the hook with one line.

- **Lenient report extraction (D50 item 2).** `extractJsonReport` strips `//`
  line comments and trailing commas before parsing, and accepts a bare
  top-level `{…}` object ending the message when no ```json fence is present.
  `renderSkeleton` now emits valid JSON (placeholder values only); the per-key
  explanations are a list under the fence in the generated agent files. A skeleton pasted verbatim — with or without its
  comments, with or without the fence — now parses.
- **Test log isolation (D50 item 3).** The hook log path honours
  `AGENTS_LOGS_ROOT`, so `npm test` no longer appends to the live
  `~/.agents/logs/hooks.log` and inflates `a doctor`'s counts.
  `a doctor` prints the log path it counted.

### Removed

- **The state machine, reports, checkpoints and runs.** `a state`, `a report`, `a checkpoint`
  and `a run` are unknown verbs; so are `a tasks ls`, `a tasks show` and the top-level
  `a note`. The `prime`, `report-capture` and `checkpoint-capture` hooks are retired (two
  hooks remain), and the server drops `dispatch`, `wait`, `resume` and the seventeen older
  tools. `a next` derives the move from the task's facts and stores nothing.
- **The earlier hook set and the task lease.** The 15 retired stubs and `workspace-init-helper.js` are deleted, and `./install.sh` moves their installed copies, by exact name, to `~/.agents/trash/<date>/claude-hooks/`. Also deleted: `scripts/lib/hook.js`, `guards.js`, `writeguard.js`, `gitcmd.js`, `a hooks` and its modes, every `--hook` command form and `a worktree create`, the live harness (`scripts/test-hooks-live.sh`, the `make validate` step), and the task lease (`a session register` no longer claims one, `a report` no longer refuses on one, `--lease-ttl` and `a report --force` are gone, `state.md` has no Lease section). After it, `a session register|touch|unregister` leave `task.binding` alone: it is written only by `state-ops.js` (the MCP state tools' `stampWriter` and `state_init`). Relative to 3.0.0 the one released piece removed is `hooks/write-guard.sh`.

- **`install.sh` no longer migrates tasks to the central root.**
  `migrate_tasks_to_central` is deleted, on the default and the `--hooks`
  paths. `a task migrate` remains a manual command until it is removed.

### Changed

- **Two PAV degradations are accepted until M2 and M4b.** PAV's `next` reader loses `step`
  and reads "not blocked", because `a next --json` returns `{task_dir, title, advice, …}`
  (M4b switches PAV to `a ls --json`). PAV's auto-close never fires, because it keys off
  `landed_sha` and `land` writes no SHA (M2 derives done from git). Every verb PAV calls
  still exits 0 and prints parseable JSON where PAV parses it.
- **Snapshots share one dependency tree per lockfile.** `./install.sh` builds
  `~/.agents/bin/deps/<sha256 of package-lock.json>` with `npm ci --omit=dev` under the
  recorded node when it is absent, each snapshot links its `node_modules` to it and carries
  `package.json`, `package-lock.json` and `templates/agents/memory`, a snapshot whose tree is
  not built does not become `current`, and a tree no snapshot links moves to the trash.
  `install.sh` no longer runs `npm install` in the caller's directory, and runs no npm at
  all under `INSTALL_PREFIX`. `memory_seed`, `memory_status` and `workspace_init` find their
  seeds from the installed server.
- **`a` finds the repo of a task given by absolute path** (`next`, `run`, `decide`, `note`,
  `land`, `state add-phases`) from the tasks root's index unless `--repo` names one, and
  refuses with `not_indexed` (exit 2) a task the index does not place, before anything is
  read, started or written.
- **The prime hook reaps the task's finished runs and injects the stored next step** with
  `Call:` and `Awaiting:` lines (`How:` only when there is no call); the session-start text
  names `prime`.
- **The Conductor runs a task on the eight tools**: it dispatches every agent through the
  engine, relays each report, asks the owner in plain text and records the answer with their
  words, and lands; no `state_update`, no report blocks.
- **`a ls` shows a task's Conductor, not a dispatched run, as its live session.**
- **New worktrees live under `~/.agents/worktrees/<repo>/<NNN>-<slug>`** (named ones at
  `<repo>/<name>`) instead of beside the repo as `../<repo>-wt-<NNN>-<slug>`, so the
  folders that hold the repos stay clean. `worktrees_root` in `~/.agents/config.json`
  moves the root. One `worktreePath` helper serves `a worktree add`, `a start --worktree`
  and the `a cc` rollback. The branch name, the `.tasks` link, `info/exclude` and the
  `.env*` links are unchanged; existing worktrees are never moved and are still found by
  `git worktree list`. `a worktree clean` now also keeps a worktree a live session is inside.
- **`a run start` follows the next step**: it refuses an agent or phase `a next` does not
  advise (a parallel batch's other members are judged on their own step) and names the
  advised call; the refusal is a `step_check` error object under `--json`. `a decide`
  takes `report`'s place in `a --help` (`a report` still works and is listed by `a --help
  --all`). Refusals of `a land` name `land_anyway` when the database is on.
- **A Builder's start and a Committer's commits move the phase.** `a run start --agent
  builder` moves an `approved` phase (or a `fast` task's first) to `in_progress` before the
  agent runs; a Committer's result whose SHAs are real commits of the task's repo moves an
  `implemented` phase to `committed` however the result is stored (`a report`, report
  capture or a headless run), with the full SHAs recorded and `pushed` kept as reported
  (the push stays with `a land` or `a next`). A ref name such as `HEAD`, or a SHA that is
  not in the task's repo, is stored as given and moves nothing; the result says why.
- **`a land` re-runs the recorded verification commands** once each in the phase's
  checkout (the last entry of each command expected to exit 0), before the rebase and the
  land lock, and refuses when an exit differs from the record, naming the command and a
  log file; the re-run's env drops the caller's session, pid, terminal, land and
  virtualenv (`VIRTUAL_ENV`, `POETRY_ACTIVE`) variables. A Builder's `verification[]`
  entry may carry `expected_exit` (a red test before the change counts as evidence and is
  not re-run); a run needs at least one entry expected to exit 0. Committer reports carry
  a required `pushed`. A phase on a branch with no worktree is refused with
  `BRANCH_NO_WORKTREE`. The Explorer, Reviewer, Builder and Committer list
  `StructuredOutput` in their tools, and the Explorer writes `poetry install` and
  `uv run` in a worktree as `env -u VIRTUAL_ENV …`.
- **Sessions the engine starts no longer inherit an activated virtualenv.** `a start` and
  `a resume` launch with `VIRTUAL_ENV` and `POETRY_ACTIVE` unset, and `a run` agents and the
  checks `a land` re-runs get the same env, so a `poetry install` in a worktree can no
  longer rewrite the main checkout's venv; `PATH` is left as it was.
- **`a --help` shows the verbs; `a --help --all` shows the rest.** The default help is one
  screen listing `start ls attach resume next report land task doctor`; `a --help --all`
  prints the full group list, `a <group> --help` lists a group's commands (for `task`:
  create, import, close) and every command still answers `a <group> <cmd> --help`. The usage
  error names the verbs. `a-conductor` now wraps `a start --conductor`, so `continue` and a
  bare prompt no longer apply to it.
- **Plan and code reviews are separate reports.** A Reviewer's report is stamped
  `kind: "plan"` or `kind: "code"` by the phase's status when it is stored, whatever the
  report states: a review made while the phase is being built or later is stored as
  `reports.code_review`, so it no longer overwrites the plan review and a passing plan
  review no longer stands in for the code review. `a next`, the commit guard and the
  checkpoints read the code review for the build stage. The hook log names what a review
  did (`implemented (code review pass)`), a new build clears the previous code review,
  and a `needs_work` code review at the fix cap is stored and blocks on the `fix_cap`
  checkpoint instead of being lost. Reports written before this change keep their old
  meaning at the landing check.
- **Consolidation is recorded as the consolidator report.** A Builder's hand-back at the
  consolidate step is stored as `reports.consolidator` and leaves the phase's Builder report
  alone; a builder-shaped block there is declined. The Conductor's consolidation prompt asks
  for the consolidator block, and its Report blocks list it.
- **A checkpoint answer whose move the engine refuses is logged as not recorded.**
  `checkpoint-capture` writes one `not_recorded` line (it was an `error` line) and changes
  nothing.
- **`a land` no longer refuses a phase with no branch or a phase on base**: it lands it.
- **Conductor and Courier follow `a next`.** The Conductor takes its position from `a next`
  (the prime hook, and `state_prime` after each hand-back, answer and prompt), asks
  `AskUserQuestion` only at engine checkpoints with their exact options, and passes every
  subagent its phase id and report block; the engine asks for the code review after every build.
  Consolidation runs last, is recorded as the consolidator report, and names uncommitted ADR
  files. The Courier records no state, and plan review now runs as a Reviewer spawn.
- **New tasks keep their Markdown in the repo (database mode only).** `task.md`
  and `plan/` live in `<repo>/.tasks/<NNN-slug>/`, hidden through
  `<git-common-dir>/info/exclude`; `files_dir` is stored in the database and in
  the `task.json` of new tasks only, and plan files are found through it. One
  `task.md` locator (`filesDir`, `taskMdPath`, `isTaskMd`) serves every reader.
  `a worktree add` symlinks the main `.tasks` into the new worktree and reports
  `tasks_link`. Old tasks and file-only mode are unchanged; a repo `.tasks`
  subdir with no `task.json`/`state.json` is no longer swept into the central
  root while the database is on or a central task names it as its `files_dir`.
- **Snapshot install: sessions stop running the checkout.** `./install.sh`
  freezes `scripts/`, `hooks/` and `generated/claude/agents/` into
  `~/.agents/bin/<sha12>/` (`<sha12>-dirty-<hash>` for uncommitted changes,
  content-addressed) and repoints `~/.agents/bin/current` atomically.
  Re-installing the same content reuses the snapshot. Edits in the checkout
  are not live until `./install.sh` runs.
- **`~/.local/bin/a` is a small Node shim**, not a symlink into the checkout.
  It runs `~/.agents/bin/current`, falls back to `~/.agents/bin/checkout`
  with one stderr line, and exits 1 with one line when neither exists. A
  foreign file at that path is moved to `a.backup`.
- **Hook stubs resolve `~/.agents/bin/current/scripts/bin/a`** (the five stubs),
  fall back to the checkout link with one warning, and stay fail-open.
- **`./install.sh` registers hooks only with `--hooks`.** The default install
  no longer edits `~/.claude/settings.json`; `--no-global-hooks` is accepted and ignored. The
  closing summary reports what was refreshed and which `a` the stubs resolve.
- **`a doctor` prints `a (hook stubs): <path> (via current|checkout|none)`**,
  adds `a_resolves_to` and `a_via` to its JSON, and fails unless the stubs
  resolve through `current`.
- **`a cc` launcher (D38, D39, D43, D44).** `a cc` is the owner's launch path
  instead of running `claude` directly. It resolves the repo from `--repo` or
  cwd, checks the registry for live sessions on the main checkout (occupancy),
  and runs the new session in a task-bound worktree when occupied. Conductor
  needs `--task <slug>`, `--continue` (picks the most recently active non-done
  task), or a positional slug; without any, it defaults to `--continue`.
  Courier is task-backed: without `--task`, `--title "<short>"` creates a minor
  task (`a task create --mode fast --tier minor`); a positional prompt without
  `--title` supplies the title from its first line (max 80 chars, D39) and is
  forwarded to claude. Flags are parsed before positionals. Sessions use zmx
  (`zmx run -d` detached, `zmx attach`) by default; `--tmux` selects the tmux
  fallback (every argv element quoted before `send-keys`); without zmx or tmux,
  runs in the foreground. `a cc ls` defaults to live sessions only (`--all`
  for history), `a cc attach/kill` route to zmx or tmux per the registration's
  `mux` field. `a doctor` checks zmx is installed and ≥ 0.8.1. Every launch
  starts with a sub-second self-heal (prune dead/reused sessions, trash empty
  tasks older than one hour, quick doctor check). A failed launch rolls back
  the task, registry entry, zmx/tmux session, and worktree in the same process.
  `--` forwards args to `a launch`; model env lives in `~/.agents/launch.env`.
- **Liveness verification (D38 item 6).** `session.isLive(entry)` verifies
  process identity: the pid must be alive, the command line must contain
  `claude` (not `bg-spare`), and the process start time must not be later than
  the registration's `created_at` (pid reuse detection via `ps -o lstart,command`).
  `findLiveByRepoKey` uses `isLive`. `a session ls --prune` marks lost entries
  as ended. `a cc ls` and `a tasks ls --live` use `isLive` for accurate counts.
- **`createTask` migration guard (D38 item 5).** `a task create` calls
  `ensureMigrated(key)` first and propagates its refusal exactly like
  `resolveTaskDir`, so a repo whose `.tasks/` has not moved never gets a
  central task with numbering restarted at 001.
- **Central tasks root (D20/D35).** Tasks live at `~/.agents/tasks/<repo-key>/`
  — one central root, no per-repo `.tasks/` directory, no symlink, no
  `tasks.root` knob. `AGENTS_TASKS_ROOT` env override isolates fixture tests.
  `a task migrate --all --apply` moves each repo's `.tasks/` to the central
  root (refuses while live sessions are active, holds task locks during the
  move); `install.sh` adds `~/.agents/tasks` to `permissions.additionalDirectories`
  so sessions can read/write the root. A repo-local `.tasks/` met later is
  moved on first touch by `ensureMigrated` in the resolver.
- **Task tier lifecycle (D36).** `task.json.tier: strategic | standard | minor`
  (default `standard`; Courier/fast mode defaults `minor`), set at
  `a task create --tier`, changeable via `task_set`. When every phase is
  `landed`/`failed`/`skipped`, `a next` returns `consolidate`. The
  `consolidate-task` skill ends with a JSON report `{distilled_to, proposals}`
  persisted by `a report --agent consolidator`. `a task close` applies the
  tier rule: strategic requires non-empty `distilled_to` then archive;
  standard archives if distilled, else deletes; minor deletes. Archive
  moves to `~/.agents/tasks/archive/<repo-key>/<NNN-slug>/`.
- **Skim views (D20).** `INDEX.md` at the central root renders all tasks
  across repos (tier, disposition, status, next step, live session, last
  activity). `a tasks ls` with `--status/--tier/--live/--since/--json`
  filters. `a tasks show <slug|dir>`. `a tasks sweep [--older-than Nd] [--apply]`
  lists or closes done tasks by disposition. `a tasks doctrine <key> '<json>'`
  sets the default-tier table for a repo.
- **Consolidator report schema.** `scripts/lib/report-schemas.json` gains a
  `consolidator` schema (`distilled_to`, `proposals`); `emptyReports()` and
  `AGENT_REPORT_KEYS` updated to include it.
- **Done predicate.** Every phase `landed`/`failed`/`skipped`/`done` —
  evaluated against phase statuses, never `task.status`. `autoCompleteTask`
  extended to treat `landed` as terminal. `a task close` and `a tasks sweep`
  key off the phase predicate directly.

### Changed

- `tasks-root.js` always returns the central path (no `repo|central` switch).
- `defaults/config.json` drops `"tasks": { "root": "repo" }`.
- All readers (`buildTasksIndex`, `rebuildTasksIndex`, `listTasks`,
  `resolveTaskDir`, `render`, `prime`, lint cross-task overlap) resolve
  through `tasksRoot()`.
- `worktree.js` dead `.tasks` readers (`clearWorktreeFromTasks`,
  `isBranchLanded`) deleted; `remove` inlines central-root logic.
- `session.js find` gains a `repo_key` filter; `findLiveByRepoKey` for the
  migrate live-session refusal.
- `state-ops.js` resolves task_dir through `tasksRoot()` for all MCP tools.
- Obsolete `.tasks/` prose reworded in `repo.js`, `project-dir.js`,
  `writeguard.js`.
- MCP tool descriptions updated: `task_dir` accepts absolute path, slug, or
  number; `tasks_list` description no longer references `.tasks/tasks.json`.

### Fixed

- **Refusal actions for machine-owned task files (D37).** Task files
  (`task.json`, `state.md`, `state.json*`, `tasks.json`, `index.json`) are
  machine-owned; state moves four ways: subagent JSON reports, AskUserQuestion
  checkpoints, `task_set`, and `a state update`/`a report`. A `MISSING_ACTIONS` table in
  `scripts/lib/transitions.js` maps every `missing` key the guards emit
  (`plan_path`, `reports.*`, `checkpoint`, `commits`, `landed_sha`, `deps`,
  `cap:*`) to the exact action sentence; every refusal (CLI stderr, CLI
  `--json error`, MCP tool error text, `phase.warnings` reason) appends the
  mapped sentences. `a next` returns `how: {tool, command}` per step and
  `a next` text mode / `state_prime` print it on one line under the step.
  Every agent template carries one paragraph: task files are
  machine-owned; state moves only through those four surfaces.

- **`a --help` / `-h` flag for `scripts/bin/a` (D7).** `a --help` prints
  the group list; `a <group> --help` lists subcommands; `a <group> <cmd>
  --help` prints flags (required ones marked) and one example. The help
  short-circuit fires before any argument validation or side effect, so
  `a state update --task-dir <fixture> --help` exits 0 without running the
  update. The per-command usage text and the Groups line in the usage error
  are generated from one `COMMANDS` table so they cannot drift apart.

- **`a state update --commits` and MCP `state_update` with `commits` (D34).**
  A phase that runs on the main checkout cannot reach `committed` under
  `enforcement: deny`: `persistReport` stored the committer report without
  recording commit SHAs, `a state update` had no commits flag, and `a land`
  refuses phases already on base. `a state update --phase-status committed
  --commits <sha,sha,…>` (and the MCP `state_update` `commits` array) now
  resolves each SHA to full form via `git rev-parse --verify` (refusing an
  unknown SHA), records them in `phase.commits` before the transition runs,
  and passes `gitFacts` so the `commits_recorded` guard verifies them as
  today. `persistReport` also copies a committer report's `commits[].sha`
  (or `commits[]` strings) into `phase.commits` when present; the committer
  report schema accepts an optional `sha` field per commit.

- **`committed → landed` on a phase whose branch is empty or equals base
  (D34).** The `ancestor_of_base` guard now derives `landed_sha` from the
  last recorded commit, verifies it is an ancestor of base, and records it
  — no `a land` needed (which refuses "already on base"). A real branch
  (≠ base) still requires `a land` as before.

- **`a task read --json` returns the whole `task.json` (D34).** Additive
  fields `landed_sha`, `warnings`, `conflict` on phases and `worktree_path`
  on the task are now initialized by `task create`, `state_init`,
  `state_add_phases`, and `task migrate`, and pinned by the CLI contract
  golden. PAV reads `landed_sha` through this surface (D8).

- **Phase 7 Reviewer fixes (6 issues).** (1) `a task migrate --all --apply`
  now performs the central move — enumerates repos via
  `enumerateReposWithTasks`, calls `ensureMigrated` per repo (v1→v2, move,
  live-session refusal, task lock), so `install.sh` works as the plan
  describes. (2) MCP `task_set` zod enum now includes `tier` — the knob was
  rejected before reaching the handler. (3) `a tasks ls --since` and
  `--attention` filters are now applied (previously parsed but silently
  ignored); `--since` and `--status` added to `VALUE_FLAGS` so they consume
  their values. (4) `a doctor` now verifies `permissions.additionalDirectories`
  contains `~/.agents/tasks` (D25). (5) ADR-012 amended to describe the
  central-only root model (D35/D36). (6) Tests added: `ensureMigrated` (move,
  refusal, self-exclusion, fail-closed, idempotency, enumeration),
  `closeTask` (archive/refuse/delete per tier, archive path, index.json
  disposition), `tasks-sweep` (findDoneTasks, sweep dry-run/apply, older-than
  filter), `renderIndexMd` (tier/disposition columns, done collapsed, no
  priority), `tasks doctrine` (default-tier persistence), root-file
  concurrency, `additionalDirectories` by-value idempotency.

### Fixed

- **`a cc` worktree flag and `--add-dir` passthrough (D7, D25, D35).**
  Two gaps in `scripts/bin/a` case `cc`: (1) a bare `--worktree` (no value)
  became undefined and was silently dropped, so `a cc --task <slug> --worktree`
  ran in the main checkout. A bare `--worktree` with `--task` now derives the
  name `<NNN>-<slug>` (matching `a worktree add --task`) so the WorktreeCreate
  hook binds it; without `--task` it errors `--worktree needs a name`. (2) `a
  cc` had no `--` passthrough, so a session could not receive extra claude
  flags (`--add-dir`, `--settings`). Everything after `--` is now forwarded
  to `a launch`, and `--add-dir <tasks root>` (from `a tasks root`, central
  under D35) is always added so task-file edits never prompt (D25). A flag
  in the subcommand position now routes to the group's bare case (e.g. `a cc
  --task`), and `--` is never consumed as a value-flag's value. `--json`
  output adds `worktree` and `add_dir` (additive).

- **Worktree branch stamping narrowed to non-terminal phases.**
  `a worktree add --task` recorded `phase.branch` on every phase including
  done/landed/skipped/failed ones; `a worktree remove` never cleared it. A
  stale `phase.branch` on a deleted branch then made `a land` throw a generic
  "no worktree found". `recordWorktreeInTask` now stamps only non-terminal
  phases; `remove` clears `branch`/`worktree_path` on non-landed phases that
  reference the removed branch; `a land` checks the branch exists and errors
  with `BRANCH_NOT_FOUND` naming the phase id and the fix (`a worktree add
  --task` or clearing `phase.branch`).

- **`test-lib-policy.js` no longer creates a worktree against the live repo.**
  Test 3 ran `git worktree add` with `cwd = agents checkout` and left a prunable
  entry in `.git/worktrees`. Now uses a tmp repo and removes the worktree in a
  `finally` block.

- **CHANGELOG no longer names an internal tool (D24).** The privacy-constraint
  violation is reworded to "an unrelated tool's".

- **Fast mode creates one phase (D15).** `a task create --mode fast` with no
  explicit `--phases-json` now creates phase 1 named after the title, status
  `not_started`, with knobs `review_plan: false`, `review_code: false`,
  `approve: "auto"`. Without this, the task had zero phases, `a next` returned
  `consolidate` (vacuous truth on an empty array),
  and the work shipped with the task left in `planning`. `computeNext` now
  returns `blocked` with reason "task has no phases" and `how` pointing to
  `a state add-phases` when the phases array is empty — never `consolidate`.

- **Agent type case normalisation (D13).** `session.js` lowercases `params.agent` on create and update; `a cc`'s courier
  shorthand defaults to lowercase.

- **`closeTask` moves to trash instead of `rm` (D40).** A minor or
  standard-without-distillation task is moved to
  `~/.agents/tasks/trash/<date>/<repo-key>/<NNN-slug>/` via rename, not
  deleted. Nothing under `~/.agents/tasks` is ever `rm`'d.

### Changed

- **`state.json` retired for migrated tasks (D33).** `task.json` is the sole
  truth; `state.json` is no longer created or written by any code path.
  `a task migrate --apply` renames `state.json` → `state.json.v1` (kept, never
  read) after writing `task.json`; an unmigrated v1 dir is migrated on first
  touch by `task.loadTask` so no caller keeps a v1 branch. `state_init` and
  `task_create` write `task.json` v2 + `state.md` only. Every reader and writer
  (`state_read`, `state_add_phases`, `tasks_list`/`buildTasksIndex`,
  `render`, CLI `state update`/`add-phases`/
  `prime`/`task read`) goes through `task.js`. Malformed v1 `state.json` dirs
  (missing `phases`/`flags` arrays) are skipped on touch — never written or
  renamed — and surfaced with a clear error. `state_prime` returns `a next`
  JSON for all tasks (v1 text summary dropped). Stale `state.json` left beside
  an existing `task.json` (the A3 coexistence state) is renamed to
  `state.json.v1` on the next `migrate --apply`.

### Fixed

- **`postToPav` posts synchronously so PAV's bind endpoint is hit.**
  `a session register --hook` calls `process.exit(0)` immediately after
  `postToPav`, so the former async `http.request` never left the process and
  PAV's bind endpoint was never hit. `postToPav` now uses a synchronous `curl`
  call (connect timeout 1s, max 2s, never throws, no-op when `pav.port` is
  unset) so the POST completes before the process exits.

- **`a cc` registry-dir mismatch (D7).** The `cc` command computed
  `sessionDir = <root>/<terminal_id>` and passed it as `AGENTS_SESSION_DIR`
  to the tmux pane, but `register()` wrote the launcher entry to
  `<root>/<session_id>` (no pointer in cc's own env). The SessionStart hook
  then found an empty pointer dir, created a second entry with
  `origin: external`, and the `cli` entry never received `pid` or
  `transcript_path`. `register()` now accepts an explicit `session_dir`
  param and derives `<root>/<terminal_id>` when `terminal_id` is given
  without a pointer; `a cc` passes `session_dir` so the launcher entry and
  the pane pointer are the same directory. The hook matches
  `registration.session_id`, keeps `origin: cli`, and fills `pid` and
  `transcript_path` — one entry results, not two.

- **Phase 4 review fixes (5 issues from Reviewer pass 1).**
  (1) A shell write-primitive guard for read-only agents was restored as a
  global PreToolUse Bash hook; `a doctor` counts hooks dynamically.
  (2) `checkpoint-capture` headless fallback implemented: when
  `CLAUDE_CODE_NON_INTERACTIVE` is set, PreToolUse opens the checkpoint then
  denies with the question as the reason, so headless runs stop cleanly (D18).
  (3) Guard exception handlers now check the
  `enforcement` knob: under `warn`, allow and append to `phase.warnings`;
  under `deny` (default), deny with `enforcement unavailable: <err>`.
  (4) ADR-015 extended with a section on the global enforcement hooks system,
  pointing to ADR-019.
  (5) README.md updated: enforcement hooks table, task-backed Courier
  workflow, `a doctor`, `land` knob, removed hooks, global hooks model.

### Added

- **Task knobs and task-backed Courier (Phase 4).** Per-agent frontmatter hooks removed from
  templates. **D31:** reviewer reports accept optional
  `attributed_to: "reviewer"|"user"`; `reviewer_verdict_pass` treats a
  user-attributed pass as satisfying `planned → reviewed` without flipping
  knobs. **Flag-store unification:** `a state flag`/`clear-flag` write
  `task.flags` in task.json (same store as `a land`). **Migrate renders:**
  `a task migrate --apply` renders `state.md` with a dedicated Status column
  (not folded into the Phase cell). **Knobs:** `land` joins the `task_set`
  MCP enum; knob history (`{knob, value, by, at}`) is recorded. **D32
  closeout:** task 128's `enforcement` flipped back to `deny`; the
  warn-through transitions replayed under deny pass with no new warnings.

- **Enforcement knob wired (D32).** The `enforcement: deny|warn` task knob,
  declared in `task_set` and defaulting to `deny`, is now enforced by the
  transition machine. Guards are split into evidence guards (reviewer verdict,
  checkpoint resolved, builder report, code review verdict) and artifact guards
  (plan file exists, deps done, commits recorded, ancestor of base). Under
  `warn`, a failed evidence guard lets the transition through and records
  `{guard, reason, at, session_id}` into `phase.warnings`; artifact guards
  always deny. `state.md` renders a Warnings section per phase; `a next` and
  `state_prime` surface warnings in their output. The combined
  `commits_and_code_review` guard is split into `commits_recorded` (artifact)
  and `code_review_pass` (evidence). CLI `--json` shapes are additive only.

- **`a worktree` and `a land` (Phase 6).** `a worktree add --task <dir>` creates a
  task-bound worktree at `../<repo>-wt-<NNN>-<slug>` on branch `wt/<NNN>-<slug>`;
  `a worktree remove <path>` refuses dirty or unlanded worktrees; `a worktree clean
  [--dry-run]` sweeps stale worktrees. The `.tasks` symlink is removed — task state
  is accessed via absolute paths and the state store. `scripts/worktree.js` is a
  deprecation stub pointing to `a worktree`. `a land --task <dir>` lands committed
  phases: fetch, rebase onto base, validate, fast-forward base (direct repos) or
  push + `gh pr create` (PR repos), record `landed_sha`, transition to `landed`.
  Conflicts are recorded as `phase.conflict` and `a next` returns
  `resolve_conflicts`; `a land --continue` resumes. Landings are serialized under
  `~/.agents/locks/<repo-key>.land.lock`. The `landed` guard checks `landed_sha`
  is an ancestor of base (not individual commit SHAs, which a rebase may rewrite).
  New `land: per_phase|at_end` knob (D14 list). `a plan lint` checks
  cross-task manifest overlap. ADR-012 amended.

- **State machine, `a next`, `a report`, and rendered `state.md` (Phase 3).**
  Task state is now managed through a validated transition table
  (`not_started → planned → reviewed → approved → in_progress → implemented →
  committed → landed → done`, plus `failed`/`skipped`) with guards that verify
  artifacts behind every status (plan file exists, reviewer verdict recorded,
  checkpoint resolved, deps done, commits exist, code review passed). The
  `task.json` v2 schema is the single source of truth for task state, with
  per-task knobs (`mode`, `review_plan`, `review_code`, `approve`, `commit`,
  `parallel`, `enforcement`), counters with caps (`review_passes ≤ 1`,
  `fix_attempts ≤ 2`, `ci_attempts ≤ 5`, `clarify_rounds ≤ 1`), checkpoints,
  and per-phase reports. `a next` computes the Conductor's next action as a
  pure function of `task.json` + git facts (step, phase_ids, agent, checkpoint,
  caps). `a report` validates and persists subagent JSON reports (schemas in
  `scripts/lib/report-schemas.json`). `a checkpoint open|resolve` writes
  checkpoints and triggers implied transitions. `state.md` is rendered from
  `task.json` on every write. `a task migrate` converts `state.json` v1 →
  `task.json` v2 in place (idempotent, preserves A2-stamped fields, maps legacy
  statuses per D29). `a plan lint` validates plan files and rejects status
  columns in `task.md`. New MCP tools: `state_next` and `task_set`. Agent
  templates (explorer, builder, reviewer, committer) now specify their
  required JSON report output. The state server identifies its session from
  `CLAUDE_CODE_SESSION_ID` and `CLAUDE_PID` in its env.

- **Session registry and identity spine (ADR-018).** Every Claude Code session
  on the machine now self-registers in `~/.agents/sessions/<id>/registration.json`
  with a full identity record (schema, origin, terminal_id, session_id, task_dir,
  agent, repo_key, cwd, pid, transcript_path, tmux coordinates, timestamps).
  A single env pointer (`AGENTS_SESSION_DIR`) replaces per-id env keys. The
  SessionStart hook runs `a session register` to create/update the registration
  and inject one line of `additionalContext` naming the bound task;
  UserPromptSubmit runs `a session touch`; SessionEnd marks the session exited
  (`a session unregister`).
  Global hooks are installed by `install.sh` into `~/.claude/settings.json` with
  a consent-gated diff and a `--no-global-hooks` skip. The MCP state server now
  stamps `binding` and `last_writer` on every state write, resolving identity
  lazily per write. New `a cc` command family launches task-bound tmux sessions
  from a plain shell (`a cc`, `a cc ls`, `a cc attach`, `a cc kill`). ADR-018
  documents the full registry contract; `docs/architecture/README.md` indexes it.

- **`agents-core` library and `a` CLI.** Extracted the state-server logic into a
  plain Node library (`scripts/lib/`) with modules for repo identity (`repoKey`),
  tasks-root resolution, locking (`withLock` with stale-pid reclaim), state store
  (session-scoped temp files fixing the `.tasks.json.tmp` race), task creation
  (atomic NNN under lock), policy resolution (v2 with string-form backward compat),
  session registry (`~/.agents/sessions/`), and a launcher abstraction. Added the
  `a` CLI (`scripts/bin/a`) with `--json` output for hooks, external orchestrators,
  and humans. The MCP state server shrinks to a thin wrapper delegating to the
  library; existing tool names and schemas are unchanged. New MCP tools:
  `task_create` and `repo_policy`. CLI contract test pins every `--json` shape
  with explicit golden objects.

- **Plan summary in phase-review checkpoint.** The phase-review skill
  (`templates/skills/phase-review/SKILL.template.md`) now produces a
  plain-language plan summary — **What it does**, **Risks**, and
  **Customer-facing changes** — before its findings. The Conductor's Step 2b
  plan-approval checkpoint (`templates/agents/conductor.template.md`) presents
  this summary alongside the existing headline, attention bullets, and
  verdict, so a human can understand what the plan does without opening the
  plan file. The summary is also persisted to the plan file under
  `## Plan Review — findings` alongside the tagged findings. Test assertions
  in `tests/test-generate.sh` verify the new literals survive generation.

- **Worktree guidance in global rules.** A "Worktrees for Concurrent Work"
  section was added to `templates/instructions/global.template.md`, the
  only instruction layer that unconditionally applies to all agents in all
  repos. Every agent in every consumer repo now sees the core principle
  (use `git worktree add` for parallel workstreams, not an in-place branch)
  and a short awareness statement tying SessionStart hook context to the
  worktree decision. The action instruction ("ask the user…") is deliberately
  deferred to the per-template layer to avoid double injection.

- **Builder agent now has the worktree-heuristic SessionStart hook.** The
  Builder template (`templates/agents/builder.template.md`) previously had
  zero worktree content and no SessionStart hook. A standalone Builder
  session now receives the branch-aware worktree heuristic on startup, the
  same coverage Conductor and Explorer already had. The template also has a
  "Worktree Awareness" body section with the action instruction: ask the
  user whether to continue on an active branch or create a worktree.

- **Worktree action instructions in Conductor and Explorer templates.**
  The worktree-heuristic hook injects context, but the templates did not
  tell the agent what to do with it. The Conductor template now has an
  action instruction in the Entry Gate section; the Explorer template's
  worktree awareness line now includes the action instruction. All three
  worktree-aware agents (Conductor, Explorer, Builder) now know to ask the
  user when the hook reports an active branch.

- **Courier worktree awareness.** The worktree-heuristic SessionStart hook
  and a "Worktree Awareness" action-instruction section were added to the
  Courier template, closing the same standalone-agent gap Phase 2 fixed for
  Builder, Conductor, and Explorer. A Courier running standalone
  (`claude --agent Courier`) now receives the branch-aware heuristic and
  knows to ask about worktrees instead of creating a branch in-place.

### Deprecated

- **`state.json` (v1)** superseded by `task.json` v2 as the single source of
  truth for task state. `a task migrate` converts v1 → v2 in place
  (idempotent). Existing MCP tools that read/write `state.json` now operate
  on `task.json` with the same call shapes.

### Changed

- **Conductor first action is now `tasks_list` instead of `Glob`.** The
  Conductor's Entry Gate mandated `Glob(".tasks/*/task.md")`, which returned
  empty in worktrees (Claude Code's Glob runs ripgrep without `--follow`).
  The first action is now `mcp__state-manager__tasks_list`, and all four
  normative rules that mandated relative `.tasks/` globs are rewritten to
  use absolute paths under the `task_dir_abs` values returned by the server.

- **Conductor Step 3 always presents the PR-creation checkpoint.** The
  direct-repo auto-push fast path (policy lookup → skip checkpoint) is
  dropped; the checkpoint is unconditional until Phase 4's git policy
  hook restores policy resolution.

- **Courier policy lookup keyed by main root.** The `~/.claude/repo-policies.json`
  lookup now uses `dirname "$(git rev-parse --path-format=absolute
  --git-common-dir)"` (git >= 2.31) instead of `git rev-parse --show-toplevel`,
  which returns the worktree path inside a worktree and misses the policy.

- **Worktree decisions moved to the launcher.** All agent templates and
  global rules now carry one sentence: "Where a session runs is decided by
  whoever launched it; do not create branches or worktrees unless the user
  asks." The previous worktree-decision prose that asked the LLM to judge
  concurrency is removed from Conductor, Builder, Courier, and global rules.

- **State-server `tasks_list` returns `task_dir_abs`.** Each entry now
  includes an absolute `task_dir_abs` field, derived per entry in the
  handler (`path.resolve(projectDir, entry.dir)`) so stale persisted
  indexes written before the field existed don't silently omit it.

- **ADR-017 marked Superseded.** The branch-aware worktree-heuristic hook
  is deleted; ADR-017 points to task 128 for the replacement model.

- **README, AGENTS.md, and cc-quickstart.md updated** to the launcher-decides
  model. The `~/.gitignore` recommendation changed from `.tasks/` (directory
  only) to `.tasks` (also matches symlinks).

- **Worktree heuristic hook suggestion is now repo-agnostic.** The hook
  (`hooks/worktree-heuristic.sh`) now suggests `git worktree add <path> -b
  <branch>` instead of `node scripts/worktree.js add --auto --print-path`,
  which only exists in the agents repo. The new suggestion uses the standard
  git command available in every repo. Test assertions in
  `scripts/test-worktree-heuristic.sh` now verify the hook output contains
  `git worktree add` and does not reference `worktree.js`.

- **Explorer worktree awareness line now references the universal
  `git worktree add` command.** The Explorer template previously referenced
  `npm run worktree -- add` and `a-<agent> worktree`, both of which are
  agents-repo-local. The line now uses `git worktree add <path> -b <branch>`,
  which works in any repo, and includes the action instruction for hook
  context.

### Removed

- **`worktree-heuristic.sh` SessionStart hook deleted.** The hook mutated
  checkouts (a zero-commit branch counted as merged, no fetch, dirty tree
  carried across), fired on `clear|fork`, and asked the LLM to decide about
  concurrency it cannot see. Its test script
  (`scripts/test-worktree-heuristic.sh`) and npm script
  (`test:worktree-heuristic`) are also removed. The hook registration is
  removed from all four agent templates (Conductor, Builder, Explorer,
  Courier). Worktree decisions are now made by whoever launched the session.

- **AGENTS_WORKTREE env var path.** The SessionStart worktree heuristic no
  longer checks `AGENTS_WORKTREE=1` or creates worktrees. The hook now has
  three cases only: no action on main/master, checkout-and-pull on a merged
  branch, or context injection on an active branch. Worktree creation
  remains a manual step via `npm run worktree -- add`. The test case for
  `AGENTS_WORKTREE=1` was removed from `scripts/test-worktree-heuristic.sh`.

### Fixed

- **Session registry phase-2 defects (ADR-018).** (1) The session-register hook
  recorded `process.ppid` — the transient hook shell, which exits immediately —
  as the session pid. It now records `$CLAUDE_PID` (fallback `$PPID`), the
  long-lived claude process.
  (2) `install.sh install` now links `scripts/bin/a` to `~/.local/bin/a`
  (`uninstall` removes it), because the global session hooks invoke `a`;
  previously only the optional `helpers` step linked it. (3) The session
  registry root honors an `AGENTS_SESSIONS_ROOT` env override, and every
  registry-writing test now uses a tmpdir root so tests never touch the real
  `~/.agents/sessions`.

- **Nested-session detection is pointer-based (D28, ADR-018).** Claude Code
  sets `CLAUDE_CODE_CHILD_SESSION=1` in the env of every subprocess it spawns
  (Bash tool shells, hooks, and MCP servers alike), even for a top-level
  session, so the guard that skipped registration when it was set caused
  **no session to ever register** — `~/.agents/sessions/` held only test
  fixtures. Removed every `CLAUDE_CODE_CHILD_SESSION` check from the hooks and
  `scripts/bin/a` (the `agent_id` skip is kept). `register()` now decides
  nested vs. top-level from the `AGENTS_SESSION_DIR` pointer: it binds
  (claims the registration) when the pointer's `session_id` matches,
  or its recorded `pid` is `null`, dead, or equals `$CLAUDE_PID` (the `/clear`
  and crash-restart cases); a live, foreign recorded pid means a nested
  process, which registers under its own session id with `origin: "external"`
  and a `parent_session_id` link, leaving the parent's registration
  untouched. `unregister`/`touch` act only on the caller's own session
  id. `resolveSessionDir` is session-id-aware so the caller's own dir resolves
  correctly whether or not it is the pointer. Hook test fixtures now run with
  `CLAUDE_CODE_CHILD_SESSION=1` and `CLAUDECODE=1` set, and the former "child
  session is skipped" test is replaced with four pointer-based scenarios
  (top-level registers; `/clear` rebinds; nested registers separately; dead pid rebinds).

- **Post-edit-validate hook fails open on a missing ESLint config.** `npx`
  fetches `eslint` on demand, so the existing "wrapped binary missing"
  fail-open did not cover the case where eslint runs but the repo has no
  `eslint.config.*` (this repo validates via `npm test`, not eslint). The hook
  now treats "couldn't find an eslint.config" the same as a missing binary —
  no misleading validation failure is reported.

- **Global hooks consent prompt hung on a TTY.** `install-global-hooks.js`
  read the consent answer with `fs.readFileSync("/dev/stdin", "utf8")`,
  which blocks until EOF. On a TTY the user types `y` + Enter and the read
  never returns (it waits for Ctrl-D), hanging the installer. Replaced with
  `readline.createInterface` + `question()`, which reads exactly one line and
  returns; works for both TTY and piped stdin.

- **`./install.sh --force` did not skip the consent prompt.** `install.sh`
  filtered `--force` out of the args to find the subcommand but never forwarded
  it to `install-global-hooks.js`, so the JS still prompted for consent. The
  flag is now parsed into `FORCE_FLAG` and passed to the JS invocation in
  `install_global_hooks()`, so `./install.sh --force` skips the prompt and
  writes directly. The `--force` flag is documented in the usage/help text.

- **Graphify index builds took 11+ minutes.** The recommended build command
  included `--force`, which bypasses Graphify's incremental manifest gate and
  forces a full re-scan on every staleness-triggered build. Removing `--force`
  enables incremental extraction — only changed files are re-processed,
  reducing build time from minutes to seconds (3s measured on this repo vs
  11+ minutes previously). The README example config, state-server comment,
  and the user-global `~/.agents/config.json` were all updated.

- **Builder spawned with wrong model.** The Conductor template instructed the
  LLM to "use the Builder's default model (sonnet)" when `execution.model` was
  null, causing it to explicitly pass `model: sonnet` — which overrode the
  Builder's frontmatter model and resolved to the session default (GLM 5.3
  Flash) instead of the configured GLM 5.2. The template now says to omit the
  model parameter when `execution.model` is null, letting the Builder's
  frontmatter model apply. The Explorer template's execution-metadata table
  was updated to match (default `null`/omit, not `sonnet`).

- **Conductor still overriding Builder's model via execution metadata.** The
  previous fix only handled the null case — when Explorer wrote `model: sonnet`
  in a phase plan's execution metadata, the Conductor still read it from
  state.json and passed it as a `model` override when spawning Builder,
  overriding the Builder's frontmatter model. The entire `model` field is now
  removed from the execution metadata system: the Explorer no longer writes or
  documents it, the Conductor no longer reads or passes it, and an explicit
  constraint ("NEVER specify a model parameter when spawning Builder") was
  added to the Conductor's constraints. The state-server keeps the
  `execution_model` field for backward compatibility but marks it deprecated.

- **Worktree launcher review fixes.** Three issues from the worktree heuristic
  review: (1) `git pull` failure in the merged-branch path no longer kills the
  script via `set -e` — `|| true` lets failures fall through to `return 0` so
  the agent launches in place; (2) the interactive prompt now checks `[ -t 0 ]`
  before reading stdin — non-TTY stdin (launcher called from a script) skips
  the prompt and launches in place instead of consuming piped input; (3) stale
  "auto-create" worktree-by-default references in the Explorer and Conductor
  agent templates replaced with branch-aware heuristic wording.

- **Session identity spine review fixes (Phase 2).** Three issues from the
  Reviewer pass: (1) `binding.pid` was inconsistent — `claimLease` stamped the
  session's claude pid, but the MCP `writeState` stamped the MCP server's own
  `process.pid`, so any MCP-driven state write overwrote the binding with the
  wrong pid. `writeState` now resolves the pid from the session registration
  (`session.find({session_id}).pid`), matching `claimLease`, and falls back to
  `process.pid` only when no registration is found. (2) CLI contract goldens
  were missing for `session touch --json` (`{touched: <boolean>}`) and
  `cc ls --json` (`{sessions: [...], tmux_sessions: [...]}`); both are now
  pinned. (3) The hook register path now honours the configured session settings.

### Changed

- **Courier research rigor.** The Courier agent now borrows Explorer's
  systematic research practices: a Principles section (Thorough > Fast,
  No Assumptions, Ground claims in evidence, Impact before action), a
  research checklist (trace flow, find patterns, map dependencies, edge
  cases, core questions), and two new Rationalization Prevention rows
  targeting confident-but-unverified claims and requirement interpretation.

- **Courier Vision delegation.** The Courier agent can now spawn the Vision
  subagent (`Task(Vision)`) to read and describe images it cannot see directly,
  matching the Conductor's capability. Courier remains a single-agent workflow
  for all code work; Vision is a read-only sensory extension, not a work
  delegation.

- **Review comment reply + resolution.** Courier and Conductor now reply to
  each PR review comment and resolve the conversation thread after addressing
  it — not just fix the code silently. Replies go through the GitHub REST API
  (`gh api .../pulls/{n}/comments` with `in_reply_to`); threads are resolved
  via the GraphQL `resolveReviewThread` mutation.

- **Task number in delivery report headers.** The Conductor's `📦 Delivered`
  and Builder's `📦 Phase [N]` / `✅ All phases complete` headers now include
  the task number (e.g., `📦 Delivered: Task 042, Phase 1 — add auth`), so
  the user can always see which task a delivery report belongs to.

- **Branch-aware worktree heuristic in a-* launchers.** The launcher no longer
  auto-creates a worktree on every launch from the main checkout. Instead
  `maybe_worktree()` inspects the current branch: on `main`/`master` it
  launches in place; on a branch fully merged to the default remote branch
  it switches to the default, pulls, and launches in place; on an active
  (non-merged) branch it asks the user interactively. A new `worktree`
  keyword (`a-<agent> [continue] [worktree]`, order-independent) forces
  worktree creation, bypassing the heuristic. Replaces the previous
  worktree-by-default behavior.

- **DRY `a-*` launchers.** The five byte-identical launcher scripts are reduced
  to thin wrappers that set `AGENT` and source a new shared core,
  `scripts/bin/_a-common.sh` (provides `current_task`, `agent_file_check`,
  `maybe_worktree`, and `launch`). The `_` prefix keeps it out of install.sh's
  `a-*` glob, so install.sh needed no change. `current_task()` now falls back
  to the main checkout's `.tasks/` when run inside a fresh worktree (which has
  none — it's untracked), mirroring the state server's
  `deriveMainWorktreeRoot()`.

- **Launcher surface: `a-<agent> [continue] [worktree]`.** The launchers are
  now interactive-only — the custom-prompt arm (`a-<agent> "prompt"`) is
  dropped. The two keywords are order-independent: `continue` auto-detects the
  most recent task in `.tasks/`, and the `worktree` keyword forces worktree
  creation.

- **Explorer/Conductor templates: worktree-aware instructions.** The templates
  now tell agents they may be launched inside a linked worktree, that `.tasks/`
  resolves to the repo's main checkout, and that their working directory is the
  worktree root.

- **cc-quickstart launcher docs.** The quickstart's launcher section documents
  the new `a-<agent> [continue] [worktree]` surface and the branch-aware
  heuristic rules.

### Added

- **`worktree.js status` subcommand.** A task-aware worktree overview that
  cross-references `git worktree list` with `.tasks/` entries, showing each
  worktree's branch, associated task (if any), and merge-state flag
  (`active` / `merged (stale)` / `-` for the main checkout).

- **`worktree.js clean` subcommand.** Removes worktrees whose branches have
  been merged (with a `--force` override), so merged-branch worktrees don't
  accumulate.

- **`worktree.js add --print-path` mode.** Prints the bare absolute worktree
  path to stdout for scripted capture (human hints go to stderr), enabling the
  launcher to consume the path programmatically.

- **`worktree.js add` auto-naming: `--task <NNN>` and `--auto`.** `--task <NNN>`
  names the branch `wt/<NNN>-<task-slug>` from the `.tasks/<NNN>-*` directory
  (`wt/<NNN>-unnamed` when absent); `--auto` derives `wt/auto-<timestamp>`.
  Both replace the `<branch>` positional and are mutually exclusive.

- **`scripts/test-worktree.js`.** Test coverage for the worktree.js helper,
  which previously had none.

- **ADR-017.** Architectural decision record for the branch-aware worktree
  launch heuristic in the `a-*` launchers.

- **Vision agent.** A multi-modal subagent that reads an image or screenshot
  and returns a text description of what it shows. Used by non-multi-modal
  parent agents (e.g., Conductor running on a text-only model) that cannot
  process images directly. The Conductor spawns Vision via `Task(Vision)`
  when it encounters a screenshot or image it needs to understand. Uses
  `sonnet` (multi-modal) by default; the parent agent can override to
  `haiku` for simpler images.

- **Per-repo push policy.** A global config file at `~/.claude/repo-policies.json`
  maps repo paths to push behavior. Repos marked `"direct"` push to main
  without creating a PR or feature branch; repos marked `"pr"` use the PR
  workflow. Repos not listed in the file trigger an ask — the agent does not
  assume either behavior. Courier checks this at step 7 (skips CI/review
  steps for direct repos); Conductor auto-selects [Just Push] at its PR
  Creation checkpoint without pausing.

- **Courier Deliberate step.** A new workflow step between Research and
  Implement: the agent considers 2-3 viable approaches, weighs tradeoffs
  (complexity, regression risk, pattern fit), and uses `AskUserQuestion`
  when two or more are genuinely viable. Proceeds autonomously when one
  approach is clearly best. Prevents the agent from committing to the
  first idea that comes to mind. Guarded by a new Rationalization
  Prevention row: "The first approach is fine."

- **Courier agent.** A new agent type for small changes that need structure
  but not the full Conductor orchestration. Invoked directly with `use
  Courier` or `claude --agent Courier`, it researches (Graphify-first),
  implements, verifies, commits, and creates a PR in one pass — no .tasks/
  directory, no subagent spawning, no checkpoint pauses. Uses Sonnet by
  default (configurable via `agents.courier.cc` override). The full
  Conductor workflow remains for multi-phase tasks; Courier is the middle
  ground between raw CC default and full orchestration. Fills best-practice
  gaps from the audit: Stop hook, TDD workflow, context
  hygiene, structured delivery report, exercise-the-change table, CI fix loop
  (max 2 attempts), commit-message length/grouping rules, and an expanded
  rationalization-prevention table.

- **First-class PR creation in the Conductor flow.** Conductor Step 3 now
  pauses at a "PR Creation Ready" checkpoint (AskUserQuestion with [Create PR]
  / [Just Push] / [Skip] / [Abort]), delegates push + PR creation to the
  Committer, verifies CI via Reviewer recon, and handles CI failures via a
  Builder fix loop (max 2 attempts). The Committer gained a "PR Creation"
  section with non-interactive `GH_PROMPT_DISABLED=1 gh pr create --title
  --body-file --head --base` instructions, stdin-pipe multi-line body via
  `printf | --body-file -`, `--fill` auto-derive alternative, `gh auth status`
  / existing-PR checks, and `AskUserQuestion` as an interactive fallback.
  Templates remain company-agnostic — company-specific conventions (task
  links, body format) are delegated to a PR-creation skill via the Skill tool.

- **Test guards 70-75** in `tests/test-generate.sh`: Committer non-interactive
  `gh pr create` instruction, bare-`gh pr create` prohibition, `--body-file`
  stdin-pipe instruction (Test 72), `GH_PROMPT_DISABLED` anti-hang guard
  (Test 72b), `--fill` alternative guard (Test 72c), Conductor PR creation
  checkpoint, company-agnostic template check, and PR-skill name check. **Test
  69** updated for `Skill` + `AskUserQuestion` in the Committer tools list
  (fixes pre-existing mismatch from commit f3cad2d). Tests 28-29 (hook presence)
  removed.

- **Oracle agent.** A read-only deep-reasoning consultant subagent running on
  the Fable model (the smartest available tier). Conductor, Explorer, Builder,
  and Courier call it via `Task(Oracle)` when a problem exceeds their own
  reasoning capacity. Oracle cannot edit files, run commands, or spawn
  subagents — it receives a difficult question with context and returns a
  structured recommendation. The `fable` model tier was added to the generator's
  MODEL_TYPES registry, and the `oracle` alias in `defaults/config.json`
  resolves to `fable` via the alias chain (swappable to another tier without
  template edit). Tests 86-88 guard the alias resolution and generated
  frontmatter; Test 84 (Courier guards) allows `Task(Vision)` and `Task(Oracle)`.

### Changed

- **Builder verification depth floor.** The Conductor's Builder delegation
  prompt (Step 2c) and Builder's "Tried it" delivery-report template now
  require exercising the change per the exercise-the-change table, with unit
  tests alone not counting unless that table says skip. If the change
  genuinely cannot be exercised (e.g. instruction-only changes), the agent
  must say so explicitly. This closes a gap where Builder reported only
  passing unit tests as verification.

- **Delivery report honesty and 🟡 auto-fix.** The Conductor's Step 2d
  "What's left for you" now requires real code-path evidence for "Nothing
  left for you" (or an explicit cannot-be-exercised statement), not just
  automated checks passing. A 🟡-only Reviewer pass is auto-fixed by Builder
  (Builder fixes, re-runs every check, no re-review) before the checkpoint,
  so only 🟡 Builder could not fix reach the user. The checkpoint's
  "Also flagged:" shows the whole carried list and is omitted when the cycle
  fixed every 🟡. The fix-loop trigger now fires on any issue reaching the
  checkpoint, and the max-2 cap explicitly excludes the pre-checkpoint cycle.
  Builder template adds self-fix guidance for quality issues (naming drift,
  missing docstrings, lint/style) to prevent 🟡 surfacing in review.

- **Courier and Conductor now persist until CI is green and reviews are
  addressed.** Both agents previously gave up after 2 CI fix attempts and
  never addressed PR review comments. Courier's Verify CI step now keeps
  fixing until green (5 attempts before stopping), and a new Step 8
  (Address Reviews) checks for unresolved PR review comments and addresses
  each one before reporting done. Conductor's Step 4a (Check Reviews) and
  unified Step 5 (Fix loop — CI or reviews) cycle Builder→Committer→Reviewer
  until both CI and reviews are clear (5 attempts before pausing for user
  intervention). Rationalization Prevention entries added to both agents
  to guard against early-stop excuses.

- **`agents.<name>.cc` accepts custom model strings and aliases.** The CC
  per-agent model override now accepts any string value, not just the tier
  aliases (`opus`, `sonnet`, `haiku`) and `inherit`. A new top-level `aliases`
  map in `~/.agents/config.json` resolves short names to full model strings
  (e.g. `{"aliases": {"glm52": "ai_gateway.models.glm52[1m]"}}`), so
  `agents.builder.cc = "glm52"` emits `model: ai_gateway.models.glm52[1m]`.
  Values that are neither tier aliases nor defined aliases pass through
  verbatim as literal model strings. Tier aliases take precedence over alias
  entries with the same name. Alias chains are followed recursively (e.g.
  `plan → glm52 → ai_gateway.models.glm52[1m]`) with a depth limit
  (`MAX_ALIAS_DEPTH = 10`) as a cycle guard; a chain that exceeds the limit
  emits the original override value. Absent key → byte-identical output, so
  `defaults/config.json` and `generated/` are unchanged.

- **Conductor template simplified.** A Checkpoint Options Reference table now
  consolidates all five checkpoint option sets (Plan Review, Parallel Impl.,
  Impl. Complete, PR Creation, Session Resume) plus the plain-text Task Not
  Found checkpoint in a single scannable location, preventing the observed
  error of mixing option sets across checkpoints. The First Action Protocol
  now explicitly says "Do NOT ask the user whether to create a task — create
  it," closing the gap where the Conductor applied the resume-case "Ask the
  user" pattern to new-task creation. Project_dir guidance condensed from 18
  to 7 lines and Resume Flow from 49 to 28 lines (net -32 lines), preserving
  all six project_dir rules, all six Resume Flow steps, the emoji-to-status
  mapping, and the session-independence note. Two new Test 35 guards verify
  the checkpoint table heading and the "just create it" instruction.

### Removed

- **Write-guard PreToolUse hook (`hooks/write-guard.sh`).** The shared
  shell-write-deny hook — previously wired into the Reviewer and Committer
  agent frontmatter — has been removed entirely. The script, its unit tests
  (`tests/test-write-guard.sh`), hook registrations in agent templates,
  `install.sh` hook verification, and all template/test/doc references have
  been deleted. The Committer's prompt-level "NEVER author or edit a file
  through the shell" prohibition remains (it does not depend on the
  write-guard). The Committer's PR-creation instructions use `printf |
  --body-file -` (stdin pipe) instead of heredocs for multi-line PR body
  content, avoiding the 5-line terminal limit.

- **Skill tool access for Builder, Committer, and Reviewer subagents.**
  Added `Skill` to the `tools:` list in all three agent templates so they
  can invoke skills (e.g. `/pr:create`, `/testing`) at runtime via the
  Skill tool, instead of only receiving pre-loaded instructions via the
  `skills:` frontmatter field.

- **Persistent agent memory** for Conductor only. Conductor accumulates
  project knowledge across sessions via `memory: project` frontmatter.
  A single MEMORY.md seed file (under `templates/agents/memory/conductor/`)
  provides initial project knowledge — build commands, codebase patterns,
  review priorities, and workflow conventions — all consolidated in one
  file. Conductor curates its own memory at runtime. Memory files are
  project-scoped and personal (not shared via git). Subagents (Explorer, Builder,
  Reviewer, Committer) do not carry project memory.

- **Prompt cache TTL** (`experimental: cacheTtl: "1h"`) on Explorer,
  Builder, and Reviewer — the three most-spawned agents. Keeps prompt
  cache warm for up to 1 hour between spawns, reducing the cold-start
  token tax for frequently-spawned agents.

- **State-manager MCP tools** `memory_seed` and `memory_status` for
  project-scoped agent memory seeding. `memory_seed` copies MEMORY.md
  seed files from the AGENTS repo's `templates/agents/memory/` to the
  project's `.claude/agent-memory/` directory with create-if-not-exists
  behavior (preserves agent-curated memory). `memory_status` reports
  whether memory is seeded. Agent directories are discovered dynamically.

- **State-manager MCP tool** `workspace_init` — combined initialization
  that refreshes the code-intelligence index (same logic as
  `code_index_build`, staleness-guarded) and seeds agent memory (same
  logic as `memory_seed`, create-if-not-exists) in a single call.
  Idempotent: safe to call repeatedly with no side effects when
  everything is already up to date. The Conductor previously called
  `workspace_init` at task start and on resume; this is now handled
  automatically by the SessionStart hook (see below).

- **SessionStart hook** (`hooks/workspace-init.sh`) on the Conductor —
  fires automatically when a session begins or resumes, seeding agent
  memory files (create-if-not-exists from installed seed sources) and
  refreshing the code-intelligence index (staleness-guarded, same logic
  as `code_index_build`). The Conductor template no longer calls
  `workspace_init` manually in Step 1 or the Resume Flow — the hook
  handles both. `install.sh` now copies memory seed files to
  `~/.claude/agents/memory/` (the hook's seed source) alongside the hook
  scripts. The hook always exits 0 — it never blocks session start.

### Changed

- **Conductor action routing** — selection guidance now routes command-running ACTIONS (trigger runs, deploy, operate) to Builder, not Reviewer; Reviewer bullet narrowed to explicitly read-only recon/observation. Capabilities table Builder "Primary Use" and "Use each agent" section updated consistently. Rationalization Prevention table and Detour Recovery updated to distinguish read-only shell (Reviewer) from shell actions (Builder). Test 76 added to `tests/test-generate.sh`.
- **Explorer read-only Bash access with PreToolUse write-guard hook; Reviewer recon mode removed** — Explorer now has read-only shell access for recon (git history, log inspection, process state); `Bash` added to `cc.tools`, removed from `disallowedTools`. A new `PreToolUse` write-guard hook (`hooks/write-guard.sh`) is wired into Explorer's `cc:` frontmatter (`matcher: "Bash"`) to hard-enforce read-only shell — it denies file-write primitives (redirection, `tee`, `sed -i`, `touch`, `dd of=`, heredoc-to-file, `python -c`/`perl -e`/`node -e` writes, curl/wget download-to-file, in-place editors) while allowing read-only commands, complementing the prose constraint (defense-in-depth). Conductor selection guidance routes shell-based recon to Explorer (not Reviewer); Reviewer bullet narrowed to verification only. Reviewer template recon mode removed — Reviewer is purely verification (recon no longer routed to Reviewer; Step 3 CI status check remains as a verification task). Capabilities table updated: Explorer Terminal ❌ → ✅. "Use each agent", Rationalization Prevention, and Detour Recovery updated consistently. `install.sh` `check_hooks_scripts()` updated to verify `write-guard.sh`. Test 77 added to `tests/test-generate.sh`; `tests/test-write-guard.sh` added for hook unit tests.
- **`.gitignore`** updated to allow `.claude/settings.json` to be
  git-tracked (previously `.claude/` was entirely ignored).
  `.claude/settings.local.json` and other `.claude/` contents (including
  `.claude/agent-memory/`) remain ignored. Recommended settings
  (bashOutputMaxChars, taskOutputMaxChars, effortLevel, respectGitignore)
  are now shared via git.
- **`install.sh`** now adds `.claude/agent-memory/` to the user's global
  gitignore (alongside `.tasks/`), ensuring agent memory is never
  committed in any repo.
- **State-manager MCP** now provides `memory_seed` and `memory_status`
  tools for project-scoped agent memory seeding. `memory_seed` copies seed
  files from the AGENTS repo's `templates/agents/memory/` to the project's
  `.claude/agent-memory/` directory (create-if-not-exists, preserves
  agent-curated memory). `memory_status` checks whether memory is seeded.
  `install.sh` no longer handles memory seeding — the MCP server is the
  correct architectural home because it already resolves project root and
  handles worktree rollup.
- **`AGENTS.md`** updated to reflect that `.claude/settings.json` is now
  shared via git (previously documented as local-only).
- **Comment/docstring discipline + orchestration-transient ban**
  (`templates/instructions/global.template.md`, documentation skill,
  python/typescript/golang rules, builder/reviewer/conductor templates,
  `hooks/post-edit-validate.sh`, `hooks/write-guard.sh`, tests) — the global
  Documentation Standards now default to **no comments**: code reads by
  itself, a comment is written only when the code cannot say it, and
  docstrings appear only where the contract is non-obvious from name and
  types. Shipped code and docs must never reference orchestration-transient
  state (task numbers, phase IDs, `.tasks/` paths, session vocabulary); cite
  the durable artifact (issue, ADR, commit) instead. The documentation skill
  drops its every-code-change comment cadence and comment-encouraging
  guidance; the Reviewer stops red-flagging missing docstrings and now flags
  comment noise and transient references (with a mechanical rg sweep over
  changed code files); the Conductor's 2e doc prompt scopes docstrings to
  non-obvious contracts and drops a dead skill-load instruction. A new
  PostToolUse transient-leak check in `post-edit-validate.sh` flags the four
  narrow patterns in code files as non-blocking additionalContext, and the
  hook now fails open when an npx-wrapped validator binary is missing.
  Test 66 guards the phrases through generation; hook behavior is covered in
  `tests/test-quality-gates.sh`.
- **ADR default-skip bar** (`templates/skills/consolidate-task/SKILL.template.md`,
  `templates/agents/conductor.template.md`, `tests/test-generate.sh`) —
  consolidation now defaults to **no ADR**. Creating one requires all three
  strict criteria (cross-cutting, not derivable from code + README,
  new-or-reversing); elastic triggers are removed. The ADR format is slimmed
  (no Implementation Phases table, at most one code snippet, required
  Alternatives Considered, target 40-60 lines). The Conductor's 2e.5
  consolidation prompt now evaluates first — the default is skip — and
  "ADR skipped: [criterion]" is a first-class reported outcome. Test 65
  guards the phrases through generation. (Task 114 Phase 1; entry backfilled
  here — it was missing from the Phase 1 commit.)
- **Testing-skill adherence mechanics** (`templates/agents/builder.template.md`,
  `templates/agents/explorer.template.md`, `templates/agents/reviewer.template.md`,
  `templates/agents/conductor.template.md`, phase-review skill, `tests/test-generate.sh`) —
  the testing skill's quality bar now reaches every stage that needs it. The
  `skills:` frontmatter preloads skill content into a subagent's context at spawn;
  an instruction to "load" a skill the agent has no Skill tool for is a dead letter.
  Builder is now told the testing skill is preloaded and must apply its 5-question
  Self-Test to every test — writing the behavioral test where a planned one fails
  it (the plan's test list is a floor, not the bar). Explorer's `## Tests`
  requirement inlines a compact test-quality core (behaviors not methods, mocks
  only at boundaries, no mirror tests, failing-test-first) instead of pointing at
  a skill it cannot load. The Reviewer now preloads the testing skill
  (`skills: [critic, security-review, testing]`), its Tests checklist cites the
  Self-Test explicitly, and Step 4.5 drops the false "not preloaded / load on
  demand" framing along with the unreachable /tech-debt and /documentation rows.
  The phase-review skill flags weak planned tests (mirror methods, mocked
  internals, no behavioral assertions) as Medium findings. The Conductor's 2c
  prompt adds "tests that fail the Self-Test do not count as coverage", and its
  2a.2 plan-review prompt adds a conditional read of the phase-review skill file
  (Phase 1's 2e.5 pattern). Test 67 guards the phrases through generation.
- **Conversational and report verbosity cuts** (`templates/instructions/global.template.md`,
  builder/reviewer/committer templates, `tests/test-generate.sh`) — agents now
  answer instead of announcing. The global Communication rule replaces
  "Be concise; skip preambles" with an answer-don't-announce rule: no preamble
  blocks, no restating the plan or question back, no progress narration —
  speak when there is a decision, a blocker, or the answer. Builder's opening
  ceremony (the "Working on:" phase-status table and the "I've reviewed the
  plan" restatement block) collapses to a one-line opener naming the phase and
  its plan path. Reviewer opens with no ceremony (a one-line ask only when the
  review target is unclear), its Step 1.5 context summary is capped at two
  lines and shown only for interactive reviews (skipped when spawned by
  another agent), and its output format omits empty sections — a small change
  is Status + Issues + Recommendation, not six sections — with Status and the
  verification-audit outcome never omitted. Committer's preamble and
  commit-structure note are each one line. Evidence and verification-output
  requirements are untouched: only ceremony is cut. Test 68 guards the
  phrases through generation.
- **Agent role separation — Committer makes no edits; Conductor prefers
  Builder/Explorer and uses Committer/Reviewer only for their narrow purposes**
  (`templates/agents/committer.template.md`, `templates/agents/conductor.template.md`,
  `tests/test-generate.sh`) — the Committer loses all file-edit capabilities:
  `Edit` is removed from its `tools` and added to `disallowedTools`, the File
  Edit Constraint is rewritten to "may NOT edit any files," the task-status
  step is removed, and the write-guard hook stays as defense-in-depth. The
  Conductor's Agent Capabilities table now shows the Committer with ❌ file
  edits; its step 2f no longer tells the Committer to update `task.md` to ✅
  Done — that trivial status flip is delegated to a lightweight `model: haiku`
  Explorer spawn — and its Selection guidance states that Committer/Reviewer
  are only for their narrow purposes while Builder/Explorer are preferred for
  building and research/planning. Builder editing `.tasks/` (e.g., the 2c "🔄
  In Progress" update) is deliberately preserved. Test 69 guards the
  role-separation phrases through generation. (Task 115; Phase 1 commits
  162c136, 425b08d — entry backfilled here alongside the Phase 3 test.)

### Fixed

- **Courier Vision instruction.** Moved from the Verify section (buried inside the Exercise the Change subsection) to a dedicated `## Vision for Images` section before the workflow; changed trigger from self-referential ("any image you cannot see directly") to external ("when the user pastes or references"); added file-path guidance.

### Changed

- **Branch-aware worktree heuristic moved to SessionStart hook.** The
  heuristic now runs as a `hooks/worktree-heuristic.sh` SessionStart hook
  that fires before the agent begins reasoning, regardless of launch method
  (direct `claude --agent` or `a-*` wrapper). On an active branch it injects
  context telling the agent to ask the user; `AGENTS_WORKTREE=1` forces
  worktree creation. Replaces the launcher-based `maybe_worktree()` approach.

### Reverted

- **`a-*` launchers restored to standalone scripts.** The DRY refactor
  (`_a-common.sh` shared core, thin wrappers) and the `worktree` keyword are
  reverted. The launchers are standalone scripts with a 3-mode surface:
  `a-<agent>`, `a-<agent> continue`, `a-<agent> "prompt"`. `scripts/bin/_a-common.sh`
  is deleted.

### Added

- **`hooks/worktree-heuristic.sh`.** SessionStart hook that implements the
  branch-aware worktree heuristic. Installed to `~/.claude/hooks/` by
  `install.sh`. Referenced in the Conductor and Explorer agent frontmatter.

- **`scripts/test-worktree-heuristic.sh`.** Test script covering the four
  branch cases (main, active, merged, `AGENTS_WORKTREE=1`) plus in-worktree
  and non-git guards. Wired as `npm run test:worktree-heuristic`.

### Added

- Checkmarks and notes tables; derived `task_status`, `session_state`,
  `current_phase`, `advice`, `landing` and `data_version` in `a ls --json`, and
  every live session on its own row; the `waived` choice with its `gate`, and a
  gate on task-level answers; task-level decisions and notes; three rendered
  task.md blocks with a golden test; one events row per verb; `last_land` in
  `a task read`; doctor warnings while a task's notes sit outside its central
  folder or in a worktree's `.tasks/`, and `a worktree clean` keeps such a
  worktree.
- **`a ls --json` serves PAV's fields, every value from the database** (no fs
  walk, no git, no `gh` — the timing test's stubs record zero calls): top-level
  `repos` (every repos-table row `{repo_key, main_root}` in `ord, key` order,
  task-less repos included) and `ended_sessions` (rows ended within 24 hours of
  `generated_at`, newest first, unbound rows included); per task
  `phases_checked`/`phases_total` (a checkmark or a skip decision counts as
  checked; 0/0 on a zero-phase task) and `resumable` (the newest ended
  Conductor/Courier session `{session_id, agent, ended_at, cwd}`, or null, no
  liveness condition); per session `origin` (the registration word
  `external`/`cli`/`dispatch`, not the repo_key's path) and `main_root` (its
  repo's row, null when there is none). The text output is unchanged.

### Changed

- Schema v2 with automatic migration and a checked `agents.db.v1.bak` (a
  stamped name when an interrupted attempt left one); only the installed
  engine migrates `~/.agents/agents.db`.
- For active, all-checked tasks on direct repos, the migration takes stored
  landing commits on base and finds commits the task's own `task.md`/`state.md`
  names under a `Commit:`, `Commits:` or `Committed:` label that are on base;
  `a task import --apply --confirm-recorded "<words>"` records the latter as
  landings after the owner confirms the list, with his words as a `finalize`
  answer on each task; `a task close --batch <unresolved.json> --quote
  "<words>"` closes the remaining unresolved tasks on the owner's word.
- The `repos` table is the one repos store; `a task close` no longer stamps a
  task's disposition on its repo.
- The database is always on and is the one source; a task's folder is its one
  home.
- New tasks default to `approvals: none`: the agent judges each gate and records
  a `waived` decision for each gate it does not ask; `ask` is the opt-in.
- `a task import --apply` folds repo-local `.tasks/<dir>` leftovers into the
  central folder (conflicts suffixed `.repo-local`), moves what remains of each
  checkout's `.tasks`, the worktree links into it and every `task.json` into one
  trash bundle with a manifest and `undo.sh`; new tasks write their Markdown
  only centrally and worktrees get no `.tasks` link.
- Plan presence is read from `plan/phase-<id>[-slug].md`, and approval follows
  the plan body's hash, so appended evidence and ticks keep it approved.
- `a ls --json` reads the index and a per-fact cache: 4.8 s → under 200 ms with
  a warm cache (200-task fixture); the first read after a commit or fetch
  re-runs git for that tree only; it drops `status`, `landed_sha` and
  `files_dir`.
- A task is done only when its landing is shown (a recorded push first, then a
  merged PR over a non-empty range, rebase or squash; migrated stored and
  confirmed recorded landings included), never by ancestry alone.
- Check versus build counts commits since a decision, checkmark or landing,
  never a file mtime.
- `a tasks sweep` uses the derived done predicate with a 3-day grace and lists
  unresolved landings.
- `a land` holds, under `ask`, only phases checked since the last land.
- Task numbers come from the database and the central folder.
- `task_read` returns the derived structure and `note` appends.

### Removed

- `task.json` writes and reads; `tasks.status`, `doc`, `updated`, `files_dir`,
  `next_json`, `awaiting`; phase status, plan_path, landed_sha, started and
  completed; the `runs`, `reports` and `checkpoints` tables; v1 state.json
  migration and `ensureMigrated`; `store.js`; repo-local task folders and the
  worktree `.tasks` link; the manifest-overlap checks; `start_sha`;
  `index.json`, `hasLocalTasks` and `enumerateReposWithTasks`.

### Fixed

- **The mixed-roots refusal.** An `a task import --apply` with only `AGENTS_DB`
  set (no `AGENTS_TASKS_ROOT`/`AGENTS_SESSIONS_ROOT`) refuses (exit 2,
  `mixed roots`) instead of moving the home tasks root's `task.json` files into
  the home trash; the import's file moves obey the sandbox guard, so a
  `task.json` or `index.json` behind a symlink out of the root lists
  `outside sandbox` and never moves.
- **`a ls <task>` and `a task read` use the task's own repo, never the cwd's.**
  An absolute task dir is placed by its row and answered by its repo's
  `main_root` (no git spawn on the caller's checkout); a relative name stays
  scoped to the cwd's repo.
- **The bound-session count comes from the sessions table**, never a
  registration-directory walk — a per-task walk cost 9.4 s against the
  populated real registration root (~900 × 40 KB).
- **The `a ls` timing budgets.** The fixture's assertions are CPU medians
  (user+sys) over the populated registration-root seed — under 300 ms for the
  default list, under 500 ms for `--all`; the real-data budgets (default
  200 ms, `--all` 500 ms, wall, warm median) hold — 170/370 ms median measured
  on a copy of the live tree with the 907 registrations in place.
- **`a task close --task-dir` takes its repo from the task's row, never the
  cwd's.** The single close resolves the row by the absolute task dir (as
  `a task read` does), takes `repo_key` and `main_root` from the row and the
  repos table (as the batch close does), and refuses `not_found` (exit 4) when
  the dir has no row; the cwd only resolves a relative name.
- **A row whose folder is gone closes.** The close archives the row alone —
  disposition `archived`, no rename, no `task.md` export, no folder created
  anywhere — and says so: `action: "archive"`, `archivePath: null`,
  `folder: "missing"`.

### Removed

- **Company-private repo names leave the tracked tree.** The corpus fixture
  that modelled a private repo's task is renamed to the generic `research-197`
  (name, title, worktree path and variant, with its corpus test), the two
  comments citing a private checkout and a private repo's task drop the names,
  and a historical entry keeps its finding as "another repo". What remains is
  deliberate: PAV — the owner's personal consumer UI, not a company repo —
  stays by the owner's call, and the README now says what it is once, at its
  first mention.

### Fixed

- **The CLI-contract suite can no longer run `a doctor --clean` over the real
  worktrees root.** The suite isolated its sessions and tasks roots but not its
  config, so a bare `npm test` (or any direct `node scripts/test-cli-contract.js`)
  left the CLI's config fallback — the real `~/.agents/config.json` — in charge of
  `worktrees_root`, and the suite's `doctor --clean` removed every clean, merged
  worktree under the real `~/.agents/worktrees` (13 real worktrees lost that way,
  every receipt reading "a doctor --clean", and the suite's own receipts polluting
  `~/.agents/worktrees/contract-repo/.removed`). The suite now writes a temp config
  — `worktrees_root` under its own tmp base — at the top of the file, wired for
  every call it makes; check.sh's pool driver already isolated each suite this
  way, which is why only a bare runner leaked. Every other suite that runs a
  worktree-removing path was audited and already isolates the root (a temp
  config or a temp HOME). The new test-worktree-root-isolation suite pins the
  isolation three ways: the leak reproduced safely on decoy worktrees under a
  sandbox HOME whose config points at a decoy root (the unisolated env removes
  them and lands its receipts there), the isolated shape (decoys survive,
  receipts land under the temp root), and the wiring itself (the suite that
  runs `doctor --clean` sets `AGENTS_CONFIG_PATH` suite-wide; every other suite
  exercising a removal path isolates the config or HOME) — with a probe that
  proves the resolved root sits inside the run's sandbox before any `--clean`
  child is allowed to run.

### Changed

- **The battery's right-to-exist audit lands: 77 duplicate assertions merge
  into their owners — every remaining check keeps its place in the tree and in
  the full-coverage run; the audit itself gates nothing (the timing rung below
  is the battery's one owner-approved gate).** Engine-wait's ten negative windows become three class-windows
  (unwatched-decides, excluded-origin sessions, home-task: every member change
  lands inside one armed window — silence through the set is silence through
  each member, and each class was planted with a regression to prove the merged
  window still catches it) and its five child lifecycles become three. The
  worktree teardown state machine stays owned by worktree's own matrix, with
  every door — doctor's clean, land's reap, the task close, setup's runner, the
  start sweep — keeping exactly its own delta row. The env-copy, .tasks-symlink
  and heal re-reads fold into worktree and checkout-env; roster's zmx-timeout
  degradation proves through one door plus the placement row; the near-dupes
  (pane-send's S4, db's A17, db-import's second refusal door, start-setup's
  shared rollback rows, launch's duplicated capture probe) each keep their
  stronger instance. The count guard is re-baselined on exact patterns across
  all three assertion idioms — the old guard was blind to 174 mid-line `ok()`
  calls and went stale by +90 at land time — 2,612 sites over 57 suites,
  the guard re-runs as the last step before every commit. Doctor's drift legs share one config-built world
  and the install suites chain HOMEs within their families (count-neutral).
  The rebuilt battery at the default pool of 7: 57 suites, fails=0, guard
  hits=0, 117.65 s and 118.26 s back-to-back (+0.5%) at a 1-min ambient of
  7-13 — inside the audit's 112-122 s bracket on a machine whose quiet floor
  that day never opened. What the fat set guarded that the keep set does not,
  stated honestly: per-door outcome-level certainty — a regression specific to
  one door's wiring now fails at that door's delta row, one step shallower,
  instead of at the full outcome, and localizes one level less precisely.

- **The two wait-shaped suites move behind the timing gate — the owner-approved
  rung: landings get the faster battery, full coverage stays one command away.**
  Engine-wait (the coordinator poll's wake windows and child lifecycles) and
  pane-send (the send path's chunking, verify polls, refusals and paste streams)
  no-op behind `AGENTS_TEST_TIMING` in the default run: `zsh scripts/check.sh`
  still launches them, each prints its gate notice (naming the unlock command)
  and passes in under a second, while `AGENTS_TEST_TIMING=1 zsh scripts/check.sh`
  runs every check in full — a strict superset of the old default, since the
  load-sensitive assertions already gated inside ls-timing, derive and roster
  fire under it too. Gating pre-empts, never deletes: the count guard still
  reads 2,612 sites over 57 suites, the pool, belts, per-suite temp roots and
  the launch-order table are untouched, and a named run (`zsh scripts/check.sh
  engine-wait`) no-ops with the notice unless the gate is set — the ls-timing
  precedent. The default battery's walls on the build day — whose ambient
  (1-min load 8-18: crowdstrike bursting over the standing backend and session
  stack) never opened the quiet window — read 115.95 s at the best ambient and
  154.70/157.18 s back-to-back (+1.6 %) at a mid-band one, every run green with
  guard hits 0 at pool 7; the best-ambient sample sits inside the landed-table
  model band (~109-118 s at the measured C_eff(7) of 1.92-2.09), above the
  plan's 95-112 s figure, which was computed from the audit's modeled serial
  sum (~355 s) rather than the landed table's ~389 s.

- **A failed alias-equality row now names the byte that differs.** The verbs
  suite's V6 compares `a l --json` with `a ls --json` byte for byte, but its
  failure message carried only the two exit codes — a one-off storm-day failure
  (ambient 1-min ~22) left no evidence of which line diverged, and the flake
  stayed unreproduced across 55 isolated pair probes and 7 solo suite runs
  under storms to load 34, plus 6 green battery runs. The message now prints
  the first differing line or the stderr pair, so the next occurrence carries
  its own cause; the comparison itself is unchanged.

### Removed

- **77 duplicate assertions (≈3% of 2,689), each owner-approved and each named:**
  engine-wait's W2/W3/W4b/W5b/W8/W9/W10/W11 negative windows, W21/W24's
  stillRunning rows and W15/W16 (the weaker child-kill shapes); worktree's
  T21 stay-rule overlap rows, T22 sweep/reap/forced door-repetition rows and
  T27's per-door receipt pair-proofs; doctor's OC5c/OC5f marker rows and
  OC5e's receipt-shape and event rows; land's LC13b/c survival rows; task's
  kept-close outcome rows; setup's SU5 marker/dir/branch rows and SU6's
  kept-outcome row; start-sweep's ST29 teardown, mark and receipt-content
  rows; start's ST1v env-content re-reads and ST5's symlink rows; resume's
  ST28 symlink rows and ST31/ST31b copy-back rows; launch's duplicated
  capture probe, start-door cleanup block, pickup file-shape rows and the
  launch-nested CLAUDE_CODE_ overlap; roster's L-ZMX2 (its placement row folds
  into L-ZMX); pane-send's S4; db's A17 interrupted-migration block;
  db-import's second refusal door's names-mixed-roots and changes-nothing
  rows; start-setup's ST30dp scenario-2 belt-verify and rollback-outcome
  repeats.

### Fixed

- **Four load-tight windows that false-failed loaded batteries.** The ST30
  pending/marker polls' 10 s caps become 30 s (flake 749: a loaded start-setup
  once tripped the cap mid-bootstrap; the never-dropped latch now fails bounded
  at ~30 s, the dropped one still ends in one 0.1 s step). `zmxAvailable`'s 5 s
  budget becomes 30 s (a healthy zmx's `--version` was observed past 5 s at
  width — a false "not installed" row, twice; a missing zmx still fails
  instantly at ENOENT). The repo identity probe's 2 s quick-fall becomes 10 s
  with a scenario knob: the first caller for a repo that lost the 2 s probe
  under load minted the path-hash key and wrote it into the row and every task,
  while every later caller with a live probe read the origin slug — two
  identities for one repo, "No task NNN" refusals across a twin battery — and
  waiting out the load keeps every caller on the same form, with the
  recorded-row fall still proven (at a knobbled 300 ms). Engine-wait's
  observation budgets (child discovery 15→30 s, wakes 3x) and the zmx list
  knobs around start's parse block and the setup suite — all upper bounds that
  return the moment the event lands, so a quiet run pays nothing and a twin
  battery's spawn storm cannot false-fail a wake that did happen.

## [3.0.0] - 2026-09-10

### Removed

- **Copilot support dropped entirely.** The framework now generates Claude
  Code agents, skills, and rules only. The `copilot` generation pipeline,
  Copilot-specific model types (GPT, GPT-5.6 Terra/Sol), Copilot tier
  fallback arrays, `COPILOT-ONLY`/`CC-ONLY` body directives, and the
  `copilot:` template frontmatter section have all been removed from
  `scripts/generate.js` and all template files. The `generated/copilot/`
  directory is deleted. `install.sh` no longer installs to `~/.copilot/` or
  IntelliJ paths. `scripts/configure-vscode-settings.js` is deleted. This
  is a breaking change — users relying on Copilot output must stay on v2.x.

- **Non-Claude model types removed.** `gpt`, `gpt-terra`, `gpt-sol` model
  types and the `gptVariant()` factory are removed from `MODEL_TYPES`. The
  `agents.<name>.copilot` config key is removed. Claude Code's
  `agents.<name>.cc` override key is unaffected.

- **`COPILOT-ONLY` and `CC-ONLY` body directives removed.** Template
  bodies no longer use conditional platform directives. All body content
  is shared (there is only one platform). The `SHARED` directive is also
  removed.

- **VS Code settings auto-configuration removed.**
  `scripts/configure-vscode-settings.js` is deleted. VS Code users no
  longer get automatic `chat.agentFilesLocations` /
  `chat.instructionsFilesLocations` configuration.

- **IntelliJ support removed.** `install.sh` no longer copies global
  instructions to `~/.config/github-copilot/intellij/`.

- **`docs/sources/awesome-copilot/` removed.** External Copilot pattern
  source material is no longer included.

### Changed

- **Major version bump to 3.0.0** — reflecting the breaking change of
  dropping Copilot support.
- **`package.json` description** updated to "Agentic coding framework for
  Claude Code".
- **`Makefile` simplified** — `copilot` target removed; `all` now depends
  on `cc` only.
- **Template format retains platform sections** — the `cc:` frontmatter
  section stays as the only platform section, keeping the architecture
  extensible for a future open-source Claude Code alternative.

### Added

- **Architecture addenda** — affected ADRs (001, 005, 009, 013, 014, 015)
  now note that Copilot support was dropped in 3.0.0.

## [Unreleased]

### Changed

- Explorer closes a phase-plan return with a plain-language headline and a
  `Worth your attention:` block held to architecture/tech-debt/risk/UX, so the plan
  checkpoint is readable without opening the plan.
- `phase-review` (Mode 1) now persists its full tagged findings to the reviewed phase
  plan under `## Plan Review — findings`, narrowing — not lifting — its write ban.
- Conductor's two checkpoints are plain prose. Step 2b gains a format it never had —
  Explorer's headline, its `Worth your attention:` bullets, the verdict with a count of
  the Medium/Low findings already recorded in the phase plan, and the plan path. Step 2d
  keeps its three fields and drops the quoting framing. Block quotes, italics-as-quoting
  and `(verbatim)` labels are gone; the guarantee they stood for is restated as
  **selection, not generation** — Conductor may drop a subagent's sentences, never
  rewrite one, never add one the subagent did not write.
- High plan-review findings and 🔴 review issues never collapse at a checkpoint; Medium
  and Low collapse to a count plus the plan path that now holds them. 🟡 issues still
  surface in full — Reviewer is write-locked, so a collapsed 🟡 would be a lost one, and
  they are what the [Fix Issues] / [Commit Anyway] choice turns on.
- **`consolidate-task` widened from ADR-only to two outputs** — the
  architectural record for future developers and the process-learnings
  instruction delta for future agents, from the same pass. Triggers now
  include 'retrospective', 'what did we learn', 'compound learnings'.
  Conductor's 2e.5 subagent prompt asks for both and its return contract adds
  "process learnings: N proposals, or none"; under Fast Path Mode proposals
  are deferred unapplied to the final Delivery Report instead of pausing
  mid-run.
- **Navigation order in the four Tool Preference blocks** (builder, explorer,
  researcher, reviewer templates) is now Graphify → LSP → `Grep`/`Glob`,
  config-injected via `{{MCP_GUIDANCE}}` rather than hardcoded, matching
  `~/.claude/CLAUDE.md`'s override.
- **Agentic manual testing — Builder exercises the change, Reviewer audits it**
  (builder/reviewer/conductor/explorer templates, `testing` skill). Builder's
  "do NOT execute manual steps" prohibition is reversed: it now runs the changed
  code, pastes the real command and output, fixes findings with red/green TDD,
  and persists the evidence to the phase plan's `## Verification Evidence`. The
  delivery report's `Try it:` field becomes **`Tried it:`** — what the agent
  actually ran and observed, then how a human can repeat it. Reviewer no longer
  performs first-pass functional verification; it audits Builder's evidence and
  re-runs only what is missing, implausible, or contradicted by the diff.
  Explorer's Demo Statement and manual verification steps must now be
  agent-executable or explicitly flagged as human-only.
- **Explorer taught no-Bash recon** (`explorer.template.md`) — the no-shell
  prohibition now also covers obtaining a shell by delegation, and a new
  CC-only recipe explains getting file lists/counts via `Glob`/`Grep
  output_mode: count` instead of `git ls-files`/`wc`.
- **Conductor's comms are succinct by default** — it quotes subagent output
  instead of re-summarizing it, at every surface (checkpoints, status
  summaries, phase announcements). The delivery report is now **three things**
  — what changed (user impact, high level), what the agent tried and observed,
  and what's left for the user — quoted from Builder's own report. Satellite
  questions (open clarifications, resume
  flags/continue) now ride inside the nearest mandatory checkpoint instead of
  taking their own round trip.
- **Plan review is capped at one pass per phase plan** (`conductor.template.md`,
  `explorer.template.md`, `phase-review` skill) — the review spawns exactly once;
  its findings are tagged High/Medium/Low against objective criteria and the
  verdict is computed from the tags (one or more High → `BLOCKING`, always), not
  left to the reviewing agent's discretion. On `APPROVED`/`APPROVED WITH
  SUGGESTIONS` the phase is marked reviewed; on `BLOCKING` Conductor escalates to
  the human verbatim instead of re-reviewing. Plan Only mode now plans one phase
  per request instead of rolling on into the backlog. Justified by directly
  measured waste (a 4-pass review cascade costing 23.7 min / 114,707 tokens, and
  a fully-planned-but-unbuilt phase costing 50.4 min / 218,850 tokens), not by
  any model-leniency argument.
- **Reviewer's findings are now tagged 🔴/🟡 against objective criteria rather than confidence bands; Conductor skips the *fix's* re-review when pass 1 raised no 🔴** — auto-applied, overridable with "review this properly" (phase-scoped), untagged issues counting as 🔴. Evidence: 11 of 13 re-reviews clean, both exceptions followed a 🔴. The first review pass on every phase is unchanged.
- **The `[Fix] [Skip] [Abort]` question folds into the Phase Implemented checkpoint** as `[Fix Issues]` / `[Commit Anyway]` / `[Abort]`; the max-2 fix-attempt cap and its error escalation are unchanged. This half is a preference for fewer gates, not a measured change.
- **Reviewer is now this system's read-only shell, with recon as an explicitly-labelled mode.** ~30% of Reviewer invocations were not reviews; of that, ~23% (54/231) genuinely need a shell and now get a reduced, ceremony-free recon protocol instead of a full review — a cost reduction, not an elimination. The remaining ~7% (16/231) that Conductor/Explorer could do without a shell is *not* the justification for this change, and is the same order as the deferred Rec 6 (8.0%). **This is a volume count and the saving is unquantified.** Conductor's Selection guidance routes a shell-needing question to Reviewer prompted with `Recon (not a review):`, and a `.tasks/`-answerable question to itself; Detour Recovery's "address it" now follows this rule. Conductor's own recon ceiling is stated (`.tasks/` only) and **no permission was widened**. The Explorer-shell-by-delegation isolation fix **remains deferred**.
- **The planned `{{PARTIAL:}}` shared-template mechanism is dropped, not shipped.** Re-measurement found only 48 of 2,633 `templates/agents/` lines (1.8%) are genuinely duplicated, not the ~11% originally estimated; and because the mechanism's own correctness guard requires generated output to stay byte-identical, it would have had **no token or latency effect** — maintainability only, and not worth ~60 new lines of generator code plus 4 tests to dedupe 48 lines. `tests/test-generate.sh` gains a drift-guard test instead (asserting the Tool Preference: Code Navigation block stays byte-identical across builder/explorer/reviewer/researcher) — this addresses the real, measured pain (Phase 6 had to edit that 4-way block twice) without building the include mechanism. **This entry describes a maintainability guard, not a performance change.**
- **Code-navigation guidance is now imperative, code-scoped and fully config-driven**
  (`defaults/config.json`). The `mcpServers` guidance bullet instructs the agent to reach
  for the code graph **first on any code-structure question** — with `file:line`
  citability stated, so a citation requirement is no longer a reason to `Grep` — instead
  of describing a preference; markdown, config and already-handed paths stay out of
  scope. Because a code-graph server reports no staleness of its own, the convention now
  says to run `code_index_build` first **if the agent holds it** (it no-ops when fresh),
  and `agentTools.cc` grants it to **explorer** as well as builder. The instruction lives
  only in config, so a user with no `mcpServers` profile gets no code-index prose at all:
  `templates/agents/explorer.template.md` loses its hardcoded staleness step — the last
  vendor name in `templates/` — and gains one vendor-neutral clause stating that
  refreshing an index is not a codebase write.

### Removed

- **From the delivery report:** the file list, the automated Verification
  Report table, and the `Capabilities` section. Automated checks are **still
  run in full**; passing checks are no longer presented as evidence to the
  user, and a failing check now blocks delivery with the error quoted. Also
  removed: the `[Verify]` second-confirmation gate (its runbook is now shown
  up front in the delivery report) and Step 2a.3 as a standalone step (folded
  into the plan-approval checkpoint).

### Fixed

- **`state-manager` MCP now warns, in the tool's returned text, when an explicit
  `project_dir` is not inside a git repository while `CLAUDE_PROJECT_DIR` is** —
  previously `code_index_status` returned a confident `missing`/`fresh`/`stale`
  answer for whatever path it was given, with no indication that the argument
  looked implausible; `tasks_list` gets the same warning as a JSON field
  (its payload is machine-readable). Resolution itself is unchanged — an
  explicit `project_dir` still wins, and the warning never fires from
  `process.cwd()`. The ten identical `project_dir` schema descriptions
  ("Required when CLAUDE_PROJECT_DIR env var is not set") are reworded to stop
  implying the argument is mandatory — the likely teacher of a hallucinated
  path. See task `108-graphify-usage-telemetry` Phase 12, Finding R12.
- **Phantom `getDiagnostics` removed** from the Tool Preference block in
  builder, explorer, researcher and reviewer templates — no CC or Copilot
  tool surface exposes `getDiagnostics`, `goToDefinition` or `findReferences`
  by those names.
- **`reviewer.template.md` heading nesting** — `## Process Steps` now
  correctly parents all seven `### Step N` subsections; it had been
  displaced after `## Rationalization Prevention`.
- **The Builder prompt no longer points at a "Step 2d template"** Builder
  cannot see, and the delivery report no longer asks for a "Capabilities"
  field Builder never emits.
- **Conductor's task-discovery glob no longer matches files instead of directories.**
  The Entry Gate and Step 1c's task-lookup patterns used a bare `.tasks/*`-style
  glob, which returns files (e.g. stray `.DS_Store`), never a task directory, so it
  could never discover a task — the defect behind commit `b31c250`, where another
  task's uncommitted work folded into this task's commit because Conductor was
  blind to 21 sibling task directories. Fixed to the directory-aware
  `.tasks/*/task.md`. Step 1c's broken example had also leaked a Claude-Code-only
  tool name into the generated Copilot conductor, which has no such tool; reworded
  platform-neutrally.
- **`README.md`'s File Structure block said `7 agent templates`; there are 6**
  (builder, committer, conductor, explorer, researcher, reviewer) — corrected.
- **`{{MCP_GUIDANCE}}` was undocumented in `templates/README.md`** — a gap left
  when the substitution was added. New `## Body Substitution: {{MCP_GUIDANCE}}`
  section covers the token, its per-agent bullet rendering, and expansion order
  relative to the platform directives.
- **`install.sh`'s summary counts (Copilot agents/skills/instructions, Claude
  Code agents/skills/rules) were inflated by files other tools or the user
  write into the shared destination directories** — each count was a blind
  `find` over `~/.copilot/{agents,skills,instructions}` or
  `~/.claude/{agents,skills,rules}`, so any unrelated file (e.g. an unrelated tool's
  `*.instructions.md`, or the user's own `~/.claude/rules/*.md`) was counted
  as if this framework had installed it (`make` reported 5 generated;
  `install.sh` reported 6). All six counts are now read from the run's own
  freshly generated `tmp_dir`, captured immediately after the corresponding
  `copy_tree` calls (decoupling the counts from `tmp_dir`'s cleanup at the end
  of the function), matching what this install actually copied.

- **Git-auto-derived shared `.tasks/` across worktrees** — the state server's
  `resolveProjectDir` now rolls a candidate directory up to its repo's **main
  worktree root** (via `git rev-parse --path-format=absolute --git-common-dir`),
  so every `git worktree` of a repo shares ONE `tasks.json` dashboard with no env
  var or manual pinning. A primary/non-worktree checkout resolves byte-for-byte as
  before; different repos keep their own `.tasks/`. Derivation never throws (falls
  back to the candidate on no-git/old-git/bare/parse-failure) and logs a
  **one-time stderr hint** for the
  old-git (< 2.31) / missing-git / parse-failure cases. Locale-hardened
  (`LC_ALL=LANG=C`) so the "not a git repository" classification is
  locale-independent. See ADR-012.
- **`scripts/worktree.js` git-worktree helper** — `npm run worktree -- <add|open|
  merge|remove|list>` to create/open/merge-back/remove worktrees; prints Claude
  Code / VS Code launch instructions and notes the auto-shared `.tasks/`.
- **Agent-managed code-index lifecycle** — two new `state-manager` MCP tools,
  `code_index_status` (read-only: `not_configured`/`missing`/`stale`/`fresh`)
  and `code_index_build` (runs a user-configured build command, guarded by the
  staleness check), keep a repo's code-intelligence index (e.g. Graphify's
  `graphify-out/graph.json`) current without manual extraction runs. The build
  command lives only in user-global `~/.agents/config.json` (or
  `$AGENTS_CONFIG_PATH`) — read-only from `JSON.parse`, no new dependency —
  never from the target repo, so an untrusted repo cannot inject a command.
  Staleness compares the newest mtime among `git ls-files`-tracked code files
  (gitignore-respected, extension-filtered) against the index file's mtime.
  Conductor now calls `code_index_build` at task start (and on resume);
  Builder calls it after each phase's verification passes; Explorer calls the
  read-only `code_index_status` at research start and flags a stale/missing
  index in its output. New `agentTools`/`defaultTools` grants in
  `defaults/config.json` give Explorer/Researcher/Reviewer/Builder the
  Graphify query tools (`mcp__graphifyy__*` / `graphifyy/*`) and give Builder
  the build tool; Conductor already held `mcp__state-manager__*`. See task
  `099-graphify-index-lifecycle`.

### Security

- **`code_index_build` refuses to run the configured build command when the
  resolved project root is the home directory, a filesystem root, or outside
  any git repository** — a hallucinated `project_dir` (e.g. `$HOME`) could
  previously reach `execSync(config.build, { cwd: projectDir })` for real,
  since the pre-existing staleness guard only skips a `"fresh"` index and a
  missing `graph_file` falls straight through. Home/filesystem-root are
  matched by directory identity (`stat` dev+ino), not string equality, so a
  case-differing or symlinked alias cannot bypass the guard. Environments
  without git (or with git < 2.31) are unaffected — repo-membership is
  fail-open on "unknown". See task `108-graphify-usage-telemetry` Phase 12,
  Finding R12.
- **Reviewer prompt hardening against Bash write-bypass** — the Reviewer agent
  definition (`templates/agents/reviewer.template.md`) now explicitly prohibits
  creating, writing, or modifying any file by ANY means, closing the gap where
  Reviewer retains `Bash` (needed for tests/lint) despite `disallowedTools:
  [Edit, Write]`. Names the FOCUSED deny set (`>`/`>>` redirection, `tee`,
  file-writing heredocs, `sed -i`, `python -c`/`perl -e`/`node -e` writes,
  `touch`, `dd`, `vi`/`vim`/`nvim`/`nano`/`ed`/`ex`) and requires Reviewer to
  STOP and report a finding instead of authoring ad-hoc verification scripts.
  Shared template body reaches both the Claude Code and Copilot variants. This
  is Phase 1 (soft control / defense-in-depth) of a hard `PreToolUse` hook
  enforcement planned in follow-up phases. See task
  `100-reviewer-write-lockdown`.
- **Reviewer `PreToolUse` Bash write-guard (Claude Code hard control)** — a new
  `hooks/reviewer-write-guard.sh` (Python) is installed to
  `~/.claude/hooks/` and wired into the Reviewer agent's `cc:` frontmatter
  (`templates/agents/reviewer.template.md`) via a subagent-scoped
  `hooks: PreToolUse` block on the `Bash` tool, so it fires ONLY for the
  Reviewer — Builder/Committer Bash writes are unaffected. The hook
  quote-aware-scans `tool_input.command` and denies file-write primitives
  (redirection, `tee`, `sed -i`/`perl -i`, heredocs, `touch`, `dd of=`,
  in-place/interactive editors, awk internal `>`, `curl`/`wget`
  download-to-file) while allowing `/dev/null`/fd redirects, `<<<`
  here-strings, and quoted operator text (`grep 'a > b' file`); it also
  recursively unwraps nested shell/interpreter wrappers (`bash -c`, `sh -c`,
  `xargs ... sh -c`, `find -exec sh -c`, `python3 -c`/`perl -e`/`node -e`) so a
  write hidden inside one of those is still caught. Denials return a coaching
  `permissionDecisionReason` telling the Reviewer not to retry another write
  method and to verify via existing commands/tests or report a finding — this
  pairs with the Phase 1 prompt prohibition. The script is host-agnostic
  (keys off `tool_input.command`, not `tool_name`) so it is shared unmodified
  by the planned Copilot hook (Phase 3). `install.sh` now ships and
  chmods the script via the existing `copy_tree` manifest machinery. This is
  Phase 2 of task `100-reviewer-write-lockdown`.
- **Reviewer write-guard: 4 adversarial-audit false-negative bypasses closed**
  — a Reviewer security audit of the Phase 2 guard found 4 exploitable
  bypasses; all fixed with regression tests in `hooks/reviewer-write-guard.sh`
  / `tests/test-reviewer-guard.sh`: (1) backslash-escaped command names
  (`t\ee`, `to\uch`, `s\ed -i`, `v\i`) previously slipped past word-boundary
  matching because quote-masking destroyed the token — command-NAME/flag
  matching now runs against a de-escaped token stream
  (`mask_quotes_deescape`) while redirection-operator matching keeps true
  quote/escape state; (2) `$(...)`/backtick command substitution inside
  double quotes (bash evaluates it there; only single quotes suppress it) is
  now extracted and recursively re-scanned regardless of surrounding
  quoting; (3) bundled short curl/wget download flags (`-sO`, `-Lo`, `-qO`)
  are now detected, not just standalone `-o`/`-O`/`--output`; (4)
  `python3 -c` interpreter-write scanning now also catches the
  `subprocess.run(['touch', 'f'])`/`subprocess.call([...])` list-argv form,
  not just the quoted-string first-arg form. No prior behavior regressed
  (147 assertions passing, up from 104).
- **Reviewer write-guard: bounded final fix pass (`eval` wrapper + curl/wget
  scoping)** — two more gaps closed in `hooks/reviewer-write-guard.sh` /
  `tests/test-reviewer-guard.sh`: (1) `eval` is now a recognized unwrap-able
  wrapper (same treatment as `bash -c`/`sh -c`, since bash executes `eval`'s
  argument as shell code) — `eval "touch f"`, `eval 'echo x > f'`, and
  `eval 'sed -i s/a/b/ f'` now correctly DENY, while a read-only
  `eval "grep x file"` still ALLOWs; (2) curl/wget download-flag detection is
  now scoped to only the pipeline segment(s) whose OWN first word is
  curl/wget (split on `|`/`;`/`&&`/`||`/newlines), fixing a false-positive
  regression where an unrelated downstream `-o` denied read-only pipelines
  like `curl https://x | sort -o file`, `curl https://x | grep -o result`, and
  `echo curl-report && ls -o file`. Three exotic bypass classes — ANSI-C
  quoting (`$'touch' f`), backslash-newline line-continuation splitting a
  command name, and `printf -v x "touch f"; $x` variable-indirection — are
  explicitly documented (guard script docstring + Phase 2 plan's Known
  limitations) as accepted residual risk rather than fixed: they require an
  agent to deliberately evade its own guard via non-obvious shell quoting,
  outside the cooperative-but-overeager threat model this hook targets; the
  Phase 1 prompt prohibition and this hook's coaching deny message remain the
  named backstop. 160 assertions passing, up from 147.
- **Reviewer `PreToolUse` write-guard (VS Code Copilot hard control)** — the
  same `hooks/reviewer-write-guard.sh` used for Claude Code is now also wired
  into the Reviewer agent's `copilot:` frontmatter
  (`templates/agents/reviewer.template.md`) via a `hooks: PreToolUse` block,
  scoped to the Reviewer agent only (Builder/Committer Copilot agents are
  unaffected). No script changes were needed — VS Code Copilot's `PreToolUse`
  deny contract uses the same nested `hookSpecificOutput.permissionDecision`
  shape and reads the command from `tool_input.command`, same as Claude Code.
  This hook only fires if the user has enabled the relevant VS Code Preview
  hooks setting (the exact setting name has varied across builds — see
  README.md) in a trusted workspace; the Copilot CLI has no per-agent hooks
  mechanism and remains prompt-only (Phase 1). This is Phase 3 of task
  `100-reviewer-write-lockdown`.
- **Committer prompt hardening: mandate the `Edit` tool, forbid shell
  file-writes** — the Committer agent definition
  (`templates/agents/committer.template.md`) now explicitly mandates using the
  `Edit` tool for every file modification, including the `task.md`
  phase-status update, and forbids authoring or editing any file through the
  shell (redirection, `tee`, file-writing heredocs, `sed -i`/`perl -i`, `awk`
  with an internal `>`/`>>`, `touch`, `dd of=`,
  `vi`/`vim`/`nvim`/`nano`/`ed`/`ex`) — while still allowing plain reads,
  non-in-place `sed`/`awk`, pipes, and all `git` operations. This is Phase 4
  (soft control) of task `100-reviewer-write-lockdown`'s Committer scope
  expansion; a paired hard `PreToolUse` hook is planned in Phase 6.
- **Write-guard generalized to a shared, agent-aware hook (+ renamed)** — the
  Reviewer-only `hooks/reviewer-write-guard.sh` is now `hooks/write-guard.sh`,
  a shared PreToolUse guard any agent's frontmatter can wire in. The
  `permissionDecisionReason` coaching message is now selected per agent: the
  Reviewer keeps its existing "don't attempt another write method, report a
  finding" message; a new Committer message says "use the `Edit` tool to
  modify files ... do NOT author/edit files through the shell"; any other/
  unknown agent gets a generic default. The agent id is resolved from the
  hook `command` string's positional argv (primary — e.g.
  `write-guard.sh reviewer`) with a stdin `agent_type` fallback for hosts/
  wiring that omit the argv; argv wins if both are present. The Reviewer's
  `cc:`/`copilot:` frontmatter hooks in `templates/agents/reviewer.template.md`
  now pass the `reviewer` argv. **The deny/allow policy — including the
  `2>/dev/null` and redirection-allow logic — is byte-for-byte unchanged**;
  only the coaching message and the agent-identity plumbing are new. This is
  Phase 5 of task `100-reviewer-write-lockdown`; it does not yet wire the
  guard into the Committer (Phase 6).
- **Committer `PreToolUse` write-guard hard control (Claude Code + VS Code
  Copilot)** — the shared `hooks/write-guard.sh` guard is now also wired into
  the Committer agent's `cc:` frontmatter (Claude Code, `matcher: "Bash"`) and
  `copilot:` frontmatter (VS Code Copilot, matcher-less — VS Code's terminal
  tool is `runTerminalCommand`, not `Bash`, so a matcher risks the hook never
  firing; the script's own self-guard keeps it inert for non-command tool
  calls), both passing the `committer` argv so the Committer's "use the `Edit`
  tool" coaching message fires. `git add`/`git commit` and the `Edit` tool are
  unaffected — only shell write-primitives are denied, forcing the Committer
  onto the sanctioned `Edit`-tool path (pairs with the Phase 4 prompt
  hardening). As with the Reviewer's Phase 3 hook, the VS Code Copilot side
  only fires if the user has enabled the relevant VS Code Preview hooks
  setting (exact name varies by build — see README.md) in a trusted
  workspace; the Copilot CLI has no per-agent hooks mechanism and remains
  prompt-only (Phase 4). Builder and Explorer are unaffected — the hook
  simply does not exist in their agent definitions. This is Phase 6 (final)
  of task `100-reviewer-write-lockdown`.

### Changed

- **Committer "repo root" → "worktree root (cwd)"** — the committer command rule
  now instructs running git commands from your worktree root (your current working
  directory); under `git worktree` this is the worktree, not the main checkout.
- **Copilot model names drop the `(copilot)` suffix** — the Copilot model
  picker now shows clean names (e.g. `Claude Opus 4.6`, `GPT-5.6 Sol`) instead
  of `Claude Opus 4.6 (copilot)`. Removed the `copilotSuffix` field from the
  `MODEL_TYPES` registry and `gptVariant()` factory in `scripts/generate.js`;
  Claude Code output is unaffected (it never carried the suffix).
- **Agents are now prohibited from suppressing stderr or masking exit codes**
  in commands they run — no `2>/dev/null`, no `>/dev/null 2>&1`, no `|| true`
  to hide a failure. Added to `templates/instructions/terminal.template.md`
  (canonical rule) and `templates/instructions/global.template.md` (Inviolable
  Rule 4, the only artifact IntelliJ receives). Suppression hides the error the
  agent needed to read, and a redirected command line falls outside VS Code's
  terminal auto-approve allow-list, costing a manual approval each time. The
  rule covers commands agents *run*, not scripts/Makefiles they author (the
  makefile skill's recipes are unaffected); command **chaining** is
  deliberately not prohibited. The Reviewer's `/dev/null`-is-allowed clause was
  reworded to cross-reference this rule instead of reading as a blanket
  blessing of `2>/dev/null`; the write-guard hook's behavior is unchanged. See
  task `103-no-stderr-suppression`.

### Fixed

- **state_update crash on malformed/foreign state.json** — a `state.json`
  anywhere under `.tasks/` that parsed as valid JSON but was missing required
  `phases` or `flags` arrays caused `buildTasksIndex` to throw
  `Cannot read properties of undefined (reading 'length')`, silently breaking
  every write tool (`state_update`, `state_flag`, `state_clear_flag`,
  `state_init`) for all tasks. `buildTasksIndex` now skips malformed siblings
  with a stderr warning; `readState` now throws a clear, named error instead
  of propagating the cryptic TypeError.

- **CC Conductor tools allowlist includes state-manager MCP tools** — added
  `"mcp__state-manager__*"` to the `cc.tools` block in
  `templates/agents/conductor.template.md` and regenerated
  `generated/claude/agents/conductor.md`. The Conductor's `tools:` allowlist
  previously omitted every `mcp__state-manager__*` tool, silently blocking all
  seven state-manager calls (`state_init`, `state_update`, `state_read`,
  `state_prime`, `state_flag`, `state_clear_flag`, `tasks_list`) despite the
  MCP server being healthy. Mirrors the existing `"state-manager/*"` grant
  already present in `copilot.tools`.

- **`migrate-config.js` now backfills nested keys, not just top-level ones**
  — the merge previously only checked `if (!(key in config))` at the
  top level, so once a user's `~/.agents/config.json` already had a
  top-level key (e.g. `agentTools`, `defaultTools` — true for anyone who ever
  ran `install.sh` before a given feature shipped), any NEW keys nested
  underneath that key (like the code-index-lifecycle tool grants added in
  task `099-graphify-index-lifecycle`) were silently never backfilled on
  upgrade. The merge now recurses into plain-object values so a nested key
  absent at any depth is copied from `defaults/config.json`, while a key the
  user has already set — object, array, or scalar — is never overwritten.
  Arrays follow a documented policy: a non-empty user array always wins
  as-is; an empty (or absent) array is treated as "not yet configured" and
  backfilled from defaults. Reported added-key paths are now dot-notation
  (e.g. `agentTools.cc.explorer`) so `install.sh`'s "Added `<field>` field to
  config" messages point at the exact nested key. Existing top-level-only
  migration behavior (whole-key backfill, idempotent re-install, no
  overwrite of customized values) is unchanged and covered by the existing
  `tests/test-install.sh` round-trip tests; new nested-merge/array-policy
  coverage added in `tests/test-migrate-config.sh`.

- **`migrate-config.js` prototype-pollution guard** — `"__proto__" in {}` is
  always `true` (inherited accessor), so a `defaults/config.json` object keyed
  `"__proto__"` under a target key the user's config lacked its own copy of
  made the merge read the *real* `Object.prototype` via the getter, pass the
  plain-object check, and recurse into it, letting a crafted defaults file
  mutate `Object.prototype` for the whole process. `mergeMissing` now skips
  `__proto__`, `constructor`, and `prototype` keys outright and uses
  `Object.prototype.hasOwnProperty.call(...)` instead of the `in` operator for
  presence checks. Regression coverage in `tests/test-migrate-config.sh`
  verifies `Object.prototype` stays clean for all three key names.

### Added

- **`state_add_phases` MCP tool** (`scripts/state-server.js`, 8th state-server
  tool) — appends one or more new phases to an existing `state.json` with
  whole-batch validation and no partial writes. Complements `state_init`
  (create-once): use when a task grows phases mid-flight so `state.json` stays in
  sync with `task.md`. Re-adding an existing phase id is rejected as a duplicate
  (never overwrites in-progress work); `blocked_by` resolves against existing ∪
  new phase ids.
- **MCP state server** (`scripts/state-server.js`) exposing **7 tools**
  (`state_init`, `state_update`, `state_flag`, `state_clear_flag`, `state_read`,
  `state_prime`, `tasks_list`) for deterministic, atomic `state.json` management.
- **`state.json` convention** — machine-readable shadow of `task.md` under
  `.tasks/[slug]/`.
- **`parallel_group` / `blocked_by` phase annotations** and the **`execution`
  metadata frontmatter** on phase plans.
- **Flag protocol** and **session-prime** pattern for fast cross-session resume.
- **First runtime dependencies** — `@modelcontextprotocol/sdk` + `zod`
  (`package.json`) — plus npm scripts (`state-server`, `test:state-server`,
  `test:e2e`); `install.sh` now runs `npm install` automatically.
- **Manual MCP registration** documented in README / cc-quickstart (Claude Code
  `claude mcp add --scope user`; VS Code user `mcp.json`).

### Changed

- **Explorer: right-sized phase-count guidance** — replaced "always produce a phased plan" with sizing guidance: single-phase for small/well-scoped tasks, multi-phase for genuinely complex ones. Removes unconditional multi-phase bias.
- **Conductor: neutral spawn language** — "Size the plan to the task" replaces "Break into numbered phases", removing the implicit pressure to split every task regardless of scope.
- **Clarify skill: automatic ambiguity scan for multi-phase plans** — scan now runs by default when a plan has multiple phases (default-on instead of opt-in); single-phase plans get a quick-exit.
- **Reviewer: AGENTS.md gate reports absence** — when no `AGENTS.md` is found the gate now logs "not found — convention check skipped" instead of silently no-opping.
- **Conductor: registers mid-flight phases in `state.json`** — the Conductor
  template now instructs the Conductor to call `state_add_phases` when a task
  grows phases after `state_init` (rather than tracking new phases only in
  `task.md`/todos, which silently desynced `state.json` from `task.md`).
  Regenerated `generated/claude/agents/conductor.md` and
  `generated/copilot/agents/conductor.agent.md`.

### Added

- **`clarify` skill + refinement loop** — new on-demand `templates/skills/clarify/` skill
  encoding a bounded clarification pass: surface unresolved `[?]` markers, ask ≤5 questions
  (one-at-a-time where dependent), opt out for unambiguous tasks, and record answers in a dated
  `## Clarifications` block before the plan checkpoint. Explorer loads it by name when `[?]`
  markers remain; Conductor Step 2a.3 surfaces the returned questions via its ask tool and
  re-spawns Explorer once with answers. Backports RDR-033 Concepts 1+4. (Skill count 15 → 16.)
- **Lean constitution soft-gate** — Explorer and Reviewer now consult repo `AGENTS.md`
  (Learned Patterns / conventions) as a soft planning and review gate when present; no new
  mandatory file. Backports RDR-033 Concept 8.
- **Cross-phase analyze mode in `phase-review`** — opt-in, read-only consistency pass over the
  full `task.md` phase set + all `plan/*.md`, surfacing coverage gaps, duplication,
  contradictions, and AGENTS.md/convention misalignment across phases. Multi-phase tasks only;
  +0 always-in-context lines (mode-in-skill, no Conductor hook). Backports RDR-033 Concept 5.

### Changed

- **Brevity authoring principle in `AGENTS.md`** — recorded the convention "replace > append;
  push situational behavior into on-demand skills rather than always-in-context agent prose;
  delete > comment out", the guardrail that justified extracting `clarify` into a skill.
- **Conductor trimmed** — folded-in brevity edits during the constitution work reduced
  always-in-context Conductor prose while adding the Step 2a.3 clarify-routing handler.

### Added

- **Non-Claude models for Copilot agents** — `models` config now accepts non-Claude
  model types (e.g. `"gpt": "5.5"`) as peers of the Claude tiers, and a new top-level
  `agents` config section overrides which model **type** a given agent uses for Copilot
  (e.g. `"agents": { "conductor": { "copilot": "gpt" } }` emits
  `model: ["GPT-5.5"]`). Resolution is driven by a `MODEL_TYPES` registry in
  `scripts/generate.js` (Claude → `Claude <Tier> <version>`,
  gpt → `GPT-<version>`). **Claude Code output stays Claude-only** — non-Claude
  overrides are ignored for CC, which falls back to the template's Claude type. Validation
  warns on unknown override types and on override types missing a `models` version.
  Opt-in: `defaults/config.json` is unchanged; re-run `make install` to apply config changes.
- **Context Hygiene guidance in Explorer, Builder, Reviewer** — new `## Context Hygiene` section in each agent template with four lean-context techniques: (T1) locate with Grep/Glob/LSP then read narrow slices; (T2) size/nesting-aware delegation (3+/50+ threshold preserved; Conductor-nested agents must read in-context); (T3) skip re-reads already in context, and never re-read after your own edit; (T4) trim bulky low-signal output but never summarize failure evidence. Evidence rule and Reviewer "read every changed file" invariants explicitly re-stated and preserved. Generates identically into both CC and Copilot outputs.

### Changed

- Lower skill size target from 500 to ~150 lines with linked reference files (from mattpocock/skills research)
- Add "THIS IS THE SKILL" emphasis pattern to skill authoring guidance
- Enhance debug skill with concrete feedback loop technique menu (10 ordered techniques)
- Add CONTEXT.md domain glossary awareness to Explorer and Builder agent templates

### Added

- **power-ui skill: Expanded Optimistic UI pattern (§5.4)** — replaces three thin bullet points with a full `useOptimisticAction<T>` hook (typed, reusable, snapshot-based revert), a one-liner usage example, a cross-reference to §2.7 for triage-specific extension, and a 4-row "when to use / when not to use" guidance table covering single-item actions, toggles, bulk actions, inline edits, fetches, server-computed values, multi-step operations, and confirmation dialogs.
- **power-ui skill: Triage UX Patterns (§2.5–2.7)** — three new component-pattern subsections: Bulk Action Bar (floating multi-select bar with "Select all low-priority" shortcut, `Ctrl+A`/`Escape` keyboard wiring), AI Suggestion Chips (computed-on-read accept/dismiss chips with rule-based rationale), and Drawer Auto-Advance (auto-advances to next item after triage action with `removedItem` pre-capture for optimistic revert). Anti-patterns table gains "Triage actions that close the drawer" row. Skill description and frontmatter triggers updated to include `triage UX`, `bulk action bar`, `suggestion chips`, `drawer auto-advance`.
- **power-ui skill: Color Discipline section (§1.1)** — hue budget rules, interactive-only primary, monochrome-default badges and avatars, anti-AI-purple zone guidance, single-hue gradient constraint, and a hue budget example table. Skill description and trigger phrases updated to include `color discipline`, `hue budget`, `monochrome badges`. Anti-patterns table gains an "Uncontrolled color / rainbow badges" row. H1 title corrected to "Power-UI Construction Manual".
- **power-ui skill** — new skill for building power-user interfaces: keyboard-first, information-dense, AI-present. Covers navigation chrome, data-table rows, keyboard architecture with priority model, liveness patterns, AI integration, visual impact planning, and comprehensive construction checklists.

### Changed

- **Builder emits structured delivery report at phase and full-implementation completion** — "After Completing a Phase" and "Final Completion" sections now specify a `📦 Phase [N]` / `✅ All phases complete` template with Verification status, Changes (before → after), Files, and Try it. Step 3 item 6 updated to reference the delivery report template instead of a bare verification summary.

### Changed

- **Conductor presents "What Changed" summary before commit checkpoint** — Step 2c Builder invocation prompt now requests a user-facing impact statement ("What Changed" — one plain-English sentence of what the user can now do/see). Step 2d now presents the impact summary (what changed, files changed, review status) before offering [Commit]/[Verify]/[Abort] options.

### Removed

- **Worker agent eliminated** — Deleted `templates/agents/worker.template.md` and generated outputs. Builder now handles all tasks previously delegated to Worker. See also: previous phases removed Worker calls from Conductor, Builder, and Reviewer.

### Fixed

- **Stale files cleaned up on reinstall** — `./install.sh` now removes files from previous installs that are no longer part of the framework (e.g., deleted agents).
- **Worker no longer uses terminal text tools for file edits** — Added `## Tool Preference: File Editing` section to Worker template explicitly requiring IDE file editing tools (`editFiles`/`replace_string_in_file`) and prohibiting terminal commands (`sed`, `awk`, `python`) for text replacement. Addresses Worker failures when editing markdown files containing multi-byte emoji characters (status markers like `🔄`, `✅`).
- **Conductor Worker prompts are more precise** — Both Worker subagent prompts in the Conductor (mark phase In Progress, mark phase Done) now instruct the Worker to find the specific phase table row and use file editing tools, reducing ambiguity when status strings appear multiple times in the file.

### Fixed

- **Builder always fixes failing tests** — Added rationalization prevention row forbidding `git stash`-based pre-existing failure checks; changed "Tests failing in unexpected ways" from a hard stop (🔴) to debug-and-fix (🟡); strengthened Step 3 to require fixing ALL test failures regardless of origin.

### Added

- **Anti-hallucination grounding in Explorer, Reviewer, Researcher** — Added evidence-grounding guidelines and rationalization prevention rows based on Anthropic's "Reduce Hallucinations" documentation. Explorer gets "ground claims in evidence" guideline + rationalization row; Reviewer gets uncertainty principle + rationalization row; Researcher gets grounded output requirement.
- **MCP tools merge in generate.js** — `resolveSectionTools()` function merges `defaultTools` and `agentTools` from `config.json` into agent `tools:` frontmatter during generation. Supports both multi-line (Copilot) and single-line (CC) array formats. Default config (empty arrays) produces identical output — zero regression risk.

### Added

- **`documentation` skill** — New skill encoding documentation best practices: documentation hierarchy (comments → docstrings → module docs → project docs), audience matrix (maintainers, new members, external users, AI agents), Diátaxis framework quick reference, quality checklist, anti-patterns, and agent-specific guidance. Auto-activates on prompts like "add docs", "docstring", "documentation review", etc.

- **`golang` instructions** — Idiomatic Go coding standards: code organization, error handling with `%w` wrapping, context propagation, concurrency patterns (goroutine lifecycle, channels vs mutexes), generics, interfaces (accept interfaces / return structs), table-driven testing, and common patterns (functional options, defer cleanup, zero-value usefulness)

- **`bdd` skill** — Behavior-Driven Development with Gherkin specifications and black-box testing: feature/scenario organization, declarative Given/When/Then semantics, black-box testing through public interfaces, thin step definitions as glue code, anti-patterns table, and quality checklist. Auto-activates on prompts like "bdd", "feature file", "gherkin", "step definitions", "given when then", etc.

### Changed

- **Builder: documentation enforcement** — Added `documentation` to CC skills list. Step 2 "Make Changes Incrementally" now includes documentation bullets and a skill loading trigger for public API changes. Step 3 "Phase Completion" adds a "Check Documentation" step. Code Quality Checklist and a new "Documentation Requirements" section parallel the existing Testing Requirements.
- **Conductor step 2e: stronger documentation enforcement** — Narrowed skip criteria (refactor/internal no longer auto-skips; only test-only and infra-only changes skip). Expanded Builder prompt to cover docstrings, module docs, and architecture docs — not just CHANGELOG/README.
- **Global instructions: Documentation Standards section** — Added a concise "Documentation Standards" section between "Code Quality" and "When Stuck", establishing baseline expectations for all agents (API docs, why-not-what comments, keeping docs current). References the documentation skill for detailed guidance.
- **Reviewer: documentation quality checks** — Added a "Documentation" checklist to Step 4 Code Quality Inspection (public API docstrings, README currency, stale docs). Added `documentation` to CC skills list and a Documentation row in the skill-powered subagents table. Updated "What to Look For" with documentation good signs and red flags.

### Fixed

- **install.sh: Defensive directory creation** — `copy_tree` now explicitly checks `mkdir -p` return codes and verifies directories exist before `cp`. Provides clear error messages instead of failing silently when directory creation fails.
- **install.sh: Legacy symlink migration** — Now removes symlinks pointing anywhere in the AGENTS repo (`$SCRIPT_DIR/*`), not just `generated/`. Fixes `cp` failures for users with old symlinks pointing to `.github/agents/` (pre-2.0 structure).

## [2.1.0] - 2026-03-14

Personalization framework, rationalization prevention tables, and requirement-change awareness.

### Changed

- **Install: copies instead of symlinks** — `install.sh` now generates with user config to a temp dir and copies to target directories instead of symlinking into `generated/`. This enables per-user model configuration without affecting committed files. See [ADR-006](docs/architecture/ADR-006-personalization-framework.md).
- **Flat-text manifest** (`~/.agents/manifest.txt`) — tracks all installed file paths for clean uninstall. Legacy symlinks are auto-detected and migrated on first install.
- **`generate.js` CLI flags** — added `--config <path>` (defaults to `defaults/config.json`) and `--output-dir <dir>` (defaults to `generated/`). Removed hardcoded `DEFAULT_VERSIONS` and implicit `~/.agents/config.json` fallback in favor of explicit config path.
- **Makefile targets** now pass `--config defaults/config.json` explicitly for deterministic CI builds.
- **Model configuration** — agent templates now use tier names (`opus`, `sonnet`) instead of hardcoded model strings; versions resolved from config at generation time.

### Added

- Requirement-change awareness in Explorer, Builder, and Conductor — agents now preserve valid completed work when requirements change mid-task instead of starting from scratch

- **Rationalization Prevention Tables** — 46 rows across 8 templates countering common agent shortcuts:
  - Skills (17 rows): `debug` (6), `testing` (6), `tech-debt` (5)
  - Agents (29 rows): `builder` (6), `reviewer` (6), `explorer` (6), `committer` (5), `conductor` (5)
  - Net-negative line growth: -58 lines (skills), -110 lines (agents) via concurrent prose trimming
  - Pattern: `| Excuse | Reality | Required Action |` format from obra/superpowers

- **User configuration file** (`~/.agents/config.json`) — created on first install, allows users to customize Claude model versions per tier without modifying templates.
- **ADR-006 Personalization Framework** — documents the config/manifest/install architecture decisions.
- **ADR-007 Rationalization Prevention** — documents the 3-column table pattern for countering agent shortcuts.

- **Renamed agents to persona names**: Explore→Explorer, Implement→Builder, Review→Reviewer,
  Commit→Committer, Orchestrate→Conductor, Research→Researcher (Worker unchanged)
- Updated all documentation to use new persona names (~15 files)
- **Verification before commit** — structured verification layer across Explore, Review, Orchestrate, and Implement templates:
  - Explore phase plans now require a `## Verification` section (automated checks, manual steps, success criteria)
  - Review owns functional verification — presents manual verification runbook, waits for single user confirmation before PASS
  - Orchestrate 2d checkpoint adds `[Verify]` option alongside Commit/Abort
  - Implement requires pasted terminal output as evidence (no more "✅ Tests pass" without proof) and delegates functional validation to Review
- **ADR commit ordering** — moved task consolidation (ADR creation) from post-commit step 2g to pre-commit step 2e.5 in orchestrate template:
  - ADR files are now committed together with code and docs in a single commit pass (step 2f)
  - Consolidation uses Implement agent (write-capable) instead of Explore (read-only outside `.tasks/`)
  - Removed separate post-commit ADR step (2g) that caused orphaned uncommitted files
- Research: [get-shit-done](https://github.com/gsd-build/get-shit-done) — Rejected (different scope/audience, CLI-only, validates existing approach)
- Research: [agentops](https://github.com/boshu2/agentops) — Rejected (autonomous DevOps scope, different from collaborative AGENTS)
- **Testing skill** (`templates/skills/testing/`): Behavioral testing strategy based on Kent Beck, Google SWE Book, and Martin Fowler research — tests behavior over structure, minimizes mocking, uses Saff Squeeze for regression workflow
- Research: [ai-project-system](https://github.com/panchew/ai-project-system) — Rejected (project management methodology, different scope)
- **CC-ONLY Command Rules in commit template**: Prevents `git -C` and `&&` command chaining that breaks Claude Code auto-approval
- **Testing skill integration in implement template**: Skill-loading directive, condensed testing principles, and testing skill subagent entry
- **Claude Code quickstart guide** (`docs/cc-quickstart.md`): Hands-on guide with 4 learning scenarios, troubleshooting, and Copilot-to-CC translation table

### Changed

- Research backlog housekeeping: completed entries in [docs/research/BACKLOG.md](docs/research/BACKLOG.md) are now moved out of the active backlog and grouped under Completed Items
- **Design skill trimmed from 1776 to 1401 lines** — comprehensive trim with high-value v2 additions:
  - Added: Intent-First Philosophy (answer "who/what/why" before picking aesthetics)
  - Added: Anti-Default Tests (Swap/Squint/Signature/Token tests) as core craft principle
  - Added: Per-Component Checkpoint (6-point quality gate for every component)
  - Added: Touch Targets (44px) & cursor-pointer as core principle
  - Added: "SaaS ≠ Marketing" and "Glass, not glow" principles
  - Added: Duration scale, button size variants, header glass pattern, component library guidance
  - Cut: 4 of 5 animation hooks (kept useInView, summarized rest in table)
  - Cut: Chat-specific components (chat input, typing indicator, session list)
  - Cut: Full checkbox implementation (replaced with technique note)
  - Cut: Gradient logo + ambient glow full code (replaced with technique description)
  - Cut: Chart container/palette, duplicate empty state, duplicate contrast hierarchy
  - Cut: Tailwind config full dump (replaced with structural overview)
  - Compressed: Stagger CSS classes, elevation utilities, quick reference, shadow pattern
- Implement template Testing Requirements — replaced generic guidelines with skill-aware behavioral testing principles; removed "70% coverage" metric
- Orchestrate: Added `[Verify]` checkpoint option before commit with manual verification runbook
- Orchestrate: Moved ADR consolidation before commit step (2e.5), removed separate 2g step
- Explore: Phase plans now require `## Verification` section (1-3 critical flow checks)
- Explore: Phase plans now require `## Tests` section for behavioral changes
- Implement: Automated verification now requires evidence (actual terminal output)
- Review: Added functional verification step with manual verification runbook (single confirmation)
- Review: Added `testing` to CC skills frontmatter
- All agents: Testing skill references use natural language invocation consistently

### Removed

- Testing instruction (`templates/instructions/testing.template.md`) — replaced by the testing skill

- Documentation updated to use current CC invocation syntax (`use AgentName`, `claude --agent AgentName`) instead of obsolete `@agent-Name` pattern
- `Task()` examples now use capitalized agent names (`Task(Explore, ...)` not `Task(explore, ...)`) for CC case-sensitivity
- Platform notes added for `askQuestions` (VS Code) / `AskUserQuestion` (CC) tool references

## [2.0.0] - 2026-02-21

Full Claude Code (CC) support — agents, skills, and rules now generated from the same template set as Copilot.

### Added

- **Claude Code support**: agents, skills, and rules generated for CC alongside Copilot from `templates/`
- **Single template set**: `scripts/generate.js` generates both platforms; use `<!-- COPILOT-ONLY -->` / `<!-- CC-ONLY -->` directives for platform-specific content
- **Neutral output dirs**: generated files now live in `generated/copilot/` and `generated/claude/` (previously scattered across `.github/`, `.claude/`, `instructions/`)
- Orchestrate agent improvements: Position Lock Protocol, Detour Recovery, context-adaptive checkpoints

### Changed

- **BREAKING:** Generated output paths moved to `generated/copilot/` and `generated/claude/`
- **`install.sh` is now symlink-only** — run `make` first to generate files, then `./install.sh` to symlink them into place; workflow is `make → ./install.sh`
- Documentation and instructions updated to reflect template-centric workflow

### Removed

- `scripts/generate-cc-files.js` — superseded by the unified `scripts/generate.js`
- Node.js generation logic from `install.sh` (generation is now a `make` step)

## [1.0.0] - 2026-02-13

### Added

- RDR-031: VS Code 1.109 orchestration features (Adopted — documents Orchestrate agent, subagent frontmatter)
- prevailing-wisdom.md Section 9: Conductor/Orchestration Pattern documentation
- IntelliJ IDEA support: installs global instructions to `~/.config/github-copilot/intellij/`
  - Note: Agents and skills are VS Code-specific (require tool restrictions and agent discovery)

### Changed

- Agent count 4 → 7: Orchestrate (conductor), Research (internal), Worker (internal)
- README: Updated workflow diagrams showing manual vs orchestrated workflows
- Consolidated design + ui-transformation skills into single `design` skill
  - Merged design philosophy (direction, personality, craft) with 9-phase implementation
  - ui-transformation folder now contains the unified skill with name "design"
  - Deleted standalone design skill folder

## [0.11.0] - 2026-02-07

### Added

- consolidate-task skill: Skip/Update/Create decision tree to prevent ADR bloat
- Agents: Multi-model configuration support (Commit/Review: Sonnet 4.5 + Gemini 3 Pro; Explore/Implement: Opus 4.5 + Opus 4.6)
- scripts/configure-vscode-settings.js: VS Code 1.109 boolean settings support (customAgentInSubagent, copilotMemory, askQuestions, searchSubagent)
- RDR-030: Vercel AGENTS.md eval study (Partially Adopted: retrieval-over-recall principle, horizontal vs vertical context)
- prevailing-wisdom.md: "Retrieval Over Recall" section with horizontal vs vertical context distinction
- scripts/configure-vscode-settings.js: Safe JSONC manipulation for VS Code settings (insert-only, preserves comments)
- scripts/test-configure-settings.sh: Test suite for settings configuration
- consolidate-task skill: Summarize completed tasks into architectural decision records (ADRs)
- phase-review skill: Review phase plans for flaws before implementation
- RDR-029: Cursor 2.4 support research (Rejected: lacks platform-enforced tool restrictions)
- RDR-024: Claude Code Mastery research (single-purpose chat, hooks vs instructions)
- RDR-023: Ralph Wiggum research (subagent fan-out, disposable plans, 40-60% context zone)
- RDR-022: Steve Yegge's six tips for agents (Partially Adopted: 40% rule, Rule of Five)
- docs/research/CATALOG.md: Topic-based navigation for research documents
- prevailing-wisdom.md: Skill evaluation checklist
- design skill: "use design mode" trigger phrase
- security-review skill: Security-focused code review with attack surface mapping, risk classification, and vulnerability checklist
- debug skill: Rationalization Prevention table and Red Flags section to prevent premature fix attempts
- debug skill: Fix attempt counting in Phase 3 with escalation guidance
- critic skill: Blast Radius Thinking section for downstream impact analysis
- critic skill: Expanded security probe patterns (attacker mindset, trust boundaries)
- critic skill: Rationalization Prevention table
- design skill: Pre-Delivery Checklist (visual quality, interaction, responsive, accessibility)
- Explore agent: Brainstorming skill patterns for focused design discussions
- RDR-028: Skills.sh ecosystem research documenting patterns from trailofbits, obra, getsentry
- deep-research skill: Exhaustive investigation with citations, structured findings, and confidence levels
- Explore agent: Skill-powered subagent patterns in Step 4 (architecture and deep-research skills)
- Implement agent: Skill-powered subagent section (Step 3.5) for debug skill invocation
- prevailing-wisdom.md Section 8: Skill-Powered Subagents pattern documentation
- RDR-027: Skill-subagents research documenting the pattern
- Review agent: Skill-powered subagent section (Step 4.5) for critic and tech-debt skills
- RDR-026: MetaPrompts research (Rejected: meta-agent for creating agents; confirms our approach)
- AGENTS.md: `## Learned Patterns` section for repository-level pattern memory
- Implement agent: "Learning from Corrections" (Step 5) - persists user-taught patterns to AGENTS.md
- Explore agent: "Repository Patterns" (Step 5.5) - discovers and suggests patterns during research
- Explore agent: Staleness warning for task files >14 days old
- memory-and-continuity.md: Learned Patterns section documenting the new feature
- RDR-025: Copilot Memory research with partial adoption
- design skill: UI/UX design principles for dashboards, admin interfaces, SaaS products (4px grid, depth strategy, typography hierarchy)
- makefile skill: AI-guided Makefile creation with process lifecycle management patterns (PID tracking, logging, status monitoring)
- Implement agent: "Save Progress" handoff for session continuity
- Implement agent: "Saving Progress Mid-Implementation" section for state preservation
- Implement agent: "Repo-Specific Instructions" step to check AGENTS.md for post-implementation requirements
- AGENTS.md: Post-Implementation section with CHANGELOG, docs, and versioning requirements

### Changed

- install.sh: Agents now install to `~/.copilot/agents/` (was `~/Library/.../prompts/`)
- install.sh: Instructions now install to `~/.copilot/instructions/` (was `~/Library/.../prompts/`)
- install.sh: Automatically migrates old symlinks from deprecated prompts folder
- install.sh: Configures `chat.agentFilesLocations` and `chat.instructionsFilesLocations` in VS Code settings
- tests/test-install.sh: Updated to verify new installation paths
- Skill count increased from 5 to 8 (added design, makefile, consolidate-task, phase-review; merged janitor into tech-debt)
- Agents: Sandwich pattern for constraint adherence (early + late reinforcement)
- Explore agent: Reduced question-asking behavior for smoother workflow
- Explore agent: consolidated from 541 to 322 lines (40% reduction)
  - Merged intro sections, moved Guidelines up, simplified process steps (9→6)
  - Removed handoff-format templates (now using task.md format)
- Explore agent: task.md template reorganized - phases table now at top for quick reference
- Implement agent: consolidated from 402 to 326 lines (19% reduction)
  - Integrated orphaned sections (Attention Management, Resuming Work) into workflow
  - Merged Quality Checklist + Testing Requirements with Guidelines
- Implement agent: strengthened UI verification guidance - emphasize Playwright tests over manual verification
- RDR TEMPLATE: Slimmed format for research documents
- RDRs 003-019: Slimmed to 29-46 lines each (from 60-183 lines)
- 8 RDRs archived to docs/research/archive/ (RDR-001, 002, 006-009, 011, 021)
- Task folder naming: `.tasks/[slug]/` → `.tasks/[NNN]-[slug]/` (e.g., `001-add-auth`)
  - Sequential numbering for chronological ordering
  - Updated in explore, implement, review agents and documentation
- prevailing-wisdom.md: Removed Section 7 "Code Protection" (feature was removed per RDR-011)
- framework-comparison.md: Marked RIPER protection levels as "not adopted" with RDR-011 reference
- framework-comparison.md: Updated "Handoff pattern" → "task-centric persistence" for consistency
- memory-and-continuity.md: Replaced "Handoff agent" reference with "task-centric persistence"
- tech-debt skill: absorbed janitor skill content (deletion philosophy, safe deletion patterns, cleaning checklist)
- architecture skill: strengthened constraints with anti-patterns table and "Never Include" examples
- AGENTS.md: updated repository structure table (agents/skills count corrections)
- copilot-instructions.md: simplified to reference AGENTS.md for cross-agent instructions

### Fixed

- All skill descriptions: Standardized to start with "Use when" and include proper `'use X mode'` triggers
- validate-skills.sh: Fixed regex to accept single-quoted trigger phrases
- configure-vscode-settings.js: Fixed trailing comma issue when setting has empty dict
- test-install.sh: skill symlink path check now matches install.sh (`~/.copilot/skills/` instead of `~/.github/skills/`)
- test.yml: explicit zsh invocation for shell compatibility on GHA macOS runners

### Removed

- All handoff file references (`.github/handoffs/` patterns) from both agents
- janitor skill: functionality merged into tech-debt (80% overlap)
- Terminal instructions: removed outdated line-count restrictions (VSCode 1.108 has better terminal handling)

## [0.10.0] - 2026-01-09

### Added

- Task-centric persistence: "Continue working on [task-name]" reads prior context
- Descriptive filenames for research (e.g., `error_handling.md`, `auth_flow.md`)
- Phase-based workflow with status tracking (⬜ Not Started, 📋 Planned, 🔄 In Progress, ✅ Done)
- Optional detailed phase plans in `.tasks/[task]/plan/phase-N-[name].md`
- Task metadata in `.tasks/[task]/task.md`
- Explore agent: scoped write access to `.tasks/` directory only
- Explore agent: "Plan Next Phase" handoff for detailed planning
- Implement agent: phase detection logic (picks smallest planned unit)
- RDR-017: Task-centric persistence decisions

### Changed

- Agent count reduced from 5 to 4 (Handoff agent removed)
- Agent state now saved to `.tasks/[task-name]/` instead of `.github/handoffs/`
- Explore agent asks for task name at start and saves research with descriptive filenames
- Explore agent merges overview into task.md (single source of truth)
- Implement agent reads task context from `.tasks/` directory, lists available tasks
- Implement agent model changed to Claude Opus 4.5 for better quality
- Review agent reads task context before reviewing (now read-only, no persistence)
- Install script manages `.tasks/` gitignore pattern instead of `.github/handoffs/`

### Removed

- Handoff agent: functionality now handled by Explore agent with scoped write access
- Review agent write access: now strictly read-only with test execution capability

## [0.9.1] - 2026-01-08

### Fixed

- Claude Code slash command references in documentation (corrected `/project:*` to `/*`)
- Install script messages now show correct command format (`@agent-Explore`, `@agent-Implement`, etc.)

## [0.9.0] - 2026-01-07

### Added

- RDR-017: Agent specification compatibility research for VS Code and Claude Code
- Claude Code agent invocation (`@agent-Explore`, `@agent-Implement`, `@agent-Review`, `@agent-Commit`)
- Capabilities sections in all agents describing tool access levels
- Claude Code usage documentation in README

### Changed

- Agents now use platform-agnostic language ("When starting this phase" vs "When this agent is activated")
- Install script generates Claude Code commands from agent bodies by stripping YAML frontmatter
- Handoff references updated to generic "Proceed to..." language instead of button-specific text
- Explore agent model field corrected to "Claude Opus 4.5"

## [0.8.0] - 2026-01-04

### Added

- RDR-016: Agent consolidation decision record

### Changed

- Consolidated Research + Plan agents into Explore agent (now 5 agents instead of 6)
- Explore agent enhanced with all features from Research and Plan
- Handoff agent simplified to copy Explore output verbatim (deterministic handoffs)
- Review agent: Re-Plan → Re-Explore handoff

### Removed

- `research.agent.md` - functionality merged into Explore
- `plan.agent.md` - functionality merged into Explore

## [0.7.2] - 2026-01-04

### Added

- Research tasks for VSCode browser testing, Copilot settings, and agent tools

### Changed

- Commit agent: explicit handoff file exclusion, never use force flags, require confirmation before deleting handoffs
- Handoff agent: added Explore source type, explicit filename formatting rules
- Implement agent: preserve handoff files until review passes (previously deleted after implementation)

## [0.7.1] - 2026-01-03

### Added

- RDR-012: Manus planning-with-files pattern research
- Attention Management section in Implement agent (goal drift prevention)
- Goal drift prevention guidance in prevailing-wisdom.md
- Manus/planning-with-files framework comparison

### Changed

- Framework comparison expanded with Manus pattern analysis

## [0.7.0] - 2026-01-02

### Added

- Explore agent for interactive codebase navigation and learning
- Auto-advance from Research to Plan agent
- Repo-specific copilot instructions (`.github/copilot-instructions.md`)
- Autonomous feedback loop guidance in global instructions (log files, programmatic verification)
- Self-improving instructions pattern for new repos
- RDR-011: Code protection markers removal

### Removed

- Code protection markers (`[P]`, `[G]`, `[D]`) - unused feature, see RDR-011

## [0.6.0] - 2026-01-01

### Added

- Community engagement infrastructure (CONTRIBUTING.md, issue/PR templates, README badges)

### Changed

- Supported version matrix updated to 0.5.x

## [0.5.0] - 2026-01-01

### Added

- Autonomous subagent support for Research/Plan/Implement agents
- RDR-010: Subagents and context forking research

### Changed

- Implement agent now cleans up handoff files after completion

## [0.4.0] - 2025-12-31

### Added

- Memory and session continuity synthesis document
- Namespaced tool specifications for agents
- RDR-008: Handoff workspace constraint research
- RDR-009: MCP memory tools rejection research

### Changed

- README revamped with AGENTS branding and improved structure
- Handoffs moved to workspace `.github/handoffs/` with global gitignore

## [0.3.0] - 2025-12-30

### Added

- Handoff agent for multi-session continuity
- Handoff workflow integration into Research/Plan/Implement agents
- RDR-007: Mitsuhiko handoff pattern research

## [0.2.0] - 2025-12-29

### Added

- RDR-005: Beads memory system analysis
- RDR-006: Agentic coding trends analysis
- Skill validation enforcement
- Review agent requires verification evidence before approval
- Testing anti-patterns documentation

### Changed

- Architecture skill aligned with CSO pattern
- Agents simplified and cleaned up

## [0.1.1] - 2025-12-28

### Added

- Research Decision Record (RDR) format for documenting decisions
- Feature-dev patterns adopted in agents

## [0.1.0] - 2025-12-27

### Added

- Commit agent with Conventional Commits support
- Review agent with handoffs and iteration tracking
- Mandatory testing requirements for agents
- Global agent installation for VS Code and Claude Code
- CRITICAL section with inviolable rules in instructions
- Automatic installation of instruction files

### Changed

- Updated workflow diagram and agent table in README
- Simplified installation instructions

## [0.0.1] - 2025-12-26

### Added

- Initial release of AGENTS framework
- 5 core agents: Research, Plan, Implement, Review, Commit
- 6 skills: debug, tech-debt, architecture, mentor, janitor, critic
- 5 instruction files: global, python, typescript, testing, terminal
- Installation script for VS Code Copilot and Claude Code
- Comprehensive documentation and synthesis from multiple frameworks
- Source materials from 12-Factor Agents, HumanLayer, CursorRIPER, Superpowers

[Unreleased]: https://github.com/mcouthon/agents/compare/v3.0.0...HEAD
[3.0.0]: https://github.com/mcouthon/agents/compare/v2.1.0...v3.0.0
[2.1.0]: https://github.com/mcouthon/agents/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/mcouthon/agents/compare/v1.0.0...v2.0.0
[1.0.0]: https://github.com/mcouthon/agents/compare/v0.11.0...v1.0.0
[0.11.0]: https://github.com/mcouthon/agents/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/mcouthon/agents/compare/v0.9.1...v0.10.0
[0.9.1]: https://github.com/mcouthon/agents/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/mcouthon/agents/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/mcouthon/agents/compare/v0.7.2...v0.8.0
[0.7.2]: https://github.com/mcouthon/agents/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/mcouthon/agents/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/mcouthon/agents/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/mcouthon/agents/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/mcouthon/agents/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/mcouthon/agents/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/mcouthon/agents/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/mcouthon/agents/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/mcouthon/agents/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/mcouthon/agents/compare/v0.0.1...v0.1.0
[0.0.1]: https://github.com/mcouthon/agents/releases/tag/v0.0.1
