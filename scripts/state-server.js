#!/usr/bin/env node
// AGENTS State Server -- the Conductor's engine tools, the coordinator's `brief` tool, plus the two code-index tools.
//
// Each engine tool runs one `a` command (`brief` runs the brief compiler the same way): it spawns ~/.agents/bin/node on
// ~/.agents/bin/current/scripts/bin/a per call, so the engine a call runs is the one `current` names
// at that moment. The engine tools require nothing from scripts/lib; a long-lived server never reloads
// its own code, and an engine import would freeze the engine it started with. The one exception is the
// code-index pair (lib/code-index, lib/project-dir), which answers in-process.
//
// Registration (user scope, every repo): `./install.sh --mcp`, or by hand
//   the harness's mcp add command, e.g.: mcp add --scope user state-manager ~/.agents/bin/node ~/.agents/bin/current/scripts/state-server.js

for (const mod of ["@modelcontextprotocol/sdk/server/mcp.js", "zod"]) {
  try {
    require.resolve(mod);
  } catch {
    process.stderr.write(
      `[state-server] cannot load ${mod} for ${__filename}: an installed snapshot needs its node_modules link (run ./install.sh); a checkout needs npm ci\n`
    );
    process.exit(1);
  }
}

"use strict";

const path = require("path");
const os = require("os");
const fs = require("fs");
const { execFile } = require("child_process");
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const { z } = require("zod");

const MAX_BUFFER = 16 * 1024 * 1024;

const server = new McpServer({ name: "state-manager", version: "1.0.0" });

// ---------------------------------------------------------------------------
// Running `a`
// ---------------------------------------------------------------------------

const refusal = (text) => ({ isError: true, content: [{ type: "text", text }] });

/** Run one engine script (`a` or `brief`) under the recorded node; `seconds` 0 means no timeout. Resolves {ok, stdout, stderr}, or {ok: false, result} with the refusal to return. */
function execScript(script, label, argv, seconds) {
  const home = os.homedir();
  const node = path.join(home, ".agents", "bin", "node");
  const engine = path.join(home, ".agents", "bin", "current", "scripts", "bin", script);
  for (const needed of [node, engine]) {
    if (!fs.existsSync(needed)) return Promise.resolve({ ok: false, result: refusal(`${needed} is missing; run ./install.sh`) });
  }
  const fail = (text) => ({ ok: false, result: refusal(text) });
  return new Promise((resolve) => {
    execFile(node, [engine, ...argv], {
      cwd: home, env: process.env, timeout: seconds * 1000, killSignal: "SIGTERM", maxBuffer: MAX_BUFFER, encoding: "utf8",
    }, (err, stdout, stderr) => {
      if (!err) return resolve({ ok: true, stdout, stderr: stderr || "" });
      if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return resolve(fail(`${label} printed more than ${MAX_BUFFER} bytes and was stopped`));
      if (err.killed) return resolve(fail(`${label} did not finish within ${seconds} s and was stopped\n${stderr || ""}`));
      if (typeof err.code !== "number") return resolve(fail(`${label} could not start: ${err.message}`));
      let parsed = stdout;
      try { parsed = JSON.parse(stdout); } catch { /* the raw text is the error */ }
      return resolve(fail(JSON.stringify({ exit: err.code, error: parsed, stderr: stderr || "" })));
    });
  });
}

/** Run `a <argv> --json`; `seconds` 0 means no timeout. */
async function runEngine(label, argv, seconds) {
  const r = await execScript("a", `a ${label}`, [...argv, "--json"], seconds);
  return r.ok ? { content: [{ type: "text", text: r.stdout }] } : r.result;
}

// ---------------------------------------------------------------------------
// The engine tools: none is defaulted from context
// ---------------------------------------------------------------------------

const task = z.string().refine((v) => path.isAbsolute(v), "task must be the absolute task dir (the Task dir: line of prime)")
  .describe("Absolute path of the task dir: the Task dir: line prime prints");
const phase = z.number().int().min(1).optional().describe("Phase id (task-level when omitted: task notes, answers and task-gate waivers)");
const nonEmpty = (what) => z.string().min(1).describe(what);

