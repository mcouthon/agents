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

function parseDetail(text) {
  try { return JSON.parse(text || "{}") || {}; } catch { return {}; }
}

function prOf(url, merged) {
  if (!url) return null;
  return { url, number: require("./stack").prNumber(url), merged, merged_at: null };
}

function layerOf(layer, mergedRefs) {
  const merged = layer.merged === true || mergedRefs.has(layer.ref);
  return { group: layer.group, ref: layer.ref, base: layer.base || null, pr: prOf(layer.pr_url, merged) };
}

function landOf(row, mergedRefs, taskFacts) {
  const detail = parseDetail(row.detail);
  const layers = Array.isArray(detail.layers) ? detail.layers.map((l) => layerOf(l, mergedRefs)) : null;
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
    pr: prOf(detail.pr_url, Boolean(landedLayer && landedLayer.pr.merged)),
    stack: detail.stack === undefined ? null : detail.stack,
    layers,
  };
}

/** The task's live folder, also once archived. */
function taskDirOf(row) {
  return path.join(require("./tasks-root").tasksRootBase(), row.repo_key, row.dir_name);
}

/** An active task's status by the `a ls` rule; an archived task has no recorded outcome yet. */
function statusOf(row, liveDirs) {
  if (row.disposition === "archived") return { status: "closed", status_source: null };
  let view;
  try { view = require("./task").readTaskJson(row.task_dir); } catch { return { status: "open", status_source: "live" }; }
  const boundLive = liveDirs.get().has(path.resolve(row.task_dir));
  return { status: require("./derive").taskStatusOf(row, view, { boundLive }), status_source: "live" };
}

/** The live task dirs, read on first use so a window of archived lands never pays for it. */
function lazyLiveDirs() {
  let dirs = null;
  return { get: () => (dirs = dirs || require("./roster").liveTaskDirs()) };
}

function taskFactsOf(rows) {
  const liveDirs = lazyLiveDirs();
  const facts = new Map();
  for (const row of rows) {
    if (facts.has(row.id)) continue;
    facts.set(row.id, { task_dir: taskDirOf(row), archived: row.disposition === "archived", ...statusOf(row, liveDirs) });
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
    const mergedRefs = readMergedRefs(conn, [...new Set(rows.map((r) => r.id))]);
    const facts = taskFactsOf(rows);
    const dataVersion = conn.get("SELECT max(id) AS n FROM events").n;
    return {
      schema_version: SCHEMA_VERSION,
      generated_at: new Date().toISOString(),
      data_version: dataVersion === null ? 0 : Number(dataVersion),
      since: window.since,
      until: window.until,
      lands: rows.map((r) => landOf(r, mergedRefs.get(r.id) || new Set(), facts.get(r.id))),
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
