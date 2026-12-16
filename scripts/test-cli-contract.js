#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");
const { HANG_GUARD_MS, spawnErr } = require("./hang-guard");

let pass = 0, fail = 0;
function ok(msg) { pass++; console.log("OK: " + msg); }
function fail_(msg) { fail++; console.log("FAIL: " + msg); }

const CLI = path.join(__dirname, "bin", "a");
const tmpBase = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "agents-cli-contract-")));

// Isolate the session registry to a tmpdir so this test never writes to the
// real ~/.agents/sessions. runCli inherits this via process.env.
process.env.AGENTS_SESSIONS_ROOT = path.join(tmpBase, "sessions");
fs.mkdirSync(process.env.AGENTS_SESSIONS_ROOT, { recursive: true });
process.env.AGENTS_TASKS_ROOT = path.join(tmpBase, "tasks-root");
// Clear the parent session's pointer so register() doesn't treat test
// sessions as nested (the parent Claude session sets this env var).
delete process.env.AGENTS_SESSION_DIR;
// Skip process identity check in isLive (test processes run "node", not "claude").
process.env.AGENTS_TEST_SKIP_IDENTITY = "1";
fs.mkdirSync(process.env.AGENTS_TASKS_ROOT, { recursive: true });
// The config, the same way, for every call the suite makes: the fallback is
// the real ~/.agents/config.json, and without an isolated worktrees_root the
// worktree-rooted verbs — doctor --clean above all — run over the real
// ~/.agents/worktrees and remove every clean, merged worktree there (ASK-58).
const testConfig = path.join(tmpBase, "config.json");
fs.writeFileSync(testConfig, JSON.stringify({ worktrees_root: path.join(tmpBase, "worktrees") }));
process.env.AGENTS_CONFIG_PATH = testConfig;

function makeRepo(name) {
  const dir = path.join(tmpBase, name);
  fs.mkdirSync(dir, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "test@test.com"], { cwd: dir });
  execFileSync("git", ["config", "user.name", "Test"], { cwd: dir });
  fs.writeFileSync(path.join(dir, "README.md"), "# test\n");
  execFileSync("git", ["add", "."], { cwd: dir });
  execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });
  return dir;
}

// bin/a never starts with the real checkout as cwd: a stray repo-local .tasks/ there must stay untouched.
const CLI_CWD = makeRepo("cli-cwd");
const nodeExec = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: CLI_CWD, ...opts });

