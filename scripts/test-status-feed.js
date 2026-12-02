#!/usr/bin/env node
"use strict";
// status-feed: the checked writer of the coordinator's status.json and its
// staleness checker. Every assertion goes through the CLI, against a synthetic
// engine (temp database and tasks root) and invented repos.
// Isolation: nothing here may touch the real HOME, db or tasks.

(function isolateEnv() {
  const fs = require("fs"), os = require("os"), path = require("path");
  const t = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agents-status-feed-")));
  for (const d of ["home", "xdg"]) fs.mkdirSync(path.join(t, d));
  fs.mkdirSync(path.join(t, "home", ".claude"), { recursive: true });
  fs.mkdirSync(path.join(t, "home", ".agents"), { recursive: true });
  fs.writeFileSync(path.join(t, "home", ".agents", "repo-policies.json"), "{}");
  fs.writeFileSync(path.join(t, "cfg.json"), "{}");
  Object.assign(process.env, {
    HOME: path.join(t, "home"),
    AGENTS_CONFIG_PATH: path.join(t, "cfg.json"),
    XDG_CONFIG_HOME: path.join(t, "xdg"),
    AGENTS_TEST_TMP: t,
  });
  for (const k of ["AGENTS_SESSION_DIR", "AGENTS_SESSION_ID", "AGENTS_DB", "AGENTS_TASKS_ROOT",
    "AGENTS_SESSIONS_ROOT", "ZMX_SESSION", "CLAUDE_CODE_SESSION_ID", "STATUS_FEED_NOW"]) delete process.env[k];
})();

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const T = process.env.AGENTS_TEST_TMP;
const FEED = path.join(__dirname, "bin", "status-feed");

const db = require("./lib/db");
const taskLib = require("./lib/task");

let pass = 0, fail = 0;
function check(cond, msg) { if (cond) { pass++; console.log("OK: " + msg); } else { fail++; console.log("FAIL: " + msg); } }
const mk = (label) => { const d = path.join(T, `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`); fs.mkdirSync(d, { recursive: true }); return d; };

// ---------------------------------------------------------------- the fixture

const root = mk("world");
const dbFile = path.join(root, "agents.db");
const tasksRoot = path.join(root, "tasks");
fs.mkdirSync(tasksRoot);
Object.assign(process.env, { AGENTS_DB: dbFile, AGENTS_TASKS_ROOT: tasksRoot, AGENTS_SESSIONS_ROOT: path.join(root, "sessions") });
db.open({ create: true });

