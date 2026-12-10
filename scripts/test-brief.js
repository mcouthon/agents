#!/usr/bin/env node
"use strict";
// brief: the compiler of the owner's standing judgments — the coordinator's own
// brief, the seat slice filtered by label, and the freshness check. Driven
// through the CLI over synthetic homes with invented labels and repo keys.
// Isolation: nothing here may touch the real HOME, db, git config or tasks.

(function isolateEnv() {
  const fs = require("fs"), os = require("os"), path = require("path");
  const t = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agents-brief-")));
  for (const d of ["home", "xdg", "tasks", "sessions"]) fs.mkdirSync(path.join(t, d));
  fs.writeFileSync(path.join(t, "cfg.json"), "{}");
  Object.assign(process.env, {
    HOME: path.join(t, "home"),
    AGENTS_CONFIG_PATH: path.join(t, "cfg.json"),
    XDG_CONFIG_HOME: path.join(t, "xdg"),
    AGENTS_DB: path.join(t, "agents.db"),
    AGENTS_TASKS_ROOT: path.join(t, "tasks"),
    AGENTS_SESSIONS_ROOT: path.join(t, "sessions"),
    BRIEF_NOW: "2026-12-01T00:00:00Z",
    AGENTS_TEST_TMP: t,
  });
  for (const k of ["AGENTS_SESSION_DIR", "AGENTS_SESSION_ID", "ZMX_SESSION", "CLAUDE_CODE_SESSION_ID"]) delete process.env[k];
})();

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const T = process.env.AGENTS_TEST_TMP;
const BRIEF = path.join(__dirname, "bin", "brief");
const db = require("./lib/db");

let pass = 0, fail = 0;
function check(cond, msg) { if (cond) { pass++; console.log("OK: " + msg); } else { fail++; console.log("FAIL: " + msg); } }

// ---------------------------------------------------------------- the fixture

const LABELS = { order: ["low", "mid", "high"], repos: { "git.test/org/open": "low", "git.test/org/closed": "high" }, default: "high" };
const LONG = "x".repeat(150);

let homeCount = 0;
function mkHome(lines, { labels = LABELS } = {}) {
  const home = path.join(T, "home-" + (++homeCount));
  fs.mkdirSync(path.join(home, "judgments"), { recursive: true });
  const rows = lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l)));
  fs.writeFileSync(path.join(home, "judgments", "autonomy.jsonl"), rows.join("\n") + "\n");
  if (labels) fs.writeFileSync(path.join(home, "labels.json"), JSON.stringify(labels));
  return home;
}

function judgment(n, over = {}) {
  const id = "J-" + String(n).padStart(4, "0");
  return {
    v: 1, id, area: "autonomy", kind: "boundary", steers: "action", statement: "rule " + id, reason: "r",
    scope: "scope " + id, label: "low", status: "standing", n: 1, first: "2026-11-01", last: "2026-11-20",
    evidence: ["d:1"], supersedes: [], superseded_by: null, reviewed: null, ...over,
  };
}

