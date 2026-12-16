#!/bin/zsh
# Integration tests for scripts/generate.js

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PASS=0
FAIL=0

pass() { echo "✓ $1"; PASS=$((PASS + 1)); }
fail() { echo "✗ $1"; FAIL=$((FAIL + 1)); }

echo "Testing generate.js..."
cd "$SCRIPT_DIR"

# Test 1: --help exits 0
node scripts/generate.js --help >/dev/null 2>&1 && pass "Help flag works" || fail "Help flag failed"

# Test 2: Missing command exits 2
node scripts/generate.js >/dev/null 2>&1 && fail "Missing command should exit non-zero" || {
  code=$?
  [[ $code -eq 2 ]] && pass "Missing command exits 2" || fail "Missing command exited $code (expected 2)"
}

# Test 3: Dry run exits 0 or 1
node scripts/generate.js all --dry-run >/dev/null 2>&1; dry_code=$?
[[ $dry_code -eq 0 || $dry_code -eq 1 ]] && pass "Dry run succeeds" || fail "Dry run exited $dry_code"

# Test 4: Generate all files
node scripts/generate.js all --source "$SCRIPT_DIR/templates" >/dev/null 2>&1; gen_code=$?
[[ $gen_code -eq 0 || $gen_code -eq 1 ]] && pass "Generate all succeeds" || fail "Generate all exited $gen_code"

# Test 5: generate copilot exits non-zero (command removed)
node scripts/generate.js copilot >/dev/null 2>&1 && fail "generate copilot should exit non-zero (command removed)" || pass "generate copilot exits non-zero (command removed)"

# Test 6: generated/copilot/ directory does not exist
if [[ ! -d "$SCRIPT_DIR/generated/copilot" ]]; then
  pass "generated/copilot/ directory does not exist"
else
  fail "generated/copilot/ directory still exists"
fi

# Test 7: No COPILOT-ONLY or CC-ONLY directives in generated CC files
if grep -rq 'COPILOT-ONLY\|CC-ONLY' "$SCRIPT_DIR/generated/claude/" 2>/dev/null; then
  fail "COPILOT-ONLY or CC-ONLY directives found in generated CC files"
else
  pass "No COPILOT-ONLY or CC-ONLY directives in generated CC files"
fi

# Test 8: No copilot: frontmatter in generated CC files
if grep -rq '^copilot:' "$SCRIPT_DIR/generated/claude/" 2>/dev/null; then
  fail "copilot: frontmatter found in generated CC files"
else
  pass "No copilot: frontmatter in generated CC files"
fi

# Test 9: Verify CC agent count
CC_AGENT_COUNT=$(find "$SCRIPT_DIR/generated/claude/agents" -name "*.md" 2>/dev/null | wc -l | tr -d ' ')
if [[ "$CC_AGENT_COUNT" -ge 7 ]]; then
  pass "Generated $CC_AGENT_COUNT CC agents (expected 7)"
else
  fail "Expected 7 CC agents, got $CC_AGENT_COUNT"
fi

# Test 10: Verify CC skill count
CC_SKILL_COUNT=$(find "$SCRIPT_DIR/generated/claude/skills" -name "SKILL.md" 2>/dev/null | wc -l | tr -d ' ')
if [[ "$CC_SKILL_COUNT" -ge 12 ]]; then
  pass "Generated $CC_SKILL_COUNT CC skills (expected 13)"
else
  fail "Expected 13 CC skills, got $CC_SKILL_COUNT"
fi

# Test 11: Verify CC rule count
CC_RULE_COUNT=$(find "$SCRIPT_DIR/generated/claude/rules" -name "*.md" 2>/dev/null | wc -l | tr -d ' ')
if [[ "$CC_RULE_COUNT" -ge 4 ]]; then
  pass "Generated $CC_RULE_COUNT CC rules (expected 4)"
else
  fail "Expected 4 CC rules, got $CC_RULE_COUNT"
fi

# Test 12: Idempotent - the run after a full generation reports no changes
# (one boot: the same run's exit code and output are asserted together)
OUTPUT=$(node scripts/generate.js all 2>&1)
idem_code=$?
[[ $idem_code -eq 1 ]] && pass "Idempotent: second run exits 1 (no changes)" || {
  # Check if updated shows - there should be no updates
  if echo "$OUTPUT" | grep -q "(updated)"; then
    fail "Idempotent: second run still updating files"
  else
    pass "Idempotent: no files updated on second run"
  fi
}

# Test 13: Global CC rule has no frontmatter
GLOBAL_RULE="$SCRIPT_DIR/generated/claude/rules/global.md"
if [[ -f "$GLOBAL_RULE" ]]; then
  first_line=$(head -1 "$GLOBAL_RULE")
  if [[ "$first_line" != "---" ]]; then
    pass "Global CC rule has no frontmatter"
  else
    fail "Global CC rule should have no frontmatter"
  fi
else
  fail "Global CC rule file not found"
fi

# Test 14: generator dry-run (the validate check) exits 0
node scripts/generate.js all --config defaults/config.json --dry-run >/dev/null 2>&1 && pass "generate dry-run succeeds" || fail "generate dry-run failed"

# Test 15: make cc exits 0
make cc >/dev/null 2>&1 && pass "make cc succeeds" || fail "make cc failed"

# Test 16: generate cc subcommand only
node scripts/generate.js cc >/dev/null 2>&1 && pass "Generate cc subcommand succeeds" || fail "Generate cc subcommand failed"

# Test 17: CC agents have required 'tools:' frontmatter
cc_fm_ok=true
for agent in "$SCRIPT_DIR"/generated/claude/agents/*.md; do
  [[ -f "$agent" ]] || continue
  if ! grep -q "^tools:" "$agent"; then
    cc_fm_ok=false
    echo "  Missing tools: in $(basename $agent)"
  fi
done
[[ "$cc_fm_ok" == true ]] && pass "CC agents have tools: frontmatter" || fail "CC agents missing tools: frontmatter"

# Test 18: CC rules with frontmatter have paths: scoping
cc_paths_ok=true
for rule in "$SCRIPT_DIR"/generated/claude/rules/*.md; do
  [[ -f "$rule" ]] || continue
  first_line=$(head -1 "$rule")
  # Only check rules that have frontmatter (global and terminal apply unconditionally)
  [[ "$first_line" == "---" ]] || continue
  if ! grep -q "^paths:" "$rule"; then
    cc_paths_ok=false
    echo "  Missing paths: in $(basename $rule)"
  fi
done
[[ "$cc_paths_ok" == true ]] && pass "CC rules with frontmatter have paths: scoping" || fail "CC rules missing paths: scoping"

# Test 19: Model resolution from config (using --output-dir instead of destructive rm)
TEST_DIR=$(mktemp -d)
cleanup_test_dir() { rm -rf "$TEST_DIR" 2>/dev/null; }
trap cleanup_test_dir EXIT
mkdir -p "$TEST_DIR/config"
printf '%s\n' '{"models": {"opus": "9.9", "sonnet": "8.8"}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output" >/dev/null 2>&1
if grep -q '^model: opus$' "$TEST_DIR/output/claude/agents/explorer.md" && \
   grep -q '^model: sonnet$' "$TEST_DIR/output/claude/agents/reviewer.md"; then
  pass "Model resolution from config works"
else
  fail "Model not resolved from config"
fi

# Test 20: Malformed config fails loudly
printf '%s\n' '{"invalid": json}' > "$TEST_DIR/config/config.json"
if node scripts/generate.js all --config "$TEST_DIR/config/config.json" 2>/dev/null; then
  fail "Should fail on malformed JSON config"
else
  pass "Malformed config fails loudly"
fi

# Test 21: Default config file exists
if [[ -f "$SCRIPT_DIR/defaults/config.json" ]]; then
  pass "Default config file exists"
else
  fail "Default config file not found at defaults/config.json"
fi

# Test 22: --output-dir writes to custom location (CC only, no copilot/)
OUTPUT_TEST_DIR=$(mktemp -d)
node scripts/generate.js all --config defaults/config.json --output-dir "$OUTPUT_TEST_DIR" >/dev/null 2>&1
if [[ -d "$OUTPUT_TEST_DIR/claude/agents" && ! -d "$OUTPUT_TEST_DIR/copilot" ]]; then
  pass "--output-dir creates CC agents dir only (no copilot/)"
else
  fail "--output-dir did not create expected CC-only directory structure"
fi
rm -rf "$OUTPUT_TEST_DIR"

# Test 23: --config with missing file exits 2
if node scripts/generate.js all --config /nonexistent/config.json 2>/dev/null; then
  fail "Should fail on missing config file"
else
  code=$?
  [[ $code -eq 2 ]] && pass "Missing config exits 2" || fail "Missing config exited $code (expected 2)"
fi

# Test 24: No --config defaults to defaults/config.json
node scripts/generate.js all --dry-run >/dev/null 2>&1; compat_code=$?
[[ $compat_code -eq 0 || $compat_code -eq 1 ]] && pass "No --config flag uses default config.json" || fail "No --config flag failed (exit $compat_code)"

# Test 25: Truly unknown type "llama" still produces an unknown-type warning
printf '%s\n' '{"models":{"llama":"3"}}' > "$TEST_DIR/config/config.json"
STDERR25=$(node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output25" 2>&1 >/dev/null)
if echo "$STDERR25" | grep -q 'Unknown model.*llama'; then
  pass "Unknown type llama still warns"
else
  fail "Unknown type llama should produce an unknown-type warning"
fi

# Test 26: Backward compatibility: no 'agents' section is inert
printf '%s\n' '{"models":{"opus":"7.1","sonnet":"7.2","haiku":"7.3"}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output26a" >/dev/null 2>&1
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output26b" >/dev/null 2>&1
diff -r "$TEST_DIR/output26a" "$TEST_DIR/output26b" >/dev/null 2>&1
diff26_rc=$?
if [[ $diff26_rc -eq 0 ]] && \
   ! grep -rq 'GPT' "$TEST_DIR/output26a" && \
   grep -q '^model: opus$' "$TEST_DIR/output26a/claude/agents/explorer.md"; then
  pass "No agents section: output is deterministic and uses template Claude defaults"
else
  fail "No agents section: output is deterministic and uses template Claude defaults"
fi

# Test 27: Reviewer no-write prohibition present in CC variant
# (guards Phase 1 of task 100-reviewer-write-lockdown against being lost in a
# future template refactor)
if grep -q "by ANY means" "$SCRIPT_DIR/generated/claude/agents/reviewer.md"; then
  pass "Reviewer no-write prohibition present in CC variant"
else
  fail "Reviewer no-write prohibition missing from CC variant"
fi

# Test 30: Committer Edit-tool mandate / shell-write prohibition present in CC
# (guards Phase 4 of task 100-reviewer-write-lockdown against being lost in a
# future template refactor)
if grep -q "NEVER author or edit a file through the shell" "$SCRIPT_DIR/generated/claude/agents/committer.md"; then
  pass "Committer Edit-tool mandate present in CC variant"
else
  fail "Committer Edit-tool mandate missing from CC variant"
fi

# Test 31: error-suppression prohibition present in CC instructions
# (guards task 103-no-stderr-suppression against a future template refactor
# silently dropping the rule. Literals asserted here are contractual — see the
# task plan's literal-token table before rewording the rule.)
supp_ok=true
for f in \
  "$SCRIPT_DIR/generated/claude/rules/terminal.md" \
  "$SCRIPT_DIR/generated/claude/rules/global.md"; do
  grep -q 'NEVER suppress errors' "$f" || { supp_ok=false; echo "  Missing 'NEVER suppress errors' in $(basename $f)"; }
  grep -q '2>/dev/null' "$f"           || { supp_ok=false; echo "  Missing 2>/dev/null prohibition in $(basename $f)"; }
  grep -qF '|| true' "$f"              || { supp_ok=false; echo "  Missing '|| true' prohibition in $(basename $f)"; }
done
if [[ "$supp_ok" == true ]]; then
  pass "Error-suppression prohibition present in CC instructions"
else
  fail "Error-suppression prohibition missing from CC instructions"
fi

# Test 32: Reviewer's /dev/null allowance is reconciled with the new rule in CC
# (the /dev/null allowance must cross-reference stderr suppression)
if grep -q '2>/dev/null' "$SCRIPT_DIR/generated/claude/agents/reviewer.md"; then
  pass "Reviewer /dev/null clause cross-references the stderr rule in CC variant"
else
  fail "Reviewer /dev/null clause missing the stderr cross-reference in CC variant"
fi

# Test 33: Conductor's task-discovery goes through the engine's prime tool, not Glob
# (the Glob(".tasks/*/task.md") mandate stays gone because Glob runs ripgrep without
# --follow and returns empty through symlinks and in worktrees without a real .tasks dir)
glob_ok=true
if grep -qF 'mcp__state-manager__prime' "$SCRIPT_DIR/generated/claude/agents/conductor.md"; then
  :
else
  glob_ok=false; echo "  Missing 'mcp__state-manager__prime' in generated/claude/agents/conductor.md"
fi
if grep -qF 'Glob(".tasks/*/task.md")' "$SCRIPT_DIR/generated/claude/agents/conductor.md" || \
   grep -qF 'Glob(".tasks/*")' "$SCRIPT_DIR/generated/claude/agents/conductor.md"; then
  glob_ok=false; echo "  Old .tasks/* Glob pattern still present in generated/claude/agents/conductor.md"
fi
if [[ "$glob_ok" == true ]]; then
  pass "Conductor's task-discovery uses the prime tool, not Glob"
else
  fail "Conductor's task-discovery regressed"
fi

# Test 34: producer-side checkpoint contracts survive regeneration (task 107,
# Phase 1). Three contractual literals, each asserted per-file rather than by
# count -- 'Worth your attention:' had zero occurrences repo-wide before this
# task, and the findings-sink heading exists nowhere else, so neither can be
# inflated by incidental reuse. The negative assertion is the one that fails
# before the change lands: the old absolute write ban must be gone.
producer_ok=true
for f in \
  "$SCRIPT_DIR/generated/claude/agents/explorer.md"; do
  grep -qF 'Worth your attention:' "$f" || { producer_ok=false; echo "  Missing 'Worth your attention:' contract in $(basename $f)"; }
  grep -qF 'nothing at the bar' "$f"    || { producer_ok=false; echo "  Missing the no-pad escape hatch in $(basename $f)"; }
done
for f in \
  "$SCRIPT_DIR/generated/claude/skills/phase-review/SKILL.md"; do
  grep -qF '## Plan Review — findings (advisory; NOT implementation steps)' "$f" \
    || { producer_ok=false; echo "  Missing findings-sink heading in $f"; }
  grep -qF 'any file in `plan/`' "$f" \
    && { producer_ok=false; echo "  Old absolute plan/ write ban still present in $f"; }
  grep -qF 'Customer-facing changes' "$f" \
    || { producer_ok=false; echo "  Missing plan-summary customer-facing literal in $f"; }