const REPO = "github.com/acme/widgets";
const OTHER_REPO = "github.com/acme/gadgets";
const mkTask = (slug, repo = REPO) => taskLib.createTask({
  repo: { key: repo }, title: slug, slug, mode: "fast", tier: "standard", phases: [{ id: 1, name: "Build" }], description: "",
}).task_dir;
const dirOf = (taskDir) => path.basename(taskDir);
const closeTask = (taskDir, repo = REPO) => db.setTaskDisposition({ repoKey: repo, dirName: path.basename(taskDir), disposition: "archived" });
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function feed(dir, args, env = {}) {
  const r = spawnSync(process.execPath, [FEED, dir, ...args], {
    encoding: "utf8", timeout: 60000, cwd: T, env: { ...process.env, TZ: "UTC", ...env },
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
const at = (iso) => ({ STATUS_FEED_NOW: iso });
const statusFile = (dir) => path.join(dir, "status.json");
const readFeed = (dir) => JSON.parse(fs.readFileSync(statusFile(dir), "utf8"));
const rowsIn = (dir) => readFeed(dir).tracks.flatMap((t) => t.tasks);
const writeRow = (dir, taskDir, extra = [], env = {}) => feed(dir, ["task", taskDir, "--where", "w", "--on-plan", "yes", "--waiting-on", "owner", ...extra], env);

function refuses(label, dir, args, field) {
  const before = fs.readFileSync(statusFile(dir));
  const r = feed(dir, args);
  check(r.status === 2 && r.err.startsWith("status-feed: ") && r.err.includes(field) && fs.readFileSync(statusFile(dir)).equals(before),
    `3: ${label} exits 2, names ${field} and leaves the file byte-identical (exit ${r.status}, ${r.err.trim()})`);
}

// ---------------------------------------------------------------- 1 a task row

{
  const dir = mk("coord");
  const one = mkTask("one");
  const r = writeRow(dir, one, ["--note", "first"], at("2020-03-10T10:00:00.000Z"));
  const parsed = readFeed(dir);
  const track = parsed.tracks[0];
  check(r.status === 0 && r.out.startsWith("wrote=task"), `1: task writes (exit ${r.status}, ${r.out.trim()})`);
  check(parsed.v === 1 && parsed.tz === "UTC" && parsed.week_start === "2020-03-08" && parsed.written_at === "2020-03-10T10:00:00.000Z",
    "1: the file is v1 with written_at, week_start and tz");
  check(track.project === "widgets" && track.repos[0] === REPO, "1: the row sits under its repo's track");
  check(track.tasks[0].task.repo === REPO && track.tasks[0].task.number === 1 && track.tasks[0].task.dir === "001-one" && track.tasks[0].note === "first"
    && track.tasks[0].as_of === "2020-03-10T10:00:00.000Z", "1: the row carries repo, number, dir, note and as_of");
  writeRow(dir, one);
  check(!("note" in rowsIn(dir)[0]), "1: a second task call without --note leaves no note");
}

// ---------------------------------------------------------------- 2 text survives verbatim

{
  const dir = mk("coord");
  const text = "it's \"quoted\" \\back $HOME `tick` ünï — ✓";
  const quoted = mkTask("quoted");
  feed(dir, ["task", quoted, "--where", text, "--on-plan", "yes", "--waiting-on", "owner"]);
  feed(dir, ["headline", text]);
  feed(dir, ["landed", REPO, "12", "--line", text]);
  const parsed = readFeed(dir);
  check(parsed.tracks[0].tasks[0].where === text && parsed.headline === text && parsed.tracks[0].landed[0].line === text, "2: the file holds the text exactly");
  const shown = feed(dir, ["show"]).out;
  check(shown.includes(`headline: ${text}`) && shown.includes(`widgets/${dirOf(quoted)}: ${text} | on_plan=yes`), "2: show prints the text exactly");
}

// ---------------------------------------------------------------- 3 refusals leave the file alone

{
  const dir = mk("coord");
  const one = mkTask("refused");
  writeRow(dir, one);
  const good = ["task", one, "--where", "w", "--on-plan", "yes", "--waiting-on", "owner"];
  refuses("a bad enum", dir, ["task", one, "--where", "w", "--on-plan", "maybe", "--waiting-on", "owner"], "on_plan");
  refuses("an over-cap line", dir, ["task", one, "--where", "x".repeat(201), "--on-plan", "yes", "--waiting-on", "owner"], "where");
  refuses("a newline", dir, ["task", one, "--where", "a\nb", "--on-plan", "yes", "--waiting-on", "owner"], "where");
  refuses("a missing --where", dir, ["task", one, "--on-plan", "yes", "--waiting-on", "owner"], "where");
  refuses("an unknown flag", dir, [...good, "--bogus", "1"], "--bogus");
  refuses("an unknown task", dir, ["task", path.join(tasksRoot, REPO, "999-nope"), "--where", "w", "--on-plan", "yes", "--waiting-on", "owner"], "task-dir");
  refuses("a bad repo key", dir, ["track", "notarepo", "--trajectory", "t", "--state", "quiet"], "repo");
  refuses("a bad ref", dir, ["landed", REPO, "zzz", "--line", "l"], "ref");
}

// ---------------------------------------------------------------- 4 waiting_since

{
  const dir = mk("coord");
  const one = mkTask("waits");
  writeRow(dir, one, [], at("2020-03-10T10:00:00.000Z"));
  check(rowsIn(dir)[0].waiting_since === "2020-03-10T10:00:00.000Z", "4: waiting_since starts at the first write");
  writeRow(dir, one, [], at("2020-03-10T11:00:00.000Z"));
  check(rowsIn(dir)[0].waiting_since === "2020-03-10T10:00:00.000Z", "4: the same waiting_on keeps waiting_since");
  feed(dir, ["task", one, "--where", "w", "--on-plan", "yes", "--waiting-on", "reviewer"], at("2020-03-10T12:00:00.000Z"));
  check(rowsIn(dir)[0].waiting_since === "2020-03-10T12:00:00.000Z", "4: a changed waiting_on resets waiting_since");
  feed(dir, ["task", one, "--where", "w", "--on-plan", "yes", "--waiting-on", "nothing"], at("2020-03-10T13:00:00.000Z"));
  check(!("waiting_since" in rowsIn(dir)[0]), "4: waiting_on nothing carries no waiting_since");
}

// ---------------------------------------------------------------- 5 --check

{
  const dir = mk("coord");
  const one = mkTask("checked");
  check(feed(dir, ["--check"]).out.trim() === "feed=missing", "5: no file prints feed=missing");
  writeRow(dir, one, [], at("2020-03-10T10:00:00.000Z"));
  check(feed(dir, ["--check"]).out.trim() === `stale=${dirOf(one)}`, "5: an engine event after as_of prints stale=<dir>");
  feed(dir, ["keep", one]);
  check(feed(dir, ["--check"]).out.trim() === "feed=fresh", "5: keep makes the row fresh");
  pause(20);
  db.appendEvent({ kind: "note", repoKey: REPO, taskId: db.taskIdOf(one), detail: "{}" });
  check(feed(dir, ["--check"]).out.trim() === `stale=${dirOf(one)}`, "5: a note after keep makes the row stale again");

  const ghosts = mk("coord");
  fs.writeFileSync(statusFile(ghosts), JSON.stringify({
    v: 1, tracks: [{ project: "widgets", as_of: "2020-03-10T10:00:00.000Z", repos: [REPO], tasks: [{ task: { repo: REPO, dir: "099-ghost" }, where: "w", on_plan: "yes", waiting_on: "owner", as_of: "2020-03-10T10:00:00.000Z" }], landed: [] }],
  }));
  check(feed(ghosts, ["--check"]).out.trim() === "unknown=099-ghost", "5: a row the engine does not know prints unknown=<dir>");

  fs.writeFileSync(statusFile(ghosts), "{not json");
  check(feed(ghosts, ["--check"]).out.trim() === "feed=invalid", "5: an unparsable file prints feed=invalid");
}

// ---------------------------------------------------------------- 6 closed rows prune

{
  const old = mk("coord");
  const oldTask = mkTask("old-closed");
  writeRow(old, oldTask, [], at("2020-03-10T10:00:00.000Z"));
  closeTask(oldTask);
  const r = feed(old, ["headline", "next write"], at("2020-03-24T10:00:00.000Z"));
  check(r.out.includes(`pruned=row:${dirOf(oldTask)}`) && rowsIn(old).length === 0, `6: a closed task's row from before this week is pruned and named (${r.out.trim().replace(/\n/g, " ")})`);

  const fresh = mk("coord");
  const freshTask = mkTask("fresh-closed");
  writeRow(fresh, freshTask, [], at("2020-03-24T09:00:00.000Z"));
  closeTask(freshTask);
  const r2 = feed(fresh, ["headline", "next write"], at("2020-03-24T10:00:00.000Z"));
  check(!r2.out.includes("pruned=") && rowsIn(fresh).length === 1, "6: a closed task's row from this week stays");
}

// ---------------------------------------------------------------- 7 engine unavailable

{
  const dir = mk("coord");
  const closed = mkTask("closed-while-away");
  writeRow(dir, closed, [], at("2020-03-10T10:00:00.000Z"));
  closeTask(closed);
  const missing = { AGENTS_DB: path.join(root, "nope.db") };
  const emptyDb = path.join(root, "empty.db");
  fs.writeFileSync(emptyDb, "");
  check(feed(dir, ["task", closed, "--where", "w", "--on-plan", "yes", "--waiting-on", "owner"], missing).status === 2, "7: task refuses when the database is missing");
  check(feed(dir, ["task", closed, "--where", "w", "--on-plan", "yes", "--waiting-on", "owner"], { AGENTS_DB: emptyDb }).status === 2, "7: task refuses when the database file is empty");
  const keep = feed(dir, ["keep", closed], { ...missing, ...at("2020-03-24T10:00:00.000Z") });
  const landed = feed(dir, ["landed", REPO, "7", "--line", "l"], { ...missing, ...at("2020-03-24T10:00:00.000Z") });
  const headline = feed(dir, ["headline", "h"], { ...missing, ...at("2020-03-24T10:00:00.000Z") });
  check(keep.status === 0 && landed.status === 0 && headline.status === 0, "7: keep, landed and headline still write");
  check(rowsIn(dir).length === 1 && !fs.existsSync(missing.AGENTS_DB), "7: nothing is pruned and no database is created");
  check(feed(dir, ["--check"], missing).out.trim() === "feed=unchecked", "7: --check prints feed=unchecked");
}

// ---------------------------------------------------------------- 8 the week rolls

{
  const dir = mk("coord");
  feed(dir, ["landed", REPO, "12", "--line", "old line"], at("2020-03-10T12:00:00.000Z"));
  feed(dir, ["landed", OTHER_REPO, "13", "--line", "newer line"], at("2020-03-20T12:00:00.000Z"));
  const week2 = feed(dir, ["headline", "h"], at("2020-03-17T12:00:00.000Z"));
  check(!week2.out.includes("pruned=") && readFeed(dir).week_start === "2020-03-15", "8: last week's landed line survives one week");
  const week3 = feed(dir, ["headline", "h"], at("2020-03-24T12:00:00.000Z"));
  const parsed = readFeed(dir);
  check(parsed.week_start === "2020-03-22" && week3.out.includes("pruned=landed:github.com/acme/widgets#12") && week3.out.includes("pruned=track:widgets"),
    `8: the older landed line and its empty old track are pruned (${week3.out.trim().replace(/\n/g, " ")})`);
  check(parsed.tracks.length === 1 && parsed.tracks[0].project === "gadgets" && parsed.tracks[0].landed[0].line === "newer line",
    "8: a track whose landed line is kept stays");
}

// ---------------------------------------------------------------- 9 concurrent writers

{
  const dir = mk("coord");
  const a = mkTask("racer-a");
  const b = mkTask("racer-b");
  const call = (taskDir) => `${process.execPath} ${FEED} ${dir} task ${taskDir} --where w --on-plan yes --waiting-on owner`;
  spawnSync("sh", ["-c", `${call(a)} & ${call(b)} & wait`], { encoding: "utf8", env: { ...process.env, TZ: "UTC" } });
  const dirs = rowsIn(dir).map((row) => row.task.dir).sort();
  check(dirs.length === 2 && dirs.includes(dirOf(a)) && dirs.includes(dirOf(b)), `9: two simultaneous writers both land their rows (${dirs})`);
}

// ---------------------------------------------------------------- 10 an invalid file is set aside

{
  const dir = mk("coord");
  fs.writeFileSync(statusFile(dir), "{not json");
  const r = feed(dir, ["headline", "fresh start"]);
  check(r.status === 0 && r.out.includes("reset=invalid-file"), `10: the write reports reset=invalid-file (${r.out.trim().replace(/\n/g, " ")})`);
  check(fs.readFileSync(path.join(dir, "status.invalid.json"), "utf8") === "{not json" && readFeed(dir).headline === "fresh start",
    "10: the old bytes sit in status.invalid.json and the new file is valid");
}

{
  for (const [label, bad] of [
    ["a track without as_of", { v: 1, tracks: [{ project: "p", repos: ["a/b/c"], tasks: [], landed: [] }] }],
    ["a row without task", { v: 1, tracks: [{ project: "p", as_of: "2026-01-01T00:00:00Z", repos: ["a/b/c"], tasks: [{}], landed: [] }] }],
  ]) {
    const dir = mk("coord");
    const text = JSON.stringify(bad);
    fs.writeFileSync(statusFile(dir), text);
    const r = feed(dir, ["headline", "healed"]);
    check(r.status === 0 && r.out.includes("reset=invalid-file"), `10: ${label} is set aside, not a crash (${r.status} ${r.out.trim().replace(/\n/g, " ")})`);
    check(fs.readFileSync(path.join(dir, "status.invalid.json"), "utf8") === text && readFeed(dir).headline === "healed", `10: ${label} leaves a valid file behind`);
  }
}

// ---------------------------------------------------------------- 11 landed upsert and drop

{
  const dir = mk("coord");
  const one = mkTask("dropped");
  writeRow(dir, one);
  feed(dir, ["landed", REPO, "12", "--line", "first"]);
  feed(dir, ["landed", REPO, "12", "--line", "second"]);
  feed(dir, ["landed", REPO, "abc1234", "--line", "a commit"]);
  const landed = readFeed(dir).tracks[0].landed;
  const byLine = (line) => landed.find((e) => e.line === line);
  check(landed.length === 2 && !byLine("first") && byLine("second").ref.kind === "pr" && byLine("second").ref.number === 12,
    "11: a second landed call for one PR replaces its line");
  check(byLine("a commit").ref.kind === "commit" && byLine("a commit").ref.sha === "abc1234", "11: a hex string makes a commit ref");
  const drop = feed(dir, ["drop", one, "/somewhere/099-never"]);
  check(drop.status === 0 && drop.out.includes("absent=099-never") && rowsIn(dir).length === 0, `11: drop removes a row and names an absent one (${drop.out.trim().replace(/\n/g, " ")})`);
}

// ---------------------------------------------------------------- 12 help

{
  const r = feed(mk("coord"), ["--help"]);
  const names = ["task", "keep", "drop", "track", "landed", "headline", "show", "--check"];
  check(r.status === 0 && names.every((n) => r.out.includes(`<coordinator-dir> ${n}`)), "12: --help lists every command");
  check(r.out.includes("headline 200") && r.out.includes("on_plan: yes|drifting|stalled|blocked|n_a") && r.out.includes("state: on_plan|drifting|stalled|quiet"),
    "12: --help lists the caps and the enums");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
