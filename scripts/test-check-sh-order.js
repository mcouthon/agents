#!/usr/bin/env node
"use strict";
// check.sh's ordering contract: the load-sensitive suites (the ones gated on
// AGENTS_TEST_TIMING) run on their own, after the parallel batch has drained.
// Two cheap real suites stand in: one timing-gated, one not.

const path = require("path");
const { spawnSync } = require("child_process");

const REPO = path.resolve(__dirname, "..");
let pass = 0, fail = 0;
function check(ok, msg) {
  if (ok) { pass++; console.log("  ok: " + msg); } else { fail++; console.log("  FAIL: " + msg); }
}

const r = spawnSync("zsh", [path.join(__dirname, "check.sh"), "lib-ls-timing", "lib-trash"], { cwd: REPO, encoding: "utf8", env: { ...process.env, AGENTS_TEST_TIMING: "" } });
const out = r.stdout + r.stderr;
const at = (re) => out.search(re);

check(r.status === 0, `the two-suite run exits 0 (${r.status})`);
check(at(/^test-lib-trash exit=0/m) >= 0 && at(/^test-lib-ls-timing exit=0/m) >= 0, "both suites report exit=0");
check(at(/^test-lib-trash exit=0/m) < at(/^test-lib-ls-timing exit=0/m), "the plain suite finishes before the timing-gated one starts");
check(/^fails=0 wall=[\d.]+s$/m.test(out.slice(0, at(/^test-lib-ls-timing exit=/m))), "the parallel batch's fails= line prints before the timing suite's result");
check(/^suites=1 pool=1 /m.test(out.slice(at(/^fails=0/m) + 1)), "the timing suite runs alone in a pool of one");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
