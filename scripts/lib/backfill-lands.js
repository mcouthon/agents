"use strict";
// One-time fill of the land history for what the engine recorded nothing
// about: the merge of each land PR (`pr_merged`) and the status of each
// archived task (`task_status`, source `backfill`). Idempotent: only
// unrecorded things are touched, and a status recorded at archive is never
// replaced.

const LIST_LIMIT = 1000;
const LIST_TIMEOUT_MS = 60000;
const VIEW_TIMEOUT_MS = 10000;
const PROGRESS_EVERY = 25;

const PR_URL = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/;

function parseDetail(text) {
  try { return JSON.parse(text || "{}") || {}; } catch { return {}; }
}

function landPrUrls(detail) {
  const urls = [detail.pr_url, ...(Array.isArray(detail.layers) ? detail.layers.map((l) => l.pr_url) : [])];
  return urls.filter(Boolean);
}

/** Land PRs of live and archived tasks with no `pr_merged` record: `[{ row, url }]`, once per task and url. */
function unrecordedPrs(conn) {
  const recorded = new Set(conn.all("SELECT task_id, detail FROM events WHERE kind = 'pr_merged'")
    .map((r) => `${r.task_id} ${parseDetail(r.detail).pr_url}`));
  const seen = new Set();
  const prs = [];
  for (const r of conn.all("SELECT e.detail, t.* FROM events e JOIN tasks t ON t.id = e.task_id WHERE e.kind = 'land' AND t.disposition != 'deleted' ORDER BY e.id")) {
    for (const url of landPrUrls(parseDetail(r.detail))) {
      const id = `${r.id} ${url}`;
      if (recorded.has(id) || seen.has(id)) continue;
      seen.add(id);
      prs.push({ row: r, url });
    }
  }
  return prs;
}

/** GitHub's merged PRs of one repo, `Map<url, mergedAt>`; null when gh cannot answer. */
function mergedPrsOf(repo) {
  const gh = require("./derive").ghOnce(process.cwd(), ["pr", "list", "-R", repo, "--state", "merged", "--json", "url,number,mergedAt", "-L", String(LIST_LIMIT)], LIST_TIMEOUT_MS);
  if (gh.out === undefined) return null;
  try { return new Map(JSON.parse(gh.out).map((pr) => [pr.url, pr.mergedAt])); } catch { return null; }
}

/** One PR's merge time from GitHub: `{ mergedAt }` (null while it is not merged), or null when gh cannot answer. */
function viewPr(url) {
  const gh = require("./derive").ghOnce(process.cwd(), ["pr", "view", url, "--json", "state,mergedAt"], VIEW_TIMEOUT_MS);
  if (gh.out === undefined) return null;
  try {
    const pr = JSON.parse(gh.out);
    return { mergedAt: pr.state === "MERGED" ? pr.mergedAt || null : null };
  } catch { return null; }
}

function groupByRepo(prs) {
  const byRepo = new Map();
  for (const pr of prs) {
    const match = PR_URL.exec(pr.url);
    const repo = match ? match[1] : null;
    byRepo.set(repo, [...(byRepo.get(repo) || []), { ...pr, repo, number: match ? Number(match[2]) : null }]);
  }
  return byRepo;
}

function backfillPrMerges({ dryRun }, conn, warnings) {
  const counts = { recorded: 0, unknown: 0, skipped: 0 };
  const db = require("./db");
  const record = (pr, mergedAt) => {
    if (dryRun || db.recordPrMerged(pr.row, { url: pr.url, number: pr.number, mergedAt })) counts.recorded++;
    else counts.skipped++;
  };
  for (const [repo, prs] of groupByRepo(unrecordedPrs(conn))) {
    if (!repo) {
      counts.skipped += prs.length;
      warnings.push(`${prs.length} PR(s) not on github.com skipped, e.g. ${prs[0].url}`);
      continue;
    }
    const merged = mergedPrsOf(repo);
    if (!merged) {
      counts.skipped += prs.length;
      warnings.push(`${repo}: gh could not list merged PRs; ${prs.length} PR(s) skipped`);
      continue;
    }
    for (const pr of prs) {
      const listed = merged.get(pr.url);
      const viewed = listed ? { mergedAt: listed } : viewPr(pr.url);
      if (!viewed) { counts.skipped++; warnings.push(`${pr.url}: gh could not answer; skipped`); }
      else if (viewed.mergedAt) record(pr, viewed.mergedAt);
      else counts.unknown++;
    }
  }
  return counts;
}

