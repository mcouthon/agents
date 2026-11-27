---
name: handoff
description: "Prepare a session to be cleared: stop every subagent, background shell and detached script it started, write what the next agent needs to a handoff file on disk, and hand the owner one prompt to paste after /clear. Use when the owner is about to clear or compact a session, or asks for a handoff. Triggers on: '/handoff', 'handoff', 'hand off', 'before I clear', 'prepare to clear', 'clear context', 'save the context'. Full access mode - stops background work and writes the handoff file."

cc:
  allowed-tools: [Read, Write, Bash, Grep, Glob, mcp__state-manager__prime, mcp__state-manager__note, mcp__state-manager__decide]
---

# Handoff — Ready to Clear

The owner is about to clear this session. After it, the next agent knows only
what is on disk and the prompt the owner pastes. Do the three steps in order;
clearing is safe only when all three are done.

## 1. Stop everything still running

List every piece of background work this session started — background shells,
background subagents, detached REPL scripts, dev servers, watchers — from the
harness's own task list (and `running()` in a REPL). Stop each one, then list
again: the step is done only when the second list is empty.

- A subagent mid-work: wait for its result when it is close, else stop it and
  record in the handoff what it was doing and how far it got.
- A process started outside the harness (a server on a port): stop it only when
  this session started it; never one the owner or another session runs.
- A long command whose result matters (a full suite): wait for it and record its
  outcome rather than stopping it.

## 2. Write the context to disk

Write one handoff file — it replaces the conversation, so a stranger must be
able to continue from it alone:

- Bound to a task (the session has a task dir): `<task dir>/handoff.md`, and a
  one-line task `note` pointing at it.
- No task: `~/.agents/handoffs/<repo>-<branch>.md`.

Overwrite the previous handoff; only the latest state matters. Contents, each
section short and concrete, citing paths and lines:

- **Goal** — the owner's ask in their own words, and what done looks like.
- **State** — done, in flight, and the exact next step.
- **Decisions** — what was decided and why, with the owner's words where they
  gave them. An owner decision on a task phase not yet recorded goes through
  `decide` now.
- **Dead ends** — what was tried and why it failed, so it is not retried.
- **Open questions** — what still waits on the owner.
- **Working tree** — `git status --short` and the branch; uncommitted changes
  stay on disk as they are (commit only if the owner asked).
- **Verify** — the commands that prove the work, and their last real result.

A lesson that outlives this task goes where future sessions already look (the
session's memory, the repo's `AGENTS.md`), not only in the handoff. Read the
file back once written.

## 3. Hand over the prompt

End with one fenced block the owner pastes after `/clear`, and nothing else
to do:

```
Continue <the goal in a few words>. Read <handoff file path> first — it is the
whole context of the last session. <Bound: Call `prime` on <task dir>.>
Next step: <the exact next step>.
```

Absolute paths, no step the next agent could read from the file, under six
lines. Above it, one line: what is waiting on the owner, if anything, and that
the session is ready to clear.
