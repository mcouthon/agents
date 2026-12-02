"use strict";

/**
 * Worktree operations: add, remove, list, reap, survey, sweep.
 *
 * One creation path (`a start`, `a task worktree` — both run `ensureTaskWorktree`),
 * one removal rule (`removalBlocker`): a
 * worktree is removable when its tree is clean, no live session runs inside
 * it, it holds no stray task notes, and either its task is closed (disposition
 * not active) or done and dormant — every phase checked, the landing landed,
 * and no intent event newer than the sweep's grace days (the same quiet
 * `a tasks sweep` archives on). A closed task's kept worktree still runs the
 * repo's teardown — files stay, resources go (`keptCloseTeardown`). A non-task worktree keeps the merged-into-base leg.
 * Path: <root>/<repo-name>/<NNN>-<slug> (`worktreePath`), branch: wt/<NNN>-<slug>;
 * a task's main-checkout work (pr-policy repos) runs on the sibling branch
 * t/<NNN>-<slug> (`mainTaskBranch`), cut in the main checkout by `a start`.
 * <root> is `worktrees_root` in ~/.agents/config.json, else ~/.agents/worktrees.
 * `add` copies the main checkout's untracked `.env*` files (`env_copies`) and
 * symlinks `.tasks/<NNN-slug>` in both the main checkout and the new worktree
 * (excluded through the shared info/exclude, so the worktree stays clean).
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync, spawnSync } = require("child_process");
const { repoKey } = require("./repo");
const { resolvePolicy } = require("./policy");
const { tasksRoot } = require("./tasks-root");

function git(repoDir, args, timeoutMs) {
  return execFileSync("git", ["-C", repoDir, ...args], {
    encoding: "utf8",
    timeout: timeoutMs || 10000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

// `git worktree remove` deletes every file in the tree — node_modules and all —
// and the shared 10 s git budget can kill it mid-flight under load. A killed
// removal leaves half-deleted tracked files that read as dirt on every later
// pass, wedging the worktree exactly like an uncommitted owner tree; the
// removal gets its own budget, and a failed first attempt heals through a
// forced retry (the rule already decided the tree may go).
const WORKTREE_REMOVE_MS = () => parseInt(process.env.AGENTS_WORKTREE_REMOVE_TIMEOUT_MS, 10) || 120000;

function gitOk(repoDir, args) {
  try {
    execFileSync("git", ["-C", repoDir, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 10000,
    });
    return true;
  } catch {
    return false;
  }
}

function isDirty(wtPath) {
  try {
    return git(wtPath, ["status", "--porcelain"]).length > 0;
  } catch {
    return true;
  }
}

function currentBranch(wtPath) {
  try {
    return git(wtPath, ["branch", "--show-current"]);
  } catch {
    return "";
  }
}

function isAncestor(repoDir, sha, ref) {
  return gitOk(repoDir, ["merge-base", "--is-ancestor", sha, ref]);
}

/**
 * The group branches (`<task branch>.<letter>`) of the tasks on this worktree whose stacked landing
 * is landed, read before the worktree goes (the landing needs its branch). Offline: a merge
 * the task has not been advised on yet leaves its branches alone.
 */
function landedLayerRefs(branch, wtPath) {
  if (!branch) return [];
  const db = require("./db");
  const derive = require("./derive");
  return db.tasksOnWorktree(branch, wtPath).flatMap((row) => {
    try {
      const landing = derive.landingOfTask(row);
      const land = db.lastLandEvent(row.id);
      return landing && landing.proof === "stack" && land ? land.layers.map((l) => l.ref) : [];
    } catch { return []; }
  });
}

/** Delete local group branches; one already gone is no error. Returns the ones deleted. */
function deleteLayerRefs(mainRoot, refs) {
  return refs.filter((ref) => {
    try { git(mainRoot, ["branch", "-D", ref]); return true; } catch { return false; }
  });
}

/**
 * True when every commit on `branch` is reachable from the base — the local
 * base ref (where a hand merge may sit unpushed) or the fetched `origin/<base>`
 * (the ref `add` cuts task branches from). A checkout that sits behind origin
 * must not make a fresh origin-cut branch read as unlanded, and a local merge
 * must not need a push to count; a branch ahead of both is genuinely unlanded.
 */