function run(home, ...args) {
  const r = spawnSync("node", [BRIEF, home, ...args], { encoding: "utf8", env: process.env });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const briefOf = (home) => fs.readFileSync(path.join(home, "brief.md"), "utf8");
const ledgerOf = (home) => fs.readFileSync(path.join(home, "judgments", "autonomy.jsonl"), "utf8");

// The engine knows tasks in an open repo and a closed one, and a review decision.
db.open({ create: true });
function mkTask(repoKey, dirName) {
  const taskDir = path.join(process.env.AGENTS_TASKS_ROOT, repoKey, dirName);
  fs.mkdirSync(taskDir, { recursive: true });
  const id = db.createTaskRow({ repoKey, dirName, taskDir, slug: dirName, number: 1, title: dirName, tier: "standard", mode: "fast", created: "2026-11-01", phases: [] });
  return { taskDir, id };
}
const openTask = mkTask("git.test/org/open", "001-open");
const closedTask = mkTask("git.test/org/closed", "001-closed");
const recentReview = db.insertDecision({ task_id: openTask.id, phase_id: null, choice: "A", gate: "review", quote: "q", recorded_by: "t", decided_at: "2026-11-25T10:00:00Z" });

// ---------------------------------------------------------------- the tests

{
  const home = mkHome([
    judgment(1), judgment(2, { status: "provisional" }), judgment(3, { status: "superseded" }), judgment(4, { status: "retired" }),
  ]);
  const r = run(home);
  const body = briefOf(home);
  check(r.code === 0 && r.out.startsWith("brief=written"), "compile writes the brief and prints brief=written (" + r.out.split("\n")[0] + ")");
  check(body.includes("J-0001 ·"), "a standing line appears");
  check(!body.includes("J-0002") && !body.includes("J-0003") && !body.includes("J-0004"), "provisional, superseded and retired lines never appear");
}

{
  const home = mkHome([judgment(1, { label: "high" }), judgment(2, { label: "low" })]);
  const lowSeat = run(home, "--for", openTask.taskDir);
  const highSeat = run(home, "--for", closedTask.taskDir);
  check(lowSeat.out.includes("J-0002") && !lowSeat.out.includes("J-0001"), "a high-labelled rule is absent from a low-repo seat's slice");
  check(highSeat.out.includes("J-0001") && highSeat.out.includes("J-0002"), "a high-repo seat sees every label");
  run(home);
  check(briefOf(home).includes("J-0001"), "the coordinator's own brief carries the high-labelled rule");
}

{
  const home = mkHome([judgment(1, { label: undefined }), judgment(2, { label: "low" })]);
  const lowSeat = run(home, "--for", openTask.taskDir);
  const highSeat = run(home, "--for", closedTask.taskDir);
  check(lowSeat.code === 0 && !lowSeat.out.includes("J-0001") && lowSeat.out.includes("J-0002"), "an untagged rule counts as the most restrictive and does not block the slice");
  check(highSeat.out.includes("J-0001"), "an untagged rule reaches the most restrictive seat");
}

{
  const home = mkHome([judgment(1)], { labels: null });
  const slice = run(home, "--for", openTask.taskDir);
  const compile = run(home);
  check(slice.code === 2 && slice.err.includes("labels.json"), "labelled rules without a label map refuse the slice (exit " + slice.code + ")");
  check(compile.code === 0 && briefOf(home).includes("J-0001"), "the coordinator's brief still compiles without a label map");
}

{
  const home = mkHome([judgment(1, { label: undefined })], { labels: null });
  const slice = run(home, "--for", openTask.taskDir);
  check(slice.code === 0 && slice.out.includes("J-0001"), "untagged rules in a home with no label map are admitted");
}

{
  const wording = [];
  for (let i = 1; i <= 30; i++) wording.push(judgment(i, { steers: "ranking", kind: "preference", statement: LONG + " " + i, n: i }));
  const home = mkHome(wording);
  run(home);
  const body = briefOf(home);
  check(body.includes("J-0030 ·") && !body.includes("J-0001 ·"), "over the wording cap the highest-n rules stay and the lowest drop");
  check(/## Wording and ranking — \d+ of 30, \d+ bytes; \d+ more by slice/.test(body), "the overflow is a count in the section header");
}

{
  const boundary = [];
  for (let i = 1; i <= 100; i++) boundary.push(judgment(i, { statement: LONG + " " + i }));
  const home = mkHome(boundary);
  run(home);
  const body = briefOf(home);
  check(body.includes("## Boundary — 100 rules") && body.includes("J-0001 ·") && body.includes("J-0100 ·"), "boundary rules past the ceiling are all carried");
  check(body.includes("consolidate at review"), "boundary rules past the ceiling ask for a consolidation at review");
}

{
  const home = mkHome([judgment(1, { superseded_by: ["J-0009"] })]);
  run(home);
  const slice = run(home, "--for", openTask.taskDir);
  check(briefOf(home).includes("contested by J-0009: ask first") && briefOf(home).includes("- contested: J-0001"), "a contested rule is marked in the brief and listed for review");
  check(slice.out.includes("contested by J-0009: ask first"), "a contested rule is marked in the seat slice");
}

{
  const home = mkHome([
    judgment(1, { last: "2026-06-01" }),
    judgment(2, { last: "2026-06-01", reviewed: "d:" + recentReview }),
    judgment(3, { last: "2026-11-20" }),
  ]);
  run(home);
  const body = briefOf(home);
  check(body.includes("- aged 90+ days, still in force: J-0001\n"), "only the rule with old evidence and no recent review is aged");
  check(body.includes("J-0001 ·"), "an aged rule stays in force");
}

{
  const home = mkHome([
    judgment(1, { audience: "coordinator" }),
    judgment(2, { repos: ["git.test/org/closed"] }),
    judgment(3),
  ]);
  const openSlice = run(home, "--for", openTask.taskDir);
  const closedSlice = run(home, "--for", closedTask.taskDir);
  check(!openSlice.out.includes("J-0001") && !closedSlice.out.includes("J-0001"), "a coordinator-audience rule is absent from every slice");
  check(!openSlice.out.includes("J-0002") && closedSlice.out.includes("J-0002"), "a rule confined to a repo is absent from another repo's slice");
}

{
  const home = mkHome([judgment(1), judgment(2, { status: "provisional" })]);
  run(home);
  const again = run(home);
  const fresh = run(home, "--check");
  check(again.out === "brief=unchanged\n" && fresh.out === "brief=fresh\n", "unchanged inputs write nothing and check as fresh");
  fs.writeFileSync(path.join(home, "judgments", "autonomy.jsonl"), [judgment(1), judgment(2, { status: "provisional", statement: "edited" })].map((l) => JSON.stringify(l)).join("\n") + "\n");
  check(run(home, "--check").out === "brief=fresh\n", "a changed provisional line leaves the brief fresh");
  fs.writeFileSync(path.join(home, "judgments", "autonomy.jsonl"), [judgment(1, { statement: "edited" }), judgment(2, { status: "provisional" })].map((l) => JSON.stringify(l)).join("\n") + "\n");
  check(run(home, "--check").out === "brief=stale changed=J-0001\n", "a changed standing line makes it stale and names the id");
  const rewrite = run(home);
  check(rewrite.out.startsWith("brief=written\n~ J-0001 ·"), "a recompile prints only the changed line (" + rewrite.out.split("\n")[1] + ")");
}

{
  const home = mkHome([judgment(1), "{not json", judgment(2)]);
  const r = run(home);
  check(r.code === 0 && briefOf(home).includes("J-0001 ·") && briefOf(home).includes("J-0002 ·"), "a malformed line is skipped and the rest compile");
  check(r.err.includes("skipped autonomy.jsonl:2"), "the skipped line is named on stderr (" + r.err.trim() + ")");
}

{
  const none = run(path.join(T, "no-such-home"));
  const noLedger = path.join(T, "bare-home");
  fs.mkdirSync(noLedger);
  const bare = run(noLedger);
  const unknownTask = run(mkHome([judgment(1)]), "--for", path.join(process.env.AGENTS_TASKS_ROOT, "git.test/org/open", "999-ghost"));
  check(none.code === 2 && bare.code === 2, "a missing home or ledger is a whole-input problem (exit 2)");
  check(unknownTask.code === 2, "a task the engine does not know refuses the slice (exit 2)");
}

{
  const home = mkHome([judgment(1), judgment(2, { superseded_by: "J-0007" }), judgment(3, { status: "provisional" })]);
  const before = ledgerOf(home);
  run(home); run(home, "--check"); run(home, "--for", openTask.taskDir);
  check(ledgerOf(home) === before, "no run changes the judgments");
}

console.log("\nbrief: " + pass + " passed, " + fail + " failed");
process.exit(fail === 0 ? 0 : 1);