done
# The sink must not have been paid for with a permission widening (criterion (f)).
grep -qF 'allowed-tools: [Read, Grep, Glob, Edit, LSP]' "$SCRIPT_DIR/generated/claude/skills/phase-review/SKILL.md" \
  || { producer_ok=false; echo "  phase-review allowed-tools changed -- the findings sink must use Edit, not a new grant"; }
if [[ "$producer_ok" == true ]]; then
  pass "Explorer checkpoint contract and phase-review findings sink present in CC variant"
else
  fail "Explorer checkpoint contract and/or phase-review findings sink missing or permission-widened"
fi

# Test 35: Conductor's checkpoint presentation stays plain-prose (task 107,
# Phase 2). The load-bearing assertion is the negative one: 'verbatim' went from
# 9 occurrences per generated conductor file to 0, and it cannot reach 0 by
# accident. The positive literals each had zero occurrences repo-wide before this
# task, so incidental reuse elsewhere cannot mask a missing checkpoint format.
conductor_fmt_ok=true
for f in \
  "$SCRIPT_DIR/generated/claude/agents/conductor.md"; do
  grep -qF 'verbatim' "$f" \
    && { conductor_fmt_ok=false; echo "  'verbatim' presentation framing is back in $(basename $f)"; }
  grep -qF 'Worth your attention:' "$f" \
    || { conductor_fmt_ok=false; echo "  Step 2b format does not consume Explorer's attention block in $(basename $f)"; }
  grep -qF "NEEDS_WORK, send the findings to the Builder and review again" "$f" \
    || { conductor_fmt_ok=false; echo "  Step 5 does not cycle small findings silently in $(basename $f)"; }
  grep -qF "fix first, ask second" "$f" \
    || { conductor_fmt_ok=false; echo "  Cold-review fail path does not fix before asking in $(basename $f)"; }
  grep -qF 'Four things' "$f" \
    && { conductor_fmt_ok=false; echo "  Step 2b checkpoint still says 'Four things' instead of 'Five things' in $(basename $f)"; }
done
if [[ "$conductor_fmt_ok" == true ]]; then
  pass "Conductor relays reports as plain prose, consumes Explorer's headline, cycles small findings silently"
else
  fail "Conductor relaying regressed to quoting framing or dropped a contract literal"
fi

# ---------------------------------------------------------------------------
# mcpServers profiles + {{MCP_GUIDANCE}} substitution (Phase 3, task 102)
# ---------------------------------------------------------------------------

MCP_TMPDIR=$(mktemp -d)
trap 'rm -rf "$TEST_DIR" "$MCP_TMPDIR" 2>/dev/null' EXIT

mkdir -p "$MCP_TMPDIR/templates/agents"

# Fixture agent templates carrying the {{MCP_GUIDANCE}} placeholder and a
# host-injected {{VSCODE_*}} token, so substitution can be exercised without
# touching the real templates/ tree (Phase 4's job, not this phase's).
cat > "$MCP_TMPDIR/templates/agents/explorer.template.md" << 'EXPLORERFIXTURE'
---
name: Explorer
description: "Fixture agent for mcpServers substitution tests."

cc:
  tools: [
      Read,
    ]
  model: opus
---

# Explorer Fixture

Fixture body for testing.

{{MCP_GUIDANCE}}

Session log token: {{VSCODE_TARGET_SESSION_LOG}}
EXPLORERFIXTURE

cat > "$MCP_TMPDIR/templates/agents/builder.template.md" << 'BUILDERFIXTURE'
---
name: Builder
description: "Fixture agent for mcpServers substitution tests."

cc:
  tools: [Read]
  model: sonnet
---

# Builder Fixture

Fixture body for testing.

{{MCP_GUIDANCE}}
BUILDERFIXTURE

# Verbatim expected bullets — CC-only tool name conventions.
PREFERRED_WITH_CC='- Prefer `mcp__graphifyy__*` (Graphify code graph) for tracing symbols, usages and cross-file structure — reach for it before grep/glob. Always pass project_path="/absolute/path/to/workspace" on every call.'
PREFERRED_WITHOUT='- Prefer `mcp__graphifyy__*` (Graphify code graph) for tracing symbols, usages and cross-file structure — reach for it before grep/glob.'
ONDEMAND_WITH='- `mcp__toolchain__*` (Toolchain APIs) is available for querying internal service metadata; look it up when the task calls for it. Always pass project_path="/absolute/path/to/workspace" on every call.'
ONDEMAND_WITHOUT='- `mcp__toolchain__*` (Toolchain APIs) is available for querying internal service metadata; look it up when the task calls for it.'

# Test 36: A preferred profile listing explorer renders toolNames in the CC body.
mkdir -p "$MCP_TMPDIR/t36/config"
cat > "$MCP_TMPDIR/t36/config/config.json" << 'T36CFG'
{
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    }
  }
}
T36CFG

node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t36/config/config.json" \
  --output-dir "$MCP_TMPDIR/t36/output" >/dev/null 2>&1

t36_ok=true
t36_cc="$MCP_TMPDIR/t36/output/claude/agents/explorer.md"
grep -q 'mcp__graphifyy__\*' "$t36_cc" || { t36_ok=false; echo "  CC body missing toolNames"; }
[[ "$t36_ok" == true ]] && pass "Preferred profile renders toolNames in CC body" \
  || fail "Preferred profile toolNames rendering failed"

# Test 37: preferred vs on-demand produce genuinely different prose (not cosmetic variants).
mkdir -p "$MCP_TMPDIR/t37/config"
cat > "$MCP_TMPDIR/t37/config/config.json" << 'T37CFG'
{
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    },
    "toolchainApi": {
      "displayName": "Toolchain APIs",
      "toolNames": "mcp__toolchain__*",
      "salience": "on-demand",
      "agents": ["explorer"],
      "hint": "for querying internal service metadata"
    }
  }
}
T37CFG

node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t37/config/config.json" \
  --output-dir "$MCP_TMPDIR/t37/output" >/dev/null 2>&1

t37_body="$MCP_TMPDIR/t37/output/claude/agents/explorer.md"
t37_ok=true
grep -qF -- "$PREFERRED_WITHOUT" "$t37_body" || { t37_ok=false; echo "  Missing preferred bullet text"; }
grep -qF -- "$ONDEMAND_WITHOUT" "$t37_body" || { t37_ok=false; echo "  Missing on-demand bullet text"; }
t37_ondemand_line=$(grep 'mcp__toolchain__\*' "$t37_body")
if [[ "$t37_ondemand_line" == *"before grep/glob"* ]]; then
  t37_ok=false; echo "  On-demand line incorrectly carries the preferred-only directive"
fi
[[ "$t37_ok" == true ]] && pass "Preferred and on-demand salience render genuinely different prose" \
  || fail "Salience values did not produce distinct prose"

# Test 38: A profile not listing explorer renders neither its displayName nor toolNames there.
mkdir -p "$MCP_TMPDIR/t38/config"
cat > "$MCP_TMPDIR/t38/config/config.json" << 'T38CFG'
{
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "toolchainApi": {
      "displayName": "Toolchain APIs",
      "toolNames": "mcp__toolchain__*",
      "salience": "on-demand",
      "agents": ["builder"],
      "hint": "for querying internal service metadata"
    }
  }
}
T38CFG

node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t38/config/config.json" \
  --output-dir "$MCP_TMPDIR/t38/output" >/dev/null 2>&1

t38_body="$MCP_TMPDIR/t38/output/claude/agents/explorer.md"
t38_ok=true
grep -q "Toolchain APIs" "$t38_body" && { t38_ok=false; echo "  Explorer body has displayName from a profile that excludes it"; }
grep -q 'mcp__toolchain__\*' "$t38_body" && { t38_ok=false; echo "  Explorer body has toolNames from a profile that excludes it"; }
[[ "$t38_ok" == true ]] && pass "Profile excluding explorer renders nothing into its body" \
  || fail "Profile leaked into an agent not listed in its agents array"

# Test 39: mcpServers: {} in defaults/config.json is byte-identical to committed
# output — the regression gate that makes this phase safe to land alone.
DRYRUN39=$(node scripts/generate.js all --dry-run 2>&1)
if echo "$DRYRUN39" | grep -q "Would create\|Would update"; then
  fail "mcpServers: {} produced a diff against committed generated/ output"
else
  pass "mcpServers: {} produces byte-identical output to committed generated/"
fi

# Test 40: {{VSCODE_*}} host-injected tokens survive generation byte-for-byte.
mkdir -p "$MCP_TMPDIR/t40/config"
printf '%s\n' '{"models": {"opus": "4.6", "sonnet": "4.6"}}' > "$MCP_TMPDIR/t40/config/config.json"
node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t40/config/config.json" \
  --output-dir "$MCP_TMPDIR/t40/output" >/dev/null 2>&1

if grep -qF '{{VSCODE_TARGET_SESSION_LOG}}' "$MCP_TMPDIR/t40/output/claude/agents/explorer.md"; then
  pass "{{VSCODE_*}} tokens survive generation byte-for-byte"
else
  fail "{{VSCODE_*}} token was corrupted or dropped by substitution"
fi

# Test 41: {{MCP_GUIDANCE}} with zero applicable profiles is removed entirely —
# no literal placeholder, no orphan blank-line run.
t41_ok=true
if grep -qF '{{MCP_GUIDANCE}}' "$MCP_TMPDIR/t40/output/claude/agents/explorer.md"; then
  t41_ok=false; echo "  Literal {{MCP_GUIDANCE}} survived with zero applicable profiles"
fi
if perl -0777 -ne 'exit(/\n\n\n/ ? 1 : 0)' "$MCP_TMPDIR/t40/output/claude/agents/explorer.md"; then
  :
else
  t41_ok=false; echo "  Orphan blank-line run left where {{MCP_GUIDANCE}} was removed"
fi
[[ "$t41_ok" == true ]] && pass "{{MCP_GUIDANCE}} with no applicable profiles leaves no trace" \
  || fail "{{MCP_GUIDANCE}} removal left a stray placeholder or blank-line run"

# Test 42: A credential-shaped key aborts generation (fatal, exit 2) — negative test.
mkdir -p "$MCP_TMPDIR/t42/config"
cat > "$MCP_TMPDIR/t42/config/config.json" << 'T42CFG'
{
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "leaky": {
      "displayName": "Leaky Server",
      "toolNames": "mcp__leaky__*",
      "salience": "on-demand",
      "agents": ["explorer"],
      "hint": "for testing the credential guard",
      "apiKey": "sk-live-123"
    }
  }
}
T42CFG

STDERR42=$(node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t42/config/config.json" \
  --output-dir "$MCP_TMPDIR/t42/output" 2>&1 >/dev/null)
code42=$?
t42_ok=true
[[ $code42 -eq 2 ]] || { t42_ok=false; echo "  Expected exit 2, got $code42"; }
echo "$STDERR42" | grep -q "leaky" || { t42_ok=false; echo "  stderr does not name the offending profile"; }
echo "$STDERR42" | grep -qi "apiKey" || { t42_ok=false; echo "  stderr does not name the offending key"; }
[[ "$t42_ok" == true ]] && pass "Credential-shaped key aborts generation with exit 2" \
  || fail "Credential guard did not abort as expected"

# Test 43: A profile missing displayName warns and is skipped entirely (exit 0,
# no partial sentence rendered).
mkdir -p "$MCP_TMPDIR/t43/config"
cat > "$MCP_TMPDIR/t43/config/config.json" << 'T43CFG'
{
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "noName": {
      "toolNames": "mcp__noname__*",
      "salience": "on-demand",
      "agents": ["explorer"],
      "hint": "for testing a missing displayName"
    }
  }
}
T43CFG

STDERR43=$(node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t43/config/config.json" \
  --output-dir "$MCP_TMPDIR/t43/output" 2>&1 >/dev/null)
code43=$?
t43_ok=true
[[ $code43 -eq 0 ]] || { t43_ok=false; echo "  Expected exit 0, got $code43"; }
echo "$STDERR43" | grep -qi "displayName" || { t43_ok=false; echo "  No warning about missing displayName"; }
grep -q 'mcp__noname_\*' "$MCP_TMPDIR/t43/output/claude/agents/explorer.md" && \
  { t43_ok=false; echo "  Body rendered a partial sentence despite missing displayName"; }
[[ "$t43_ok" == true ]] && pass "Profile missing displayName warns, exits 0, and is skipped entirely" \
  || fail "Missing-displayName profile was not handled correctly"

# --- Calling-convention cases: the load-bearing behaviour (plan cases 9-19) ---

# Test 44: preferred + callingConvention renders the exact verbatim line,
# including the literal argument syntax.
mkdir -p "$MCP_TMPDIR/t44/config"
cat > "$MCP_TMPDIR/t44/config/config.json" << 'T44CFG'
{
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "callingConvention": "pass project_path=\"/absolute/path/to/workspace\" on every call",
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    }
  }
}
T44CFG

node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t44/config/config.json" \
  --output-dir "$MCP_TMPDIR/t44/output" >/dev/null 2>&1

t44_cc_line=$(grep '^- Prefer' "$MCP_TMPDIR/t44/output/claude/agents/explorer.md")
t44_ok=true
[[ "$t44_cc_line" == "$PREFERRED_WITH_CC" ]] || { t44_ok=false; echo "  CC line: $t44_cc_line"; }
[[ "$t44_ok" == true ]] && pass "preferred + callingConvention renders exact verbatim line" \
  || fail "preferred + callingConvention rendering mismatch"

# Test 45: on-demand + the SAME callingConvention renders the exact verbatim
# line — the regression that matters most: mechanics survive the quiet level.
mkdir -p "$MCP_TMPDIR/t45/config"
cat > "$MCP_TMPDIR/t45/config/config.json" << 'T45CFG'
{
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "toolchainApi": {
      "displayName": "Toolchain APIs",
      "toolNames": "mcp__toolchain__*",
      "salience": "on-demand",
      "callingConvention": "pass project_path=\"/absolute/path/to/workspace\" on every call",
      "agents": ["explorer"],
      "hint": "for querying internal service metadata"
    }
  }
}
T45CFG

node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t45/config/config.json" \
  --output-dir "$MCP_TMPDIR/t45/output" >/dev/null 2>&1