function isMergedIntoBase(repoDir, branch, base) {
  if (isAncestor(repoDir, branch, base)) return true;
  return gitOk(repoDir, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${base}`])
    && isAncestor(repoDir, branch, `origin/${base}`);
}

/**
 * Best-effort delete of a task branch whose work has landed. git's own `-d` proves
 * the merge against HEAD; a squash-merged branch has no such ancestry, so a tip that
 * origin already holds also counts — the work is safe there.
 */
function deleteSpentBranch(repoDir, branch) {
  try { git(repoDir, ["branch", "-d", branch]); return true; } catch {}
  try {
    if (!git(repoDir, ["branch", "-r", "--contains", branch, "--list", "origin/*"])) return false;
    git(repoDir, ["branch", "-D", branch]);
    return true;
  } catch { return false; }
}

function parseWorktrees(repoDir) {
  const out = git(repoDir, ["worktree", "list", "--porcelain"]);
  const wts = [];
  let cur = null;
  for (const line of out.split("\n")) {
    if (line.startsWith("worktree ")) {
      cur = { path: line.slice("worktree ".length), branch: null };
      wts.push(cur);
    } else if (line.startsWith("branch ") && cur) {
      cur.branch = line.slice("branch ".length);
    } else if (line === "") {
      cur = null;
    }
  }
  return wts;
}

function shortBranch(ref) {
  return ref ? ref.replace(/^refs\/heads\//, "") : null;
}

/**
 * The directory holding every engine worktree: `worktrees_root` from the agents config (a leading `~`
 * is HOME, a relative path resolves against the config file's directory), else ~/.agents/worktrees.
 */
function worktreesRoot() {
  const config = require("./config");
  const knob = config.loadConfig().worktrees_root;
  if (typeof knob !== "string" || !knob.trim()) return path.join(os.homedir(), ".agents", "worktrees");
  const v = knob.trim();
  if (v === "~" || v.startsWith("~/")) return path.join(os.homedir(), v.slice(1));
  return path.resolve(path.dirname(config.agentsConfigPath()), v);
}

/** Where the worktree `name` (`<NNN>-<slug>` for a task, else the chosen name) of the repo `key` lives. */
function worktreePath(key, name) {
  return path.join(worktreesRoot(), path.basename(key.main_root), name);
}

/** The <NNN>-<slug> name a task's worktree directory and branches share. */
function taskWorktreeName(taskDir) {
  const dirName = path.basename(taskDir);
  const match = dirName.match(/^(\d{3})-(.+)$/);
  return match ? `${match[1]}-${match[2]}` : `${dirName}-task`;
}

/** Branch and path of a task dir's worktree. */
function taskWorktree(key, taskDir) {
  const name = taskWorktreeName(taskDir);
  return { branch: `wt/${name}`, path: worktreePath(key, name) };
}

/** The branch a task's main-checkout work runs on (pr-policy repos): t/<NNN>-<slug>,
 *  cut or checked out there by `a start` so a pr land has a branch to open from. */
function mainTaskBranch(taskDir) {
  return `t/${taskWorktreeName(taskDir)}`;
}

/**
 * Add a worktree. The branch is cut from the fetched `origin/<base>` tip, not
 * the local base, so a fresh task carries the latest landed commits even when
 * the local checkout is behind; the cut itself never fetches — it rides the
 * refs as they stand. `--no-track` keeps the branch upstream-free: a
 * remote-tracking start point would otherwise make `origin/<base>` the
 * branch's upstream, and `git branch -d` then holds it against the remote
 * ref, not the local base, declining merges that never landed on origin.
 * @param {object} opts
 * @param {string} opts.projectDir - Any path inside the repo
 * @param {string} [opts.taskDir] - Task directory (task-bound worktree)
 * @param {string} [opts.name] - Name for non-task-bound worktree
 * @param {boolean} [opts.force] - Skip manifest overlap check
 * @returns {{branch: string, path: string, tasks_link: string, env_copies: string[]}}
 */
function add({ projectDir, taskDir, name, force }) {
  const key = repoKey(projectDir);
  const policy = resolvePolicy(key.main_root);
  const base = policy.base;

  let branch, wtPath;

  if (taskDir) {
    const taskAbsDir = path.isAbsolute(taskDir) ? taskDir : path.resolve(projectDir, taskDir);
    ({ branch, path: wtPath } = taskWorktree(key, taskAbsDir));
  } else {
    if (!name) throw new Error("either --task or --name is required");
    branch = `wt/${name}`;
    wtPath = worktreePath(key, name);
  }

  if (fs.existsSync(wtPath)) {
    throw new Error(`path already exists: ${wtPath}`);
  }
  if (gitOk(key.main_root, ["rev-parse", "--verify", `refs/heads/${branch}`])) {
    throw new Error(`branch already exists: ${branch}`);
  }

  fs.mkdirSync(path.dirname(wtPath), { recursive: true });
  git(key.main_root, ["worktree", "add", "--no-track", "-b", branch, wtPath, `origin/${base}`]);

  if (taskDir) {
    const taskAbsDir = path.isAbsolute(taskDir) ? taskDir : path.resolve(projectDir, taskDir);
    recordWorktreeInTask(taskAbsDir, branch, wtPath, key.main_root);
    linkTaskFolder(key.main_root, taskAbsDir);
    linkTaskFolder(wtPath, taskAbsDir);
  }

  return { branch, path: wtPath, env_copies: copyEnvFiles(key.main_root, wtPath) };
}

/**
 * Give the task its worktree — the one restore path: reuse the registered one
 * (healing its untracked `.env*` copies and both `.tasks` links), check out its
 * surviving branch, or create it. What an agent runs when its worktree
 * directory is gone; `git worktree add` by hand leaves the `.env*` copies
 * behind, so nothing else may recreate a task worktree.
 * @param {object} opts
 * @param {string} opts.projectDir - Any path inside the repo
 * @param {string} opts.taskDir - Task directory
 * @returns {{branch: string, path: string, state: "reused"|"restored"|"created", env_copies: string[]}}
 */
function ensureTaskWorktree({ projectDir, taskDir }) {
  const key = repoKey(projectDir);
  const target = taskWorktree(key, taskDir);
  const listed = parseWorktrees(key.main_root).find((w) => shortBranch(w.branch) === target.branch);
  if (listed) {
    const envCopies = copyEnvFiles(key.main_root, listed.path);
    linkTaskFolder(key.main_root, taskDir);
    linkTaskFolder(listed.path, taskDir);
    return { branch: target.branch, path: listed.path, state: "reused", env_copies: envCopies };
  }
  if (fs.existsSync(target.path)) {
    throw require("./start").fail(2, `${target.path} exists but is not a worktree of this repo`);
  }
  if (gitOk(key.main_root, ["rev-parse", "--verify", `refs/heads/${target.branch}`])) {
    fs.mkdirSync(path.dirname(target.path), { recursive: true });
    execFileSync("git", ["-C", key.main_root, "worktree", "add", target.path, target.branch], { stdio: ["ignore", "pipe", "pipe"], timeout: 20000 });
    recordWorktreeInTask(taskDir, target.branch, target.path, key.main_root);
    const envCopies = copyEnvFiles(key.main_root, target.path);
    linkTaskFolder(key.main_root, taskDir);
    linkTaskFolder(target.path, taskDir);
    return { branch: target.branch, path: target.path, state: "restored", env_copies: envCopies };
  }
  const added = add({ projectDir: key.main_root, taskDir, force: true });
  return { branch: added.branch, path: added.path, state: "created", env_copies: added.env_copies };
}

/**
 * Copy the main checkout's untracked root-level `.env*` files into a new
 * worktree. Tracked names arrive with git and names already present are kept; on
 * any doubt about tracking nothing is copied. Directory entries are skipped.
 * Writes no ignore rule. Never fails the worktree.
 * @returns {string[]} the names copied
 */
function copyEnvFiles(mainRoot, wtPath) {
  const copied = [];
  let names;
  try {
    names = fs.readdirSync(mainRoot).filter((n) => n.startsWith(".env")).sort();
  } catch {
    return copied;
  }
  for (const name of names) {
    if (!isUntracked(mainRoot, name)) continue;
    const dest = path.join(wtPath, name);
    try {
      fs.lstatSync(dest);
      continue;
    } catch (err) {
      if (err.code !== "ENOENT") continue;
    }
    try {
      const target = path.join(mainRoot, name);
      if (fs.statSync(target).isDirectory()) continue;
      fs.copyFileSync(target, dest);
      copied.push(name);
    } catch (err) {
      // a name that cannot be copied is skipped, but never silently
      process.stderr.write(`warning: could not copy ${name} from ${mainRoot} into ${wtPath}: ${err.message}\n`);
    }
  }
  return copied;
}

/** True only when git says the name matches nothing it tracks; any other failure counts as tracked. */
function isUntracked(mainRoot, name) {
  try {
    execFileSync("git", ["-C", mainRoot, "ls-files", "--error-unmatch", "--", `:(literal)${name}`], { stdio: "pipe", encoding: "utf8" });
    return false;
  } catch (err) {
    return /did not match/.test(String(err.stderr || ""));
  }
}

/**
 * Symlink the central task folder into `<repoRoot>/.tasks/<dirName>` (replacing
 * a dangling or existing link; a real directory is left alone) and append
 * `/.tasks/` to the shared `<git-common-dir>/info/exclude` once (idempotent,
 * shared by all worktrees of the repo). Convenience for `@` completion and
 * relative paths; the engine resolves tasks through the central root, not
 * this symlink.
 */
function linkTaskFolder(repoRoot, taskDir) {
  const dirName = path.basename(taskDir);
  const tasksDir = path.join(repoRoot, ".tasks");
  fs.mkdirSync(tasksDir, { recursive: true });
  const link = path.join(tasksDir, dirName);
  try {
    const st = fs.lstatSync(link);
    if (st.isSymbolicLink()) {
      fs.unlinkSync(link);
    } else {
      return;
    }
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
  fs.symlinkSync(taskDir, link);
  try {
    let commonDir = git(repoRoot, ["rev-parse", "--git-common-dir"]);
    if (!path.isAbsolute(commonDir)) commonDir = path.resolve(repoRoot, commonDir);
    const exclude = path.join(commonDir, "info", "exclude");
    fs.mkdirSync(path.dirname(exclude), { recursive: true });
    let content = "";
    try { content = fs.readFileSync(exclude, "utf8"); } catch {}
    if (!content.includes("/.tasks/")) {
      const sep = content && !content.endsWith("\n") ? "\n" : "";
      fs.writeFileSync(exclude, content + sep + "/.tasks/\n");
    }
  } catch {}
}

/**
 * Record where a task's work lives: worktree_path and branch on its row
 * (identity, not status; no event).
 */
function recordWorktreeInTask(taskDir, branch, wtPath, projectDir) {
  const db = require("./db");
  const taskId = db.taskIdOf(taskDir);
  if (taskId === null) return;
  db.setTaskWorktree(taskId, { worktreePath: wtPath, branch });
}

/** The teardown record's path in the worktree's git dir (null when the path is not a repo). */
function teardownRecordPath(wtPath) {
  try {
    const gitdir = execFileSync("git", ["-C", wtPath, "rev-parse", "--absolute-git-dir"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 5000 }).trim();
    return path.join(gitdir, "teardown.json");
  } catch {
    return null;
  }
}

/** The worktree's teardown record when its last run exited 0 — the only terminal state; anything else re-runs. */
function readTeardownRecord(recordPath) {
  try {
    const rec = JSON.parse(fs.readFileSync(recordPath, "utf8"));
    return rec && rec.state === "complete" && rec.exit_code === 0 ? rec : null;
  } catch {
    return null;
  }
}

/** Delete the worktree's teardown record — a re-run bootstrap re-creates the resources, voiding the torn-down claim. */
function invalidateTeardownRecord(wtPath) {
  const p = teardownRecordPath(wtPath);
  if (!p) return;
  try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch {}
}

/**
 * Run the repo's teardown command (the `setup` opposite) inside the worktree,
 * right before its directory is removed — and on a kept close, while the files
 * stay. Never throws. Null when the target is the main checkout or no command
 * is configured. The worktree's git dir holds the run record
 * (`teardown.json`): only an exit-0 run is terminal, returned as
 * `already_ran` and never re-run on any path, while a failed or unfinished
 * one is retried at every later visit until it exits 0. A run that completes —
 * any exit code — never blocks the removal (a non-zero exit warns on stderr);
 * an incomplete run (timeout kill, spawn failure, signal kill) returns
 * exit_code null and the caller holds the worktree for the next
 * sweep's retry. The record write is best-effort: a record that cannot be
 * written warns and never fails the operation.
 * @returns {{command: string, exit_code: number|null, error?: string, already_ran?: boolean}|null}
 */
function runTeardown(mainRoot, wtPath) {
  if (realOrResolved(wtPath) === realOrResolved(mainRoot)) return null;
  let command;
  try {
    command = require("./start").teardownCommand(repoKey(mainRoot));
  } catch {
    return null;
  }
  if (!command) return null;
  const recordPath = teardownRecordPath(wtPath);
  if (recordPath) {
    const recorded = readTeardownRecord(recordPath);
    if (recorded) {
      return { command: recorded.command || command, exit_code: recorded.exit_code, ...(recorded.error ? { error: recorded.error } : {}), already_ran: true };
    }
  }
  // Read per call; overridable so a test need not sleep the full window.
  const timeoutMs = parseInt(process.env.AGENTS_TEARDOWN_TIMEOUT_MS, 10) || 120000;
  const out = { command, exit_code: null };
  try {
    const r = spawnSync("zsh", ["-c", command], {
      cwd: wtPath, encoding: "utf8", timeout: timeoutMs,
      maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
      env: require("./checkout-env").setupEnv(),
    });
    if (r.error) {
      out.error = r.error.message;
      process.stderr.write(`warning: teardown command did not complete in ${wtPath}: ${r.error.message}\n`);
    } else if (r.status === null) {
      out.error = `killed by ${r.signal || "an unknown signal"}`;
      process.stderr.write(`warning: teardown command did not complete in ${wtPath} (${out.error})\n`);
    } else {
      out.exit_code = r.status;
      if (r.status !== 0) {
        const tail = `${r.stdout || ""}${r.stderr || ""}`.trim().split("\n").slice(-5).join("\n");
        process.stderr.write(`warning: teardown command failed in ${wtPath} (exit ${r.status}); removing anyway\n${tail}\n`);
      }
    }
  } catch (err) {
    out.error = err.message;
    process.stderr.write(`warning: teardown command could not run in ${wtPath}: ${err.message}\n`);
  }
  if (recordPath) {
    const state = out.exit_code === 0 ? "complete" : out.exit_code === null ? "incomplete" : "failed";
    try {
      fs.writeFileSync(recordPath, `${JSON.stringify({ v: 1, state, command, exit_code: out.exit_code, ...(out.error ? { error: out.error } : {}), finished_at: new Date().toISOString() }, null, 2)}\n`);
    } catch (err) {
      process.stderr.write(`warning: could not write the teardown record in ${wtPath}: ${err.message}\n`);
    }
  }
  return out;
}

/**
 * The receipt every engine removal leaves behind: one `worktree_removed`
 * event and one JSON file in the repo's worktrees root — never inside the
 * removed worktree — naming path, branch, repo, actor (the session, or
 * "unattributed") and reason, so a later reader can attribute a removal from
 * disk with no database. The removal has already happened when this runs: a
 * receipt that cannot be written warns on stderr and never fails the removal.
 * Raw `git worktree remove` bypasses the engine and leaves nothing — receipts
 * cover engine paths only.
 */
function writeRemovalReceipt(key, wtPath, branch, reason) {
  const sessionId = require("./adapter").forHarness().ownSessionId();
  const actor = sessionId || "unattributed";
  const detail = JSON.stringify({ path: wtPath, branch: branch || null, repo: key.main_root, actor, reason });
  try {
    require("./db").appendEvent({ kind: "worktree_removed", repoKey: key.key, sessionId, detail });
  } catch (err) {
    process.stderr.write(`warning: could not record the removal event of ${wtPath}: ${err.message}\n`);
  }
  try {
    const dir = path.join(worktreesRoot(), path.basename(key.main_root), ".removed");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${path.basename(wtPath)}.json`),
      JSON.stringify({ kind: "worktree_removed", at: new Date().toISOString(), path: wtPath, branch: branch || null, repo: key.main_root, actor, reason }, null, 2) + "\n");
  } catch (err) {
    process.stderr.write(`warning: could not write the removal receipt of ${wtPath}: ${err.message}\n`);
  }
}