/** The gates a waiver names; the two an answer may name. */
const GATES = ["task-plan", "phase-plan", "phase-build", "finalize", "land"];
const ANSWER_GATES = ["task-plan", "finalize"];

/** The decide shape rules, in the adapter and again in `a decide`. */
function decideRefine(value, ctx) {
  const bad = (message) => ctx.addIssue({ code: "custom", message });
  const hasPhase = value.phase !== undefined && value.phase !== null;
  const hasGate = value.gate !== undefined && value.gate !== null;
  if (value.choice === "waived") {
    if (!hasGate) return bad("A waiver names its gate: task-plan, phase-plan, phase-build, finalize or land");
    if (!GATES.includes(value.gate)) return bad(`A waiver's gate is one of ${GATES.join(", ")}, not "${value.gate}"`);
    const phaseGate = value.gate === "phase-plan" || value.gate === "phase-build";
    if (phaseGate && !hasPhase) return bad(`A ${value.gate} waiver names its phase`);
    if (!phaseGate && hasPhase) return bad(`A ${value.gate} waiver is task-level and takes no phase`);
    return;
  }
  if (hasGate) {
    if (value.choice === "answer") {
      if (!ANSWER_GATES.includes(value.gate)) return bad("An answer's gate is task-plan or finalize, both task-level");
      if (hasPhase) return bad(`An answer with a gate is task-level and takes no phase (${value.gate})`);
      return;
    }
    return bad(`${value.choice} names no gate; its gate follows from the choice`);
  }
  if (!hasPhase && value.choice !== "answer") return bad(`${value.choice} names a phase`);
}

const TOOLS = [
  {
    name: "prime",
    description: "The task's advice: runs `a next`, returning the next move, its one-sentence advice, any question for the owner, the worktree, the worktree's setup state and the zmx session hosting it when its bootstrap is running, the repo's landing policy with its base, the `review_base` the cold review diffs against, and a stacked task's PRs (`prs`).",
    shape: { task },
    seconds: 120,
    argv: ({ task: t }) => ["next", `--task-dir=${t}`],
    label: "next",
  },
  {
    name: "task_read",
    description: "The task's derived structure: runs `a task read` — phases (after, checked, skipped, plan, approve and accept), decisions, notes, task status, current phase, advice, landing, worktree, last land.",
    shape: { task },
    seconds: 60,
    argv: ({ task: t }) => ["task", "read", `--task-dir=${t}`],
    label: "task read",
  },
  {
    name: "add_phases",
    description: "Add or update phases by id with their after list and an optional PR group letter (omitted keeps it, null clears it) (upsert); runs `a task add-phases`. Never touches checks.",
    shape: {
      task,
      phases: z.array(z.object({
        id: z.number().int().min(1),
        name: z.string().min(1),
        after: z.array(z.number().int().min(1)),
        pr: z.string().regex(/^[A-Z]$/).nullable().optional(),
      }).strict()).min(1).describe("The phases: id, name, after (phase ids that must be checked first, may be empty), and optional pr (one capital letter; omitted keeps it, null clears it)"),
    },
    seconds: 60,
    argv: ({ task: t, phases }) => ["task", "add-phases", `--task-dir=${t}`, `--phases-json=${JSON.stringify(phases)}`],
    label: "task add-phases",
  },
  {
    name: "check_phase",
    description: "Mark a phase checked: the agent's claim the phase is built. Runs `a task check`; checking a checked phase changes nothing and derives nothing.",
    shape: { task, phase: z.number().int().min(1).describe("Phase id") },
    seconds: 60,
    argv: ({ task: t, phase: p }) => ["task", "check", `--task-dir=${t}`, `--phase-id=${p}`],
    label: "task check",
  },
  {
    name: "decide",
    description: "Record the owner's answer on a phase (or the task), or the agent's waiver with its gate: runs `a decide`. `quote` is the words exactly as typed, or the waiver's reason.",
    shape: {
      task, phase: phase.describe("Phase id (omitted for task-level answers and task-gate waivers)"),
      choice: z.enum(["approve", "accept", "reject", "answer", "skip", "land_anyway", "waived"]).describe("The choice the words name"),
      gate: z.enum(["task-plan", "phase-plan", "phase-build", "finalize", "land"]).optional().describe("Required on waived; on answer only task-plan or finalize"),
      quote: nonEmpty("The owner's words, exactly as typed; for waived, the agent's reason"),
    },
    seconds: 60,
    argv: ({ task: t, phase: p, choice, gate, quote }) => [
      "decide", `--task-dir=${t}`,
      ...(p !== undefined && p !== null ? [`--phase-id=${p}`] : []),
      `--choice=${choice}`,
      ...(gate ? [`--gate=${gate}`] : []),
      `--quote=${quote}`,
    ],
    label: "decide",
    refine: decideRefine,
  },
  {
    name: "land",
    description: "Land the task's branch: runs `a land` (fetch, rebase, the named checks — skipping any whose last `a check` pass matches the current tree hash — then push or PR). With `body`, the PR opens with that description, titled from the branch's first commit subject; without it, gh --fill derives both. A refusal carries its remedy.",
    shape: {
      task,
      check: z.array(z.string().min(1)).optional().describe("Commands to run in the task's tree before the push; default: zsh scripts/check.sh"),
      policy: z.enum(["pr", "direct"]).optional().describe("Landing policy to record for a repo that has none"),
      body: z.string().optional().describe("PR description to open the PR with (pr policy), per the pr-ready skill's contract; without it gh --fill derives one"),
    },
    seconds: 900,
    argv: ({ task: t, check, policy, body }) => ["land", `--task-dir=${t}`, ...(check || []).map((c) => `--check=${c}`), ...(policy ? [`--policy=${policy}`] : []), ...(body && body.trim() ? [`--body=${body}`] : [])],
    label: "land",
  },
  {
    name: "note",
    description: "Append a note to the task or one of its phases: runs `a task note`.",
    shape: { task, phase: phase.describe("Phase id (omitted for a task-level note)"), text: nonEmpty("The note, in the owner's words") },
    seconds: 60,
    argv: ({ task: t, phase: p, text }) => ["task", "note", `--task-dir=${t}`, ...(p !== undefined && p !== null ? [`--phase-id=${p}`] : []), `--text=${text}`],
    label: "task note",
  },
];

