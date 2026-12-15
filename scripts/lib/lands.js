"use strict";
// The land history: every `land` event of every live and archived task, read
// from the database without writing an event. The payload is the `a lands`
// JSON contract (schema_version 1).

const path = require("path");

const SCHEMA_VERSION = 1;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function parseInstant(value, flag) {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) {
    const err = new Error(`${flag} is not a date: ${value} (use YYYY-MM-DD or an ISO time)`);
    err.name = "ArgError";
    throw err;
  }
  return ms;
}

/** `--since` / `--until` as inclusive ISO bounds (null when absent); a date-only `until` covers its whole UTC day. */
function windowOf(since, until) {
  const from = since ? new Date(parseInstant(since, "--since")).toISOString() : null;
  const dayEnd = (day) => new Date(parseInstant(day, "--until") + 86400000 - 1).toISOString();
  const to = !until ? null : DATE_ONLY.test(until) ? dayEnd(until) : new Date(parseInstant(until, "--until")).toISOString();
  return { since: from, until: to };
}

function readLandRows(conn, { since, until }, repoKey) {
  const where = ["e.kind = 'land'", "t.disposition != 'deleted'"];
  const params = [];
  if (since) { where.push("e.at >= ?"); params.push(since); }
  if (until) { where.push("e.at <= ?"); params.push(until); }
  if (repoKey) { where.push("t.repo_key = ?"); params.push(repoKey); }
  return conn.all(
    `SELECT e.id AS event_id, e.at, e.detail, t.*
     FROM events e JOIN tasks t ON t.id = e.task_id
     WHERE ${where.join(" AND ")} ORDER BY e.id`,
    ...params
  );
}

/** Refs of the stacked layers later recorded merged, by task id. */
function readMergedRefs(conn, taskIds) {
  const merged = new Map();
  if (taskIds.length === 0) return merged;
  const marks = taskIds.map(() => "?").join(", ");
  for (const r of conn.all(`SELECT task_id, detail FROM events WHERE kind = 'layer_merged' AND task_id IN (${marks})`, ...taskIds)) {
    const refs = merged.get(r.task_id) || new Set();
    refs.add(parseDetail(r.detail).ref);
    merged.set(r.task_id, refs);
  }
  return merged;
}

/** When each PR was recorded merged, `Map<pr url, merged_at>`. */
function readRecordedMerges(conn, taskIds) {
  const merges = new Map();
  if (taskIds.length === 0) return merges;
  const marks = taskIds.map(() => "?").join(", ");
  for (const r of conn.all(`SELECT detail FROM events WHERE kind = 'pr_merged' AND task_id IN (${marks}) ORDER BY id`, ...taskIds)) {
    const { pr_url: url, merged_at: at } = parseDetail(r.detail);
    if (url && !merges.has(url)) merges.set(url, at || null);
  }
  return merges;
}

/** The newest recorded archive outcome per task, `Map<task id, {status, source}>`. */
function readArchiveStatus(conn, taskIds) {
  const statuses = new Map();
  if (taskIds.length === 0) return statuses;
  const marks = taskIds.map(() => "?").join(", ");
  for (const r of conn.all(`SELECT task_id, detail FROM events WHERE kind = 'task_status' AND task_id IN (${marks}) ORDER BY id`, ...taskIds)) {
    const { status, source } = parseDetail(r.detail);
    if (status) statuses.set(r.task_id, { status, source: source || null });
  }
  return statuses;
}

function parseDetail(text) {
  try { return JSON.parse(text || "{}") || {}; } catch { return {}; }
}

/** A PR with its recorded merge: merged when `layerFlag` says so or a `pr_merged` record exists. */
function prOf(url, layerFlag, recordedMerges) {
  if (!url) return null;
  const recorded = recordedMerges.has(url);
  return {
    url,
    number: require("./stack").prNumber(url),
    merged: layerFlag || recorded,
    merged_at: recorded ? recordedMerges.get(url) : null,
  };
}

function layerOf(layer, mergedRefs, recordedMerges) {
  const layerFlag = layer.merged === true || mergedRefs.has(layer.ref);
  return { group: layer.group, ref: layer.ref, base: layer.base || null, pr: prOf(layer.pr_url, layerFlag, recordedMerges) };
}

