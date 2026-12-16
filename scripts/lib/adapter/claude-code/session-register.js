"use strict";

// SessionStart: register the session under the id the payload names. The task
// binding is whatever the registry already holds for that id (the launcher's
// entry); this hook claims nothing and tells PAV.
// A worktree whose bootstrap is pending or dead appends the setup line.

const path = require("path");
const common = require("./common");
const session = require("../../session");

const NAME = "session-register";

function run(payload) {
  if (payload.agent_id || !payload.session_id) return null;
  let repoKey = null;
  if (payload.cwd) {
    try { repoKey = require("../../repo").repoKey(payload.cwd); } catch {}
  }
  let config = {};
  try { config = require("../../config").loadConfig(); } catch {}

  const result = session.register({
    session_id: payload.session_id,
    pid: common.hookPid(),
    pid_at: new Date().toISOString(),
    cwd: payload.cwd,
    agent: payload.agent_type || payload.agent || null,
    // A model belongs to one process: a start records what its payload says (null
    // when it names none, as a CLI resume does); /clear runs in the same process, so
    // it keeps the stored one.
    model: payload.source === "clear" ? undefined : payload.model || null,
    repo_key: repoKey ? repoKey.key : null,
    transcript_path: payload.transcript_path || null,
    source: payload.source || null,
  });
  const reg = result.registration;
  const port = config.pav && config.pav.port;
  if (port) session.postToPav(reg, port);

  let text = null;
  if (reg.parent_session_id) {
    text = `Nested session under ${reg.parent_session_id}.`;
  } else if (reg.task_dir && reg.origin !== "dispatch") {
    const first = reg.agent === "coordinator"
      ? "Re-derive from `a ls --json --all` and your records."
      : "Call `prime` on it first.";
    const binding = `Bound task: ${reg.task_dir} (${path.basename(reg.task_dir)}). ${first}`;
    const setup = payload.cwd ? require("../../setup").awareness(payload.cwd) : null;
    text = setup ? `${binding}\n${setup}` : binding;
  }
  // Advisory only: the second coordinator already runs.
  const [other] = String(reg.agent || "").toLowerCase() === "coordinator" ? session.otherLiveCoordinators(reg.session_id) : [];
  const double = other
    ? `Another coordinator is live: ${String(other.session_id).slice(0, 8)} on ${other.task_dir ? path.basename(other.task_dir) : "no task"}. The roster runs one; stop now and /exit.`
    : null;
  const lines = [text, double].filter(Boolean);
  return lines.length ? common.context(payload, NAME, lines.join("\n")) : null;
}

module.exports = { run: common.wrap(NAME, run) };