for (const tool of TOOLS) {
  server.registerTool(tool.name, {
    description: tool.description,
    inputSchema: z.object(tool.shape).strict().superRefine(tool.refine || (() => {})),
    annotations: { readOnlyHint: false },
  }, (args) => runEngine(tool.label, tool.argv(args), tool.seconds));
}

// ---------------------------------------------------------------------------
// The brief tool: the coordinator's standing rules, compiled or sliced for a seat
// ---------------------------------------------------------------------------

const BRIEF_MODES = ["compile", "check", "slice"];

/** The one coordinator home the engine knows, from `a ls`; the engine run is a spawn, so no engine code is loaded here. */
async function coordinatorHome() {
  const listed = await execScript("a", "a ls", ["ls", "--all", "--json"], 60);
  if (!listed.ok) return { refusal: listed.result };
  let sessions;
  try { sessions = JSON.parse(listed.stdout).sessions; } catch { /* handled below */ }
  if (!Array.isArray(sessions)) return { refusal: refusal("a ls returned no sessions list") };
  const homes = [...new Set(sessions
    .filter((s) => String(s.agent || "").toLowerCase() === "coordinator" && s.task_dir)
    .map((s) => s.task_dir))];
  if (homes.length === 0) return { refusal: refusal("no live coordinator session; start one with a start --coordinator") };
  if (homes.length > 1) return { refusal: refusal(`coordinators are live in ${homes.length} homes (${homes.join(", ")}); the roster runs one`) };
  return { home: homes[0] };
}