function landOf(row, mergedRefs, recordedMerges, taskFacts) {
  const detail = parseDetail(row.detail);
  const layers = Array.isArray(detail.layers) ? detail.layers.map((l) => layerOf(l, mergedRefs, recordedMerges)) : null;
  const landedLayer = layers && layers.find((l) => l.pr && l.pr.url === detail.pr_url);
  return {
    event_id: Number(row.event_id),
    at: row.at,
    repo_key: row.repo_key,
    number: row.number,
    slug: row.slug,
    title: row.title,
    ...taskFacts,
    policy: detail.policy || null,
    branch: detail.branch || null,
    head: detail.head || null,
    migrated: detail.migrated === true,
    pr: prOf(detail.pr_url, Boolean(landedLayer && landedLayer.pr.merged), recordedMerges),
    stack: detail.stack === undefined ? null : detail.stack,
    layers,
  };
}

/** The task's live folder, also once archived. */
function taskDirOf(row) {
  return path.join(require("./tasks-root").tasksRootBase(), row.repo_key, row.dir_name);
}

/** An active task's status by the `a ls` rule; an archived task's is the outcome recorded with it, else `closed`. */
function statusOf(row, liveDirs, archiveStatus) {
  if (row.disposition === "archived") {
    const recorded = archiveStatus.get(row.id);
    return recorded ? { status: recorded.status, status_source: recorded.source } : { status: "closed", status_source: null };
  }
  let view;
  try { view = require("./task").readTaskJson(row.task_dir); } catch { return { status: "open", status_source: "live" }; }
  const boundLive = liveDirs.get().has(path.resolve(row.task_dir));
  return { status: require("./derive").taskStatusOf(row, view, { boundLive, offline: true }), status_source: "live" };
}

/** The live task dirs, read on first use so a window of archived lands never pays for it. */
function lazyLiveDirs() {
  let dirs = null;
  return { get: () => (dirs = dirs || require("./roster").liveTaskDirs()) };
}

function taskFactsOf(rows, archiveStatus) {
  const liveDirs = lazyLiveDirs();
  const facts = new Map();
  for (const row of rows) {
    if (facts.has(row.id)) continue;
    facts.set(row.id, { task_dir: taskDirOf(row), archived: row.disposition === "archived", ...statusOf(row, liveDirs, archiveStatus) });
  }
  return facts;
}

/** The land history of a window, read-only; `repoKey` narrows it to one repo. */
function build({ since, until, repoKey } = {}) {
  const db = require("./db");
  const window = windowOf(since, until);
  const conn = db.open({ readonly: true });
  try {
    const rows = readLandRows(conn, window, repoKey ? db.storedKey(repoKey) : null);
    const taskIds = [...new Set(rows.map((r) => r.id))];
    const mergedRefs = readMergedRefs(conn, taskIds);
    const recordedMerges = readRecordedMerges(conn, taskIds);
    const facts = taskFactsOf(rows, readArchiveStatus(conn, taskIds));
    const dataVersion = conn.get("SELECT max(id) AS n FROM events").n;
    return {
      schema_version: SCHEMA_VERSION,
      generated_at: new Date().toISOString(),
      data_version: dataVersion === null ? 0 : Number(dataVersion),
      since: window.since,
      until: window.until,
      lands: rows.map((r) => landOf(r, mergedRefs.get(r.id) || new Set(), recordedMerges, facts.get(r.id))),
    };
  } finally {
    conn.raw.close();
  }
}

function prStateOf(land) {
  if (!land.pr) return "-";
  return land.pr.merged ? "merged" : "open";
}

/** One line per land: at, task, status, policy, short head, PR url, PR state. */
function formatText(payload) {
  return payload.lands
    .map((l) => [
      l.at, `${l.repo_key}#${l.number}`, l.status, l.policy || "-", l.head ? l.head.slice(0, 7) : "-",
      l.pr ? l.pr.url : "-", prStateOf(l),
    ].join("  "))
    .join("\n");
}

module.exports = { build, formatText, windowOf, SCHEMA_VERSION };