/**
 * Remove a worktree. Refuses if dirty or if branch has unlanded commits; a
 * teardown that did not complete (exit_code null) refuses with
 * TEARDOWN_INCOMPLETE unless forced — the worktree is held for the next
 * sweep's retry. Every removal writes its receipt (see
 * `writeRemovalReceipt`); `reason` names the acting path in it (default: the
 * `a worktree remove` verb).
 * @param {object} opts
 * @param {string} opts.projectDir - Any path inside the repo
 * @param {string} opts.path - Worktree path to remove
 * @param {boolean} [opts.force] - Skip safety checks
 * @param {string} [opts.reason] - The acting path named in the receipt
 * @returns {{removed: string, branch: string|null, branchDeleted: boolean, layers_deleted: string[], teardown?: {command: string, exit_code: number|null, error?: string, already_ran?: boolean}}}
 */
function remove({ projectDir, path: wtPath, force, reason }) {
  const key = repoKey(projectDir);
  const wtAbs = path.resolve(wtPath);
  const policy = resolvePolicy(key.main_root);
  const base = policy.base;

  if (!fs.existsSync(wtAbs)) {
    throw new Error(`worktree path does not exist: ${wtAbs}`);
  }

  if (!force && isDirty(wtAbs)) {
    const err = new Error("worktree has uncommitted changes; use --force to remove anyway");
    err.code = "DIRTY";
    throw err;
  }

  if (!force) {
    const notes = strayTaskNotes(wtAbs);
    if (notes.length > 0) {
      const err = new Error(
        `worktree holds task notes in .tasks/${notes.join(", .tasks/")}; no verb folds; move them into ${tasksRoot(repoKey(projectDir))} by hand, or use --force to remove anyway`
      );
      err.code = "NOTES";
      throw err;
    }
  }

  const branch = currentBranch(wtAbs);

  if (!force && branch && branch !== base && !isMergedIntoBase(key.main_root, branch, base)) {
    // A task whose derived landing is landed may remove its worktree even when
    // git cannot show the merge (a squash, a PR).
    const db = require("./db");
    const landed = (db.tasksOnWorktree(branch, wtAbs) || []).some((row) => {
      try {
        const landing = require("./derive").landingOfTask(row);
        return landing !== null && landing.state === "landed";
      } catch { return false; }
    });
    if (!landed) {
      const err = new Error(
        `branch ${branch} has unlanded commits; land first or use --force`
      );
      err.code = "UNLANDED";
      throw err;
    }
  }

  const layerRefs = landedLayerRefs(branch, wtAbs);
  const teardown = runTeardown(key.main_root, wtAbs);
  if (teardown && teardown.exit_code === null && !force) {
    const err = new Error(`teardown command did not complete in ${wtAbs}; the worktree is held for the next sweep's retry — use --force to remove anyway`);
    err.code = "TEARDOWN_INCOMPLETE";
    err.teardown = teardown;
    throw err;
  }
  try {
    git(key.main_root, ["worktree", "remove", ...(force ? ["--force"] : []), wtAbs], WORKTREE_REMOVE_MS());
  } catch {
    // The retry always carries the full default budget — the knob tunes the
    // first attempt only — and a first attempt killed at its ceiling leaves a
    // half-deleted tree that only --force will finish.
    git(key.main_root, ["worktree", "remove", "--force", wtAbs], 120000);
  }
  writeRemovalReceipt(key, wtAbs, branch, reason || `a worktree remove${force ? " --force" : ""}`);
  git(key.main_root, ["worktree", "prune"], 120000);

  let branchDeleted = false;
  if (branch && branch !== base && isMergedIntoBase(key.main_root, branch, base)) {
    try {
      git(key.main_root, ["branch", "-d", branch]);
      branchDeleted = true;
    } catch {
      // git's own -d check reads the checkout's HEAD, which sits behind
      // origin whenever the cut rode a newer tip; the engine's ancestry
      // proof against the base replaces git's.
      try {
        git(key.main_root, ["branch", "-D", branch]);
        branchDeleted = true;
      } catch {}
    }
  }

  const layersDeleted = deleteLayerRefs(key.main_root, layerRefs);

  // Clear the worktree record of the tasks that named this branch or path
  // (identity: where the work lives; the worktree is gone).
  if (branch) {
    const db = require("./db");
    for (const row of db.tasksOnWorktree(branch, wtAbs)) {
      if (row.worktree_path && wtAbs && path.resolve(row.worktree_path) === path.resolve(wtAbs)) {
        db.setTaskWorktree(row.id, { worktreePath: null });
      }
      if (row.branch === branch) db.setTaskWorktree(row.id, { branch: null });
    }
  }

  const result = { removed: wtAbs, branch, branchDeleted, layers_deleted: layersDeleted };
  if (teardown) result.teardown = teardown;
  return result;
}