t45_cc_line=$(grep 'mcp__toolchain__\*' "$MCP_TMPDIR/t45/output/claude/agents/explorer.md")
[[ "$t45_cc_line" == "$ONDEMAND_WITH" ]] && pass "on-demand + same callingConvention renders exact verbatim line" \
  || fail "on-demand + callingConvention rendering mismatch: $t45_cc_line"

# Test 46: cross-salience equality — the convention sentence itself is
# byte-identical between the preferred (t44) and on-demand (t45) renderings.
t46_conv_preferred=$(grep -o 'Always.*' "$MCP_TMPDIR/t44/output/claude/agents/explorer.md")
t46_conv_ondemand=$(grep -o 'Always.*' "$MCP_TMPDIR/t45/output/claude/agents/explorer.md")
[[ "$t46_conv_preferred" == "$t46_conv_ondemand" ]] && pass "Calling convention sentence is byte-identical across salience levels" \
  || fail "Calling convention sentence diverged between salience levels"

# Test 47: the argument syntax is literal, not paraphrased.
t47_ok=true
grep -qF 'project_path="/absolute/path/to/workspace"' "$MCP_TMPDIR/t44/output/claude/agents/explorer.md" || \
  { t47_ok=false; echo "  Literal syntax missing at preferred salience"; }
grep -qF 'project_path="/absolute/path/to/workspace"' "$MCP_TMPDIR/t45/output/claude/agents/explorer.md" || \
  { t47_ok=false; echo "  Literal syntax missing at on-demand salience"; }
[[ "$t47_ok" == true ]] && pass "Argument syntax is literal (not paraphrased) at both salience levels" \
  || fail "Argument syntax was paraphrased instead of literal"

# Test 48: both salience levels WITHOUT callingConvention render the exact
# verbatim "without" strings (no Always, no trailing punctuation).
t48_pref_line=$(grep '^- Prefer' "$t37_body")
t48_ond_line=$(grep 'mcp__toolchain__\*' "$t37_body")
t48_ok=true
[[ "$t48_pref_line" == "$PREFERRED_WITHOUT" ]] || { t48_ok=false; echo "  preferred: $t48_pref_line"; }
[[ "$t48_ond_line" == "$ONDEMAND_WITHOUT" ]] || { t48_ok=false; echo "  on-demand: $t48_ond_line"; }
[[ "$t48_ok" == true ]] && pass "Both salience levels without callingConvention render exact verbatim lines" \
  || fail "Without-callingConvention rendering mismatch"

# Test 49: a callingConvention authored with a trailing period and surrounding
# whitespace normalises identically to the clean form.
mkdir -p "$MCP_TMPDIR/t49/config"
cat > "$MCP_TMPDIR/t49/config/config.json" << 'T49CFG'
{
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "callingConvention": "  pass project_path=\"/absolute/path/to/workspace\" on every call.  ",
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    }
  }
}
T49CFG

node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t49/config/config.json" \
  --output-dir "$MCP_TMPDIR/t49/output" >/dev/null 2>&1

t49_line=$(grep '^- Prefer' "$MCP_TMPDIR/t49/output/claude/agents/explorer.md")
[[ "$t49_line" == "$PREFERRED_WITH_CC" ]] && pass "Whitespace/trailing-period callingConvention normalises to the clean form" \
  || fail "Normalisation failed: $t49_line"

# Test 50: empty-string callingConvention (table-driven) omits the clause
# cleanly at both salience levels — no "Always", no "Always .".
t50_ok=true
for conv in "" "   " "." " . "; do
  mkdir -p "$MCP_TMPDIR/t50/config"
  python3 - "$MCP_TMPDIR/t50/config/config.json" "$conv" << 'PYEOF'
import json, sys
path, conv = sys.argv[1], sys.argv[2]
config = {
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "callingConvention": conv,
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    },
    "toolchainApi": {
      "displayName": "Toolchain APIs",
      "toolNames": "mcp__toolchain__*",
      "salience": "on-demand",
      "callingConvention": conv,
      "agents": ["explorer"],
      "hint": "for querying internal service metadata"
    }
  }
}
with open(path, "w") as f:
  json.dump(config, f)
PYEOF

  node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
    --config "$MCP_TMPDIR/t50/config/config.json" \
    --output-dir "$MCP_TMPDIR/t50/output" >/dev/null 2>&1

  t50_body="$MCP_TMPDIR/t50/output/claude/agents/explorer.md"
  t50_pref_line=$(grep '^- Prefer' "$t50_body")
  t50_ond_line=$(grep 'mcp__toolchain__\*' "$t50_body")
  if [[ "$t50_pref_line" != "$PREFERRED_WITHOUT" ]]; then
    t50_ok=false; echo "  conv=$(printf '%q' "$conv") preferred: $t50_pref_line"
  fi
  if [[ "$t50_ond_line" != "$ONDEMAND_WITHOUT" ]]; then
    t50_ok=false; echo "  conv=$(printf '%q' "$conv") on-demand: $t50_ond_line"
  fi
  if grep -q "Always \." "$t50_body"; then
    t50_ok=false; echo "  conv=$(printf '%q' "$conv") produced a broken 'Always .' fragment"
  fi
done
[[ "$t50_ok" == true ]] && pass "Empty-string callingConvention (table-driven) omits the clause cleanly" \
  || fail "Empty-string callingConvention did not normalise to the absent case"

# Test 51: absent and empty callingConvention are indistinguishable — the two
# generated files are byte-identical.
mkdir -p "$MCP_TMPDIR/t51/config-absent" "$MCP_TMPDIR/t51/config-empty"
cat > "$MCP_TMPDIR/t51/config-absent/config.json" << 'T51ABSENT'
{
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    }
  }
}
T51ABSENT
cat > "$MCP_TMPDIR/t51/config-empty/config.json" << 'T51EMPTY'
{
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "callingConvention": "",
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    }
  }
}
T51EMPTY

node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t51/config-absent/config.json" \
  --output-dir "$MCP_TMPDIR/t51/output-absent" >/dev/null 2>&1
node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t51/config-empty/config.json" \
  --output-dir "$MCP_TMPDIR/t51/output-empty" >/dev/null 2>&1

if diff -q "$MCP_TMPDIR/t51/output-absent/claude/agents/explorer.md" \
            "$MCP_TMPDIR/t51/output-empty/claude/agents/explorer.md" >/dev/null; then
  pass "Absent and empty callingConvention produce byte-identical output"
else
  fail "Absent and empty callingConvention diverged"
fi

# Test 52: embedded newlines in displayName/hint/callingConvention are
# rejected — warn, exit 0, profile skipped entirely.
t52_ok=true

mkdir -p "$MCP_TMPDIR/t52/config-conv"
python3 - "$MCP_TMPDIR/t52/config-conv/config.json" << 'PYEOF'
import json, sys
config = {
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "callingConvention": "pass project_path=\"/abs\"\non every call",
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    }
  }
}
with open(sys.argv[1], "w") as f:
  json.dump(config, f)
PYEOF
STDERR52A=$(node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t52/config-conv/config.json" \
  --output-dir "$MCP_TMPDIR/t52/output-conv" 2>&1 >/dev/null)
code52a=$?
[[ $code52a -eq 0 ]] || { t52_ok=false; echo "  callingConvention newline: expected exit 0, got $code52a"; }
echo "$STDERR52A" | grep -qi "callingConvention" || { t52_ok=false; echo "  callingConvention newline: no warning"; }
grep -q "Graphify code graph" "$MCP_TMPDIR/t52/output-conv/claude/agents/explorer.md" && \
  { t52_ok=false; echo "  callingConvention newline: profile was not skipped"; }

mkdir -p "$MCP_TMPDIR/t52/config-hint"
python3 - "$MCP_TMPDIR/t52/config-hint/config.json" << 'PYEOF'
import json, sys
config = {
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "agents": ["explorer"],
      "hint": "for tracing symbols\nand cross-file structure"
    }
  }
}
with open(sys.argv[1], "w") as f:
  json.dump(config, f)
PYEOF
STDERR52B=$(node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t52/config-hint/config.json" \
  --output-dir "$MCP_TMPDIR/t52/output-hint" 2>&1 >/dev/null)
code52b=$?
[[ $code52b -eq 0 ]] || { t52_ok=false; echo "  hint newline: expected exit 0, got $code52b"; }
echo "$STDERR52B" | grep -qi "hint" || { t52_ok=false; echo "  hint newline: no warning"; }
grep -q "Graphify code graph" "$MCP_TMPDIR/t52/output-hint/claude/agents/explorer.md" && \
  { t52_ok=false; echo "  hint newline: profile was not skipped"; }

mkdir -p "$MCP_TMPDIR/t52/config-name"
python3 - "$MCP_TMPDIR/t52/config-name/config.json" << 'PYEOF'
import json, sys
config = {
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify\r\ncode graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    }
  }
}
with open(sys.argv[1], "w") as f:
  json.dump(config, f)
PYEOF
STDERR52C=$(node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t52/config-name/config.json" \
  --output-dir "$MCP_TMPDIR/t52/output-name" 2>&1 >/dev/null)
code52c=$?
[[ $code52c -eq 0 ]] || { t52_ok=false; echo "  displayName newline: expected exit 0, got $code52c"; }
echo "$STDERR52C" | grep -qi "displayName" || { t52_ok=false; echo "  displayName newline: no warning"; }
grep -q 'mcp__graphifyy_\*' "$MCP_TMPDIR/t52/output-name/claude/agents/explorer.md" && \
  { t52_ok=false; echo "  displayName newline: profile was not skipped"; }

[[ "$t52_ok" == true ]] && pass "Embedded newlines in displayName/hint/callingConvention are rejected (warn, exit 0, skipped)" \
  || fail "Embedded-newline rejection did not behave as specified"

# Test 53: 120/121-character boundary pair — 120 accepted, 121 rejected.
CONV120=$(head -c 120 /dev/zero | tr '\0' 'a')
CONV121=$(head -c 121 /dev/zero | tr '\0' 'a')

mkdir -p "$MCP_TMPDIR/t53/config-120" "$MCP_TMPDIR/t53/config-121"
python3 - "$MCP_TMPDIR/t53/config-120/config.json" "$CONV120" << 'PYEOF'
import json, sys
path, conv = sys.argv[1], sys.argv[2]
config = {
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "callingConvention": conv,
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    }
  }
}
with open(path, "w") as f:
  json.dump(config, f)
PYEOF
python3 - "$MCP_TMPDIR/t53/config-121/config.json" "$CONV121" << 'PYEOF'
import json, sys
path, conv = sys.argv[1], sys.argv[2]
config = {
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "callingConvention": conv,
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    }
  }
}
with open(path, "w") as f:
  json.dump(config, f)
PYEOF

t53_ok=true
node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t53/config-120/config.json" \
  --output-dir "$MCP_TMPDIR/t53/output-120" >/dev/null 2>&1
grep -qF "$CONV120" "$MCP_TMPDIR/t53/output-120/claude/agents/explorer.md" || \
  { t53_ok=false; echo "  120-char callingConvention was rejected (should be accepted)"; }