server.registerTool("brief", {
  description: "The coordinator's brief, from the coordinator's own home (the server finds it; pass no folder). mode compile: rewrites brief.md from the standing rules and prints whether it changed. mode check: prints brief=fresh, or brief=stale with the changed rule ids. mode slice: prints the slice of the brief for one task's seat, to paste into a launch brief; takes the task dir. Refuses when no coordinator is live, or when coordinators are live in more than one home.",
  inputSchema: z.object({
    mode: z.enum(BRIEF_MODES).describe("compile, check or slice"),
    task: task.optional().describe("Slice only: the absolute task dir of the seat the slice is for"),
  }).strict().superRefine((value, ctx) => {
    const bad = (message) => ctx.addIssue({ code: "custom", message });
    if (value.mode === "slice" && !value.task) return bad("slice names its task dir");
    if (value.mode !== "slice" && value.task !== undefined) return bad(`${value.mode} takes no task`);
  }),
  annotations: { readOnlyHint: false },
}, async ({ mode, task: taskDir }) => {
  const found = await coordinatorHome();
  if (found.refusal) return found.refusal;
  const flags = { compile: [], check: ["--check"], slice: ["--for", taskDir] }[mode];
  const ran = await execScript("brief", "brief", [found.home, ...flags], 60);
  if (!ran.ok) return ran.result;
  const content = [{ type: "text", text: ran.stdout }];
  if (ran.stderr) content.push({ type: "text", text: ran.stderr });
  return { content };
});

// ---------------------------------------------------------------------------
// The code-index tools (in-process)
// ---------------------------------------------------------------------------

const PROJECT_DIR_DESC =
  "Absolute path to the workspace root. Optional -- when omitted the server uses " +
  "the harness project-dir env, then the process working directory. Pass it only when you know " +
  "the exact path; never guess one.";

server.registerTool("code_index_status", {
  description:
    "Return the staleness of the configured code-intelligence index (e.g. Graphify's " +
    "graph.json) as one of: not_configured | missing | stale | fresh, with a one-line " +
    "human-readable reason. Read-only -- never builds. The graph_file location is read " +
    "from the user-global ~/.agents/config.json (or $AGENTS_CONFIG_PATH), never from " +
    "this repo. Returns not_configured (never an error) when no code_index config exists.",
  inputSchema: {
    project_dir: z.string().optional().describe(PROJECT_DIR_DESC),
  },
  annotations: { readOnlyHint: true },
}, async ({ project_dir } = {}) => {
  const codeIndex = require("./lib/code-index");
  const { projectDir, warning } = require("./lib/project-dir").resolveProjectDirChecked(project_dir);
  const config = codeIndex.loadCodeIndexConfig();
  if (!codeIndex.codeIndexConfigured(config)) {
    return {
      content: [{ type: "text", text: "not_configured: no code_index.graph_file in ~/.agents/config.json" }],
    };
  }
  const { status, reason } = codeIndex.computeCodeIndexStatus(projectDir, config);
  const text = warning ? `${warning}\n${status}: ${reason}` : `${status}: ${reason}`;
  return { content: [{ type: "text", text }] };
});

server.registerTool("code_index_build", {
  description:
    "Build (or refresh) the configured code-intelligence index by running the " +
    "user-configured build command, guarded by a staleness check -- when already " +
    "fresh, this is a sub-second no-op (skipped without spawning anything). Pass " +
    "force: true to bypass the guard. Sync: blocks until the build finishes (can take " +
    "seconds to ~90s on large repos). The build command is read ONLY from the trusted " +
    "user-global ~/.agents/config.json (or $AGENTS_CONFIG_PATH), never from this repo, " +
    "so an untrusted repo cannot inject a command. Returns not_configured (never an " +
    "error) when no code_index config exists.",
  inputSchema: {
    project_dir: z.string().optional().describe(PROJECT_DIR_DESC),
    force: z.boolean().optional().describe(
      "Bypass the staleness guard and run the build command unconditionally (default false)."
    ),
  },
  annotations: { readOnlyHint: false },
}, async ({ project_dir, force } = {}) => {
  const projectDir = require("./lib/project-dir").resolveProjectDir(project_dir);
  const text = require("./lib/code-index").runCodeIndexBuild(projectDir, project_dir, force);
  return { content: [{ type: "text", text }] };
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("AGENTS state-server running on stdio.");
}

main().catch((err) => {
  console.error("AGENTS state-server fatal error:", err);
  process.exit(1);
});
