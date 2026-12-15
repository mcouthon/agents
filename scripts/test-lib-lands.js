#!/usr/bin/env node
"use strict";
// The land history reader: lands of live and archived tasks, shaped for the
// `a lands` contract, read without writing. Isolation: nothing here may touch
// the real HOME, config, git config, zmx or sessions.

(function isolateEnv() {
  const fs = require("fs"), os = require("os"), path = require("path");
  const t = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agents-lands-")));
  for (const d of ["home", "xdg", "tasks", "sessions", "logs"]) fs.mkdirSync(path.join(t, d));
  fs.writeFileSync(path.join(t, "cfg.json"), "{}");
  Object.assign(process.env, {
    HOME: path.join(t, "home"),
    AGENTS_CONFIG_PATH: path.join(t, "cfg.json"),
    XDG_CONFIG_HOME: path.join(t, "xdg"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com",
    GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com",
    AGENTS_TASKS_ROOT: path.join(t, "tasks"),
    AGENTS_SESSIONS_ROOT: path.join(t, "sessions"),
    AGENTS_LOGS_ROOT: path.join(t, "logs"),
    AGENTS_DB: path.join(t, "agents.db"),
    AGENTS_TEST_TMP: t,
    AGENTS_TEST_SKIP_IDENTITY: "1",
  });
  for (const k of ["AGENTS_SESSION_DIR", "AGENTS_SESSION_ID", "AGENTS_NODE", "AGENTS_HOOKS_OFF",
    "CLAUDE_CODE_SESSION_ID", "CLAUDE_PID", "ZMX_SESSION"]) delete process.env[k];
})();

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const db = require("./lib/db");
const session = require("./lib/session");
const taskLib = require("./lib/task");
const lands = require("./lib/lands");
const { repoKey } = require("./lib/repo");
const world = require("./fixture-world");

let pass = 0, fail = 0;
function check(cond, msg) { if (cond) { pass++; console.log("OK: " + msg); } else { fail++; console.log("FAIL: " + msg); } }

const T = process.env.AGENTS_TEST_TMP;
let counter = 0;
const mk = (label) => { const d = path.join(T, `${label}-${++counter}`); fs.mkdirSync(d, { recursive: true }); return d; };

function makeRepo(name) {
  const dir = path.join(mk("repo"), name);
  world.cloneRepo(T, name, dir, `https://github.com/acme/${name}.git`);
  db.upsertRepo(`github.com/acme/${name}`, { main_root: dir });
  return dir;
}

function mkTask(key, slug, { done = false } = {}) {
  const created = taskLib.createTask({ repo: key, title: slug, slug, mode: "full", tier: "standard", phases: [{ id: 1, name: "Build" }], description: "" });
  if (done) {
    db.setTaskKnob(db.taskIdOf(created.task_dir), "approvals", "ask");
    taskLib.checkPhase({ taskDir: created.task_dir, phaseId: 1 });
  }
  return created.task_dir;
}

/** Appends a land event to the task at `dir`, stamped `at` when given; returns its event id. */
function land(dir, detail, at) {
  db.appendEvent({ kind: "land", taskId: db.taskIdOf(dir), detail: JSON.stringify(detail) });
  const conn = db.open();
  const id = Number(conn.get("SELECT max(id) AS n FROM events").n);
  if (at) conn.run("UPDATE events SET at = ? WHERE id = ?", at, id);
  return id;
}

const headOf = (key) => execFileSync("git", ["-C", key.main_root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const build = (opts) => lands.build(opts).lands;
const byNumber = (list, n) => list.filter((l) => l.number === n);

const repoDir = makeRepo("acme");
const key = repoKey(repoDir);
const HEAD = headOf(key);

// Archived task: its lands stay, with the live path and the outcome recorded at archive.
{
  const dir = mkTask(key, "old");
  land(dir, { policy: "direct", branch: "main", head: HEAD });
  taskLib.closeTask({ taskDir: dir, repoKeyObj: key });
  const [l] = byNumber(build(), 1);
  check(l && l.archived === true && l.status === "open" && l.status_source === "close", "an unlanded task archived reads open, recorded at close");
  check(l && l.task_dir === path.join(process.env.AGENTS_TASKS_ROOT, "github.com/acme/acme", "001-old"), `an archived task's task_dir is the live path (${l && l.task_dir})`);
}

// Statuses of active tasks: live session, no session, all checked and landed.
{
  const bound = mkTask(key, "bound");
  const idle = mkTask(key, "idle");
  const shipped = mkTask(key, "shipped", { done: true });
  for (const dir of [bound, idle]) land(dir, { policy: "direct", branch: "main", head: HEAD });
  land(shipped, { head: HEAD, migrated: true });
  session.register({ origin: "cli", initiator: "user", cwd: "/tmp", agent: "conductor", terminal_id: "t1", pid: process.pid,
    session_id: "aaaa0001-0000-4000-8000-000000000001", session_dir: path.join(process.env.AGENTS_SESSIONS_ROOT, "t1"), task_dir: bound, repo_key: key.key });
  const all = build();
  const statusOf = (n) => byNumber(all, n)[0].status;
  check(statusOf(2) === "in_progress" && statusOf(3) === "open" && statusOf(4) === "done", `active tasks read in_progress, open, done (${statusOf(2)}, ${statusOf(3)}, ${statusOf(4)})`);
  check(byNumber(all, 2)[0].status_source === "live" && byNumber(all, 2)[0].archived === false, "an active task's status is computed live");

  const migrated = byNumber(all, 4)[0];
  check(migrated.policy === null && migrated.branch === null && migrated.migrated === true && migrated.head === HEAD, "a migrated land has no policy or branch, migrated true");
}

// Several lands of one task, direct lands with and without a head.
{
  const dir = mkTask(key, "many");
  land(dir, { policy: "direct", branch: "main", head: HEAD });
  land(dir, { policy: "direct", branch: "main" });
  land(dir, { policy: "pr", branch: "wt/5", head: HEAD, pr_url: "https://github.com/acme/acme/pull/77" });
  const mine = byNumber(build(), 5);
  check(mine.length === 3 && mine[0].event_id < mine[1].event_id && mine[1].event_id < mine[2].event_id, "every land of a task comes back in event order");
  check(mine[0].pr === null && mine[0].layers === null && mine[0].head === HEAD, "a direct land has no pr or layers and its head");
  check(mine[1].pr === null && mine[1].head === null, "a direct land without a head reads head null");
  check(mine[2].pr.number === 77 && mine[2].pr.merged === false && mine[2].pr.merged_at === null, "a single-PR land reads its PR number, not recorded merged");
}

// A stacked land: one layer merged at land time, one recorded merged later.
{
  const dir = mkTask(key, "stacked");
  const layer = (group, merged) => ({ group, ref: `wt/6.${group}`, base: "main", pr_url: `https://github.com/acme/acme/pull/1${group === "A" ? 1 : group === "B" ? 2 : 3}`, tip: "abc", merged });
  land(dir, { policy: "pr", branch: "wt/6", head: HEAD, pr_url: "https://github.com/acme/acme/pull/12", stack: 7,
    layers: [layer("A", true), layer("B", false), layer("C", false)] });
  db.appendEvent({ kind: "layer_merged", taskId: db.taskIdOf(dir), detail: JSON.stringify({ ref: "wt/6.B" }) });
  const [l] = byNumber(build(), 6);
  const merged = l.layers.map((x) => x.pr.merged);
  check(JSON.stringify(merged) === "[true,true,false]" && l.layers[1].pr.number === 12, `layers read merged at land time or later (${merged})`);
  check(l.stack === 7 && l.layers[0].base === "main" && l.pr.number === 12 && l.pr.merged === true, "a stacked land carries its stack, bases and the landed group's PR");
}

// Date filters over four lands of one task.
{
  const dir = mkTask(key, "dated");
  for (const at of ["2026-12-07T23:59:00.000Z", "2026-12-08T00:00:00.000Z", "2026-12-14T23:59:00.000Z", "2026-12-15T00:00:00.000Z"]) {
    land(dir, { policy: "direct", branch: "main", head: HEAD }, at);
  }
  const days = (opts) => byNumber(build(opts), 7).map((l) => l.at.slice(0, 10) + "T" + l.at.slice(11, 16));
  check(JSON.stringify(days({ since: "2026-12-08" })) === '["2026-12-08T00:00","2026-12-14T23:59","2026-12-15T00:00"]', "a date-only since is inclusive");
  check(JSON.stringify(days({ until: "2026-12-14" })) === '["2026-12-07T23:59","2026-12-08T00:00","2026-12-14T23:59"]', "a date-only until covers its whole day");
  check(JSON.stringify(days({ until: "2026-12-14T23:59:00.000Z" })) === '["2026-12-07T23:59","2026-12-08T00:00","2026-12-14T23:59"]', "a full ISO until is the exact instant, inclusive");
  check(JSON.stringify(days({ until: "2026-12-14T23:58:59.999Z" })) === '["2026-12-07T23:59","2026-12-08T00:00"]', "a full ISO until just before a land excludes it");
  let message = "";
  try { build({ since: "last tuesday" }); } catch (err) { message = err.message; }
  check(message.includes("--since"), `a bad date throws naming the flag (${message})`);
}

// The repo filter, also for a path-shaped key; deleted tasks are left out.
{
  const other = repoKey(makeRepo("beta"));
  const otherDir = mkTask(other, "elsewhere");
  land(otherDir, { policy: "direct", branch: "main", head: HEAD });
  const filtered = build({ repoKey: "github.com/acme/beta" });
  check(filtered.length === 1 && filtered[0].repo_key === "github.com/acme/beta", "the repo filter returns only that repo's lands");

  const localDir = path.join(process.env.AGENTS_TASKS_ROOT, "local/work/proj", "001-local");
  db.createTaskRow({ repoKey: "/local/work/proj", dirName: "001-local", taskDir: localDir, slug: "local", number: 1, title: "local", phases: [] });
  land(localDir, { policy: "direct", branch: "main", head: HEAD });
  check(build({ repoKey: "/local/work/proj" }).length === 1, "a path-shaped repo key matches its stored form");

  const before = build().length;
  db.setTaskDisposition({ repoKey: other.key, dirName: path.basename(otherDir), disposition: "deleted" });
  check(build().length === before - 1 && build({ repoKey: "github.com/acme/beta" }).length === 0, "a deleted task's lands are absent");
}

// An archived task that had landed reads done; one archived before outcomes were recorded reads closed.
{
  const shipped = mkTask(key, "shipped-old", { done: true });
  land(shipped, { head: HEAD, migrated: true });
  taskLib.closeTask({ taskDir: shipped, repoKeyObj: key });
  const [done] = byNumber(build(), 8);
  check(done.status === "done" && done.status_source === "close", `a landed task archived reads done, recorded at close (${done.status}, ${done.status_source})`);

  const older = mkTask(key, "no-record");
  land(older, { policy: "direct", branch: "main", head: HEAD });
  db.setTaskDisposition({ repoKey: key.key, dirName: path.basename(older), disposition: "archived" });
  const [closed] = byNumber(build(), 9);
  check(closed.status === "closed" && closed.status_source === null, "an archived task with no recorded outcome reads closed");
}

// Archiving asks GitHub about a stacked task's layers: all merged reads done with merge dates; a gh failure still archives, open.
{
  const stackJson = JSON.stringify({ pull_requests: [
    { number: 21, merged_at: "2026-12-10T10:00:00Z" }, { number: 22, merged_at: "2026-12-11T10:00:00Z" }] });
  const ghDir = path.join(T, "gh-merged");
  fs.mkdirSync(ghDir);
  fs.writeFileSync(path.join(ghDir, "gh"), `#!/bin/sh\necho '${stackJson}'\n`, { mode: 0o755 });
  const failDir = path.join(T, "gh-failing");
  fs.mkdirSync(failDir);
  fs.writeFileSync(path.join(failDir, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const layer = (group, n) => ({ group, ref: `wt/10.${group}`, base: "main", pr_url: `https://github.com/acme/acme/pull/${n}`, tip: "abc", merged: false });
  const stackedLand = (slug, a, b) => {
    const dir = mkTask(key, slug, { done: true });
    land(dir, { policy: "pr", branch: "wt/10", head: HEAD, pr_url: `https://github.com/acme/acme/pull/${b}`, stack: 9, layers: [layer("A", a), layer("B", b)] });
    return dir;
  };
  const originalPath = process.env.PATH;

  process.env.PATH = `${ghDir}:${originalPath}`;
  taskLib.closeTask({ taskDir: stackedLand("stack-merged", 21, 22), repoKeyObj: key });
  const [merged] = byNumber(build(), 10);
  check(merged.status === "done" && merged.status_source === "close", `a stack GitHub reports merged archives as done (${merged.status}, ${merged.status_source})`);
  check(JSON.stringify(merged.layers.map((x) => [x.pr.merged, x.pr.merged_at])) === '[[true,"2026-12-10T10:00:00Z"],[true,"2026-12-11T10:00:00Z"]]', "its layers read merged with the merge dates");

  process.env.PATH = `${failDir}:${originalPath}`;
  let failed = null;
  try { taskLib.closeTask({ taskDir: stackedLand("stack-gh-down", 31, 32), repoKeyObj: key }); } catch (err) { failed = err; }
  process.env.PATH = originalPath;
  const [down] = byNumber(build(), 11);
  check(!failed && down.archived === true && down.status === "open" && down.layers.every((x) => x.pr.merged === false), `a failing gh still archives the stack, open (${failed ? failed.message : JSON.stringify([down.archived, down.status, down.layers.map((x) => x.pr)])})`);
}

// Reading changes nothing in the database.
{
  const dbFile = process.env.AGENTS_DB;
  const snapshot = () => { const s = fs.statSync(dbFile); return `${s.size}:${s.mtimeMs}:${db.maxEventId()}`; };
  const before = snapshot();
  const payload = lands.build({ since: "2026-01-01" });
  check(snapshot() === before && payload.data_version === db.maxEventId(), "build leaves the database file and its newest event id unchanged");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