/**
 * List all worktrees.
 * @param {string} projectDir
 * @returns {object[]} Array of {path, branch, isMain}
 */
function list(projectDir) {
  const key = repoKey(projectDir);
  const wts = parseWorktrees(key.main_root);
  return wts.map((wt) => ({
    path: wt.path,
    branch: shortBranch(wt.branch),
    isMain: path.resolve(wt.path) === path.resolve(key.main_root),
  }));
}

function realOrResolved(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

function isInside(p, dir) {
  const a = realOrResolved(p);
  const d = realOrResolved(dir);
  return a === d || a.startsWith(d + path.sep);
}

/** Registrations with a cwd that are live by the same test `a start` uses (the process, or its zmx session). */
function liveRegistrations() {
  const start = require("./start");
  const zmx = start.zmxSessions();
  return require("./session").list().filter((reg) => reg.cwd && start.liveSession(reg, zmx).live);
}

/** The NNN-* task folders a real (not symlinked) .tasks directory holds, else []. Symlinked entries are skipped. */
function strayTaskNotes(dir) {
  const tasks = path.join(dir, ".tasks");
  let st;
  try { st = fs.lstatSync(tasks); } catch { return []; }
  if (st.isSymbolicLink() || !st.isDirectory()) return [];
  try {
    return fs.readdirSync(tasks, { withFileTypes: true })
      .filter((e) => /^\d{3}-/.test(e.name) && !e.isSymbolicLink())
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

/**
 * Why the one removal rule keeps the worktree `wt` ({path, branch}): its tree is
 * dirty, it holds task notes under a real .tasks, or one of the `live`
 * registrations has its cwd inside it. A task worktree (wt/<NNN>-<slug>) is
 * removable when its task is closed (the disposition `a task close` sets) or
 * done and quiet past the removal grace (one quiet day, apart from the
 * sweep's archive default) — the teardown runs first on
 * every path; a freshly done task's worktree stays until the owner closes it
 * or the grace passes, and so does an open task's. A non-task worktree keeps
 * the merged-into-base leg (the local base or the `origin/<base>` the cut
 * rides). Null when it may go.
 */
function removalBlocker(mainRoot, base, wt, live) {
  if (!wt.branch) return "detached HEAD";
  const taskMatch = wt.branch.match(/^wt\/(\d{3}-.+)$/);
  if (!taskMatch && !isMergedIntoBase(mainRoot, wt.branch, base)) {
    return `branch ${wt.branch} is not merged into ${base}`;
  }
  if (isDirty(wt.path)) return "uncommitted changes";
  const notes = strayTaskNotes(wt.path);
  if (notes.length > 0) return `holds task notes in .tasks/${notes.join(", .tasks/")}`;
  const occupant = live.find((reg) => isInside(reg.cwd, wt.path));
  if (occupant) {
    const id = String(occupant.session_id || occupant.terminal_id || "unknown").slice(0, 8);
    return `live session ${id} (${occupant.agent || "unknown agent"}) runs inside it`;
  }
  if (taskMatch) {
    const state = taskRemovalState(mainRoot, taskMatch[1]);
    if (state === null) {
      if (!isMergedIntoBase(mainRoot, wt.branch, base)) return `branch ${wt.branch} is not merged into ${base}`;
      return null;
    }
    if (state === "closed") return null;
    if (state === "done") {
      if (taskQuietPastGrace(mainRoot, taskMatch[1])) return null;
      return `task ${taskMatch[1]} is done, not closed`;
    }
    return `task ${taskMatch[1]} is not done`;
  }
  return null;
}

/**
 * A done task's dormancy for the removal rule: no intent event newer than
 * WORKTREE_GRACE_DAYS — one quiet day, a shorter wait than the sweep's
 * archive grace, so a landed task's worktree goes before the sweep would
 * archive it. A row that cannot be read keeps the worktree: a removal never
 * rides a failed read.
 */
function taskQuietPastGrace(mainRoot, taskName) {
  try {
    const key = repoKey(mainRoot);
    const db = require("./db");
    const bare = (k) => String(k).replace(/^\//, "");
    const row = db.listTasks({ disposition: "active", repoKey: bare(key.key) }).find((r) => r.dir_name === taskName);
    if (!row) return false;
    const { daysAgo, WORKTREE_GRACE_DAYS } = require("./dormancy");
    return daysAgo(db.intentRecency(row.id).at) >= WORKTREE_GRACE_DAYS;
  } catch {
    return false;
  }
}

/**
 * The task `name`'s standing for the one removal rule and the start's branch
 * switch: "closed" (the disposition a close sets), "done" (active, every
 * phase checked, the landing landed), "open", or null when the task is not
 * in the database (treat as non-task).
 */
function taskRemovalState(mainRoot, taskName) {
  try {
    const key = repoKey(mainRoot);
    if (taskClosed(key, taskName)) return "closed";
    const db = require("./db");
    const bare = (k) => String(k).replace(/^\//, "");
    const row = db.listTasks({ disposition: "active", repoKey: bare(key.key) }).find((r) => r.dir_name === taskName);
    if (!row) return null;
    const doc = require("./task").readTaskJson(row.task_dir);
    return require("./derive").taskStatusOf(row, doc) === "done" ? "done" : "open";
  } catch {
    return null;
  }
}

/**
 * The kept close's own release: a worktree the removal rule holds still runs
 * the repo's teardown when its task is closed — the files stay, the resources
 * go — so a held worktree cannot leak what its setup created. The blocker's
 * reason cannot tell a dirty-kept tree from a live-held one (dirt is checked
 * first), so liveness is checked here, independently: a live session inside
 * holds the teardown itself — never tear down under a working agent's feet —
 * and the reason grows the held note (the daily clean self-heals once the
 * session ends). An open or done task's worktree releases nothing: close is
 * the word. `teardown` is absent when nothing ran (not a closed task's
 * worktree, held by a live session, or no teardown configured).
 * @returns {{reason: string, teardown?: {command: string, exit_code: number|null, error?: string, already_ran?: boolean}}}
 */
function keptCloseTeardown(mainRoot, wtPath, branch, live, reason) {
  const taskMatch = branch && branch.match(/^wt\/(\d{3}-.+)$/);
  if (!taskMatch || taskRemovalState(mainRoot, taskMatch[1]) !== "closed") return { reason };
  if (live.some((reg) => isInside(reg.cwd, wtPath))) {
    return { reason: `${reason}; teardown held — a live session runs inside it` };
  }
  const teardown = runTeardown(mainRoot, wtPath);
  return teardown ? { reason, teardown } : { reason };
}

/**
 * Every real .tasks/NNN-* stray in a repo's main checkout or one of its worktrees
 * (the doctor's stray-notes warnings; a worktree list that fails leaves the checkout's own).
 */
function strayNotesInRepo(mainRoot) {
  const out = [];
  if (!mainRoot || !fs.existsSync(mainRoot)) return out;
  for (const name of strayTaskNotes(mainRoot)) out.push(path.join(mainRoot, ".tasks", name));
  const r = require("child_process").spawnSync("git", ["worktree", "list", "--porcelain"], {
    cwd: mainRoot, encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"],
  });
  if (r.status === 0) {
    for (const line of (r.stdout || "").split("\n")) {
      if (!line.startsWith("worktree ")) continue;
      const w = line.slice("worktree ".length);
      if (path.resolve(w) === path.resolve(mainRoot)) continue;
      for (const name of strayTaskNotes(w)) out.push(path.join(w, ".tasks", name));
    }
  }
  return out;
}

/**
 * Remove the worktree at `wtPath` and its branch when `removalBlocker` finds nothing; never forces.
 * The `teardown` key is present iff a teardown ran — on the kept side too: a
 * close whose worktree is held still releases the repo's resources when its
 * task is closed, the run's payload riding the kept result. A held removal (an
 * incomplete teardown, `remove`'s TEARDOWN_INCOMPLETE) lands here as
 * `removed: false` with the reason and the run's payload. `reason` names the
 * acting path in the removal receipt.
 * @returns {{path: string, branch: string|null, removed: boolean, branch_deleted: boolean, reason?: string, teardown?: {command: string, exit_code: number|null, error?: string, already_ran?: boolean}}}
 */
function reap({ projectDir, path: wtPath, reason }) {
  const key = repoKey(projectDir);
  const base = resolvePolicy(key.main_root).base;
  const target = realOrResolved(wtPath);
  const listed = parseWorktrees(key.main_root).find((w) => realOrResolved(w.path) === target);
  const out = { path: wtPath, branch: listed ? shortBranch(listed.branch) : null, removed: false, branch_deleted: false };
  if (!listed || !fs.existsSync(listed.path)) return { ...out, reason: "not a worktree of this repo" };
  if (target === realOrResolved(key.main_root)) return { ...out, reason: "it is the main checkout" };
  const live = liveRegistrations();
  const blocker = removalBlocker(key.main_root, base, { path: listed.path, branch: out.branch }, live);
  if (blocker) {
    const kept = keptCloseTeardown(key.main_root, listed.path, out.branch, live, blocker);
    return { ...out, reason: kept.reason, ...(kept.teardown ? { teardown: kept.teardown } : {}) };
  }
  try {
    const result = remove({ projectDir: key.main_root, path: listed.path, force: false, reason: reason || "a worktree reap" });
    return { ...out, removed: true, branch_deleted: result.branchDeleted, ...(result.teardown ? { teardown: result.teardown } : {}) };
  } catch (err) {
    return { ...out, reason: err.message, ...(err.teardown ? { teardown: err.teardown } : {}) };
  }
}

/** The one line a verb prints for a `reap` result; a kept row carrying a teardown names how it went. */
function reapLine(result) {
  if (result.removed) return `worktree removed: ${result.path}`;
  const bit = result.teardown ? `; ${teardownBit(result.teardown)}` : "";
  return `worktree kept: ${result.path} (${result.reason})${bit}`;
}

/** The kept line's teardown bit: ran, already ran, or the warn naming the next clean's retry. */
function teardownBit(td) {
  if (td.already_ran) return "teardown already ran";
  if (td.exit_code === 0) return "teardown ran";
  if (td.exit_code === null) return "teardown did not complete — the next clean retries it";
  return `teardown failed (exit ${td.exit_code}) — the next clean retries it`;
}

/**
 * Sweep stale worktrees of the repo: every non-main `parseWorktrees` row (wt/*
 * and harness worktrees alike) that the one removal rule lets go is removed
 * with its branch — unless its teardown did not complete, which holds it
 * (reported in `held`) for the next sweep's retry. A throwing sweep produces
 * warnings, never an exception.
 * @param {object[]} [live] live registrations (cwd set); omit to walk the registry here
 * @returns {{swept: {path: string, branch: string, teardown?: {command: string, exit_code: number|null, error?: string, already_ran?: boolean}}[], warnings: string[], held: {path: string, branch: string, teardown: {command: string, exit_code: number|null, error?: string, already_ran?: boolean}}[]}}
 */
function sweepStale(mainRoot, live) {
  const swept = [];
  const warnings = [];
  const held = [];
  try {
    const base = resolvePolicy(mainRoot).base;
    const key = repoKey(mainRoot);
    const wts = parseWorktrees(mainRoot);
    if (live === undefined) live = liveRegistrations();
    const harnessMarker = require("./adapter").forHarness().harnessWorktrees();
    for (const wt of wts) {
      if (path.resolve(wt.path) === path.resolve(mainRoot)) continue;
      const branch = shortBranch(wt.branch);
      if (!branch) continue;
      if (!branch.startsWith("wt/") && !wt.path.includes(harnessMarker)) continue;
      const reason = removalBlocker(mainRoot, base, { path: wt.path, branch }, live);
      if (reason) continue;
      try {
        const teardown = runTeardown(mainRoot, wt.path);
        if (teardown && teardown.exit_code === null) {
          held.push({ path: wt.path, branch, teardown });
          warnings.push(`held ${wt.path}: teardown did not complete; the next sweep retries it`);
          continue;
        }
        const layerRefs = landedLayerRefs(branch, wt.path);
        git(mainRoot, ["worktree", "remove", wt.path]);
        writeRemovalReceipt(key, wt.path, branch, "a start's sweep");
        swept.push({ path: wt.path, branch, ...(teardown ? { teardown } : {}) });
        deleteSpentBranch(mainRoot, branch);
        deleteLayerRefs(mainRoot, layerRefs);
      } catch (err) {
        warnings.push(`could not remove ${wt.path}: ${err.message}`);
      }
    }
    try { git(mainRoot, ["worktree", "prune"]); } catch {}
  } catch (err) {
    warnings.push(`sweep failed: ${err.message}`);
  }
  return { swept, warnings, held };
}

/**
 * Run the one removal rule over every removable survey row across repos. A
 * row's `teardown` key is present iff a teardown ran — a kept row carrying
 * one was a kept close that still released the repo's resources (its task is
 * closed; the files stayed), or a hold: a removal whose teardown did not
 * complete. A failed or unfinished run is retried at every daily tick until
 * it exits 0.
 * @returns {{removed: {path, branch, repo, teardown?}[], kept: {path, branch, repo, reason, teardown?}[]}}
 */
function cleanSurvey() {
  const rows = survey();
  const removed = [];
  const kept = [];
  let live = null;
  for (const row of rows) {
    if (!row.removable) {
      if (live === null) live = liveRegistrations();
      const held = keptCloseTeardown(row.repo, row.path, row.branch, live, row.reason);
      kept.push({ path: row.path, branch: row.branch, repo: row.repo, reason: held.reason, ...(held.teardown ? { teardown: held.teardown } : {}) });
      continue;
    }
    try {
      const result = reap({ projectDir: row.repo, path: row.path, reason: "a doctor --clean" });
      if (result.removed) removed.push({ path: row.path, branch: row.branch, repo: row.repo, ...(result.teardown ? { teardown: result.teardown } : {}) });
      else kept.push({ path: row.path, branch: row.branch, repo: row.repo, reason: result.reason, ...(result.teardown ? { teardown: result.teardown } : {}) });
    } catch (err) {
      kept.push({ path: row.path, branch: row.branch, repo: row.repo, reason: err.message });
    }
  }
  return { removed, kept };
}

/** The registered, non-main worktree of a task: its recorded worktree_path, else the one on its derived branch. */
function taskWorktreeOf(key, task, taskDir) {
  const wts = parseWorktrees(key.main_root).filter((w) => realOrResolved(w.path) !== realOrResolved(key.main_root));
  const recorded = task.worktree_path && wts.find((w) => realOrResolved(w.path) === realOrResolved(task.worktree_path));
  if (recorded) return recorded.path;
  const derived = taskWorktree(key, taskDir).branch;
  const onBranch = wts.find((w) => shortBranch(w.branch) === derived);
  return onBranch ? onBranch.path : null;
}

/** True when the task dir `name` has left the live tasks root by a close (archived, or closed in the database). */
function taskClosed(key, name) {
  const { tasksRoot, archiveRoot } = require("./tasks-root");
  if (fs.existsSync(path.join(tasksRoot(key), name))) return false;
  if (fs.existsSync(path.join(archiveRoot(), key.key, name))) return true;
  try {
    const db = require("./db");
    const bare = (k) => String(k).replace(/^\//, "");
    return db.listTasks().some((t) => t.dir_name === name && t.disposition !== "active" && bare(t.repo_key) === bare(key.key));
  } catch {
    return false;
  }
}

function subdirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(dir, d.name)).sort();
  } catch {
    return [];
  }
}

function shellWord(s) {
  return /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`;
}

/**
 * The worktrees under the root (`<root>/<repo>/<name>`) and under any repo's
 * harness worktrees directory that `a doctor --clean` would remove, that
 * belong to a closed task, or that a done-but-open task keeps until it goes
 * quiet past the sweep's grace, each with why it stays when it stays.
 * Directories git does not list as a worktree of the repo they point at
 * are skipped.
 * @returns {{path: string, branch: string|null, repo: string, task: string|null, task_closed: boolean, removable: boolean, reason: string|null, clean: string|null}[]}
 */
function survey() {
  const rows = [];
  let live = null;
  const harnessMarker = require("./adapter").forHarness().harnessWorktrees();
  for (const repoDir of subdirs(worktreesRoot())) {
    for (const dir of subdirs(repoDir)) {
      let mainRoot, key, listed;
      try {
        mainRoot = path.dirname(git(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]));
        key = repoKey(mainRoot);
        listed = parseWorktrees(key.main_root).find((w) => realOrResolved(w.path) === realOrResolved(dir));
      } catch {
        continue;
      }
      if (!listed || realOrResolved(listed.path) === realOrResolved(key.main_root)) continue;
      const branch = shortBranch(listed.branch);
      const named = branch && branch.match(/^wt\/(\d{3}-.+)$/);
      const task = named ? named[1] : null;
      const taskState = task ? taskRemovalState(key.main_root, task) : null;
      const taskIsClosed = taskState === "closed";
      if (live === null) live = liveRegistrations();
      const reason = branch && !branch.startsWith("wt/") && !listed.path.includes(harnessMarker)
        ? `branch ${branch} is not a wt/ branch`
        : removalBlocker(key.main_root, resolvePolicy(key.main_root).base, { path: listed.path, branch }, live);
      if (reason && taskState !== "closed" && taskState !== "done") continue;
      rows.push({
        path: listed.path, branch, repo: key.main_root, task, task_closed: taskIsClosed,
        removable: !reason, reason, clean: reason ? null : "a doctor --clean",
      });
    }
  }
  try {
    const db = require("./db");
    if (db.describe().present) {
      for (const repo of db.listRepos()) {
      if (!repo.main_root || !fs.existsSync(repo.main_root)) continue;
      let wts;
      try { wts = parseWorktrees(repo.main_root); } catch { continue; }
      for (const wt of wts) {
        if (path.resolve(wt.path) === path.resolve(repo.main_root)) continue;
        if (!wt.path.includes(harnessMarker)) continue;
        if (rows.some((r) => realOrResolved(r.path) === realOrResolved(wt.path))) continue;
        if (live === null) live = liveRegistrations();
        const branch = shortBranch(wt.branch);
        const reason = removalBlocker(repo.main_root, resolvePolicy(repo.main_root).base, { path: wt.path, branch }, live);
        rows.push({
          path: wt.path, branch, repo: repo.main_root, task: null, task_closed: false,
          removable: !reason, reason, clean: reason ? null : "a doctor --clean",
        });
        }
      }
    }
  } catch {}
  return rows;
}

/** The one line `a doctor` prints for a `survey` row. */
function surveyLine(row) {
  const closed = row.task_closed ? `task ${row.task} is closed; ` : "";
  return `${row.path} [${row.branch || "(detached)"}]: ${closed}${row.removable ? `removable; run: ${row.clean}` : `stays: ${row.reason}`}`;
}

module.exports = {
  worktreesRoot,
  worktreePath,
  taskWorktree,
  taskWorktreeName,
  mainTaskBranch,
  add,
  ensureTaskWorktree,
  copyEnvFiles,
  linkTaskFolder,
  remove,
  deleteSpentBranch,
  list,
  reap,
  reapLine,
  sweepStale,
  cleanSurvey,
  taskWorktreeOf,
  taskRemovalState,
  removalBlocker,
  strayTaskNotes,
  strayNotesInRepo,
  survey,
  surveyLine,
  invalidateTeardownRecord,
  isDirty,
  isAncestor,
  parseWorktrees,
  shortBranch,
  currentBranch,
  recordWorktreeInTask,
};