function runCli(repoPath, args) {
  const fullArgs = [...args, "--repo", repoPath, "--json"];
  const out = nodeExec("node", [CLI, ...fullArgs], {
    encoding: "utf8",
    timeout: HANG_GUARD_MS,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(out);
}

function matchShape(actual, golden, p = "root") {
  if (golden === "<string>") {
    if (typeof actual !== "string") throw `${p}: expected string, got ${typeof actual}`;
  } else if (golden === "<number>") {
    if (typeof actual !== "number") throw `${p}: expected number, got ${typeof actual}`;
  } else if (golden === "<boolean>") {
    if (typeof actual !== "boolean") throw `${p}: expected boolean, got ${typeof actual}`;
  } else if (golden === "<any>") {
    if (actual === undefined) throw `${p}: expected any value, got undefined`;
  } else if (Array.isArray(golden)) {
    if (!Array.isArray(actual)) throw `${p}: expected array`;
    if (golden.length > 0 && actual.length > 0) matchShape(actual[0], golden[0], `${p}[]`);
  } else if (typeof golden === "object" && golden !== null) {
    if (typeof actual !== "object" || actual === null || Array.isArray(actual))
      throw `${p}: expected object, got ${actual === null ? "null" : typeof actual}`;
    const gk = new Set(Object.keys(golden));
    const ak = new Set(Object.keys(actual));
    for (const k of gk) {
      if (!ak.has(k)) throw `${p}: missing key "${k}"`;
      matchShape(actual[k], golden[k], `${p}.${k}`);
    }
    for (const k of ak) {
      if (!gk.has(k)) throw `${p}: unexpected key "${k}"`;
    }
  } else {
    if (actual !== golden) throw `${p}: expected ${JSON.stringify(golden)}, got ${JSON.stringify(actual)}`;
  }
}

const repo = makeRepo("contract-repo");
// An origin, so the task-worktree create arm has its origin/main cut ref —
// planted before the first task and key derivation run against the repo.
const contractOrigin = path.join(tmpBase, "contract-origin.git");
execFileSync("git", ["init", "-q", "--bare", "-b", "main", contractOrigin], { cwd: tmpBase });
execFileSync("git", ["remote", "add", "origin", contractOrigin], { cwd: repo });
execFileSync("git", ["push", "-q", "origin", "main"], { cwd: repo });
execFileSync("git", ["remote", "set-head", "origin", "main"], { cwd: repo });

// 2. tasks root
try {
  const out = runCli(repo, ["tasks", "root"]);
  matchShape(out, { root: "<string>" });
  ok("tasks root --json shape matches golden");
} catch (e) { fail_("tasks root: " + spawnErr(e, "cli")); }

// 3. task new (task create is its hidden alias)
let createdTask;
try {
  createdTask = runCli(repo, ["task", "new", "--title", "Contract Test", "--slug", "contract-test", "--phases-json", '[{"id":1,"name":"Phase 1"}]']);
  matchShape(createdTask, {
    task_dir: "<string>",
    slug: "<string>",
    number: "<number>",
  });
  if (createdTask.number === 1) ok("task new --json shape matches golden (number=1)");
  else fail_("task new number should be 1");
} catch (e) { fail_("task new: " + spawnErr(e, "cli")); }
try {
  const aliased = runCli(repo, ["task", "create", "--title", "Old Name", "--slug", "old-name"]);
  if (aliased.number === 2 && aliased.slug === "002-old-name") ok("task create still creates a task (the hidden alias of task new)");
  else fail_("task create alias: " + JSON.stringify(aliased));
} catch (e) { fail_("task create alias: " + spawnErr(e, "cli")); }

// 5. task read (the derived structure of Design 4: the roster row plus the
// phases with after/checked/plan hash, the decisions with their gate, the notes
// and last_land)
try {
  const out = runCli(repo, ["task", "read", "--task-dir", createdTask.slug]);
  matchShape(out, {
    repo_key: "<string>",
    main_root: "<any>",
    number: "<number>",
    slug: "<string>",
    dir: "<string>",
    title: "<string>",
    tier: "<string>",
    mode: "<string>",
    task_status: "<string>",
    phases_checked: "<number>",
    phases_total: "<number>",
    current_phase: "<any>",
    advice: {
      move: "<string>",
      text: "<string>",
      question: "<any>",
      warnings: [],
    },
    approvals: "<string>",
    migrated: "<boolean>",
    attention: "<boolean>",
    landing: "<any>",
    live: "<any>",
    resumable: "<any>",
    worktree: "<any>",
    branch: "<any>",
    updated: "<any>",
    phases: [{
      id: "<number>",
      name: "<any>",
      pr: "<any>",
      after: [],
      checked: "<boolean>",
      checked_at: "<any>",
      checked_by: "<any>",
      skipped: "<boolean>",
      plan_file: "<any>",
      plan_hash: "<any>",
      approved: "<boolean>",
      accepted: "<boolean>",
    }],
    decisions: [],
    notes: [],
    last_land: "<any>",
  });
  if (out.task_status === "open" && out.approvals === "none" && out.decisions.length === 0)
    ok("task read --json shape matches golden (the derived structure)");
  else fail_("task read values: status=" + out.task_status + " approvals=" + out.approvals + " decisions=" + JSON.stringify(out.decisions));
} catch (e) { fail_("task read: " + spawnErr(e, "cli")); }

// 6. task add-phases: a new id appends, the JSON names every phase
try {
  const out = runCli(repo, ["task", "add-phases", "--task-dir", createdTask.slug, "--phases-json", '[{"id":2,"name":"Phase 2","after":[1]}]']);
  matchShape(out, { phases: [{ id: "<number>", name: "<string>", checked: "<boolean>", blocked_by: [], pr: "<any>" }, { id: "<number>", name: "<string>", checked: "<boolean>", blocked_by: ["<number>"], pr: "<any>" }] });
  if (out.phases[1].checked === false && out.phases[1].blocked_by[0] === 1) ok("task add-phases --json shape matches golden and appends an unchecked phase");
  else fail_("task add-phases: " + JSON.stringify(out));
} catch (e) { fail_("task add-phases: " + spawnErr(e, "cli")); }

// 6b. task check and task note
try {
  const checked = runCli(repo, ["task", "check", "--task-dir", createdTask.slug, "--phase-id", "1"]);
  matchShape(checked, { id: "<number>", name: "<string>", checked: "<boolean>", checked_at: "<string>", checked_by: "<string>" });
  const again = runCli(repo, ["task", "check", "--task-dir", createdTask.slug, "--phase-id", "1"]);
  if (checked.checked === true && again.checked_at === checked.checked_at) ok("task check --json shape matches golden and is idempotent");
  else fail_("task check: " + JSON.stringify([checked, again]));
} catch (e) { fail_("task check: " + spawnErr(e, "cli")); }
try {
  let status = 0, out = "";
  try { nodeExec("node", [CLI, "task", "check", "--task-dir", createdTask.slug, "--phase-id", "9", "--repo", repo, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { status = e.status; out = (e.stdout || "").toString(); }
  const body = out ? JSON.parse(out) : {};
  if (status === 2 && body.error === "unknown_phase" && /add_phases/.test(body.remedy || "")) ok("task check on an unknown phase exits 2 with its remedy");
  else fail_(`task check unknown phase: exit=${status} ${out.slice(0, 200)}`);
} catch (e) { fail_("task check unknown phase: " + spawnErr(e, "cli")); }
try {
  const noted = runCli(repo, ["task", "note", "--task-dir", createdTask.slug, "--phase-id", "1", "--text", "see the review"]);
  if (noted && noted.phase && noted.phase.note === "see the review") ok("task note sets the phase note");
  else fail_("task note: " + JSON.stringify(noted));
} catch (e) { fail_("task note: " + spawnErr(e, "cli")); }

// 6b2. task worktree: the restore path — ensure creates, then reuses quietly
// (the worktrees root is the suite's temp config, wired at the top of the file)
try {
  const ensured = runCli(repo, ["task", "worktree", "--task-dir", createdTask.slug]);
  matchShape(ensured, { branch: "<string>", path: "<string>", state: "<string>", env_copies: [] });
  if (ensured.state === "created" && fs.existsSync(ensured.path)) ok("task worktree --json gives the task its worktree");
  else fail_("task worktree create: " + JSON.stringify(ensured));
  const again = runCli(repo, ["task", "worktree", "--task-dir", createdTask.slug]);
  if (again.state === "reused" && again.path === ensured.path && JSON.stringify(again.env_copies) === "[]") ok("task worktree is idempotent — reuse heals nothing missing");
  else fail_("task worktree reuse: " + JSON.stringify(again));
} catch (e) { fail_("task worktree: " + spawnErr(e, "cli")); }

// 6c. under overridden roots, a run in a repo with a repo-local .tasks/ leaves that folder alone
try {
  const planted = makeRepo("planted-tasks");
  const old = path.join(planted, ".tasks", "042-old-task");
  fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(path.join(old, "task.md"), "# Old\n");
  runCli(planted, ["task", "create", "--title", "Fresh", "--slug", "fresh", "--phases-json", '[{"id":1,"name":"One"}]']);
  runCli(planted, ["ls"]);
  const moved = fs.existsSync(path.join(process.env.AGENTS_TASKS_ROOT, "042-old-task"));
  if (fs.existsSync(path.join(old, "task.md")) && !moved) ok("a run under AGENTS_TASKS_ROOT leaves a repo-local .tasks/ folder untouched");
  else fail_(`planted .tasks/ moved: local=${fs.existsSync(old)} central=${moved}`);
} catch (e) { fail_("planted .tasks: " + spawnErr(e, "cli")); }

// 7. task set: approvals and land only
try {
  const out = runCli(repo, ["task", "set", "--task-dir", createdTask.slug, "--knob", "approvals", "--value", "none"]);
  matchShape(out, { knob: "<string>", value: "<string>" });
  ok("task set --json shape matches golden");
} catch (e) { fail_("task set: " + spawnErr(e, "cli")); }
try {
  let status = 0, out = "";
  try { out = nodeExec("node", [CLI, "task", "set", "--task-dir", createdTask.slug, "--knob", "enforcement", "--value", "deny", "--repo", repo, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { status = e.status; out = (e.stdout || "").toString(); }
  const body = JSON.parse(out);
  if (status === 2 && body.error === "unknown_knob" && typeof body.remedy === "string" && body.remedy.length > 0) ok("a refusal under --json carries error, message and remedy");
  else fail_("refusal shape: " + status + " " + out);
} catch (e) { fail_("refusal shape: " + spawnErr(e, "cli")); }

// 8. a next --json: the advice and its worktree
try {
  const out = runCli(repo, ["next", "--task-dir", createdTask.slug]);
  matchShape(out, {
    task_dir: "<string>",
    title: "<string>",
    advice: {
      phase: { id: "<number>", name: "<string>", pr: "<any>", plan_path: "<any>", plan: "<boolean>", approved: "<boolean>", accepted: "<boolean>", commits: "<boolean>" },
      move: "<string>",
      advice: "<string>",
      question: "<any>",
      approvals: "<string>",
      migrated: "<boolean>",
      worktree: "<any>",
      setup: "<any>",
      ready: ["<number>"],
      checked: [],
      warnings: [],
      policy: "<string>",
      base: "<any>",
      review_base: "<any>",
      prs: "<any>",
    },
    decisions: [],
    notes: [],
    worktree: "<any>",
  });
  ok("a next --json shape matches golden (advice, decisions, notes, worktree)");
} catch (e) { fail_("a next: " + spawnErr(e, "cli")); }

// 9. the state machine's verbs are gone
for (const gone of [["state", "update"], ["state", "flag"], ["state", "prime"], ["run", "start"], ["report"], ["checkpoint", "open"], ["task", "list"], ["task", "migrate"], ["task", "render"], ["tasks", "ls"], ["tasks", "show"]]) {
  try {
    let status = 0;
    try { nodeExec("node", [CLI, ...gone, "--repo", repo], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { status = e.status; }
    if (status === 2) ok(`a ${gone.join(" ")} exits 2 as an unknown verb`);
    else fail_(`a ${gone.join(" ")} should exit 2, got ${status}`);
  } catch (e) { fail_("gone verb: " + spawnErr(e, "cli")); }
}

// 12. session register
const testSid = `contract-${Date.now()}`;
const SESSION_REGISTER_GOLDEN = {
  registration: {
    schema: "<number>",
    origin: "<string>",
    session_id: "<string>",
    terminal_id: "<any>",
    workflow_id: "<any>",
    task_dir: "<any>",
    commitment_id: "<any>",
    project_id: "<any>",
    initiator: "<any>",
    agent: "<string>",
    model: "<any>",
    repo_key: "<any>",
    cwd: "<string>",
    pid: "<any>",
    transcript_path: "<any>",
    tmux: "<any>",
    created_at: "<string>",
    updated_at: "<string>",
  },
  session_dir: "<string>",
};
try {
  const out = runCli(repo, ["session", "register", "--session-id", testSid, "--agent", "conductor"]);
  matchShape(out, SESSION_REGISTER_GOLDEN);
  ok("session register --json shape matches golden");
} catch (e) { fail_("session register: " + spawnErr(e, "cli")); }

// 12b. register again after unregister: still the same golden (no pid_at, no
// mux key, no ended_at left over from the unregister).
try {
  const gone = runCli(repo, ["session", "unregister", "--session-id", testSid]);
  matchShape(gone, { unregistered: "<boolean>" });
  const again = runCli(repo, ["session", "register", "--session-id", testSid, "--agent", "conductor"]);
  matchShape(again, SESSION_REGISTER_GOLDEN);
  ok("session register after unregister matches the golden and clears ended_at");
} catch (e) { fail_("session register after unregister: " + spawnErr(e, "cli")); }

// 13. session ls
try {
  const out = runCli(repo, ["session", "ls"]);
  matchShape(out, [{
    schema: "<number>",
    origin: "<string>",
    session_id: "<string>",
    terminal_id: "<any>",
    workflow_id: "<any>",
    task_dir: "<any>",
    commitment_id: "<any>",
    project_id: "<any>",
    initiator: "<any>",
    agent: "<any>",
    model: "<any>",
    repo_key: "<any>",
    cwd: "<any>",
    pid: "<any>",
    transcript_path: "<any>",
    tmux: "<any>",
    created_at: "<string>",
    updated_at: "<string>",
  }]);
  ok("session ls --json shape matches golden");
} catch (e) { fail_("session ls: " + spawnErr(e, "cli")); }

// 13a. session touch --json
try {
  const out = runCli(repo, ["session", "touch", "--session-id", testSid]);
  matchShape(out, { touched: "<boolean>" });
  ok("session touch --json shape matches golden");
} catch (e) { fail_("session touch: " + spawnErr(e, "cli")); }

// 14. session unregister
try {
  const out = runCli(repo, ["session", "unregister", "--session-id", testSid]);
  matchShape(out, { unregistered: "<boolean>" });
  ok("session unregister --json shape matches golden");
} catch (e) { fail_("session unregister: " + spawnErr(e, "cli")); }

// 15. Deliberately-broken golden — proves the guard can fail
try {
  const out = runCli(repo, ["repo", "key"]);
  matchShape(out, {
    main_root: "<string>",
    origin_slug: "<string>",
    base: "<string>",
    key: "<string>",
    extra_key_that_does_not_exist: "<string>",
  });
  fail_("deliberately-broken golden should have failed but passed");
} catch (e) {
  ok("deliberately-broken golden correctly fails: " + e);
}

// 16. launch mints a UUID session-id and does not exit 2 (usage error).
// A capture script stands in for `claude` so we can assert the exact argv
// `a launch` spawns, without depending on the real CLI (which rejects
// non-UUID --session-id with exit 0, masking the bug this test guards).
const captureScript = path.join(tmpBase, "capture.js");
const captureFile = path.join(tmpBase, "capture-args.json");
fs.writeFileSync(captureScript,
  "#!/usr/bin/env node\n" +
  "const fs = require(\"fs\");\n" +
  "fs.writeFileSync(process.env.CAPTURE_FILE, JSON.stringify(process.argv.slice(2)) + \"\\n\");\n");
fs.chmodSync(captureScript, 0o755);
const captureConfig = path.join(tmpBase, "launch-config.json");
// worktrees_root rides along so even the launch runs (whose env replaces the
// suite config wholesale) stay inside the suite's isolated root.
fs.writeFileSync(captureConfig, JSON.stringify({ launch: { command: captureScript }, worktrees_root: path.join(tmpBase, "worktrees") }));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function runLaunch(launchArgs) {
  const env = { ...process.env, AGENTS_CONFIG_PATH: captureConfig, CAPTURE_FILE: captureFile };
  let exitCode = null;
  let stderr = "";
  try {
    nodeExec("node", [CLI, "launch", ...launchArgs], {
      encoding: "utf8", timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"], env,
    });
  } catch (e) {
    exitCode = e.status;
    stderr = (e.stderr || "").toString();
  }
  let captured = null;
  if (fs.existsSync(captureFile)) {
    captured = JSON.parse(fs.readFileSync(captureFile, "utf8"));
    fs.unlinkSync(captureFile);
  }
  return { exitCode, stderr, captured };
}

try {
  const { exitCode, captured } = runLaunch(["--agent", "test", "--cwd", tmpBase, "--", "--add-dir", tmpBase]);
  const sidIdx = captured ? captured.indexOf("--session-id") : -1;
  const sidVal = sidIdx >= 0 ? captured[sidIdx + 1] : null;
  const hasAddDir = captured ? captured.includes("--add-dir") : false;
  if (exitCode === null && sidIdx >= 0 && UUID_RE.test(sidVal) && hasAddDir) {
    ok(`launch mints UUID session-id, forwards -- passthrough (sid=${sidVal})`);
  } else {
    fail_(`launch: exit=${exitCode} sid=${sidVal} addDir=${hasAddDir} captured=${JSON.stringify(captured)}`);
  }
} catch (e) { fail_("launch test: " + spawnErr(e, "cli")); }

// 17. launch passes an explicit --session-id through unchanged (does not
// overwrite a caller-supplied UUID with a minted one).
try {
  const explicit = "11111111-2222-3333-4444-555555555555";
  const { captured } = runLaunch(["--session-id", explicit, "--agent", "test", "--cwd", tmpBase]);
  const sidIdx = captured ? captured.indexOf("--session-id") : -1;
  const sidVal = sidIdx >= 0 ? captured[sidIdx + 1] : null;
  if (sidVal === explicit) ok(`launch passes explicit --session-id through unchanged`);
  else fail_(`launch explicit sid: got ${sidVal}, expected ${explicit}`);
} catch (e) { fail_("launch explicit-sid test: " + spawnErr(e, "cli")); }

// 18. launch: a value-flag immediately before `--` does not consume `--` as
// its value — `--` is always a separator. Guards `a cc --worktree -- --add-dir`.
try {
  const { exitCode, captured } = runLaunch(["--agent", "test", "--cwd", tmpBase, "--worktree", "--", "--add-dir", tmpBase]);
  const hasAddDir = captured ? captured.includes("--add-dir") : false;
  const worktreeIdx = captured ? captured.indexOf("--worktree") : -1;
  // Bare --worktree before -- must not reach claude; --add-dir must survive.
  if (exitCode === null && hasAddDir && worktreeIdx === -1) {
    ok("launch: `--` separates a value-flag (bare --worktree not consumed, --add-dir forwarded)");
  } else {
    fail_(`launch -- separator: exit=${exitCode} addDir=${hasAddDir} wtIdx=${worktreeIdx} captured=${JSON.stringify(captured)}`);
  }
} catch (e) { fail_("launch -- separator test: " + spawnErr(e, "cli")); }

// 20. --help: `a --help` exits 0 and prints the verbs; `a --help --all` prints
// the group list (derived from the COMMANDS table). Output goes to stdout.
try {
  const help = (extra) => {
    let exitCode = null, stdout = "";
    try {
      stdout = nodeExec("node", [CLI, "--help", ...extra, "--repo", repo], {
        encoding: "utf8", timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (e) { exitCode = e.status; stdout = (e.stdout || "").toString(); }
    return { exitCode, stdout };
  };
  const verbs = help([]), all = help(["--all"]);
  const shown = [...verbs.stdout.matchAll(/^ {2}(\w+)/gm)].map((m) => m[1]);
  if (verbs.exitCode === null && shown.join() === "start,doctor") ok("a --help exits 0 and shows start and doctor only");
  else fail_(`a --help: exit=${verbs.exitCode} verbs=${shown.join()}`);
  const allLines = all.stdout.trimEnd().split("\n");
  const allVerbs = allLines.slice(0, -1).map((l) => (l.match(/^ {2}(\w+)/) || [])[1]);
  const retiring = (allLines[allLines.length - 1].match(/^retiring: (.*)$/) || [])[1];
  const RETIRING = "session, worktree, launch, tasks, task create";
  if (all.exitCode === null && allVerbs.join() === "start,doctor,ls,lands,next,resume,restart,stop,task,decide,land,check,setup" && retiring === RETIRING) ok("a --help --all prints exactly the thirteen verbs and one retiring line, nothing else");
  else fail_(`a --help --all: exit=${all.exitCode} verbs=${allVerbs.join()} retiring=${retiring}`);
  const hiddenInHelp = RETIRING.split(", ").filter((v) => {
    const first = v.split(" ")[0];
    return allVerbs.includes(first) && !["task"].includes(first);
  });
  if (hiddenInHelp.length === 0) ok("no retiring verb is among the listed verbs");
  else fail_("retiring verbs listed as verbs: " + hiddenInHelp.join());
  const taskHelp = nodeExec("node", [CLI, "task", "--help"], { encoding: "utf8", timeout: HANG_GUARD_MS });
  const subs = [...taskHelp.matchAll(/^ {2}(\S+)/gm)].map((m) => m[1]);
  if ([...subs].sort().join() === "add-phases,check,close,new,note,read,set,worktree") ok("a task --help lists the eight task commands and neither create nor import");
  else fail_("a task --help: " + subs.join());
} catch (e) { fail_("a --help test: " + spawnErr(e, "cli")); }

// 21. --help short-circuit: `a task set --task-dir <fixture> --help`
// exits 0 WITHOUT running the update — the row's knob is unchanged and no
// knob event is written. Guards against the bug where --help arrived after
// arg validation ran.
try {
  const origEmit = process.emitWarning;
  process.emitWarning = () => {};
  const { DatabaseSync } = require("node:sqlite");
  process.emitWarning = origEmit;
  const dbFile = path.join(process.env.AGENTS_TASKS_ROOT, ".agents.db");
  const rowState = () => {
    const d = new DatabaseSync(dbFile, { readOnly: true });
    try {
      return JSON.stringify(d.prepare(
        "SELECT land, (SELECT count(*) FROM events WHERE kind = 'knob') AS knobs FROM tasks WHERE task_dir = ?"
      ).get(createdTask.task_dir));
    } finally { d.close(); }
  };
  const before = rowState();
  if (before === "undefined") throw new Error(`no row for ${createdTask.task_dir} in ${dbFile}`);
  let exitCode = null, stdout = "";
  try {
    stdout = nodeExec("node", [CLI, "task", "set", "--task-dir", createdTask.task_dir, "--knob", "land", "--value", "at_end", "--help", "--repo", repo], {
      encoding: "utf8", timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) { exitCode = e.status; stdout = (e.stdout || "").toString(); }
  const after = rowState();
  const beforeRow = JSON.parse(before);
  if (exitCode === null && stdout.includes("task set") && stdout.includes("Set a task knob") &&
      before === after && beforeRow.land === "per_phase") {
    ok("a task set --task-dir <fixture> --help exits 0, changes nothing");
  } else {
    fail_(`task set --help: exit=${exitCode} row=${before}->${after} stdout=${JSON.stringify(stdout.slice(0, 80))}`);
  }
} catch (e) { fail_("task set --help test: " + spawnErr(e, "cli")); }

// 22. --help on a no-subcommand group: `a land --help` exits 0 (previously
// failed with "--task-dir is required" because --help was not checked).
try {
  let exitCode = null, stdout = "";
  try {
    stdout = nodeExec("node", [CLI, "land", "--help", "--repo", repo], {
      encoding: "utf8", timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) { exitCode = e.status; stdout = (e.stdout || "").toString(); }
  if (exitCode === null && stdout.includes("land") && stdout.includes("--task-dir")) {
    ok("a land --help exits 0 and prints usage (no --task-dir error)");
  } else {
    fail_(`land --help: exit=${exitCode} stdout=${JSON.stringify(stdout.slice(0, 120))}`);
  }
} catch (e) { fail_("land --help test: " + spawnErr(e, "cli")); }

// 23. resume refuses --repo, so its help must not advertise it as a global flag.
try {
  const helpOf = (verb) => nodeExec("node", [CLI, verb, "--help", "--repo", repo], { encoding: "utf8", timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"] });
  const resumeHelp = helpOf("resume"), landHelp = helpOf("land");
  if (!resumeHelp.includes("Global:") && resumeHelp.includes("--no-attach") && /^Global: .*--json.*--repo/m.test(landHelp)) {
    ok("a resume --help lists no Global flags; other verbs still do");
  } else {
    fail_(`resume --help Global line: ${JSON.stringify(resumeHelp)}`);
  }
} catch (e) { fail_("resume --help test: " + spawnErr(e, "cli")); }

// 24. A task given by absolute path is placed from the tasks root's index; one the index cannot place is refused
// before anything reads policy, launches an agent or writes. The stub claude logs every launch.
const stubBin = path.join(tmpBase, "stubbin");
const claudeLog = path.join(tmpBase, "claude.log");
fs.mkdirSync(stubBin, { recursive: true });
fs.writeFileSync(path.join(stubBin, "claude"), `#!/bin/sh\necho "$@" >> '${claudeLog}'\nexit 0\n`, { mode: 0o755 });
const stubEnv = { ...process.env, PATH: `${stubBin}:${process.env.PATH}` };

function runIn(cwd, args) {
  const r = require("child_process").spawnSync("node", [CLI, ...args, "--json"], { encoding: "utf8", cwd, timeout: HANG_GUARD_MS, env: stubEnv });
  let data = null;
  try { data = JSON.parse(r.stdout); } catch { /* the caller's check reports it */ }
  return { status: r.status, data, stdout: r.stdout, stderr: r.stderr };
}

const niTask = runCli(repo, ["task", "new", "--title", "Placed", "--slug", "placed", "--phases-json", '[{"id":1,"name":"One"}]']);
const elsewhere = path.join(tmpBase, "elsewhere");
fs.mkdirSync(elsewhere);
const copy = path.join(elsewhere, path.basename(niTask.task_dir));
fs.cpSync(niTask.task_dir, copy, { recursive: true });
// v2: a copied task dir holds task.md, not task.json; the copy is a folder the
// database has no row for, so every verb must refuse it without writing.
const copyState = () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [[p.slice(copy.length), fs.readFileSync(p)]];
  }).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return JSON.stringify(walk(copy));
};

const NOT_INDEXED = [
  ["NI1 next", ["next", "--task-dir", copy]],
  ["NI3 decide", ["decide", "--task-dir", copy, "--phase-id", "1", "--choice", "approve", "--quote", "go"]],
  ["NI4 task note", ["task", "note", "--task-dir", copy, "--phase-id", "1", "--text", "x"]],
  ["NI5 land", ["land", "--task-dir", copy, "--phase-id", "1"]],
  ["NI6 task add-phases", ["task", "add-phases", "--task-dir", copy, "--phases-json", '[{"id":2,"name":"Two","after":[]}]']],
];
for (const [label, argv] of NOT_INDEXED) {
  try {
    const before = copyState();
    const r = runIn(repo, argv);
    const untouched = before === copyState();
    const launched = fs.existsSync(claudeLog) ? fs.readFileSync(claudeLog, "utf8") : "";
    if (r.status === 2 && r.data && r.data.error === "not_indexed" && r.data.task_dir === copy && untouched && launched === "") {
      ok(`${label} on a task outside the tasks root exits 2 not_indexed, writes nothing, launches nothing`);
    } else {
      fail_(`${label}: exit=${r.status} stdout=${JSON.stringify((r.stdout || "").slice(0, 160))} untouched=${untouched} launched=${JSON.stringify(launched)}`);
    }
  } catch (e) { fail_(`${label}: ${spawnErr(e, "cli")}`); }
}

// NI7. An explicit --repo no longer places an unregistered copy: v2 has one
// source, the row, and the copy has none — not_found, nothing written.
try {
  const before = copyState();
  const r = runIn(repo, ["next", "--task-dir", copy, "--repo", repo]);
  if (r.status === 4 && r.data && r.data.error === "not_found" && before === copyState()) ok("NI7 a next --task-dir <copy> --repo <repo> refuses not_found (no row for the copy)");
  else fail_(`NI7: exit=${r.status} stdout=${JSON.stringify((r.stdout || "").slice(0, 160))} stderr=${JSON.stringify((r.stderr || "").slice(0, 160))}`);
} catch (e) { fail_("NI7: " + spawnErr(e, "cli")); }

// NI9. A task in the index is placed from the index even when the caller stands in another directory.
try {
  const r = runIn(elsewhere, ["next", "--task-dir", niTask.task_dir]);
  if (r.status === 0 && r.data && r.data.advice && typeof r.data.advice.move === "string") ok("NI9 a next --task-dir <indexed task> run from a directory outside any repo exits 0");
  else fail_(`NI9: exit=${r.status} stdout=${JSON.stringify((r.stdout || "").slice(0, 160))} stderr=${JSON.stringify((r.stderr || "").slice(0, 160))}`);
} catch (e) { fail_("NI9: " + spawnErr(e, "cli")); }

// NT1. The text form prints Phase, Next, Worktree and Task dir lines.
try {
  const asked = runCli(repo, ["task", "create", "--title", "Asked", "--slug", "asked", "--phases-json", '[{"id":1,"name":"One"},{"id":2,"name":"Two"}]']);
  const text = require("child_process").spawnSync("node", [CLI, "next", "--task-dir", asked.task_dir, "--repo", repo], { encoding: "utf8", cwd: CLI_CWD, env: stubEnv });
  if (text.status === 0 && /^Phase: 1 One$/m.test(text.stdout) && /^Next: .+/m.test(text.stdout) && /^Worktree: /m.test(text.stdout) && text.stdout.includes(`Task dir: ${asked.task_dir}`) && !text.stdout.includes("[object Object]")) ok("NT1 a next text prints Phase:, Next:, Worktree: and Task dir: lines");
  else fail_(`NT1: exit=${text.status} stdout=${JSON.stringify(text.stdout)}`);
} catch (e) { fail_("NT1: " + spawnErr(e, "cli")); }

// D41. The doctor lists the v1 backups beside the database (the migration's .v1.bak files).
try {
  runCli(repo, ["task", "new", "--title", "Doctor probe", "--slug", "doctor-probe", "--phases-json", '[{"id":1,"name":"One"}]']);
  const dbFile = path.join(process.env.AGENTS_TASKS_ROOT, ".agents.db");
  const bak = `${dbFile}.v1.bak`;
  const stamped = `${dbFile}.v1.bak.20261030T120000Z`;
  fs.writeFileSync(bak, "v1\n");
  fs.writeFileSync(stamped, "v1\n");
  const doc = require("child_process").spawnSync("node", [CLI, "doctor", "--json"], { encoding: "utf8", cwd: CLI_CWD, timeout: HANG_GUARD_MS, env: stubEnv });
  const data = JSON.parse(doc.stdout);
  const listed = data.info && data.info.db && data.info.db.v1_backups;
  if (JSON.stringify(listed) === JSON.stringify([bak, stamped])) ok("D41 a doctor --json lists every agents.db.v1.bak* beside the database (info.db)");
  else fail_(`D41: listed=${JSON.stringify(listed)}`);
  const text = require("child_process").spawnSync("node", [CLI, "doctor", "--verbose"], { encoding: "utf8", cwd: CLI_CWD, timeout: HANG_GUARD_MS, env: stubEnv });
  if (text.stderr.includes(`v1 backup: ${bak}`) && text.stderr.includes(`v1 backup: ${stamped}`)) ok("D41 the doctor's --verbose form prints one line per backup");
  else fail_(`D41 text: ${JSON.stringify(text.stderr.slice(-400))}`);
  fs.rmSync(bak, { force: true });
  fs.rmSync(stamped, { force: true });
} catch (e) { fail_("D41: " + spawnErr(e, "cli")); }

// D42. The doctor's help carries the --verbose flag and the taxonomy's failure lines.
try {
  const h = nodeExec("node", [CLI, "doctor", "--help"], { encoding: "utf8", timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"] });
  if (h.includes("-v, --verbose") && h.includes("--clean")
    && h.includes("task notes outside the central folder: <N> locations — move them into the central root (a doctor --verbose lists each)")
    && h.includes("repo <key> (<path> gone) — purge: a doctor --clean")
    && h.includes("hand-tuning belongs in ~/.agents/config.json"))
    ok("D42 a doctor --help prints the --verbose row and the rewritten failures list");
  else fail_(`D42: ${JSON.stringify(h.slice(0, 400))}`);
} catch (e) { fail_("D42: " + spawnErr(e, "cli")); }

// not_in_repo: a task verb from a non-repo cwd exits 2 with the code and remedy.
try {
  const nonRepo = path.join(tmpBase, "non-repo-dir");
  fs.mkdirSync(nonRepo, { recursive: true });
  const r = require("child_process").spawnSync("node", [CLI, "next", "--task-dir", "001", "--json"], {
    encoding: "utf8", cwd: nonRepo, timeout: HANG_GUARD_MS,
  });
  if (r.status === 2 && r.stdout.includes('"not_in_repo"') && r.stderr.includes("not inside a git repository") && r.stderr.includes("Remedy:"))
    ok("not_in_repo: a task verb from a non-repo cwd exits 2 with the code and remedy");
  else fail_(`not_in_repo: exit=${r.status} stdout=${JSON.stringify(r.stdout).slice(0, 120)} stderr=${JSON.stringify(r.stderr).slice(0, 120)}`);
} catch (e) { fail_("not_in_repo: " + spawnErr(e, "cli")); }

// a task close --delete: the flag trashes; without it, close archives.
try {
  const t1 = runCli(repo, ["task", "new", "--title", "Archive me", "--slug", "archive-me"]);
  const c1 = runCli(repo, ["task", "close", "--task-dir", t1.task_dir]);
  if (c1.action === "archive" && c1.archivePath) ok("task close without --delete archives");
  else fail_(`task close without --delete: ${JSON.stringify(c1).slice(0, 100)}`);

  const t2 = runCli(repo, ["task", "new", "--title", "Delete me", "--slug", "delete-me"]);
  const c2 = runCli(repo, ["task", "close", "--task-dir", t2.task_dir, "--delete"]);
  if (c2.action === "delete" && c2.trashed_to && !fs.existsSync(t2.task_dir)) ok("task close --delete trashes the folder");
  else fail_(`task close --delete: ${JSON.stringify(c2).slice(0, 100)}`);
} catch (e) { fail_("task close --delete: " + spawnErr(e, "cli")); }

// doctor --clean: a planted .claude/worktrees/<id> worktree is listed without the flag,
// removed with it, and a non-removable row reports kept-with-reason.
try {
  const spawn = require("child_process").spawnSync;
  // Plant a removable harness worktree: branch at the same commit as main
  execFileSync("git", ["-C", repo, "branch", "harness-removable"]);
  const removableDir = path.join(repo, ".claude", "worktrees", "removable");
  fs.mkdirSync(path.dirname(removableDir), { recursive: true });
  execFileSync("git", ["-C", repo, "worktree", "add", removableDir, "harness-removable"]);
  // Plant a non-removable harness worktree: branch with an unmerged commit
  execFileSync("git", ["-C", repo, "branch", "harness-unmerged"]);
  const unmergedDir = path.join(repo, ".claude", "worktrees", "unmerged");
  execFileSync("git", ["-C", repo, "worktree", "add", unmergedDir, "harness-unmerged"]);
  fs.writeFileSync(path.join(unmergedDir, "extra.txt"), "unmerged\n");
  execFileSync("git", ["-C", unmergedDir, "add", "."]);
  execFileSync("git", ["-C", unmergedDir, "commit", "-q", "-m", "unmerged"]);

  const listR = spawn("node", [CLI, "doctor", "--json"], { encoding: "utf8", cwd: CLI_CWD, timeout: HANG_GUARD_MS });
  const listOut = JSON.parse(listR.stdout);
  const wts = (listOut.info && listOut.info.worktrees) || [];
  const removableRow = wts.find((r) => r.path === removableDir);
  const unmergedRow = wts.find((r) => r.path === unmergedDir);
  if (removableRow && removableRow.removable === true) ok("doctor --clean: the removable harness worktree is listed without the flag");
  else fail_(`doctor --clean: removable row missing (${JSON.stringify(removableRow)})`);
  if (unmergedRow && unmergedRow.removable === false && unmergedRow.reason) ok("doctor --clean: the non-removable harness worktree is listed with a reason");
  else fail_(`doctor --clean: non-removable row missing (${JSON.stringify(unmergedRow)})`);

  const cleanR = spawn("node", [CLI, "doctor", "--clean", "--json"], { encoding: "utf8", cwd: CLI_CWD, timeout: HANG_GUARD_MS });
  const cleanOut = JSON.parse(cleanR.stdout);
  if (cleanOut.clean && cleanOut.clean.removed.some((r) => r.path === removableDir) && !fs.existsSync(removableDir))
    ok("doctor --clean: the removable harness worktree is removed with the flag");
  else fail_(`doctor --clean: removable not removed (${JSON.stringify(cleanOut.clean && cleanOut.clean.removed)})`);
  if (cleanOut.clean && cleanOut.clean.kept.some((r) => r.path === unmergedDir && r.reason))
    ok("doctor --clean: the non-removable harness worktree is kept with a reason");
  else fail_(`doctor --clean: non-removable not kept (${JSON.stringify(cleanOut.clean && cleanOut.clean.kept)})`);

  try { execFileSync("git", ["-C", repo, "worktree", "remove", "--force", unmergedDir]); } catch {}
} catch (e) { fail_("doctor --clean: " + spawnErr(e, "cli")); }

// doctor --clean purges gone repo rows: the row leaves the database, its task
// rows stay, and a plain run no longer flags it.
try {
  const spawn = require("child_process").spawnSync;
  const dbLib = path.join(__dirname, "lib", "db");
  const goneKey = "github.com/acme/contract-gone";
  const goneRoot = path.join(tmpBase, "gone-checkout");
  const seed = `const db = require(${JSON.stringify(dbLib)}); db.open({ create: true });
    db.upsertRepo(${JSON.stringify(goneKey)}, { main_root: ${JSON.stringify(goneRoot)} });`;
  execFileSync("node", ["-e", seed], { cwd: CLI_CWD, timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"] });
  const before = spawn("node", [CLI, "doctor", "--json"], { encoding: "utf8", cwd: CLI_CWD, timeout: HANG_GUARD_MS });
  const beforeOut = JSON.parse(before.stdout);
  const rowBefore = (beforeOut.actions || []).some((a) => a.text === `repo ${goneKey} (${goneRoot} gone)`);
  if (rowBefore) ok("doctor --clean: the gone repo row is an action row before the clean");
  else fail_(`doctor --clean: the gone repo row missing before the clean (${JSON.stringify((beforeOut.actions || []).slice(0, 6))})`);
  const cleanR = spawn("node", [CLI, "doctor", "--clean", "--json"], { encoding: "utf8", cwd: CLI_CWD, timeout: HANG_GUARD_MS });
  const cleanOut = JSON.parse(cleanR.stdout);
  if (cleanOut.clean && JSON.stringify(cleanOut.clean.purged_repos) === JSON.stringify([{ key: goneKey, main_root: goneRoot }]))
    ok("doctor --clean: the gone repo row is purged and named in purged_repos");
  else fail_(`doctor --clean: purged_repos=${JSON.stringify(cleanOut.clean && cleanOut.clean.purged_repos)}`);
  const after = spawn("node", [CLI, "doctor", "--json"], { encoding: "utf8", cwd: CLI_CWD, timeout: HANG_GUARD_MS });
  const afterOut = JSON.parse(after.stdout);
  const stillFlags = (afterOut.actions || []).filter((a) => a.text.startsWith("repo " + goneKey));
  if (stillFlags.length === 0) ok("doctor --clean: the purged repo no longer flags");
  else fail_(`doctor --clean: the purged repo still flags (${JSON.stringify(stillFlags)})`);
  const probe = `const db = require(${JSON.stringify(dbLib)}); db.open({ create: true });
    console.log(JSON.stringify({ row: db.listRepos().some((r) => r.key === ${JSON.stringify(goneKey)}) }));`;
  const listed = execFileSync("node", ["-e", probe], { encoding: "utf8", cwd: CLI_CWD, timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"] });
  if (JSON.parse(listed).row === false) ok("doctor --clean: the repos row is gone from the database");
  else fail_(`doctor --clean: the repos row is still in the database (${listed.trim()})`);
} catch (e) { fail_("doctor --clean purge: " + spawnErr(e, "cli")); }

// a lands: the land history of live and archived tasks in one call, read-only.
try {
  const sqlite = (() => { const o = process.emitWarning; process.emitWarning = () => {}; try { return require("node:sqlite"); } finally { process.emitWarning = o; } })();
  const KEY = "github.com/acme/lands-contract", OTHER = "github.com/acme/lands-other";
  const seedScript = `
    const fs = require("fs"), path = require("path");
    const db = require(${JSON.stringify(path.join(__dirname, "lib", "db"))});
    const root = require(${JSON.stringify(path.join(__dirname, "lib", "tasks-root"))}).tasksRootBase();
    const seedTask = (repoKey, number, slug) => {
      const dirName = number + "-" + slug, taskDir = path.join(root, repoKey, dirName);
      fs.mkdirSync(taskDir, { recursive: true });
      const taskId = db.createTaskRow({ repoKey, dirName, taskDir, slug, number, title: slug, tier: "standard", mode: "full",
        created: "2026-12-01", approvals: "none", land: "per_phase", worktreePath: null, branch: null, phases: [{ id: 1, name: "Build", after: [] }] });
      return { repoKey, dirName, taskId };
    };
    const seedLand = (task, at, detail) => {
      db.appendEvent({ kind: "land", taskId: task.taskId, detail: JSON.stringify(detail) });
      db.open().run("UPDATE events SET at = ? WHERE id = (SELECT max(id) FROM events)", at);
    };
    const pr = (n) => "https://github.com/acme/lands-contract/pull/" + n;
    const live = seedTask(${JSON.stringify(KEY)}, 101, "live-job"), archived = seedTask(${JSON.stringify(KEY)}, 102, "archived-job"), other = seedTask(${JSON.stringify(OTHER)}, 201, "other-job");
    seedLand(live, "2026-12-01T10:00:00.000Z", { policy: "pr", branch: "t/101-live-job", head: "a".repeat(40), pr_url: pr(11) });
    seedLand(live, "2026-12-03T10:00:00.000Z", { policy: "direct", branch: "main", head: "b".repeat(40), pr_url: null });
    seedLand(archived, "2026-12-05T10:00:00.000Z", { policy: "pr", branch: "t/102-archived-job", head: "c".repeat(40), pr_url: pr(12), stack: 2,
      layers: [{ group: "A", ref: "t/102.A", base: "main", pr_url: pr(12), tip: "c".repeat(40), merged: true }, { group: "B", ref: "t/102.B", base: "t/102.A", pr_url: pr(13), tip: "d".repeat(40) }] });
    seedLand(other, "2026-12-10T10:00:00.000Z", { policy: "pr", branch: "t/201-other-job", head: "e".repeat(40), pr_url: "https://github.com/acme/lands-other/pull/7" });
    db.setTaskDisposition({ repoKey: archived.repoKey, dirName: archived.dirName, disposition: "archived", taskDir: path.join(root, "archive", archived.repoKey, archived.dirName) });
    console.log(db.dbPath());
  `;
  const dbFile = execFileSync("node", ["-e", seedScript], { encoding: "utf8", cwd: CLI_CWD, timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"] }).trim();

  const landsCli = (...args) => JSON.parse(nodeExec("node", [CLI, "lands", "--json", ...args], { encoding: "utf8", timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"] }));
  const numbers = (out) => out.lands.map((l) => l.number).join();

  const all = landsCli();
  const prShape = { url: "<string>", number: "<number>", merged: "<boolean>", merged_at: "<any>" };
  const landShape = (pr, layers) => ({
    event_id: "<number>", at: "<string>", repo_key: "<string>", number: "<number>", slug: "<string>", title: "<string>",
    task_dir: "<string>", archived: "<boolean>", status: "<string>", status_source: "<any>", policy: "<any>", branch: "<any>",
    head: "<any>", migrated: "<boolean>", pr, stack: "<any>", layers });
  matchShape(all, { schema_version: 1, generated_at: "<string>", data_version: "<number>", since: null, until: null, lands: [landShape(prShape, null)] });
  matchShape(all.lands[2], landShape(prShape, [{ group: "<string>", ref: "<string>", base: "<string>", pr: prShape }]));
  matchShape(all.lands[1], landShape(null, null));
  if (numbers(all) === "101,101,102,201" && all.lands[2].archived === true && all.lands[2].status === "closed" && all.lands[0].status === "open" && all.lands[2].layers[0].pr.merged === true && all.lands[2].layers[1].pr.merged === false) ok("a lands --json matches the golden shape: live, archived, single-PR, direct and stacked lands in one call");
  else fail_("a lands --json: " + numbers(all) + " " + JSON.stringify(all.lands[2]).slice(0, 200));

  const filtered = [
    ["--since 2026-12-05", landsCli("--since", "2026-12-05"), "102,201"],
    ["--until 2026-12-03 (the whole day)", landsCli("--until", "2026-12-03"), "101,101"],
    ["--repo " + OTHER, landsCli("--repo", OTHER), "201"],
    ["--since 2026-12-02 --repo " + KEY, landsCli("--since", "2026-12-02", "--repo", KEY), "101,102"],
  ];
  const badFilters = filtered.filter(([, out, want]) => numbers(out) !== want).map(([name, out]) => name + " -> " + numbers(out));
  if (badFilters.length === 0) ok("a lands --since, --until and --repo (a repo key) filter the history");
  else fail_("a lands filters: " + badFilters.join("; "));
  if (numbers(landsCli("--since", "2027-01-01")) === "" && landsCli("--since", "2027-01-01").lands.length === 0) ok("a lands with no match is { lands: [] }, exit 0");
  else fail_("a lands empty window");

  const bad = require("child_process").spawnSync("node", [CLI, "lands", "--since", "nope"], { encoding: "utf8", cwd: CLI_CWD, timeout: HANG_GUARD_MS });
  if (bad.status === 2 && bad.stderr.includes("--since")) ok("a lands --since with a bad date exits 2 naming the flag");
  else fail_("a lands bad date: exit=" + bad.status + " " + bad.stderr.slice(0, 120));

  const text = nodeExec("node", [CLI, "lands", "--repo", OTHER], { encoding: "utf8", timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"] }).trim();
  if (text === "2026-12-10T10:00:00.000Z  " + OTHER + "#201  open  pr  eeeeeee  https://github.com/acme/lands-other/pull/7  open") ok("a lands without --json prints one line per land");
  else fail_("a lands text: " + text);

  const dataVersion = () => JSON.parse(nodeExec("node", [CLI, "ls", "--json"], { encoding: "utf8", timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"] })).data_version;
  const tableRows = () => {
    const conn = new sqlite.DatabaseSync(dbFile, { readOnly: true });
    const tables = conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
    const rows = tables.map(({ name }) => [name, conn.prepare("SELECT * FROM " + name).all()]);
    conn.close();
    return JSON.stringify(rows);
  };
  const versionBefore = dataVersion();
  const rowsBefore = tableRows();
  landsCli("--since", "2026-12-01");
  if (tableRows() === rowsBefore && dataVersion() === versionBefore) ok("a lands leaves every table row and the event count unchanged");
  else fail_("a lands wrote to the database");

  const help = nodeExec("node", [CLI, "lands", "--help"], { encoding: "utf8", timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"] });
  const lists = (re) => re.test(nodeExec("node", [CLI, "--help", "--all"], { encoding: "utf8", timeout: HANG_GUARD_MS, stdio: ["ignore", "pipe", "pipe"] }));
  if (help.includes("schema_version: 1") && ["done", "in_progress", "open", "closed"].every((w) => help.includes(w)) && lists(/^ {2}lands\b/m)) ok("a lands --help prints the schema and the four status words; --help --all lists the verb");
  else fail_("a lands --help: " + help.slice(0, 200));
} catch (e) { fail_("a lands: " + spawnErr(e, "cli")); }

// Cleanup
try { require("./lib/session").unregister(testSid); } catch {}
fs.rmSync(tmpBase, { recursive: true, force: true });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