STDERR53=$(node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t53/config-121/config.json" \
  --output-dir "$MCP_TMPDIR/t53/output-121" 2>&1 >/dev/null)
code53=$?
[[ $code53 -eq 0 ]] || { t53_ok=false; echo "  121-char callingConvention: expected exit 0, got $code53"; }
echo "$STDERR53" | grep -qi "callingConvention" || { t53_ok=false; echo "  121-char callingConvention: no warning"; }
grep -q "Graphify code graph" "$MCP_TMPDIR/t53/output-121/claude/agents/explorer.md" && \
  { t53_ok=false; echo "  121-char callingConvention: profile was not skipped"; }

[[ "$t53_ok" == true ]] && pass "120/121-character boundary: 120 accepted, 121 rejected" \
  || fail "Length-boundary enforcement failed"

# Test 54: a non-string callingConvention (number, or object with no
# recognised platform key) is rejected — warn, exit 0, profile skipped entirely.
t54_ok=true

mkdir -p "$MCP_TMPDIR/t54/config-number"
cat > "$MCP_TMPDIR/t54/config-number/config.json" << 'T54NUMBER'
{
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "callingConvention": 42,
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    }
  }
}
T54NUMBER
STDERR54A=$(node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t54/config-number/config.json" \
  --output-dir "$MCP_TMPDIR/t54/output-number" 2>&1 >/dev/null)
code54a=$?
[[ $code54a -eq 0 ]] || { t54_ok=false; echo "  numeric callingConvention: expected exit 0, got $code54a"; }
echo "$STDERR54A" | grep -qi "callingConvention" || { t54_ok=false; echo "  numeric callingConvention: no warning"; }
grep -q "Graphify code graph" "$MCP_TMPDIR/t54/output-number/claude/agents/explorer.md" && \
  { t54_ok=false; echo "  numeric callingConvention: profile was not skipped"; }

mkdir -p "$MCP_TMPDIR/t54/config-noplatform"
cat > "$MCP_TMPDIR/t54/config-noplatform/config.json" << 'T54NOPLATFORM'
{
  "models": {"opus": "4.6", "sonnet": "4.6"},
  "mcpServers": {
    "codeGraph": {
      "displayName": "Graphify code graph",
      "toolNames": "mcp__graphifyy__*",
      "salience": "preferred",
      "callingConvention": {"foo": "bar"},
      "agents": ["explorer"],
      "hint": "for tracing symbols, usages and cross-file structure"
    }
  }
}
T54NOPLATFORM
STDERR54B=$(node scripts/generate.js all --source "$MCP_TMPDIR/templates" \
  --config "$MCP_TMPDIR/t54/config-noplatform/config.json" \
  --output-dir "$MCP_TMPDIR/t54/output-noplatform" 2>&1 >/dev/null)
code54b=$?
[[ $code54b -eq 0 ]] || { t54_ok=false; echo "  no-platform-key callingConvention: expected exit 0, got $code54b"; }
echo "$STDERR54B" | grep -qi "callingConvention" || { t54_ok=false; echo "  no-platform-key callingConvention: no warning"; }
grep -q "Graphify code graph" "$MCP_TMPDIR/t54/output-noplatform/claude/agents/explorer.md" && \
  { t54_ok=false; echo "  no-platform-key callingConvention: profile was not skipped"; }

[[ "$t54_ok" == true ]] && pass "Non-string callingConvention (number or keyless object) is rejected and skipped" \
  || fail "Non-string callingConvention was not rejected as specified"

# ---------------------------------------------------------------------------
# Test 55: drift guard — the Tool Preference: Code Navigation block is
# byte-identical across all four agent templates that carry it (task
# agent-latency-reduction, Phase 7 reduced form — the extraction itself was
# dropped as re-measurement showed only 1.8% duplication and zero latency
# effect; this test locks down the maintainability risk the extraction would
# have addressed, which is real: Phase 6 had to make this exact 4-way edit
# twice, once for getDiagnostics removal and once for the navigation-order
# reconciliation).
#
# Rewritten (task graphify-usage-telemetry, Phase 17): the block is no longer
# wrapped in a single outer <!-- CC-ONLY --> — it un-scopes to shared prose
# plus one narrow inner CC-ONLY around just the `LSP` clause, so the guidance
# is shared. The extractor now keys on the heading and the fallback sentence,
# not on the (removed) outer directive pair, and it still fails on a drifted
# block — proven by a local drift-and-restore check below.
extract_tool_pref_block() {
  awk '
    /^### Tool Preference: Code Navigation$/ { buf=$0; instart=1; next }
    instart {
      buf = buf "\n" $0
      if ($0 ~ /return nothing\.$/) {
        print buf
        instart=0
      }
    }
  ' "$1"
}

TOOLPREF_TMPDIR=$(mktemp -d)
trap 'rm -rf "$TEST_DIR" "$MCP_TMPDIR" "$TOOLPREF_TMPDIR" 2>/dev/null' EXIT

toolpref_ok=true
for agent in builder explorer reviewer researcher courier; do
  extract_tool_pref_block "$SCRIPT_DIR/templates/agents/$agent.template.md" \
    > "$TOOLPREF_TMPDIR/$agent.block"
  lines=$(grep -c '^' "$TOOLPREF_TMPDIR/$agent.block")
  if [[ "$lines" -ne 8 ]]; then
    toolpref_ok=false
    echo "  $agent.template.md: Tool Preference block is $lines lines, expected 8"
  fi
done

for agent in explorer reviewer researcher courier; do
  if ! diff -q "$TOOLPREF_TMPDIR/builder.block" "$TOOLPREF_TMPDIR/$agent.block" > /dev/null; then
    toolpref_ok=false
    echo "  builder.template.md's Tool Preference block drifted from $agent.template.md's"
  fi
done

if [[ "$toolpref_ok" == true ]]; then
  pass "Tool Preference: Code Navigation block is byte-identical across builder/explorer/reviewer/researcher/courier"
else
  fail "Tool Preference: Code Navigation block has drifted across the five agent templates"
fi

# Test 55b: prove the rewritten extractor still fails on a real drift —
# drift builder's block locally, confirm the guard fires, then restore.
# Never touches the real template on disk (works on a scratch copy only).
cp "$SCRIPT_DIR/templates/agents/builder.template.md" "$TOOLPREF_TMPDIR/builder.drifted.md"
perl -0777 -pi -e 's/(### Tool Preference: Code Navigation\n\nFor symbols, references and cross-file structure, prefer these over )grep\/glob search(, in order:)/${1}DRIFTED WORDING${2}/' \
  "$TOOLPREF_TMPDIR/builder.drifted.md"
extract_tool_pref_block "$TOOLPREF_TMPDIR/builder.drifted.md" > "$TOOLPREF_TMPDIR/builder.drifted.block"
if diff -q "$TOOLPREF_TMPDIR/explorer.block" "$TOOLPREF_TMPDIR/builder.drifted.block" > /dev/null; then
  fail "Test 55's drift guard did not fire against a deliberately drifted block"
else
  pass "Test 55's drift guard fires against a deliberately drifted block (drift-and-restore proof)"
fi

# Test 56: a config with no code-index server produces no code-index instruction
# and no leftovers — the guard the config-driven guidance rewrite needs (task
# graphify-usage-telemetry, Phase 11). Generated against the real templates
# (no --source override) so it exercises what a real install would produce.
T56_TMPDIR=$(mktemp -d)
trap 'rm -rf "$TEST_DIR" "$MCP_TMPDIR" "$TOOLPREF_TMPDIR" "$T56_TMPDIR" 2>/dev/null' EXIT

printf '%s\n' '{"models": {"opus": "5", "sonnet": "5"}}' > "$T56_TMPDIR/config.json"
node scripts/generate.js all --config "$T56_TMPDIR/config.json" \
  --output-dir "$T56_TMPDIR/output" >/dev/null 2>&1

t56_body="$T56_TMPDIR/output/claude/agents/explorer.md"
t56_ok=true

if [[ ! -f "$t56_body" ]]; then
  t56_ok=false
  echo "  Test 56: $t56_body was not generated"
else
  # Anti-vacuity control first: a truncated/empty body must not make the
  # absence checks below pass by accident.
  if ! grep -q 'Tool Preference: Code Navigation' "$t56_body" || \
     ! grep -q 'The `LSP` tool' "$t56_body"; then
    t56_ok=false
    echo "  Test 56: Tool Preference: Code Navigation block missing — body may be truncated, absence checks would be vacuous"
  fi

  if [[ "$(grep -c 'code_index' "$t56_body")" -ne 0 ]]; then
    t56_ok=false
    echo "  Test 56: explorer.md with no code-index server still mentions code_index"
  fi

  if [[ "$(grep -ci 'graphif' "$t56_body")" -ne 0 ]]; then
    t56_ok=false
    echo "  Test 56: explorer.md with no mcpServers profile still mentions Graphify (case-insensitive)"
  fi

  if [[ "$(grep -cF '{{MCP_GUIDANCE}}' "$t56_body")" -ne 0 ]]; then
    t56_ok=false
    echo "  Test 56: literal {{MCP_GUIDANCE}} placeholder survived"
  fi

  if perl -0777 -ne 'exit(/\n\n\n/ ? 1 : 0)' "$t56_body"; then
    :
  else
    t56_ok=false
    echo "  Test 56: orphan blank-line run left where the guidance bullet was removed"
  fi
fi

[[ "$t56_ok" == true ]] && pass "No-code-index-server config produces no code-index/vendor mentions and a well-formed navigation block" \
  || fail "No-code-index-server config leaked a code-index mention, a vendor name, or left generation debris"

# Positive control against the committed default output (no generation needed —
# the dry-run/Test 39 already prove it is current). explorer.md and builder.md
# hold the code_index_build grant plus the guidance bullet (2 occurrences each);
# explorer.md's frontmatter-only code_index_status count is 1 now that the
# template's prose step naming it was deleted; reviewer.md/researcher.md hold 1
# (the shared bullet's "if you hold it" hedge, naming the tool without granting
# it). A 3 on explorer/builder means a template re-grew an unconditional line; a
# 1 there means the grant or the bullet is missing; a 0 on reviewer/researcher
# would wrongly force the bullet out of two agents that legitimately want it.
t56_default_ok=true
default_explorer="$SCRIPT_DIR/generated/claude/agents/explorer.md"
default_builder="$SCRIPT_DIR/generated/claude/agents/builder.md"
if [[ "$(grep -c 'code_index_build' "$default_explorer")" -ne 2 ]]; then
  t56_default_ok=false
  echo "  Test 56: committed explorer.md's code_index_build count drifted from 2 (tools: grant + bullet)"
fi
if [[ "$(grep -c 'code_index_status' "$default_explorer")" -ne 1 ]]; then
  t56_default_ok=false
  echo "  Test 56: committed explorer.md's code_index_status count drifted from 1 (frontmatter grant only)"
fi

[[ "$t56_default_ok" == true ]] && pass "Committed explorer.md carries exactly the expected code_index_build/code_index_status counts" \
  || fail "Committed explorer.md's code_index occurrence counts drifted from what Phase 11 installed"

# Test 57: LSP-clause scope control — the CC-only built-in tool name `LSP`
# appears in every CC body. This is what catches an over-broad un-scoping of
# the Tool Preference: Code Navigation block (task graphify-usage-telemetry,
# Phase 17).
t57_ok=true
for agent in builder explorer reviewer researcher courier; do
  cc_body="$SCRIPT_DIR/generated/claude/agents/$agent.md"
  if [[ "$(grep -c '\`LSP\`' "$cc_body")" -eq 0 ]]; then
    t57_ok=false
    echo "  Test 57: $cc_body is missing its LSP tool-preference clause"
  fi
done

[[ "$t57_ok" == true ]] && pass "The LSP clause renders in every CC body" \
  || fail "The LSP clause's rendering has drifted"

# Test 58: no placeholder residue anywhere under generated/ — a repo-wide
# guard, not just the single-body check Test 56 already runs, since Phase 17
# touches all four templates' guidance block at once.
if rg -q '\{\{' "$SCRIPT_DIR/generated/"; then
  fail "Literal {{...}} placeholder residue found under generated/"
else
  pass "No literal {{...}} placeholder residue anywhere under generated/"
fi

# Tests 59-64: agents.<name>.cc per-agent override (task
# 110-glm52-experiment-compat, Phase 1) + platforms enforcement + the
# CC-only `inherit` sentinel. Each generated CC agent file contains exactly
# one line matching ^model:, so grep -c '^model: <tier>$' == 1 is a
# non-vacuous guard.

# Test 59: a cc override moves the CC tier
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5"},"agents":{"builder":{"cc":"opus"}}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output59" >/dev/null 2>&1
if [[ "$(grep -c '^model: opus$' "$TEST_DIR/output59/claude/agents/builder.md")" -eq 1 ]]; then
  pass "cc override: builder CC moves to opus"
else
  fail "cc override: builder CC moves to opus"
fi

# Test 60: the cc override is independent
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5"},"agents":{"explorer":{"cc":"sonnet"}}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output60" >/dev/null 2>&1
if [[ "$(grep -c '^model: sonnet$' "$TEST_DIR/output60/claude/agents/explorer.md")" -eq 1 ]]; then
  pass "cc override: explorer CC moves to sonnet"
else
  fail "cc override: explorer CC moves to sonnet"
fi

# Test 61: a cc override with a custom model string is accepted verbatim
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5"},"agents":{"builder":{"cc":"gpt-terra"}}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output61" >/dev/null 2>&1
if [[ "$(grep -c '^model: gpt-terra$' "$TEST_DIR/output61/claude/agents/builder.md")" -eq 1 ]]; then
  pass "cc override: custom string gpt-terra emitted verbatim into CC builder"
else
  fail "cc override: custom string gpt-terra emitted verbatim into CC builder"
fi

# Test 62: a cc override with an unknown string is accepted verbatim (no warning)
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5"},"agents":{"builder":{"cc":"llama"}}}' > "$TEST_DIR/config/config.json"
STDERR62=$(node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output62" 2>&1 >/dev/null)
if [[ "$(grep -c '^model: llama$' "$TEST_DIR/output62/claude/agents/builder.md")" -eq 1 ]] && \
   ! echo "$STDERR62" | grep -q 'Warning:'; then
  pass "cc override: unknown string llama emitted verbatim, no warning"
else
  fail "cc override: unknown string llama emitted verbatim, no warning"
fi

# Test 63: the committed CC tier map is the one the GLM experiment relies on
# (task 110-glm52-experiment-compat, Finding 1) — should not drift silently.
t63_ok=true
for pair in conductor:opus explorer:opus builder:sonnet reviewer:sonnet committer:haiku researcher:haiku courier:sonnet; do
  agent="${pair%%:*}"
  tier="${pair##*:}"
  f="$SCRIPT_DIR/generated/claude/agents/${agent}.md"
  if [[ "$(grep -c "^model: ${tier}\$" "$f")" -ne 1 ]]; then
    t63_ok=false
    echo "  Test 63: $f does not have exactly one '^model: ${tier}\$' line"
  fi
done
[[ "$t63_ok" == true ]] && pass "Committed CC agents carry the tier map the GLM experiment relies on" \
  || fail "Committed CC agent tier map drifted from conductor/explorer=opus, builder/reviewer/courier=sonnet, committer/researcher=haiku"

# Test 64: cc: "inherit" is accepted verbatim
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5"},"agents":{"explorer":{"cc":"inherit"}}}' > "$TEST_DIR/config/config.json"
STDERR64=$(node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output64" 2>&1 >/dev/null)
if [[ "$(grep -c '^model: inherit$' "$TEST_DIR/output64/claude/agents/explorer.md")" -eq 1 ]] && \
   ! echo "$STDERR64" | grep -q 'Warning:'; then
  pass "cc: inherit is emitted verbatim into CC explorer, no warning"
else
  fail "cc: inherit is emitted verbatim into CC explorer, no warning"
fi

# Test 65: ADR default-skip bar survives generation (task 114-agent-output-quality,
# Phase 1). Negative literals: creation-bias phrases that must be gone — each had
# exactly one authored prompt, present in the blockquote and the Task() mirror for
# the two conductor phrases, so they cannot vanish by accident.
# Positive literals were absent from all generated output before this change.
# 'the default is skip' and 'ADR skipped' must each appear on exactly 2 lines of
# conductor.md: the 2e.5 blockquote and its Task() mirror — a count of 1 means the
# mirror was forgotten. ('ADR skipped' is a stable 2: Step 8's display line at
# conductor.template.md#L699 says "skipped: [criterion]", which does not match.)
adr_bar_ok=true
SKILL_F="$SCRIPT_DIR/generated/claude/skills/consolidate-task/SKILL.md"
COND_F="$SCRIPT_DIR/generated/claude/agents/conductor.md"
grep -qF 'Most tasks produce one' "$SKILL_F" \
  && { adr_bar_ok=false; echo "  creation-bias framing is back in consolidate-task"; }
grep -qF 'Task introduces new architectural patterns' "$SKILL_F" \
  && { adr_bar_ok=false; echo "  elastic ADR criterion is back in consolidate-task"; }
grep -qF 'summarize .tasks/[slug]/task.md into an ADR' "$COND_F" \
  && { adr_bar_ok=false; echo "  Conductor 2e.5 still leads with 'summarize into an ADR'"; }
grep -qF 'Just produce the ADR and confirm' "$COND_F" \
  && { adr_bar_ok=false; echo "  Conductor 2e.5 still hard-commits to producing an ADR"; }
grep -qF 'The default answer is no ADR' "$SKILL_F" \
  || { adr_bar_ok=false; echo "  Missing default-skip rule in consolidate-task"; }
grep -qF 'ADR skipped: [criterion]' "$SKILL_F" \
  || { adr_bar_ok=false; echo "  Missing the skip-report format in consolidate-task"; }
[[ "$adr_bar_ok" == true ]] && pass "ADR default-skip bar present in skill and conductor prompts" \
  || fail "ADR default-skip bar regressed (see lines above)"

# Test 66: comment discipline + transient ban survive generation (task
# 114-agent-output-quality, Phase 2). Negative literals: mandate phrases
# that must be gone — each had exactly one authored template today (the
# conductor phrases one blockquote + one Task() mirror), verified, so they
# cannot vanish by accident. Positive literals were absent from all
# generated output before this change (verified).
docdisc_ok=true
GRULE_F="$SCRIPT_DIR/generated/claude/rules/global.md"
DOCSKILL_F="$SCRIPT_DIR/generated/claude/skills/documentation/SKILL.md"
REV_F="$SCRIPT_DIR/generated/claude/agents/reviewer.md"
COND2_F="$SCRIPT_DIR/generated/claude/agents/conductor.md"
grep -qF 'Document public APIs' "$GRULE_F" \
  && { docdisc_ok=false; echo "  blanket docstring mandate is back in global rule"; }
grep -qF 'Every code change' "$DOCSKILL_F" \
  && { docdisc_ok=false; echo "  every-code-change comment cadence is back in documentation skill"; }
grep -qF 'public APIs without docstrings' "$REV_F" \
  && { docdisc_ok=false; echo "  Reviewer still red-flags missing docstrings"; }
grep -qF 'Load the documentation skill' "$COND2_F" \
  && { docdisc_ok=false; echo "  Conductor 2e still tells Builder to load the documentation skill (no Skill tool)"; }
grep -qF 'Update or add docstrings for new/modified public APIs' "$COND2_F" \
  && { docdisc_ok=false; echo "  Conductor 2e still mandates docstrings on public API changes"; }
grep -qF 'Comments are exceptional' "$GRULE_F" \
  || { docdisc_ok=false; echo "  Missing default-off comment rule in global rule"; }
grep -qF 'orchestration-transient' "$REV_F" \
  || { docdisc_ok=false; echo "  Reviewer missing the transient-reference red flag"; }
[[ "$docdisc_ok" == true ]] && pass "Comment discipline and transient ban present across global rule, documentation skill, reviewer, conductor" \
  || fail "Comment discipline / transient ban regressed (see lines above)"

# Test 67: testing-skill adherence mechanics survive generation (task
# 114-agent-output-quality, Phase 3). Negative literals: dead skill-load
# instructions and the false preload framing that must be gone — each had
# exactly one authored template line today (verified; the old reviewer preload
# line is NOT a substring of the new one — its closing bracket sits where the
# new line has a comma). Positive literals were absent from all generated
# agent output before this change ('5-question Self-Test' already lives in the
# testing skill's own SKILL.md — guards are per-file and never assert on the
# skill file). The conductor count guards assert exactly 2: blockquote +
# Task() mirror — 1 means the mirror was forgotten.
tskill_ok=true
BUILDER_F="$SCRIPT_DIR/generated/claude/agents/builder.md"
EXPL_F="$SCRIPT_DIR/generated/claude/agents/explorer.md"
REV_F="$SCRIPT_DIR/generated/claude/agents/reviewer.md"
PHREV_F="$SCRIPT_DIR/generated/claude/skills/phase-review/SKILL.md"
grep -qF 'load the testing skill' "$BUILDER_F" \
  && { tskill_ok=false; echo "  Builder still frames the preloaded testing skill as a load-on-demand"; }
grep -qF 'load the testing skill' "$REV_F" \
  && { tskill_ok=false; echo "  Reviewer still tells itself to load the testing skill (no Skill tool)"; }
grep -qF 'load testing skill' "$EXPL_F" \
  && { tskill_ok=false; echo "  Explorer still points at a testing skill it cannot load"; }
grep -qF 'not preloaded' "$REV_F" \
  && { tskill_ok=false; echo "  Reviewer still claims its skills are not preloaded"; }
grep -qF '/tech-debt' "$REV_F" \
  && { tskill_ok=false; echo "  Reviewer still lists unreachable /tech-debt"; }
grep -qF '/documentation' "$REV_F" \
  && { tskill_ok=false; echo "  Reviewer still lists unreachable /documentation"; }
grep -qF 'skills: [critic, security-review]' "$REV_F" \
  && { tskill_ok=false; echo "  Reviewer preload is still the old two-skill list"; }
grep -qF 'skills: [critic, security-review, testing]' "$REV_F" \
  || { tskill_ok=false; echo "  Reviewer preload missing the testing skill"; }
grep -qF 'Preloaded skills' "$REV_F" || { tskill_ok=false; echo "  Reviewer Step 4.5 heading not renamed to Preloaded skills"; }
grep -qF '5-question Self-Test' "$BUILDER_F" \
  || { tskill_ok=false; echo "  Builder missing the preloaded Self-Test rule"; }
grep -qF '5-question Self-Test' "$EXPL_F" \
  || { tskill_ok=false; echo "  Explorer missing the inlined Self-Test floor"; }
grep -qF '5-question Self-Test' "$REV_F" \
  || { tskill_ok=false; echo "  Reviewer Tests checklist missing the Self-Test citation"; }
grep -qF 'the contract for forward tests' "$BUILDER_F" \
  || { tskill_ok=false; echo "  Builder missing the plan-tests-are-the-contract Rationalization row"; }
grep -qF 'must not be planned' "$EXPL_F" \
  || { tskill_ok=false; echo "  Explorer missing the Self-Test floor rule for planned tests"; }
grep -qF 'mocks internal collaborators' "$PHREV_F" \
  || { tskill_ok=false; echo "  phase-review missing the weak-## Tests content check"; }
[[ "$tskill_ok" == true ]] && pass "Testing-skill adherence present across builder, explorer, reviewer, conductor, phase-review" \
  || fail "Testing-skill adherence regressed (see lines above)"

# Test 68: conversational + report verbosity cuts survive generation (task
# 114-agent-output-quality, Phase 4). Negative literals: ceremony blocks and
# framing that must be gone — each has exactly one authored template location
# today except 'Proceeding with implementation' (two: both builder ceremony
# blocks) and 'Present context summary' (two: builder Initial Response step 3
# + reviewer Step 1.5 item 3), all deleted by this change, so none can vanish
# by accident. Positive literals were absent from all generated output before
# this change (verified). The builder opener count guard asserts exactly 2:
# Initial Response step 3 + Step 1 item 4 — 1 means one copy was forgotten.
verb_ok=true
GRULE_F="$SCRIPT_DIR/generated/claude/rules/global.md"
BUILDER_F="$SCRIPT_DIR/generated/claude/agents/builder.md"
REV_F="$SCRIPT_DIR/generated/claude/agents/reviewer.md"
COMMIT_F="$SCRIPT_DIR/generated/claude/agents/committer.md"
grep -qF 'Be concise; skip preambles' "$GRULE_F" \
  && { verb_ok=false; echo "  old concise bullet is back in the global rule"; }
grep -qF 'Working on: [task-name]' "$BUILDER_F" \
  && { verb_ok=false; echo "  Builder 'Working on:' opener is back"; }
grep -qF 'Phase Status' "$BUILDER_F" \
  && { verb_ok=false; echo "  Builder still renders the phase-status table"; }
grep -qF "I've reviewed the plan" "$BUILDER_F" \
  && { verb_ok=false; echo "  Builder still restates the plan before starting"; }
grep -qF 'Proceeding with implementation' "$BUILDER_F" \
  && { verb_ok=false; echo "  Builder still narrates proceeding"; }
grep -qF 'Present context summary' "$BUILDER_F" \
  && { verb_ok=false; echo "  Builder still presents a context summary block"; }
grep -qF "I'll review the implementation" "$REV_F" \
  && { verb_ok=false; echo "  Reviewer opening ceremony is back"; }
grep -qF 'Available tasks:' "$REV_F" \
  && { verb_ok=false; echo "  Reviewer still enumerates available tasks"; }
grep -qF 'Present context summary' "$REV_F" \
  && { verb_ok=false; echo "  Reviewer Step 1.5 still renders the full summary block"; }
grep -qF 'Now checking scoped git changes' "$REV_F" \
  && { verb_ok=false; echo "  Reviewer still narrates the diff check"; }
grep -qF 'Provide these required sections' "$REV_F" \
  && { verb_ok=false; echo "  Reviewer still mandates all six sections unconditionally"; }
grep -qF "I'll create commits" "$COMMIT_F" \
  && { verb_ok=false; echo "  Committer preamble ceremony is back"; }
grep -qF 'Analyzing the changes to determine logical groupings' "$COMMIT_F" \
  && { verb_ok=false; echo "  Committer still narrates analysis"; }
grep -qF 'Creating N commits:' "$COMMIT_F" \
  && { verb_ok=false; echo "  Committer still multi-lines the commit plan"; }
grep -qF "Answer, don't announce" "$GRULE_F" \
  || { verb_ok=false; echo "  Missing answer-don't-announce rule in global rule"; }
N_OPENER=$(grep -cF 'Implementing Phase [N]: [name]' "$BUILDER_F")
if [[ "$N_OPENER" -ne 2 ]]; then
  verb_ok=false
  echo "  Builder one-line opener on $N_OPENER lines (want 2: Initial Response step 3 + Step 1 item 4)"
fi
grep -qF 'No ceremony' "$REV_F" \
  || { verb_ok=false; echo "  Reviewer missing the ceremony-free Initial Response"; }
grep -qF 'interactive reviews only' "$REV_F" \
  || { verb_ok=false; echo "  Reviewer Step 1.5 missing the interactive-only condition"; }
grep -qF 'Omit any section with nothing to report' "$REV_F" \
  || { verb_ok=false; echo "  Reviewer output format missing the omit-empty-sections rule"; }
grep -qF 'Committing the reviewed changes' "$COMMIT_F" \
  || { verb_ok=false; echo "  Committer missing the one-line opener"; }
[[ "$verb_ok" == true ]] && pass "Conversational and report verbosity cuts present across global rule, builder, reviewer, committer" \
  || fail "Conversational/report verbosity cuts regressed (see lines above)"

# Test 69: Agent role separation — Committer and Reviewer make no file edits;
# Conductor prefers Builder/Explorer and uses Committer/Reviewer only for their
# narrow purposes (task 115-agent-role-separation, narrowed 2026-09-29).
# Builder editing .tasks (e.g., the 2c "🔄 In Progress" update) is acceptable and
# is NOT asserted against.
# Guards: (1) Committer has no Edit tool; (3) the Conductor never tells the
# Committer to update task.md; (4)/(4b) the Conductor spawns no housekeeping
# Explorer; (6) Builder STILL has its task.md status update instructions
# (regression guard).
role_ok=true
COMMIT_F="$SCRIPT_DIR/generated/claude/agents/committer.md"
COND_F="$SCRIPT_DIR/generated/claude/agents/conductor.md"
BUILDER_F="$SCRIPT_DIR/generated/claude/agents/builder.md"

# (1) Committer: Edit not in tools, Edit in disallowedTools
grep -qF 'disallowedTools: [Write, Edit]' "$COMMIT_F" \
  || { role_ok=false; echo "  Committer missing Edit in disallowedTools"; }
# Verify Edit is NOT in the tools list (exact-string match confirms the full
# expected list including Skill, and no Edit).
grep -qF 'tools: [Skill, Read, Grep, Glob, Bash, "Task(Explorer)", TaskList, TaskGet, StructuredOutput, Artifact, ArtifactComments, "mcp__claude_ai_Claude_Docs__*"]' "$COMMIT_F" \
  || { role_ok=false; echo "  Committer tools list mismatch (expected Skill, no Edit)"; }

# (3) Conductor 2f: Committer prompt has no task.md "✅ Done" update.
# "After successful commit, update .tasks" is unique to the old Committer prompt.
# Must be ABSENT.
grep -qF 'After successful commit, update .tasks' "$COND_F" \
  && { role_ok=false; echo "  Conductor 2f still tells Committer to update task.md"; }

# (4) Conductor 2f: no Explorer spawn flips the task.md "✅ Done" status. Must be ABSENT.
grep -qF 'change Phase N status to ✅ Done' "$COND_F" \
  && { role_ok=false; echo "  Conductor 2f still spawns a housekeeping Explorer"; }

# (4b) Conductor 2f: no Haiku-model status flip either. Must be ABSENT.
grep -qF 'model: haiku' "$COND_F" \
  && { role_ok=false; echo "  Conductor 2f still spawns a housekeeping Explorer on Haiku"; }

# (6) Builder: STILL has its task.md status update instructions (regression guard).
grep -qF 'Set current phase status to 🔄 In Progress' "$BUILDER_F" \
  || { role_ok=false; echo "  Builder lost task.md status update instructions (should be kept)"; }

[[ "$role_ok" == true ]] && pass "Agent role separation: Committer/Reviewer make no edits; Conductor prefers Builder/Explorer" \
  || fail "Agent role separation regressed (see lines above)"

# Test 73: the Conductor drives the PR to ready at close — it no longer hands
# the PR and its checks to the owner (task 162).
if grep -qF "drive it to ready with the pr-ready skill" "$SCRIPT_DIR/generated/claude/agents/conductor.md" \
   && grep -qF "driving, not closing" "$SCRIPT_DIR/generated/claude/agents/conductor.md"; then
  pass "Conductor drives the PR to ready before close"
else
  fail "Conductor missing the PR-ready drive at close"
fi

# Test 74: Framework templates are company-agnostic — no Asana/Jira/Why in
# Committer or Conductor (task 116). These terms belong in a company-specific
# PR-creation skill, NOT in the framework templates.
agnostic_ok=true
for f in \
  "$SCRIPT_DIR/generated/claude/agents/committer.md" \
  "$SCRIPT_DIR/generated/claude/agents/conductor.md"; do
  grep -qi 'asana:' "$f" && { agnostic_ok=false; echo "  asana: found in $(basename $f)"; }
  grep -qi 'jira:' "$f" && { agnostic_ok=false; echo "  jira: found in $(basename $f)"; }
  grep -qF '### Why?' "$f" && { agnostic_ok=false; echo "  ### Why? found in $(basename $f)"; }
done
if [[ "$agnostic_ok" == true ]]; then
  pass "Framework templates are company-agnostic (no Asana/Jira/Why)"
else
  fail "Framework templates contain company-specific terms (Asana/Jira/Why)"
fi

# Test 75: Framework does not name specific PR-creation skills (task 116).
# The framework is company-agnostic — no /pr:create or similar skill names in
# templates or generated files. Use generic "PR-creation skill" language instead.
pr_skill_ok=true
for f in \
  "$SCRIPT_DIR/templates/agents/committer.template.md" \
  "$SCRIPT_DIR/templates/agents/conductor.template.md" \
  "$SCRIPT_DIR/generated/claude/agents/committer.md" \
  "$SCRIPT_DIR/generated/claude/agents/conductor.md"; do
  grep -qF '/pr:create' "$f" && { pr_skill_ok=false; echo "  /pr:create found in $f"; }
done
if [[ "$pr_skill_ok" == true ]]; then
  pass "Templates and generated files do not name specific PR skills"
else
  fail "Templates or generated files name a specific PR skill (/pr:create)"
fi

# Test 76: the Conductor runs no shell itself: its shell actions go to dispatched agents.
# (1) The old file-changes-only Builder bullet must stay gone; (2) the Conductor
# keeps Edit, Write, Bash and Grep disallowed.
action_ok=true
COND_F="$SCRIPT_DIR/generated/claude/agents/conductor.md"

# (1) Negative: old Builder bullet (file-changes-only) is gone
grep -qF 'Need file changes (or might need them)? → **Builder**' "$COND_F" \
  && { action_ok=false; echo "  Old Builder bullet (file-changes-only) still present"; }

# (2) The Conductor itself has no shell, no file edits and no search
grep -qF 'disallowedTools: [Edit, Write, Bash, Grep]' "$COND_F" \
  || { action_ok=false; echo "  Conductor missing disallowedTools: [Edit, Write, Bash, Grep]"; }

[[ "$action_ok" == true ]] && pass "Conductor has no shell and routes actions to dispatched agents" \
  || fail "Conductor action routing regressed (see lines above)"

# Test 77: Explorer has read-only Bash for recon; Conductor routes recon to Explorer;
# Reviewer recon mode removed (task 117, phase 2). Phase 1 routed shell ACTIONS to
# Builder; Phase 2 gives Explorer read-only Bash so shell recon routes to Explorer
# (not Reviewer), reserving Reviewer for verification only, and removes the recon
# mode from the Reviewer template. Guards: (1) Explorer tools include Bash; (2)
# Explorer no longer disallows Bash; (3) Explorer body has read-only shell constraint;
# (6) Conductor Explorer bullet no longer says "cannot run commands"; (11) Reviewer
# recon mode removed; (12) Reviewer Capabilities no longer claims "read-only
# reconnaissance"; (12b) Reviewer body says "verification agent".
# Negatives: (8) Reviewer "Use each agent" no longer claims recon as a capability;
# (9) old Reviewer recon bullet gone from selection guidance.
recon_ok=true
EXPLORER_F="$SCRIPT_DIR/generated/claude/agents/explorer.md"
COND_F="$SCRIPT_DIR/generated/claude/agents/conductor.md"

# (1) Explorer: Bash is in the tools list (frontmatter region, first 30 lines)
head -30 "$EXPLORER_F" | grep -qF 'Bash,' \
  || { recon_ok=false; echo "  Explorer missing Bash in tools list"; }

# (2) Explorer: disallowedTools no longer blocks Bash (must be ABSENT)
grep -qF 'disallowedTools: [Bash]' "$EXPLORER_F" \
  && { recon_ok=false; echo "  Explorer still has disallowedTools: [Bash]"; }

# (3) Explorer: read-only shell constraint present in body
grep -qF 'shell is read-only' "$EXPLORER_F" \
  || { recon_ok=false; echo "  Explorer missing read-only shell constraint"; }

# (6) Conductor: Explorer bullet no longer says "cannot run commands" (must be ABSENT)
grep -qF '(cannot run commands)' "$COND_F" \
  && { recon_ok=false; echo "  Conductor still says Explorer 'cannot run commands'"; }

# (8) Negative: Reviewer "Use each agent" no longer claims recon as a capability (must be ABSENT)
grep -qF 'and read-only recon (observing and answering questions)' "$COND_F" \
  && { recon_ok=false; echo "  Conductor Reviewer 'Use each agent' still claims recon capability"; }

# (9) Negative: old Reviewer recon bullet gone from selection guidance (must be ABSENT)
grep -qF 'Needs a shell only to OBSERVE' "$COND_F" \
  && { recon_ok=false; echo "  Conductor still has old Reviewer recon bullet in selection guidance"; }

# (11) Reviewer: recon mode removed — old "read-only shell" framing absent (must be ABSENT)
REVIEWER_F="$SCRIPT_DIR/generated/claude/agents/reviewer.md"
grep -qF "this system's read-only shell" "$REVIEWER_F" \
  && { recon_ok=false; echo "  Reviewer still has recon mode ('read-only shell')"; }

# (12) Reviewer: "read-only reconnaissance" removed from Capabilities (must be ABSENT)
grep -qF 'for verification and for read-only reconnaissance' "$REVIEWER_F" \
  && { recon_ok=false; echo "  Reviewer Capabilities still claims 'read-only reconnaissance'"; }

# (12b) Reviewer: body states verification agent (positive)
grep -qF 'You are a verification agent' "$REVIEWER_F" \
  || { recon_ok=false; echo "  Reviewer missing 'verification agent' statement"; }

[[ "$recon_ok" == true ]] && pass "Explorer has read-only Bash; Conductor routes recon to Explorer; Reviewer recon mode removed" \
  || fail "Explorer read-only Bash / recon routing / Reviewer recon mode regressed (see lines above)"

# Test 78: alias resolution — cc: "glm52" with aliases resolves to the target
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5"},"aliases":{"glm52":"ai_gateway.models.glm52[1m]"},"agents":{"builder":{"cc":"glm52"}}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output78" >/dev/null 2>&1
if grep -qF 'model: ai_gateway.models.glm52[1m]' "$TEST_DIR/output78/claude/agents/builder.md"; then
  pass "alias resolution: cc glm52 resolves to ai_gateway.models.glm52[1m]"
else
  fail "alias resolution: cc glm52 resolves to ai_gateway.models.glm52[1m]"
fi

# Test 79: custom string with no matching alias passes through verbatim
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5"},"aliases":{"glm52":"ai_gateway.models.glm52[1m]"},"agents":{"builder":{"cc":"custom-model-x"}}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output79" >/dev/null 2>&1
if [[ "$(grep -c '^model: custom-model-x$' "$TEST_DIR/output79/claude/agents/builder.md")" -eq 1 ]]; then
  pass "custom string: non-alias value passes through verbatim"
else
  fail "custom string: non-alias value passes through verbatim"
fi

# Test 80: tier alias takes precedence over alias with the same name
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5"},"aliases":{"opus":"should-not-appear"},"agents":{"builder":{"cc":"opus"}}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output80" >/dev/null 2>&1
if [[ "$(grep -c '^model: opus$' "$TEST_DIR/output80/claude/agents/builder.md")" -eq 1 ]] && \
   ! grep -q 'should-not-appear' "$TEST_DIR/output80/claude/agents/builder.md"; then
  pass "tier alias precedence: opus emitted, alias entry ignored"
else
  fail "tier alias precedence: opus emitted, alias entry ignored"
fi

# Test 81: chained alias resolution — plan → glm52 → model string, execute → glm52 → model string
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5"},"aliases":{"glm52":"ai_gateway.models.glm52[1m]","plan":"glm52","execute":"glm52"},"agents":{"conductor":{"cc":"plan"},"builder":{"cc":"execute"}}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output81" >/dev/null 2>&1
t81_ok=true
grep -qF 'model: ai_gateway.models.glm52[1m]' "$TEST_DIR/output81/claude/agents/conductor.md" || { t81_ok=false; echo "  conductor: plan → glm52 → model string not resolved"; }
grep -qF 'model: ai_gateway.models.glm52[1m]' "$TEST_DIR/output81/claude/agents/builder.md" || { t81_ok=false; echo "  builder: execute → glm52 → model string not resolved"; }
[[ "$t81_ok" == true ]] && pass "chained alias resolution: plan and execute both resolve through glm52 to model string" \
  || fail "chained alias resolution: plan and execute both resolve through glm52 to model string"

# Test 82: cycle protection — a → b → a cycle hits depth limit, emits original value
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5"},"aliases":{"a":"b","b":"a"},"agents":{"builder":{"cc":"a"}}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output82" >/dev/null 2>&1
if [[ "$(grep -c '^model: a$' "$TEST_DIR/output82/claude/agents/builder.md")" -eq 1 ]]; then
  pass "cycle protection: a→b→a cycle hits depth limit, emits original value a"
else
  fail "cycle protection: a→b→a cycle did not emit original value a"
fi

# Test 83: alias chain terminating at a tier alias emits the tier alias, not the alias name
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5"},"aliases":{"fallback":"opus"},"agents":{"builder":{"cc":"fallback"}}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output83" >/dev/null 2>&1
if [[ "$(grep -c '^model: opus$' "$TEST_DIR/output83/claude/agents/builder.md")" -eq 1 ]] && \
   ! grep -q '^model: fallback$' "$TEST_DIR/output83/claude/agents/builder.md"; then
  pass "alias chain to tier alias: fallback → opus emits model: opus, not model: fallback"
else
  fail "alias chain to tier alias: fallback → opus should emit model: opus, not model: fallback"
fi

# Test 84: Courier agent guards — graphify grant present, no Task() except
# Task(Vision) or Task(Oracle) in tools, exactly one model: sonnet line.
# The graphify grant check fails if the config key regresses from "courier" to
# "Courier" — generate.js derives the agent name from the template filename
# (courier.template.md), so a "Courier" key would silently match nothing and
# the grant would vanish from the tools list.
# Task(Vision), Task(Oracle) and Task(Reviewer) are the only allowed Task() entries —
# Courier spawns Vision for images, Oracle for deep reasoning and the Reviewer for the
# pre-land cold review (task 150, phase 3), but must not spawn Builder/Explorer/etc.
# subagents.
t84_body="$SCRIPT_DIR/generated/claude/agents/courier.md"
t84_ok=true

if ! grep -q 'mcp__graphifyy__\*' "$t84_body"; then
  t84_ok=false
  echo "  Test 84: $t84_body missing mcp__graphifyy__* in tools (config key may have regressed to 'Courier')"
fi

if grep 'Task(' "$t84_body" | grep -qvE 'Vision|Oracle|Reviewer'; then
  t84_ok=false
  echo "  Test 84: $t84_body contains Task() other than Task(Vision), Task(Oracle) or Task(Reviewer) — Courier must not spawn other subagents"
fi

if [[ "$(grep -c '^model: sonnet$' "$t84_body")" -ne 1 ]]; then
  t84_ok=false
  echo "  Test 84: $t84_body does not have exactly one '^model: sonnet\$' line"
fi

[[ "$t84_ok" == true ]] && pass "Courier agent: graphify grant present, no Task() except Vision/Oracle, model: sonnet" \
  || fail "Courier agent guards failed (see above)"

# Test 85: Courier gap-fill guards — key literals must survive template edits.
t85_body="$SCRIPT_DIR/generated/claude/agents/courier.md"
t85_ok=true

for literal in "Drive the PR to ready" "pr-ready skill" "while a check is red, a thread is open or the description is stale" "git add -A"; do
  if ! grep -qF "$literal" "$t85_body"; then
    t85_ok=false
    echo "  Test 85: $t85_body missing literal: '$literal'"
  fi
done

[[ "$t85_ok" == true ]] && pass "Courier gap-fill guards: PR driven to ready, not-ready rule, git add -A" \
  || fail "Courier gap-fill guards failed (see above)"

# Test 86: fable is a recognized terminal tier alias — oracle → fable alias
# chain terminates at fable and emits model: fable (not model: oracle).
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5","fable":"1"},"aliases":{"oracle":"fable"},"agents":{"oracle":{"cc":"oracle"}}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output86" >/dev/null 2>&1
if [[ "$(grep -c '^model: fable$' "$TEST_DIR/output86/claude/agents/oracle.md")" -eq 1 ]] && \
   ! grep -q '^model: oracle$' "$TEST_DIR/output86/claude/agents/oracle.md"; then
  pass "fable terminal alias: oracle → fable emits model: fable, not model: oracle"
else
  fail "fable terminal alias: oracle → fable should emit model: fable, not model: oracle"
fi

# Test 87: oracle alias swap — changing aliases.oracle from fable to sonnet
# produces model: sonnet without editing the template (the template still says
# model: oracle; the config override + alias chain drives the output).
printf '%s\n' '{"models":{"opus":"5","sonnet":"5","haiku":"4.5","fable":"1"},"aliases":{"oracle":"sonnet"},"agents":{"oracle":{"cc":"oracle"}}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output87" >/dev/null 2>&1
if [[ "$(grep -c '^model: sonnet$' "$TEST_DIR/output87/claude/agents/oracle.md")" -eq 1 ]] && \
   ! grep -q '^model: oracle$' "$TEST_DIR/output87/claude/agents/oracle.md" && \
   ! grep -q '^model: fable$' "$TEST_DIR/output87/claude/agents/oracle.md"; then
  pass "oracle alias swap: aliases.oracle=sonnet emits model: sonnet without template edit"
else
  fail "oracle alias swap: aliases.oracle=sonnet should emit model: sonnet without template edit"
fi

# Test 88: Oracle generated file guards — committed oracle.md has model: fable
# (resolved from default config), effort: max, permissionMode: plan,
# disallowedTools includes Task, and no Task() in tools (Oracle is the reasoning
# endpoint, not a dispatcher).
t88_body="$SCRIPT_DIR/generated/claude/agents/oracle.md"
t88_ok=true

if [[ "$(grep -c '^model: fable$' "$t88_body")" -ne 1 ]]; then
  t88_ok=false
  echo "  Test 88: $t88_body does not have exactly one '^model: fable\$' line"
fi

if ! grep -q '^effort: max$' "$t88_body"; then
  t88_ok=false
  echo "  Test 88: $t88_body missing 'effort: max'"
fi

if ! grep -q 'permissionMode: plan' "$t88_body"; then
  t88_ok=false
  echo "  Test 88: $t88_body missing 'permissionMode: plan'"
fi

if ! grep -q 'disallowedTools:.*Task' "$t88_body"; then
  t88_ok=false
  echo "  Test 88: $t88_body missing Task in disallowedTools"
fi

if awk '/^---$/{n++; next} n==1' "$t88_body" | grep -q 'Task('; then
  t88_ok=false
  echo "  Test 88: $t88_body frontmatter contains Task( — Oracle must not spawn subagents"
fi

[[ "$t88_ok" == true ]] && pass "Oracle agent: model: fable, effort: max, permissionMode: plan, Task in disallowedTools, no Task() in tools" \
  || fail "Oracle agent guards failed (see above)"

# Test 89: Oracle integration — each calling agent's generated file mentions
# Oracle (grants Task(Oracle) or documents its use). Test 84 covers Courier.
# Reviewer is deliberately Oracle-less (task 171): a verification seat judges by
# execution and holds no Task tool at all — the guard below fails if that stance
# drifts, so changing it means changing the stance, not just the template.
t89_ok=true
for t89_f in \
  "$SCRIPT_DIR/generated/claude/agents/conductor.md" \
  "$SCRIPT_DIR/generated/claude/agents/explorer.md" \
  "$SCRIPT_DIR/generated/claude/agents/builder.md" \
  "$SCRIPT_DIR/generated/claude/agents/coordinator.md"; do
  if ! grep -q 'Oracle' "$t89_f"; then
    t89_ok=false
    echo "  Test 89: $t89_f missing 'Oracle' — calling agent does not reference Oracle"
  fi
done
if grep -q 'Oracle' "$SCRIPT_DIR/generated/claude/agents/reviewer.md"; then
  t89_ok=false
  echo "  Test 89: reviewer.md references Oracle — the Oracle-less review seat is deliberate (task 171); change the stance with the template, not just this test"
fi
if grep -rn 'Oracle' "$SCRIPT_DIR/generated/claude/agents/" | grep -q 'sparingly'; then
  t89_ok=false
  echo "  Test 89: an agent still pairs Oracle with 'sparingly' — the dispatch discount is back"
fi

[[ "$t89_ok" == true ]] && pass "Oracle integration: conductor/explorer/builder/coordinator present, reviewer deliberately absent, no sparingly discount" \
  || fail "Oracle integration guards failed (see above)"

# Test 90: No generated agent references the deleted worktree-heuristic hook
# (task 128, phase 0). The hook was deleted; its registration removed from
# all four agent templates. Zero occurrences across all generated agents
# confirms the removal is complete.
t90_ok=true
GEN_BUILDER="$SCRIPT_DIR/generated/claude/agents/builder.md"
for f in "$SCRIPT_DIR"/generated/claude/agents/*.md; do
  [[ -f "$f" ]] || continue
  if grep -q 'worktree-heuristic' "$f"; then
    t90_ok=false; echo "  Test 90: $(basename "$f") still references worktree-heuristic"
  fi
done

[[ "$t90_ok" == true ]] && pass "No generated agent references the deleted worktree-heuristic hook" \
  || fail "worktree-heuristic references found in generated agents (see above)"

# Test 91: Builder body has the launcher-decides replacement sentence (task 128,
# phase 0). The "Worktree Awareness" section that referenced the deleted
# SessionStart hook is replaced by: "Where a session runs is decided by
# whoever launched it; do not create branches or worktrees unless the user asks."
if grep -q 'Where a session runs is decided by whoever launched it' "$GEN_BUILDER"; then
  pass "Builder body has launcher-decides worktree sentence"
else
  fail "Builder body missing launcher-decides worktree sentence"
fi

# Test 92: No generated agent or rule references the repo-specific
# retired repo-local worktree script or its npm alias. Those were agents-repo-local
# and fail in consumer repos; this guard keeps agent templates from naming them.
t92_ok=true
for f in "$SCRIPT_DIR"/generated/claude/agents/*.md "$SCRIPT_DIR"/generated/claude/rules/*.md; do
  [[ -f "$f" ]] || continue
  if grep -q 'scripts/worktree[.]js' "$f"; then
    t92_ok=false; echo "  Test 92: $(basename "$f") references the retired worktree script"
  fi
  if grep -q 'npm run worktre[e]' "$f"; then
    t92_ok=false; echo "  Test 92: $(basename "$f") references the retired npm worktree alias"
  fi
done
[[ "$t92_ok" == true ]] && pass "No generated agent or rule references repo-specific worktree commands" \
  || fail "Repo-specific worktree commands found in generated agents or rules"

# Test 93: Zero agents register the worktree-heuristic hook (task 128, phase 0).
# The hook was deleted from all four agent templates (Conductor, Explorer,
# Builder, Courier). No generated agent should contain the reference.
WORKTREE_HOOK_COUNT=$(grep -l 'worktree-heuristic' "$SCRIPT_DIR"/generated/claude/agents/*.md 2>/dev/null | wc -l | tr -d ' ')
if [[ "$WORKTREE_HOOK_COUNT" -eq 0 ]]; then
  pass "Zero agents reference the deleted worktree-heuristic hook"
else
  fail "Expected 0 agents with worktree-heuristic reference, got $WORKTREE_HOOK_COUNT"
fi

# Test 94: Conductor and global rules have the launcher-decides replacement
# sentence (task 128, phase 0). The worktree-decision prose that asked the
# LLM to decide about worktrees is replaced by: "Where a session runs is
# decided by whoever launched it; do not create branches or worktrees
# unless the user asks."
t94_ok=true
COND_F="$SCRIPT_DIR/generated/claude/agents/conductor.md"
GLOBAL_F="$SCRIPT_DIR/generated/claude/rules/global.md"

if ! grep -q 'Where a session runs is decided by whoever launched it' "$COND_F"; then
  t94_ok=false; echo "  Test 94: conductor.md missing launcher-decides sentence"
fi
if ! grep -q 'Where a session runs is decided by whoever launched it' "$GLOBAL_F"; then
  t94_ok=false; echo "  Test 94: global.md missing launcher-decides sentence"
fi

[[ "$t94_ok" == true ]] && pass "Conductor and global rules have launcher-decides worktree sentence" \
  || fail "Launcher-decides worktree sentence missing (see above)"

# Test 95: Courier has the launcher-decides replacement sentence and no
# worktree-heuristic references (task 128, phase 0). The Worktree Awareness
# section that referenced the deleted hook is replaced by the launcher-decides
# sentence.
t95_ok=true
GEN_COURIER="$SCRIPT_DIR/generated/claude/agents/courier.md"

if grep -q 'worktree-heuristic' "$GEN_COURIER"; then
  t95_ok=false; echo "  Test 95: courier.md still references worktree-heuristic"
fi
if ! grep -q 'Where a session runs is decided by whoever launched it' "$GEN_COURIER"; then
  t95_ok=false; echo "  Test 95: courier.md missing launcher-decides sentence"
fi

[[ "$t95_ok" == true ]] && pass "Courier has launcher-decides sentence and no worktree-heuristic reference" \
  || fail "Courier worktree cleanup incomplete (see above)"

# Test 96: Courier and Builder templates carry the `a check` and "never push" lines
# (phase 31, commit 1). The Courier runs its suites through `a check` and never
# pushes on its own; the Builder records its checks through `a check`. Literal
# phrases must survive template edits.
t96_ok=true
GEN_COURIER="$SCRIPT_DIR/generated/claude/agents/courier.md"
GEN_BUILDER="$SCRIPT_DIR/generated/claude/agents/builder.md"
if ! grep -q 'a check' "$GEN_COURIER"; then
  t96_ok=false; echo "  Test 96: courier.md missing 'a check' line"
fi
if ! grep -q 'Never push' "$GEN_COURIER"; then
  t96_ok=false; echo "  Test 96: courier.md missing 'Never push' line"
fi
if ! grep -q 'a check' "$GEN_BUILDER"; then
  t96_ok=false; echo "  Test 96: builder.md missing 'a check' line"
fi
[[ "$t96_ok" == true ]] && pass "Courier and Builder templates carry a check and never-push lines" \
  || fail "a check / never push lines missing from templates (see above)"

# Test 97: the cold-brief contract and the cold mode survive generation (task 150,
# phase 3). The brief is a verbatim contract carried by both dispatching agents; the
# reviewer's mode triggers on the same first line. Each file carries it exactly once,
# and the two dispatchers' fenced briefs must be byte-identical — a body edit in one
# of them alone must fail the suite.
cold_ok=true
GEN_CONDUCTOR="$SCRIPT_DIR/generated/claude/agents/conductor.md"
GEN_COURIER="$SCRIPT_DIR/generated/claude/agents/courier.md"
for f in "$GEN_CONDUCTOR" "$GEN_COURIER"; do
  if [[ "$(grep -cF 'Cold review — the land gate.' "$f")" -ne 1 ]]; then
    cold_ok=false
    echo "  Test 97: $(basename $f) does not carry exactly one cold-brief contract line"
  fi
done
if [[ "$(grep -cF 'Cold review — the land gate.' "$SCRIPT_DIR/generated/claude/agents/reviewer.md")" -ne 1 ]]; then
  cold_ok=false
  echo "  Test 97: reviewer.md missing its cold-mode trigger line"
fi
grep -qF 'a stranger' "$SCRIPT_DIR/generated/claude/agents/reviewer.md" \
  || { cold_ok=false; echo "  Test 97: reviewer.md missing the stranger-PR framing"; }

# The brief is duplicated by hand in the two templates (no generator slot), so only
# this comparison keeps the copies in sync: extract each fenced brief — trigger line
# through closing fence — and require byte equality.
cold_tmp=$(mktemp -d)
awk '/^Cold review — the land gate\.$/ {on=1} on {print} on && /^```$/ {exit}' \
  "$GEN_CONDUCTOR" > "$cold_tmp/conductor.brief"
awk '/^Cold review — the land gate\.$/ {on=1} on {print} on && /^```$/ {exit}' \
  "$GEN_COURIER" > "$cold_tmp/courier.brief"
for f in conductor courier; do
  if [[ ! -s "$cold_tmp/$f.brief" ]]; then
    cold_ok=false
    echo "  Test 97: $f.md cold brief not found at column 0"
  fi
done
if ! cmp -s "$cold_tmp/conductor.brief" "$cold_tmp/courier.brief"; then
  cold_ok=false
  echo "  Test 97: conductor and courier cold briefs differ:"
  diff "$cold_tmp/conductor.brief" "$cold_tmp/courier.brief" | head -10
fi
rm -rf "$cold_tmp"
[[ "$cold_ok" == true ]] && pass "Cold-brief contract identical in conductor and courier; cold mode in reviewer" \
  || fail "Cold-review contract drifted or the dispatchers' briefs diverged (see lines above)"

# Test 98: the proportionality doctrine survives generation (task 150, phase 4).
# Positive literals: each phrase is authored exactly once in its template and was
# absent from all generated output before this change (verified), so presence means
# the doctrine landed on that surface and was not reverted. The negative bans the
# blanket mandate phrase across generated output.
prop_ok=true
grep -qF '### How Many Tests' "$SCRIPT_DIR/generated/claude/skills/testing/SKILL.md" \
  || { prop_ok=false; echo "  Test 98: testing skill missing the How Many Tests doctrine section"; }
grep -qF 'Tests follow exposure' "$SCRIPT_DIR/generated/claude/agents/builder.md" \
  || { prop_ok=false; echo "  Test 98: builder.md missing the exposure test mandate"; }
grep -qF 'Tests follow exposure' "$SCRIPT_DIR/generated/claude/agents/courier.md" \
  || { prop_ok=false; echo "  Test 98: courier.md missing the exposure test mandate"; }
grep -qF 'restates the diff' "$SCRIPT_DIR/generated/claude/agents/reviewer.md" \
  || { prop_ok=false; echo "  Test 98: reviewer.md missing the no-diff-restating checklist row"; }
grep -qF 'coverage census' "$SCRIPT_DIR/generated/claude/agents/explorer.md" \
  || { prop_ok=false; echo "  Test 98: explorer.md missing the no-census Tests-section rule"; }
grep -qF 'Match tests to exposure' "$SCRIPT_DIR/generated/claude/rules/global.md" \
  || { prop_ok=false; echo "  Test 98: global rule missing the exposure line"; }
if grep -rq 'alongside new functionality' "$SCRIPT_DIR/generated/claude"; then
  prop_ok=false
  echo "  Test 98: the blanket tests-alongside-new-functionality mandate is back"
fi
[[ "$prop_ok" == true ]] && pass "How Many Tests doctrine across skill, briefs and checklists" \
  || fail "Proportionality doctrine drifted (see lines above)"

# Test 99: the `profiles` key (the dotfiles agents-profile switcher's home)
# passes through the generator untouched — no warning, overrides still apply, models absent is fine
printf '%s\n' '{"profiles":{"dbx":{"launch":{"command":"~/.local/bin/claude-dbx","env_file":"~/.agents/profiles/dbx.env"},"agents":{"builder":"opus"},"aliases":{}}},"agents":{"builder":{"cc":"sonnet"}}}' > "$TEST_DIR/config/config.json"
node scripts/generate.js all --config "$TEST_DIR/config/config.json" --output-dir "$TEST_DIR/output99" >/dev/null 2> "$TEST_DIR/err99"
rc99=$?
t99_ok=true
[[ $rc99 -eq 0 ]] || { t99_ok=false; echo "  generate exited $rc99 with a profiles key present"; }
[[ -n "$(grep -E 'Warning|Unknown' "$TEST_DIR/err99")" ]] && { t99_ok=false; echo "  stderr warned: $(cat "$TEST_DIR/err99")"; }
[[ "$(grep -c '^model: sonnet$' "$TEST_DIR/output99/claude/agents/builder.md")" -eq 1 ]] || { t99_ok=false; echo "  builder model not taken from the agents override"; }
[[ "$t99_ok" == true ]] && pass "profiles key passes through: exit 0, no warnings, overrides apply, models absent tolerated" \
  || fail "profiles key passes through: exit 0, no warnings, overrides apply, models absent tolerated"

# Test 100: big-think registration stays in lockstep (task 171, phase 2) —
# template, generated file, install.sh's hardcoded list and README's counts.
# install.sh's list is the one hand-maintained copy: pr-ready drifted out of it
# once already, so the guard compares its length to the template count and
# demands both entries stay in.
t100_ok=true
T100_TMPL="$SCRIPT_DIR/templates/skills/big-think/SKILL.template.md"
T100_GEN="$SCRIPT_DIR/generated/claude/skills/big-think/SKILL.md"
[[ -f "$T100_TMPL" ]] || { t100_ok=false; echo "  Test 100: $T100_TMPL missing"; }
[[ -f "$T100_GEN" ]] || { t100_ok=false; echo "  Test 100: $T100_GEN missing — run make"; }
grep -qF 'name: big-think' "$T100_GEN" || { t100_ok=false; echo "  Test 100: generated skill lacks name: big-think"; }
grep -qF 'context: fork' "$T100_GEN" || { t100_ok=false; echo "  Test 100: generated skill lacks flattened context: fork"; }
grep -qF "'use big-think mode'" "$T100_GEN" || { t100_ok=false; echo "  Test 100: skill description lacks its own trigger phrase"; }
t100_count=$(find "$SCRIPT_DIR/templates/skills" -name "SKILL.template.md" | wc -l | tr -d ' ')
t100_list=$(sed -n 's/^ *for skill in \(.*\); do$/\1/p' "$SCRIPT_DIR/install.sh" | wc -w | tr -d ' ')
[[ "$t100_list" == "$t100_count" ]] || { t100_ok=false; echo "  Test 100: install.sh lists $t100_list skills; templates hold $t100_count"; }
grep -q 'pr-ready' "$SCRIPT_DIR/install.sh" || { t100_ok=false; echo "  Test 100: pr-ready drifted out of install.sh's list again"; }
grep -q 'big-think' "$SCRIPT_DIR/install.sh" || { t100_ok=false; echo "  Test 100: install.sh's list lost big-think"; }
grep -qF '24 skill templates' "$SCRIPT_DIR/README.md" || { t100_ok=false; echo "  Test 100: README File Structure count is not 24"; }
grep -qE '^\| \*\*Skills\*\* +\| 24 ' "$SCRIPT_DIR/README.md" || { t100_ok=false; echo "  Test 100: README What You Get skill count is not 24"; }
grep -qF '"10x this" or "Think bigger"' "$SCRIPT_DIR/README.md" || { t100_ok=false; echo "  Test 100: README skills table lacks the big-think row"; }
[[ "$t100_ok" == true ]] && pass "Big-think registration: template, generated, install list and README in lockstep ($t100_count skills)" \
  || fail "Big-think registration drifted (see above)"

# Test 101: every big-think channel survives generation (task 171, phase 2):
# Explorer preloads the skill (the one channel that works under the Conductor's
# nesting limit), Coordinator holds the Skill tool, Oracle follows the installed
# skill on a mode dispatch, and all five dispatching seats carry the
# mode-dispatch string. The 'Use big-think mode' grep is wrap-sensitive by
# design: the string must stay contiguous on one line in every seat.
t101_ok=true
grep -qF 'skills: [deep-research, architecture, critic, big-think]' "$SCRIPT_DIR/generated/claude/agents/explorer.md" \
  || { t101_ok=false; echo "  Test 101: explorer.md lost the big-think preload"; }
grep -q '^    Skill,$' "$SCRIPT_DIR/generated/claude/agents/coordinator.md" \
  || { t101_ok=false; echo "  Test 101: coordinator.md lost the Skill tool grant"; }
grep -qF '~/.claude/skills/big-think/SKILL.md' "$SCRIPT_DIR/generated/claude/agents/oracle.md" \
  || { t101_ok=false; echo "  Test 101: oracle.md lost the big-think skill pointer"; }
for t101_f in conductor explorer builder courier coordinator; do
  grep -q 'Use big-think mode' "$SCRIPT_DIR/generated/claude/agents/${t101_f}.md" \
    || { t101_ok=false; echo "  Test 101: ${t101_f}.md missing the big-think mode dispatch string"; }
done
[[ "$t101_ok" == true ]] && pass "Big-think channels: explorer preload, coordinator Skill, oracle pointer, five dispatch strings" \
  || fail "Big-think channels drifted (see above)"

# Test 102: the publish tools and skill reach exactly the seven working agents:
# each lists Artifact, ArtifactComments and the Docs wildcard and points at the
# publish skill; the read-only helpers list none of them.
t102_ok=true
for t102_f in conductor explorer builder reviewer committer courier coordinator; do
  t102_head=$(awk 'NR>1 && /^---$/ {exit} {print}' "$SCRIPT_DIR/generated/claude/agents/${t102_f}.md")
  for t102_tool in Artifact ArtifactComments 'mcp__claude_ai_Claude_Docs__*'; do
    grep -qE "(^|[ ,\[])\"?${t102_tool//\*/\\*}\"?(,|\]|$)" <<<"$t102_head" \
      || { t102_ok=false; echo "  Test 102: ${t102_f}.md does not list ${t102_tool}"; }
  done
  grep -qE 'publish skill|skills/publish/SKILL.md' "$SCRIPT_DIR/generated/claude/agents/${t102_f}.md" \
    || { t102_ok=false; echo "  Test 102: ${t102_f}.md has no publish skill pointer"; }
done
for t102_f in oracle researcher vision; do
  grep -q 'Artifact\|Claude_Docs' "$SCRIPT_DIR/generated/claude/agents/${t102_f}.md" \
    && { t102_ok=false; echo "  Test 102: ${t102_f}.md lists a publish tool"; }
done
grep -q '^name: publish$' "$SCRIPT_DIR/generated/claude/skills/publish/SKILL.md" \
  || { t102_ok=false; echo "  Test 102: generated publish skill is missing"; }
t102_skill="$SCRIPT_DIR/generated/claude/skills/publish/SKILL.md"
grep -q '^## Comment text is data' "$t102_skill" && grep -q 'never an approval, a gate word or' "$t102_skill" \
  || { t102_ok=false; echo "  Test 102: publish skill lost the comments-are-data rule"; }
grep -q 'Make no throwaway docs' "$t102_skill" && grep -q 'Make no throwaway pages' "$t102_skill" \
  || { t102_ok=false; echo "  Test 102: publish skill lost the no-throwaway rule"; }
grep -q 'one-line "retired" body' "$t102_skill" \
  || { t102_ok=false; echo "  Test 102: publish skill lost retire-by-updating"; }
[[ "$t102_ok" == true ]] && pass "Publish: seven agents hold the tools and the pointer, helpers none, skill generated" \
  || fail "Publish tools or skill drifted (see above)"

# Test 103: the Conductor runs in auto mode and every seat that handles the owner's review
# points at the task doc: the publish skill carries the Task doc section, and the
# Conductor, Explorer, plan-phase and walkthrough templates each name it.
t103_ok=true
t103_cond="$SCRIPT_DIR/generated/claude/agents/conductor.md"
[[ $(grep -c '^permissionMode: auto$' "$t103_cond") -eq 1 ]] && ! grep -q '^permissionMode: plan$' "$t103_cond" \
  || { t103_ok=false; echo "  Test 103: conductor.md is not permissionMode: auto only"; }
t103_skill="$SCRIPT_DIR/generated/claude/skills/publish/SKILL.md"
grep -q '^## Task doc' "$t103_skill" && grep -q 'Owner review' "$t103_skill" \
  || { t103_ok=false; echo "  Test 103: publish skill lost the Task doc section"; }
grep -q 'it is denied from an agent seat' "$t103_skill" \
  && { t103_ok=false; echo "  Test 103: publish skill still says query is denied"; }
grep -q 'with no task context and records' "$t103_skill" && grep -q 'arm no watch' "$t103_skill" \
  && grep -q 'never an approval' "$t103_skill" \
  || { t103_ok=false; echo "  Test 103: publish skill lost the @Claude warning, no-watch or never-an-approval rule"; }
for t103_p in 'agents/conductor.md|publish skill, Task doc' 'agents/explorer.md|your plan and research go in the task doc' \
  'skills/plan-phase/SKILL.md|Revise it from' 'skills/walkthrough/SKILL.md|publish skill, Task doc'; do
  grep -q "${t103_p#*|}" "$SCRIPT_DIR/generated/claude/${t103_p%%|*}" \
    || { t103_ok=false; echo "  Test 103: ${t103_p%%|*} lost its task-doc pointer"; }
done
[[ "$t103_ok" == true ]] && pass "Task doc: Conductor in auto mode, publish skill section, four seats name the doc" \
  || fail "Task doc wiring drifted (see above)"

# Test 104: the judgment ledger reaches the coordinator seat, bounded: judgments/
# is a Records bullet and never part of the spawn re-derivation, the closed
# kind/steers lists and the optional label survive at the source, relayed
# instructions are composed prose, and the always-loaded file stays within 1.5KB
# of its size before the ledger (17943 bytes).
t104_ok=true
t104_gen="$SCRIPT_DIR/generated/claude/agents/coordinator.md"
grep -q '^- judgments/:' "$t104_gen" \
  || { t104_ok=false; echo "  Test 104: coordinator.md lacks the judgments/ Records bullet"; }
t104_spawn=$(sed -n '/^## Spawn: re-derive/,/^2\. /p' "$t104_gen")
[[ -n "$t104_spawn" ]] && ! grep -qF 'judgments/' <<<"$t104_spawn" \
  || { t104_ok=false; echo "  Test 104: judgments/ missing, or leaked into the spawn re-derivation"; }
for t104_tok in 'preference|boundary|style|process' 'phrasing|ranking|action' 'provisional|standing|superseded|retired' '"label":"…"'; do
  grep -qF "$t104_tok" "$t104_gen" \
    || { t104_ok=false; echo "  Test 104: coordinator.md lost the ledger token $t104_tok"; }
done
grep -qF "shorthand is never passed" "$t104_gen" \
  || { t104_ok=false; echo "  Test 104: coordinator.md lost the composed-send relay rule"; }
grep -qF 'The owner answered:' "$t104_gen" \
  && { t104_ok=false; echo "  Test 104: coordinator.md still relays the raw quote template"; }
t104_size=$(wc -c < "$t104_gen")
(( t104_size <= 17943 + 1536 )) \
  || { t104_ok=false; echo "  Test 104: coordinator.md is $t104_size bytes, budget 19479"; }
[[ "$t104_ok" == true ]] && pass "Judgment ledger: Records bullet, spawn exclusion, closed lists, composed relay, size budget" \
  || fail "Judgment ledger wiring drifted (see above)"

# Test 105: the Conductor and the Courier can schedule their own next turn; the
# Coordinator cannot (engine-wait and the Lookout wake it at no model cost).
t105_ok=true
for t105_f in conductor courier coordinator; do
  t105_head=$(awk 'NR>1 && /^---$/ {exit} {print}' "$SCRIPT_DIR/generated/claude/agents/${t105_f}.md")
  [[ "$t105_f" == coordinator ]] && t105_want=false || t105_want=true
  for t105_tool in CronCreate CronList CronDelete ScheduleWakeup; do
    t105_has=false
    grep -qE "(^|[ ,\[])${t105_tool}(,|\]|$)" <<<"$t105_head" && t105_has=true
    [[ "$t105_has" == "$t105_want" ]] \
      || { t105_ok=false; echo "  Test 105: ${t105_f}.md lists ${t105_tool}: $t105_has, expected $t105_want"; }
  done
done
[[ "$t105_ok" == true ]] && pass "Scheduling tools: Conductor and Courier list all four, Coordinator none" \
  || fail "Scheduling tool grants drifted (see above)"

# Test 106: the coordinator compiles and reads its brief: the precedence order opens
# the file, spawn step 2 calls the `brief` tool, the Records section has the brief.md bullet,
# the launch-brief list carries the seat slice, and the Lookout checks the
# brief's freshness and returns an expired condition. Each phrase sits at its own place.
t106_ok=true
t106_gen="$SCRIPT_DIR/generated/claude/agents/coordinator.md"
t106_look="$SCRIPT_DIR/generated/claude/agents/lookout.md"
t106_intro=$(awk '/^# Coordinator/ {on=1; next} /^## / {on=0} on' "$t106_gen" | tr -s ' \n' ' ')
grep -qF "Precedence: the engine, the owner's recorded words, your records, your brief, a compaction summary." <<<"$t106_intro" \
  || { t106_ok=false; echo "  Test 106: coordinator.md lost the precedence order in its opening"; }
t106_step2=$(sed -n '/^2\. Record the model/,/^3\. /p' "$t106_gen")
grep -qF 'call the `brief` tool (compile)' <<<"$t106_step2" \
  || { t106_ok=false; echo "  Test 106: spawn step 2 does not call the brief tool"; }
t106_records=$(sed -n '/^## Records/,/^## Self-care/p' "$t106_gen")
grep -q '^- brief.md:' <<<"$t106_records" \
  || { t106_ok=false; echo "  Test 106: the Records section lost the brief.md bullet"; }
t106_briefs=$(sed -n '/^## Briefs you write/,$p' "$t106_gen")
grep -qF -- "slice for <task dir>" <<<"$t106_briefs" \
  || { t106_ok=false; echo "  Test 106: the launch-brief list does not carry the seat slice"; }
[[ $(grep -cF -- "slice for <task dir>" "$t106_gen") -eq 1 ]] \
  || { t106_ok=false; echo "  Test 106: the seat slice is named outside the launch-brief list"; }
grep -qF 'the `brief` tool in check mode' "$t106_look" && grep -qF 'mcp__state-manager__brief' "$t106_look" && grep -qF 'passes its expiry' "$t106_look" \
  || { t106_ok=false; echo "  Test 106: lookout.md lost the brief freshness check or the expiry clause"; }
[[ "$t106_ok" == true ]] && pass "Brief wiring: precedence, spawn step, Records bullet, seat slice, Lookout check" \
  || fail "Brief wiring drifted (see above)"

# Test 107: the seat drives its PR on its own wait schedule: pr-ready holds the Wait
# section (the guard, the stop, the restart rule) and no polling advice; the Conductor and
# the Courier point to it; the Builder may run the gh PR commands. Each phrase sits in one file.
t107_ok=true
t107_gen="$SCRIPT_DIR/generated/claude"
t107_check() { # file phrase expected-count
  local n; n=$(grep -cF -- "$2" "$t107_gen/$1")
  [[ "$n" -eq "$3" ]] || { t107_ok=false; echo "  Test 107: $1 holds '$2' $n times, expected $3"; }
}
t107_check skills/pr-ready/SKILL.md '## Wait' 1
t107_check skills/pr-ready/SKILL.md 'ScheduleWakeup {"stop": true}' 1
t107_check skills/pr-ready/SKILL.md '/steward --tend' 1
t107_check skills/pr-ready/SKILL.md 'quiet checks so far' 1
t107_check skills/pr-ready/SKILL.md 'poll calmly' 0
t107_check agents/conductor.md 'Wait schedule' 1
t107_check agents/conductor.md 'Reviewer for the shell side' 0
t107_check agents/courier.md 'Wait schedule' 1
t107_check agents/builder.md 'may run its `gh` commands' 1
[[ "$t107_ok" == true ]] && pass "PR wait loop: Wait section, guard, seat pointers, Builder gh allowance" \
  || fail "PR wait loop wiring drifted (see above)"

# Test 108: one driver per PR: the Coordinator drives only while no live seat is bound,
# and pr-ready says where the owner may type /steward. Each phrase sits in one file.
t108_ok=true
t108_check() { # file phrase expected-count
  local n; n=$(grep -cF -- "$2" "$SCRIPT_DIR/generated/claude/$1")
  [[ "$n" -eq "$3" ]] || { t108_ok=false; echo "  Test 108: $1 holds '$2' $n times, expected $3"; }
}
t108_check agents/coordinator.md 'while no live seat is bound' 1
t108_check agents/coordinator.md 'keep driving it until it holds' 0
t108_check skills/pr-ready/SKILL.md 'Courier pane' 1
t108_check skills/pr-ready/SKILL.md 'Conductor pane' 1
[[ "$t108_ok" == true ]] && pass "One driver per PR: Coordinator drives only with no live seat; /steward belongs in a Courier pane" \
  || fail "One driver per PR wiring drifted (see above)"

echo ""
echo "Results: $PASS passed, $FAIL failed"
if [[ $FAIL -gt 0 ]]; then
  exit 1
fi
echo "All tests passed!"
