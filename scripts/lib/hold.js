"use strict";

// The coordinator hold: the owner's switch that keeps the coordinator down. `a stop` sets it,
// `a start --coordinator` and `a restart` lift it, and the away watcher starts nothing while it
// stands. One file under the owner's home, so it survives a reboot.

const fs = require("fs");
const os = require("os");
const path = require("path");

function holdPath() {
  return process.env.AGENTS_COORDINATOR_HOLD || path.join(os.homedir(), ".agents", "coordinator.held");
}

/** Hold the coordinator down: the time and the home it was stopped in. */
function set(home) {
  const file = holdPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${new Date().toISOString()}\n${home || ""}\n`);
}

/** Lift the hold; a hold made immutable with chflags refuses with the way out. */
function lift() {
  try {
    fs.unlinkSync(holdPath());
  } catch (err) {
    if (err.code === "ENOENT") return;
    throw new Error(`cannot lift the coordinator hold ${holdPath()}: ${err.message}; if it is immutable, chflags nouchg it`);
  }
}

/** The hold as {since, home}, or null when none stands. */
function held() {
  let text;
  try { text = fs.readFileSync(holdPath(), "utf8"); } catch { return null; }
  const [since, home] = text.split("\n");
  return { since: since || null, home: home || null };
}

module.exports = { holdPath, set, lift, held };