/** Archived tasks with no `task_status` record. */
function unrecordedArchived(conn) {
  return conn.all("SELECT * FROM tasks WHERE disposition = 'archived' AND id NOT IN (SELECT task_id FROM events WHERE kind = 'task_status' AND task_id IS NOT NULL) ORDER BY id");
}

/** Whether the task's last land has PRs and every one of them is recorded merged for the task. */
function lastLandMerged(row, conn) {
  const last = require("./db").lastLandEvent(row.id);
  const urls = last ? landPrUrls(last) : [];
  if (urls.length === 0) return false;
  const merged = new Set(conn.all("SELECT detail FROM events WHERE kind = 'pr_merged' AND task_id = ?", row.id)
    .map((r) => parseDetail(r.detail).pr_url));
  return urls.every((url) => merged.has(url));
}

/**
 * The status the archived task reads now: what `a ls` computes, except that an all-checked task
 * whose last land's PRs are all recorded merged is `done` (its branch is gone, so the ls rule
 * cannot see the landing). Null when its records cannot be read.
 */
function statusNow(row, conn) {
  try {
    const derive = require("./derive");
    const task = require("./task").readTaskJson(row.task_dir);
    if (derive.taskStatusOf(row, task, { boundLive: false }) === "done") return "done";
    return derive.allChecked(task) && lastLandMerged(row, conn) ? "done" : "open";
  } catch { return null; }
}

function backfillStatuses({ dryRun, log }, conn, warnings) {
  const counts = { recorded: 0, skipped: 0 };
  const rows = unrecordedArchived(conn);
  rows.forEach((row, i) => {
    if (dryRun) { counts.recorded++; return; }
    const status = statusNow(row, conn);
    if (status && require("./db").recordBackfilledStatus(row, status)) counts.recorded++;
    else {
      counts.skipped++;
      if (!status) warnings.push(`${row.repo_key}/${row.dir_name}: task records unreadable; status skipped`);
    }
    if ((i + 1) % PROGRESS_EVERY === 0) log(`statuses ${i + 1}/${rows.length}`);
  });
  return counts;
}

/** Fills the merge of every land PR and the status of every archived task the engine has no record of; `dryRun` counts without writing. */
function run({ dryRun = false, log = () => {} } = {}) {
  const conn = require("./db").open({ readonly: true });
  const warnings = [];
  try {
    const prs = backfillPrMerges({ dryRun }, conn, warnings);
    const statuses = backfillStatuses({ dryRun, log }, conn, warnings);
    return { dry_run: dryRun, prs, statuses, warnings };
  } finally {
    conn.raw.close();
  }
}

const STATUS_LIMIT = "A backfilled status is computed after the task's branch was reaped: a task reads done when every phase is checked and its last land's PRs are all recorded merged, which proves those PRs landed and not commits made after the last land; otherwise it reads open. Statuses recorded at archive are not affected.";

function formatText(result) {
  const verb = result.dry_run ? "would record" : "recorded";
  return [
    ...result.warnings.map((w) => `warning: ${w}`),
    `PR merges: ${verb} ${result.prs.recorded}, not merged or unknown ${result.prs.unknown}, skipped ${result.prs.skipped}`,
    `task statuses: ${verb} ${result.statuses.recorded}, skipped ${result.statuses.skipped}`,
    STATUS_LIMIT,
  ].join("\n");
}

module.exports = { run, formatText };
