#!/usr/bin/env node
"use strict";

// `a lands --json --since <7 days ago>` over a history the size of a real one:
// 350 tasks (8 active, each bound to a live session row) and 500 lands, 60 of
// them inside the window. The active-task status and the liveness pass are
// inside the measured call; the bound is loose (1500 ms wall) because a CI
// box is slower than the 1 s target.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const SCRIPTS = __dirname;
const A = path.join(SCRIPTS, "bin", "a");
const BUDGET_MS = 1500;

let pass = 0, fail = 0;
function check(cond, msg) { if (cond) { pass++; console.log("OK: " + msg); } else { fail++; console.log("FAIL: " + msg); } }

const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agents-lands-timing-")));
const TASKS = path.join(T, "tasks");
const SESSIONS = path.join(T, "sessions");
fs.mkdirSync(path.join(T, "home"));
fs.mkdirSync(TASKS);
fs.mkdirSync(SESSIONS);
Object.assign(process.env, {
  HOME: path.join(T, "home"), AGENTS_TASKS_ROOT: TASKS, AGENTS_SESSIONS_ROOT: SESSIONS, AGENTS_DB: path.join(T, "agents.db"),
  AGENTS_TEST_SKIP_IDENTITY: "1",
});
delete process.env.AGENTS_SESSION_DIR;
delete process.env.CLAUDE_CODE_SESSION_ID;

const db = require(path.join(SCRIPTS, "lib", "db"));
const conn = db.open({ create: true });

const DAY = 86400000;
const KEY = "lst/lands";
const TASK_COUNT = 350, ACTIVE = 8, LANDS = 500, IN_WINDOW = 60;
const taskDirOf = (n) => path.join(TASKS, KEY, String(n).padStart(3, "0") + "-job-" + n);

for (let n = 1; n <= TASK_COUNT; n++) {
  const dirName = path.basename(taskDirOf(n));
  fs.mkdirSync(taskDirOf(n), { recursive: true });
  db.createTaskRow({
    repoKey: KEY, dirName, taskDir: taskDirOf(n), slug: dirName, number: n, title: "Job " + n, tier: "standard", mode: "full",
    created: "2026-10-01", approvals: "none", land: "per_phase", worktreePath: null, branch: null, phases: [{ id: 1, name: "Build", after: [] }],
  });
  if (n > ACTIVE) db.setTaskDisposition({ repoKey: KEY, dirName, disposition: "archived", taskDir: path.join(TASKS, "archive", KEY, dirName) });
  if (n <= ACTIVE) {
    conn.run(`INSERT INTO sessions (entry_id, session_id, terminal_id, repo_key, task_dir, agent, origin, cwd, pid, created_at, updated_at, ended_at, doc)
      VALUES (?, ?, NULL, ?, ?, 'conductor', 'cli', ?, ?, ?, ?, NULL, '{}')`,
      "e" + n, "live-" + n, KEY, taskDirOf(n), T, process.pid, new Date().toISOString(), new Date().toISOString());
  }
}

const now = Date.now();
for (let i = 0; i < LANDS; i++) {
  const taskId = db.taskIdOf(taskDirOf(1 + (i % TASK_COUNT)));
  db.appendEvent({ kind: "land", taskId, detail: JSON.stringify({ policy: "direct", branch: "main", head: String(i).padStart(40, "0"), pr_url: null }) });
}
const ids = conn.all("SELECT id FROM events WHERE kind = 'land' ORDER BY id").map((r) => r.id);
ids.forEach((id, i) => {
  const ageDays = i < IN_WINDOW ? 1 + (i % 6) : 10 + i;
  conn.run("UPDATE events SET at = ? WHERE id = ?", new Date(now - ageDays * DAY).toISOString(), id);
});

const since = new Date(now - 7 * DAY).toISOString().slice(0, 10);
const run = () => {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [A, "lands", "--json", "--since", since], { encoding: "utf8", timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, ms: Number((process.hrtime.bigint() - t0) / 1000000n), out: r.stdout, err: r.stderr };
};

const first = run();
const payload = JSON.parse(first.out || "{}");
check(first.status === 0 && Array.isArray(payload.lands) && payload.lands.length === IN_WINDOW,
  "the 7-day window returns its " + IN_WINDOW + " lands (exit " + first.status + ", " + (payload.lands && payload.lands.length) + ": " + (first.err || "").slice(0, 200) + ")");
const runs = [first, run(), run()];
const median = runs.map((r) => r.ms).sort((a, b) => a - b)[1];
check(median < BUDGET_MS, "a lands --json over 350 tasks and 500 lands takes " + median + " ms median (budget " + BUDGET_MS + " ms)");

fs.rmSync(T, { recursive: true, force: true });
console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail > 0 ? 1 : 0);
