#!/usr/bin/env node
"use strict";

// doc-watch poller: the JavaScript block of the skill, run against a fake Claude Docs.

const fs = require("fs");
const path = require("path");

let pass = 0, fail = 0;
const check = (cond, msg) => { if (cond) { pass++; console.log("  ok  " + msg); } else { fail++; console.log("FAIL  " + msg); } };

const skill = fs.readFileSync(path.join(__dirname, "..", "templates", "skills", "doc-watch", "SKILL.template.md"), "utf8");
const block = skill.split("\n").filter((l) => l.startsWith("    ")).map((l) => l.slice(4)).join("\n");
const source = block.replace("<doc id>", "DOC1").replace("<task dir>", "/task").replace(/\nreport\n?$/, "\nreturn report;\n");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const runPoller = new AsyncFunction("tools", "globalThis", source);

const ownerComment = { id: "c1", seq: 5, at: new Date().toISOString(), verb: "create", actor: { via: "frame", self: true }, payload: { value: { body: "please explain", parent: { object: "file", id: "T1" } } } };

function fakeTools({ failFirstEditRead }) {
  let editReads = 0;
  const reply = (obj) => Promise.resolve("ok\n" + JSON.stringify(obj));
  const docsRead = (args) => {
    if (args.ref.object === "project") return reply({ files: [{ id: "T1", name: "Plan", content: { id: "N1" } }] });
    if (failFirstEditRead && editReads++ === 0) return Promise.reject(new Error("docs read failed"));
    return reply({ rev: 3, data: { xml: "<doc></doc>" } });
  };
  const docsQuery = (args) => reply({ rows: [ownerComment].filter((r) => r.seq > (args.payload.afterSeq ?? 0)) });
  return {
    mcp__claude_ai_Claude_Docs__read: docsRead,
    mcp__claude_ai_Claude_Docs__query: docsQuery,
    "mcp__state-manager__wait": () => new Promise((resolve) => setTimeout(resolve, 5)),
    Glob: () => Promise.resolve({ filenames: ["/task/plan.md"] }),
    Read: () => Promise.resolve({ file: { content: "Doc: DOC1 · tab T1 · rev 3" } }),
  };
}

(async () => {
  const state = {};
  const timeout = new Promise((resolve) => setTimeout(() => resolve("timed out"), 3000));
  const report = await Promise.race([runPoller(fakeTools({ failFirstEditRead: true }), state), timeout]);
  check(report !== "timed out" && report.rows?.length === 1 && report.rows[0].id === "c1",
    "DW1: a check that fails reading an edit does not lose its comment rows on the next check");
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail > 0 ? 1 : 0);
})();
