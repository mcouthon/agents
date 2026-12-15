#!/usr/bin/env node
"use strict";
// The land-history backfill: PR merges and archived-task statuses recorded
// once for history. Isolation: nothing here may touch the real HOME, config,
// git config, zmx, sessions or GitHub (a fake gh sits first on PATH).

(function isolateEnv() {
  const fs = require("fs"), os = require("os"), path = require("path");
  const t = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agents-backfill-")));
  for (const d of ["home", "xdg", "tasks", "sessions", "logs", "gh", "gh-view", "gh-down"]) fs.mkdirSync(path.join(t, d));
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
const taskLib = require("./lib/task");
const lands = require("./lib/lands");
const backfill = require("./lib/backfill-lands");
const { repoKey } = require("./lib/repo");
const world = require("./fixture-world");

let pass = 0, fail = 0;
function check(cond, msg) { if (cond) { pass++; console.log("OK: " + msg); } else { fail++; console.log("FAIL: " + msg); } }

const T = process.env.AGENTS_TEST_TMP;
const GH_LIST = path.join(T, "gh", "list.json");
const GH_LOG = path.join(T, "gh", "calls.log");
let counter = 0;
const mk = (label) => { const d = path.join(T, `${label}-${++counter}`); fs.mkdirSync(d, { recursive: true }); return d; };

fs.writeFileSync(path.join(T, "gh", "gh"),
  `#!/bin/sh\nprintf '%s\\n' "$*" >> '${GH_LOG}'\nif [ "$2" = list ]; then cat '${GH_LIST}'; exit 0; fi\n` +
  `f='${path.join(T, "gh-view")}'/$(basename "$3")\n[ -f "$f" ] && cat "$f" && exit 0\nexit 1\n`, { mode: 0o755 });
fs.writeFileSync(path.join(T, "gh-down", "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
const REAL_PATH = process.env.PATH;
const useGh = (dir) => { process.env.PATH = `${path.join(T, dir)}:${REAL_PATH}`; };
const listMerged = (prs) => fs.writeFileSync(GH_LIST, JSON.stringify(prs));
const pr = (n) => `https://github.com/acme/acme/pull/${n}`;

function makeRepo(name) {
  const dir = path.join(mk("repo"), name);
  world.cloneRepo(T, name, dir, `https://github.com/acme/${name}.git`);
  db.upsertRepo(`github.com/acme/${name}`, { main_root: dir });
  return dir;
}

function mkTask(key, slug) {
  return taskLib.createTask({ repo: key, title: slug, slug, mode: "full", tier: "standard", phases: [{ id: 1, name: "Build" }], description: "" }).task_dir;
}

function land(dir, detail) {
  db.appendEvent({ kind: "land", taskId: db.taskIdOf(dir), detail: JSON.stringify(detail) });
}

/** Archives the task, then erases the outcome the archive recorded: a task archived before outcomes were recorded. */
function archiveUnrecorded(dir, key) {
  const id = db.taskIdOf(dir);
  taskLib.closeTask({ taskDir: dir, repoKeyObj: key });
  db.open().run("DELETE FROM events WHERE kind = 'task_status' AND task_id = ?", id);
}

const eventCount = () => Number(db.open().get("SELECT count(*) AS n FROM events").n);
const landsOf = (n) => lands.build().lands.filter((l) => l.number === n);

const key = repoKey(makeRepo("acme"));
const HEAD = execFileSync("git", ["-C", key.main_root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
useGh("gh");

const archivedOld = mkTask(key, "old");
land(archivedOld, { policy: "direct", branch: "main", head: HEAD });
archiveUnrecorded(archivedOld, key);
const merged = mkTask(key, "merged");
land(merged, { policy: "pr", branch: "wt/2-merged", head: HEAD, pr_url: pr(1) });
const waiting = mkTask(key, "waiting");
land(waiting, { policy: "pr", branch: "wt/3-waiting", head: HEAD, pr_url: pr(2) });
fs.writeFileSync(path.join(T, "gh-view", "2"), JSON.stringify({ state: "OPEN", mergedAt: null }));
listMerged([{ url: pr(1), number: 1, mergedAt: "2026-12-02T10:00:00Z" }]);

// A dry run counts and writes nothing.
{
  const before = eventCount();
  const r = backfill.run({ dryRun: true });
  check(eventCount() === before, "a dry run records no event");
  check(r.prs.recorded === 1 && r.prs.unknown === 1 && r.statuses.recorded === 1, `a dry run reports the counts (${JSON.stringify([r.prs, r.statuses])})`);
}

// The real run: the merged PR gets its merge time, the open one stays unmerged, the archived task a status.
{
  const r = backfill.run();
  check(r.prs.recorded === 1 && r.prs.unknown === 1 && r.prs.skipped === 0, `the run records the merged PR and leaves the open one (${JSON.stringify(r.prs)})`);
  const [m] = landsOf(2), [w] = landsOf(3), [o] = landsOf(1);
  check(m.pr.merged === true && m.pr.merged_at === "2026-12-02T10:00:00Z", "a merged land PR reads merged with its merge time");
  check(w.pr.merged === false && w.pr.merged_at === null, "an open land PR still reads not merged");
  check(o.archived === true && o.status === "open" && o.status_source === "backfill", "an archived task reads its backfilled status instead of closed");
}

// A second run writes nothing.
{
  const before = eventCount();
  const r = backfill.run();
  check(eventCount() === before, "a second run records no event");
  check(r.prs.recorded === 0 && r.statuses.recorded === 0, "a second run reports nothing recorded");
}

// A status recorded at archive is never replaced.
{
  const dir = mkTask(key, "closed-live");
  land(dir, { policy: "direct", branch: "main", head: HEAD });
  taskLib.closeTask({ taskDir: dir, repoKeyObj: key });
  const before = eventCount();
  backfill.run();
  const [l] = landsOf(4);
  check(eventCount() === before && l.status_source === "close", "a status recorded at archive is left as it was");
}

// A PR missing from the repo list is asked for on its own.
{
  const dir = mkTask(key, "unlisted");
  land(dir, { policy: "pr", branch: "wt/5-unlisted", head: HEAD, pr_url: pr(5) });
  fs.writeFileSync(path.join(T, "gh-view", "5"), JSON.stringify({ state: "MERGED", mergedAt: "2026-12-03T09:00:00Z" }));
  const r = backfill.run();
  const [l] = landsOf(5);
  check(r.prs.recorded === 1 && l.pr.merged_at === "2026-12-03T09:00:00Z", "a PR missing from the list is recorded from its own lookup");
}

// gh unavailable: statuses still fill, the PR part is skipped with a warning.
{
  const dir = mkTask(key, "offline");
  land(dir, { policy: "pr", branch: "wt/6-offline", head: HEAD, pr_url: pr(6) });
  const old = mkTask(key, "offline-old");
  archiveUnrecorded(old, key);
  useGh("gh-down");
  const r = backfill.run();
  useGh("gh");
  check(r.prs.skipped >= 1 && r.prs.recorded === 0 && r.warnings.length >= 1, `with gh down the PR part is skipped with a warning (${JSON.stringify(r.prs)})`);
  const recorded = db.open().all("SELECT e.detail FROM events e JOIN tasks t ON t.id = e.task_id WHERE e.kind = 'task_status' AND t.slug = 'offline-old'");
  check(r.statuses.recorded === 1 && recorded.length === 1, "with gh down the archived statuses are still recorded");
}

// An archived, fully checked task reads done once every PR of its last land is recorded merged.
{
  const archivedChecked = (slug, detail) => {
    const dir = mkTask(key, slug);
    db.setTaskKnob(db.taskIdOf(dir), "approvals", "ask");
    taskLib.checkPhase({ taskDir: dir, phaseId: 1 });
    land(dir, { policy: "pr", head: "1".repeat(40), ...detail });
    archiveUnrecorded(dir, key);
  };
  const layer = (n) => ({ group: String(n), ref: `wt/layer-${n}`, base: "main", pr_url: pr(n) });
  const view = (n, state) => fs.writeFileSync(path.join(T, "gh-view", String(n)), JSON.stringify({ state, mergedAt: state === "MERGED" ? "2026-12-05T08:00:00Z" : null }));
  for (const n of [20, 22, 23, 24, 26]) view(n, "MERGED");
  for (const n of [21, 25]) view(n, "OPEN");
  archivedChecked("pr-merged", { branch: "wt/a", pr_url: pr(20) });
  archivedChecked("pr-open", { branch: "wt/b", pr_url: pr(21) });
  archivedChecked("stack-merged", { branch: "wt/c", pr_url: pr(23), stack: 1, layers: [layer(22), layer(23)] });
  archivedChecked("stack-half", { branch: "wt/d", pr_url: pr(25), stack: 2, layers: [layer(24), layer(25)] });
  archivedChecked("twice", { branch: "wt/e", pr_url: pr(26) });
  land(db.open().get("SELECT task_dir FROM tasks WHERE slug = 'twice'").task_dir, { policy: "pr", branch: "wt/e", head: "1".repeat(40), pr_url: pr(26) });
  const r = backfill.run();
  const statusOf = (slug) => { const l = lands.build().lands.find((x) => x.slug === slug); return `${l.status}/${l.status_source}`; };
  check(statusOf("pr-merged") === "done/backfill", `a checked archived task whose land PR merged reads done (${statusOf("pr-merged")})`);
  check(statusOf("pr-open") === "open/backfill", `the same task with its PR unmerged reads open (${statusOf("pr-open")})`);
  check(statusOf("stack-merged") === "done/backfill", `a stack with every layer PR merged reads done (${statusOf("stack-merged")})`);
  check(statusOf("stack-half") === "open/backfill", `a stack with one layer PR unmerged reads open (${statusOf("stack-half")})`);
  const twice = db.open().all("SELECT e.id FROM events e JOIN tasks t ON t.id = e.task_id WHERE e.kind = 'pr_merged' AND t.slug = 'twice'");
  check(twice.length === 1 && statusOf("twice") === "done/backfill", `two lands on one PR record its merge once (${twice.length} events, ${JSON.stringify(r.prs)})`);
}

// The read-only verb's contract holds: reading the history, a live fully checked task on a pr-policy
// repo included, asks GitHub nothing and writes no event.
{
  const git = (...args) => execFileSync("git", ["-C", key.main_root, ...args], { encoding: "utf8" }).trim();
  const dir = mkTask(key, "live-unlanded");
  taskLib.checkPhase({ taskDir: dir, phaseId: 1 });
  const branch = `wt/${path.basename(dir)}`;
  git("checkout", "-q", "-b", branch);
  git("commit", "-q", "--allow-empty", "-m", "work");
  const tip = git("rev-parse", "HEAD");
  git("checkout", "-q", "main");
  land(dir, { policy: "pr", branch, head: tip, pr_url: pr(9) });
  const policies = path.join(process.env.HOME, ".agents", "repo-policies.json");
  fs.mkdirSync(path.dirname(policies), { recursive: true });
  fs.writeFileSync(policies, JSON.stringify({ [fs.realpathSync(key.main_root)]: { push: "pr" } }));
  listMerged([{ url: pr(9), number: 9, mergedAt: "2026-12-04T10:00:00Z", headRefOid: tip }]);
  fs.writeFileSync(GH_LOG, "");
  const before = eventCount();
  const live = lands.build().lands.find((l) => l.slug === "live-unlanded");
  const cli = execFileSync(process.execPath, [path.join(__dirname, "bin", "a"), "lands", "--json", "--until", "2026-12-31"], { encoding: "utf8", env: process.env });
  check(live && live.status === "open", "a live task's land history read does not need the network");
  check(fs.readFileSync(GH_LOG, "utf8") === "", `reading the land history, a live task included, runs no gh (${fs.readFileSync(GH_LOG, "utf8").trim()})`);
  check(eventCount() === before, "reading the land history writes no event");
  check(JSON.parse(cli).lands.length > 0 && fs.readFileSync(GH_LOG, "utf8") === "" && eventCount() === before, "the a lands verb runs no gh and writes no event");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
