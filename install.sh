#!/bin/zsh
#
# Agentic Coding Framework - Install/Uninstall Script
#
# Installs:
# - Custom Agents (workflow modes with tool restrictions and handoffs)
# - Agent Skills (auto-activated specialized capabilities)
#
# For Claude Code
#
# Usage:
#   make                  # Generate output files first
#   ./install.sh          # Install agents and skills
#   ./install.sh uninstall  # Uninstall
#

set -e

# Configuration
SCRIPT_DIR="${0:A:h}"

# Optional prefix for test isolation (redirects all target paths)
HOME_DIR="${INSTALL_PREFIX:-}$HOME"

# Target directories
CLAUDE_SKILLS_TARGET_DIR="$HOME_DIR/.claude/skills"

# Agent and rule target directories
CLAUDE_COMMANDS_DIR="$HOME_DIR/.claude/commands"
CLAUDE_AGENTS_DIR="$HOME_DIR/.claude/agents"
CLAUDE_RULES_DIR="$HOME_DIR/.claude/rules"
CLAUDE_HOOKS_DIR="$HOME_DIR/.claude/hooks"

# Owned files: install.sh copies agents/*.md to ~/.claude/agents/, the
# hooks/*.sh stubs to ~/.claude/hooks/, and skills/ to ~/.claude/skills/. Earlier
# stubs are moved to the trash by retire_hook_stubs. `a doctor` compares
# installed files against these source directories for drift detection.
# Files NOT owned by install.sh (runtime artifacts in ~/.claude/):
# .policy_cache.json, logs/, notify-input-required.sh, claude-ai-connectors/

# AGENTS user configuration directory
AGENTS_USER_DIR="$HOME_DIR/.agents"
AGENTS_CONFIG_FILE="$AGENTS_USER_DIR/config.json"
AGENTS_DEFAULT_CONFIG="$SCRIPT_DIR/defaults/config.json"
MANIFEST_FILE="$AGENTS_USER_DIR/manifest.txt"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Helper functions
info() { echo "${BLUE}ℹ${NC} $1"; }
success() { echo "${GREEN}✓${NC} $1"; }
warn() { echo "${YELLOW}⚠${NC} $1"; }
error() { echo "${RED}✗${NC} $1"; exit 1; }

# Copy a directory tree, appending each destination to MANIFEST_LINES.
# Tracks changes in CHANGED_FILES array (only files with content differences).
# Usage: copy_tree <src_dir> <dest_dir>
copy_tree() {
    local src="$1" dest="$2"
    [[ -d "$src" ]] || return 0

    # Create destination root with explicit error handling
    if ! mkdir -p "$dest"; then
        error "Failed to create directory: $dest"
    fi

    while IFS= read -r file; do
        local rel="${file#$src/}"
        local dest_file="$dest/$rel"
        local dest_dir="$(dirname "$dest_file")"

        # Create subdirectory with explicit error handling
        if ! mkdir -p "$dest_dir"; then
            error "Failed to create directory: $dest_dir"
        fi

        # Verify directory exists before copy (catches silent mkdir failures)
        if [[ ! -d "$dest_dir" ]]; then
            error "Directory does not exist after mkdir: $dest_dir"
        fi

        if [[ -f "$dest_file" ]]; then
            if ! diff -q "$file" "$dest_file" > /dev/null 2>&1; then
                CHANGED_FILES+=("$dest_file")
            fi
        fi

        cp "$file" "$dest_file"
        MANIFEST_LINES+=("$dest_file")
    done < <(find "$src" -type f | sort)
}

# Write manifest after all copies succeed
write_manifest() {
    mkdir -p "$AGENTS_USER_DIR"
    {
        echo "# Installed by AGENTS framework — do not edit"
        echo "# Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
        printf '%s\n' "${MANIFEST_LINES[@]}"
    } > "$MANIFEST_FILE"
}

# Move installed copies of earlier hook stubs (exact names from
# scripts/lib/adapter/claude-code/install.js RETIRED_FILES) to the trash, never deleting them.
# Runs before cleanup_stale_files, which would otherwise rm them via the old
# manifest. Other files in ~/.claude/hooks are never touched.
retire_hook_stubs() {
    local names name src dest base n settings="$HOME_DIR/.claude/settings.json"
    local day="$(date -u +%Y-%m-%d)"
    names="$(node -p 'require(process.argv[1]).RETIRED_FILES.join("\n")' "$SCRIPT_DIR/scripts/lib/adapter/claude-code/install.js")" || return 1
    for name in ${(f)names}; do
        src="$CLAUDE_HOOKS_DIR/$name"
        [[ -e "$src" || -L "$src" ]] || continue
        base="$AGENTS_USER_DIR/trash/$day/claude-hooks"
        mkdir -p "$base"
        dest="$base/$name"
        n=2
        while [[ -e "$dest" || -L "$dest" ]]; do dest="$base/$name-$n"; n=$((n + 1)); done
        mv "$src" "$dest"
        echo "retired ~${src#$HOME_DIR} -> ~${dest#$HOME_DIR}"
        if [[ -f "$settings" ]] && grep -qF "/.claude/hooks/$name" "$settings"; then
            warn "~/.claude/settings.json still registers $name; run ./install.sh --hooks"
        fi
    done
}

# Remove well-known files that were installed by older framework versions but
# are no longer generated. This handles orphans that predate manifest tracking
# or were installed before the file was removed from the framework.
cleanup_known_orphans() {
    # Worker agent was removed in April 2026. Files may exist from installs
    # that ran before manifest tracking or before the worker was deleted.
    local orphans=(
        "$CLAUDE_AGENTS_DIR/worker.md"
    )

    local removed_any=0
    for file in "${orphans[@]}"; do
        if [[ -f "$file" ]]; then
            [[ $removed_any -eq 0 ]] && { echo ""; info "Removing known orphaned files:"; }
            rm "$file"
            rmdir "$(dirname "$file")" 2>/dev/null || true
            local short="${file#$HOME_DIR/}"
            success "Removed: ~/$short"
            removed_any=1
        fi
    done
}

# Remove files from previous install that are no longer in the new manifest.
# Must be called BEFORE write_manifest() overwrites the old manifest.
cleanup_stale_files() {
    [[ -f "$MANIFEST_FILE" ]] || return 0  # No previous install

    local stale=()
    while IFS= read -r line; do
        [[ "$line" =~ ^#.*$ || -z "$line" ]] && continue  # Skip comments/blanks

        # Check if this file is in the new manifest
        local found=0
        for new_file in "${MANIFEST_LINES[@]}"; do
            if [[ "$line" == "$new_file" ]]; then
                found=1
                break
            fi
        done

        # If not found in new manifest and file exists, it's stale
        if [[ $found -eq 0 && -f "$line" ]]; then
            stale+=("$line")
        fi
    done < "$MANIFEST_FILE"

    if [[ ${#stale[@]} -gt 0 ]]; then
        echo ""
        info "Removing stale files from previous install:"
        for file in "${stale[@]}"; do
            rm "$file"
            rmdir "$(dirname "$file")" 2>/dev/null || true
            local short="${file#$HOME_DIR/}"
            success "Removed: ~/$short"
        done
    fi
}

# Remove existing symlinks that point into our repo (migration from pre-manifest installs)
# Includes both generated/ (current) and .github/ (legacy) paths
migrate_symlinks_to_copies() {
    local dirs=("$CLAUDE_AGENTS_DIR" "$CLAUDE_SKILLS_TARGET_DIR" "$CLAUDE_RULES_DIR")

    for dir in "${dirs[@]}"; do
        [[ -d "$dir" ]] || continue
        for item in "$dir"/*(N); do
            [[ -L "$item" ]] || continue
            local target=$(readlink "$item")
            # Remove symlinks pointing anywhere in the AGENTS repo (covers generated/, .github/, etc.)
            if [[ "$target" == "$SCRIPT_DIR"* ]]; then
                rm "$item"
                info "Migrated symlink → copy: $(basename "$item")"
            fi
        done
    done
}

# Clean up empty directories left behind after uninstall
cleanup_empty_dirs() {
    local dirs=("$CLAUDE_AGENTS_DIR" "$CLAUDE_SKILLS_TARGET_DIR" "$CLAUDE_RULES_DIR")
    for dir in "${dirs[@]}"; do
        find "$dir" -type d -empty -delete 2>/dev/null || true
        rmdir "$dir" 2>/dev/null || true
    done
}

# Create symlink, backing up existing files (used only for shell helpers)
# Returns 0 if link created, 1 if already correct
link_file() {
    local src="$1" dest="$2" name="${3:-$(basename "$src")}"

    if [[ -L "$dest" ]]; then
        [[ "$(readlink "$dest")" == "$src" ]] && return 1  # Already correct
        rm "$dest"
    elif [[ -e "$dest" ]]; then
        warn "Backing up: $name → $name.backup"
        mv "$dest" "$dest.backup"
    fi

    ln -s "$src" "$dest"
    return 0
}

# Remove symlink if it points to our source (used only for shell helpers + legacy uninstall)
# Returns 0 if removed, 1 if not ours
unlink_if_ours() {
    local src="$1" dest="$2"
    [[ -L "$dest" && "$(readlink "$dest")" == "$src" ]] && rm "$dest" && return 0
    return 1
}

# Configure global gitignore to exclude .tasks/ and .claude/agent-memory/
configure_global_gitignore() {
    # Patterns to add to the user's global gitignore
    local patterns=(".tasks/" ".claude/agent-memory/")
    local comments=(
        "# Agent task state (personal session context)"
        "# Agent memory (personal, not shared via git)"
    )

    # Get global gitignore path, or set default if not configured
    local gitignore_global=$(git config --global core.excludesFile)

    if [[ -z "$gitignore_global" ]]; then
        # No global gitignore configured, use default location
        gitignore_global="$HOME/.gitignore_global"
        git config --global core.excludesFile "$gitignore_global"
        info "Configured global gitignore: $gitignore_global"
    fi

    # Expand tilde if present
    gitignore_global="${gitignore_global/#\~/$HOME}"

    # Create the file if it doesn't exist
    if [[ ! -f "$gitignore_global" ]]; then
        touch "$gitignore_global"
    fi

    # Add each pattern if not already present
    local added=0
    local i
    for ((i = 1; i <= ${#patterns[@]}; i++)); do
        if grep -Fxq "${patterns[$i]}" "$gitignore_global" 2>/dev/null; then
            continue  # Already exists
        fi
        echo "" >> "$gitignore_global"
        echo "${comments[$i]}" >> "$gitignore_global"
        echo "${patterns[$i]}" >> "$gitignore_global"
        added=1
    done

    [[ $added -eq 1 ]] && return 0 || return 1
}

# Remove .tasks/ and .claude/agent-memory/ from global gitignore
unconfigure_global_gitignore() {
    local patterns=(".tasks/" ".claude/agent-memory/")
    local comments=(
        "# Agent task state (personal session context)"
        "# Agent memory (personal, not shared via git)"
    )
    local gitignore_global=$(git config --global core.excludesFile)

    [[ -z "$gitignore_global" ]] && return 1
    gitignore_global="${gitignore_global/#\~/$HOME}"
    [[ ! -f "$gitignore_global" ]] && return 1

    # Resolve symlinks for sed compatibility (macOS sed -i doesn't work on symlinks)
    if [[ -L "$gitignore_global" ]]; then
        gitignore_global=$(readlink -f "$gitignore_global" 2>/dev/null || greadlink -f "$gitignore_global" 2>/dev/null || echo "$gitignore_global")
    fi

    local removed=0
    local i
    for ((i = 1; i <= ${#patterns[@]}; i++)); do
        if grep -Fxq "${patterns[$i]}" "$gitignore_global" 2>/dev/null; then
            sed -i.bak "/${comments[$i]//\//\\/}/d" "$gitignore_global"
            sed -i.bak '\|'"${patterns[$i]}"'|d' "$gitignore_global"
            rm "${gitignore_global}.bak" 2>/dev/null || true
            removed=1
        fi
    done

    # Also remove legacy Copilot comment (backward compat)
    if grep -q "# Copilot task state (personal session context)" "$gitignore_global" 2>/dev/null; then
        sed -i.bak '/# Copilot task state (personal session context)/d' "$gitignore_global"
        rm "${gitignore_global}.bak" 2>/dev/null || true
    fi

    [[ $removed -eq 1 ]] && return 0 || return 1
}

# Verify all expected generated files exist (must run 'make' first)
check_generated_files() {
    local missing=()

    # CC agents (9 files)
    for agent in builder committer conductor coordinator explorer courier oracle researcher reviewer; do
        [[ -f "$SCRIPT_DIR/generated/claude/agents/${agent}.md" ]] || missing+=("generated/claude/agents/${agent}.md")
    done

    # CC skills (24 directories)
    for skill in architecture bdd big-think build-phase clarify consolidate-task critic debug deep-research design documentation handoff makefile mentor phase-review plan-phase power-ui pr-ready publish security-review session-checkpoint tech-debt testing walkthrough; do
        [[ -f "$SCRIPT_DIR/generated/claude/skills/${skill}/SKILL.md" ]] || missing+=("generated/claude/skills/${skill}/SKILL.md")
    done

    # CC rules (4 files)
    for rule in global python terminal typescript; do
        [[ -f "$SCRIPT_DIR/generated/claude/rules/${rule}.md" ]] || missing+=("generated/claude/rules/${rule}.md")
    done

    if [[ ${#missing[@]} -gt 0 ]]; then
        echo "${RED}✗${NC} Required generated files not found. Run 'make' before install.sh."
        echo "  Missing: $(IFS=', '; echo "${missing[*]}")"
        exit 1
    fi
}

# Verify the static (non-generated) hook scripts shipped in hooks/ exist.
# Sibling check to check_generated_files() — hooks/ is a static source
# directory, not part of the generator output, so it does not belong inside
# that function's generated/ tree enumeration.
check_hooks_scripts() {
    for script in session-register.sh session-end.sh notification.sh prompt-submit.sh; do
        [[ -f "$SCRIPT_DIR/hooks/$script" ]] || \
            error "Required hook script not found: hooks/$script"
    done
}

# Show what will be installed
show_files() {
    info "Installing Claude Code agents, skills, and rules..."
}

# Install default config if not present
install_config() {
    mkdir -p "$AGENTS_USER_DIR"

    if [[ ! -f "$AGENTS_CONFIG_FILE" ]]; then
        if [[ -f "$AGENTS_DEFAULT_CONFIG" ]]; then
            cp "$AGENTS_DEFAULT_CONFIG" "$AGENTS_CONFIG_FILE"
            success "Created default config: $AGENTS_CONFIG_FILE"
        else
            warn "Default config not found: $AGENTS_DEFAULT_CONFIG"
        fi
    fi

    # Migrate: restructure legacy keys and add any new fields from defaults
    if [[ -f "$AGENTS_CONFIG_FILE" && -f "$AGENTS_DEFAULT_CONFIG" ]]; then
        node "$SCRIPT_DIR/scripts/migrate-config.js" "$AGENTS_CONFIG_FILE" "$AGENTS_DEFAULT_CONFIG" 2>/dev/null | while IFS= read -r field; do
            [[ -n "$field" ]] || continue
            if [[ "$field" == "moved "* ]]; then
                info "Moved ${field#moved } in config"
            else
                info "Added $field field to config"
            fi
        done
    fi

    # Always return 0 - config existing is not an error
    return 0
}

# Snapshot the engine and read what the helper reports. Under INSTALL_PREFIX no
# dependency tree is ever built, so the helper repoints `current` regardless.
run_snapshot() {
    local snap_args=(--src "$SCRIPT_DIR" --home "$HOME_DIR")
    [[ -n "$INSTALL_PREFIX" ]] && snap_args+=(--no-deps-check)
    local snap_out
    snap_out=$("${ENGINE_NODE[@]}" "$SCRIPT_DIR/scripts/install-snapshot.js" "${snap_args[@]}")
    SNAP_NAME=$(echo "$snap_out" | awk 'NR==1{print $2}')
    SNAP_STATE=$(echo "$snap_out" | awk 'NR==1{gsub(/[()]/,"",$3); print $3}')
    SNAP_NODE=$(echo "$snap_out" | sed -n 's/^node -> \(.*\) (v[^)]*)$/\1/p')
    SNAP_DEPS=$(echo "$snap_out" | sed -n 's/^deps \(.*\)$/\1/p')
    SNAP_PRUNE_ERR=$(echo "$snap_out" | sed -n 's/^prune failed \(.*\)$/\1/p')
    SNAP_ACTIVE=false
    if [[ -n "$(echo "$snap_out" | sed -n 's/^current -> \(.*\)$/\1/p')" ]]; then SNAP_ACTIVE=true; fi
    SNAP_PRUNED=$(( SNAP_PRUNED + $(echo "$snap_out" | sed -n '/^pruned deps /p' | wc -l | tr -d ' ') ))
}

# Resolve the node the engine records: install-snapshot.js repoints
# ~/.agents/bin/node at its own process.execPath, so running it through the
# repo's mise pin (mise.toml) records the committed node instead of whatever
# the invoking shell resolved. Without mise the fallback to the ambient node
# is silent; with mise present but unable to honor the pin (fresh clone
# before `mise trust`, missing version with no network) it warns. Either way
# the summary's node line keeps the fallback visible. The probe lets mise
# auto-install a missing pin (auto_install) — its stdout is discarded, its
# stderr (progress, warnings) stays visible.
resolve_engine_node() {
    ENGINE_NODE=(node)
    command -v mise >/dev/null 2>&1 || return 0
    if mise x -C "$SCRIPT_DIR" -- node --version >/dev/null; then
        ENGINE_NODE=(mise x -C "$SCRIPT_DIR" -- node)
    else
        warn "mise cannot honor $SCRIPT_DIR/mise.toml; recording the ambient node instead"
    fi
}

# Build the shared dependency tree for the snapshot's lockfile hash when it is
# absent: ~/.agents/bin/deps/<hash>/node_modules, from `npm ci --omit=dev` under
# the recorded node, in a build dir that is renamed into place whole. Never
# fatal: the outcome goes to DEPS_LINE for the summary and the install goes on.
install_deps() {
    if [[ -n "$INSTALL_PREFIX" ]]; then
        DEPS_LINE="not built (INSTALL_PREFIX is set)"
        return 0
    fi
    if [[ -z "$SNAP_DEPS" ]]; then
        DEPS_LINE="unknown (the snapshot step printed no deps line)"
        return 0
    fi
    if [[ "$SNAP_DEPS" == "none" ]]; then
        DEPS_LINE="none (no package-lock.json)"
        return 0
    fi
    local dir="$AGENTS_USER_DIR/bin/deps/$SNAP_DEPS"
    local short="~/.agents/bin/deps/${SNAP_DEPS[1,12]}"
    local tmp="$AGENTS_USER_DIR/bin/deps/.tmp-$SNAP_DEPS-$$"
    local rc=0
    if [[ -d "$dir/node_modules" ]]; then
        DEPS_LINE="$short (present)"
        return 0
    fi
    if [[ -e "$dir" ]]; then
        DEPS_LINE="$short (failed: $dir has no node_modules; move it aside and re-run)"
        return 0
    fi
    if ! mkdir -p "$tmp" || ! cp "$SCRIPT_DIR/package.json" "$SCRIPT_DIR/package-lock.json" "$tmp/"; then
        rm -rf "$tmp"
        DEPS_LINE="$short (failed: cannot prepare the build dir)"
        return 0
    fi
    (cd "$tmp" && PATH="$AGENTS_USER_DIR/bin:$PATH" npm ci --omit=dev --loglevel=error --no-audit --no-fund) || rc=$?
    if [[ $rc -ne 0 ]]; then
        rm -rf "$tmp"
        DEPS_LINE="$short (failed: npm ci exit $rc)"
    elif [[ ! -d "$tmp/node_modules" ]]; then
        rm -rf "$tmp"
        DEPS_LINE="$short (failed: npm ci left no node_modules)"
    elif [[ -d "$dir/node_modules" ]]; then
        rm -rf "$tmp"
        DEPS_LINE="$short (present)"
    elif mv "$tmp" "$dir"; then
        DEPS_LINE="$short (built)"
    else
        rm -rf "$tmp"
        DEPS_LINE="$short (failed: cannot move the build into place)"
    fi
    return 0
}

# Install: Generate with user config, copy to target directories
install() {
    info "Installing Agentic Coding Framework..."
    info "Source: $SCRIPT_DIR"
    show_files
    check_generated_files
    check_hooks_scripts

    # Ensure ~/.agents/config.json exists BEFORE config resolution
    install_config

    local tmp_dir=$(mktemp -d)

    # Determine config: user's if exists, else repo defaults
    local config_file="$AGENTS_CONFIG_FILE"
    [[ -f "$config_file" ]] || config_file="$AGENTS_DEFAULT_CONFIG"

    # Generate with user config to temp dir
    node "$SCRIPT_DIR/scripts/generate.js" all \
        --config "$config_file" \
        --source "$SCRIPT_DIR/templates" \
        --output-dir "$tmp_dir" > /dev/null

    # Freeze the engine into ~/.agents/bin/<name>, build its dependency tree,
    # repoint `current` once the tree is there, refresh the `a` shim. Done after
    # generation succeeded and before any hook stub lands on disk, so a stub
    # never points at an engine that is not there yet.
    resolve_engine_node
    SNAP_PRUNED=0
    run_snapshot
    install_deps
    if [[ "$SNAP_ACTIVE" != "true" && -n "$SNAP_DEPS" && -d "$AGENTS_USER_DIR/bin/deps/$SNAP_DEPS/node_modules" ]]; then
        run_snapshot
    fi

    # The away watcher's launchd job ships with the install (owner-run by
    # construction): the plist runs the installed watcher shim. The step
    # respects $HOME_DIR, skips fixture roots, and never touches the live
    # launchd from an isolated install — a load failure is recorded, not
    # fatal; the next install retries.
    "${ENGINE_NODE[@]}" "$SCRIPT_DIR/scripts/bin/watcher" --install-plist --home "$HOME_DIR"

    # The maintenance family's second launchd job ships the same way: one
    # `a doctor --clean` a day at local noon (a missed calendar tick runs
    # once on wake), the worktree teardowns first on every path the one
    # removal rule lets go. Same isolation contract as the watcher step.
    "${ENGINE_NODE[@]}" "$SCRIPT_DIR/scripts/install-maintenance.js" --home "$HOME_DIR"

    # Remove existing symlinks that point into our generated/ dir (migration)
    migrate_symlinks_to_copies

    # Copy generated files to target directories
    MANIFEST_LINES=()
    CHANGED_FILES=()
    copy_tree "$tmp_dir/claude/agents"         "$CLAUDE_AGENTS_DIR"
    copy_tree "$SCRIPT_DIR/templates/agents/memory"  "$CLAUDE_AGENTS_DIR/memory"
    copy_tree "$tmp_dir/claude/skills"         "$CLAUDE_SKILLS_TARGET_DIR"
    copy_tree "$tmp_dir/claude/rules"          "$CLAUDE_RULES_DIR"
    copy_tree "$SCRIPT_DIR/hooks"              "$CLAUDE_HOOKS_DIR"
    chmod +x "$CLAUDE_HOOKS_DIR"/*.sh
    retire_hook_stubs

    # Count installed files by category, captured immediately after the
    # copy_tree calls above and read from tmp_dir (the freshly generated
    # source), not the shared destination dirs. All three destination dirs are
    # shared with other tools/the user (e.g. the user's own rules live in
    # ~/.claude/rules/), so a destination scan would count foreign files as if
    # this framework installed them. Reading right here also decouples the
    # counts from tmp_dir's lifetime — they no longer depend on tmp_dir still
    # existing by the time the summary is printed near the end of this function.
    CC_AGENTS=$(find "$tmp_dir/claude/agents" -name "*.md" 2>/dev/null | wc -l | tr -d ' ')
    CC_SKILLS=$(find "$tmp_dir/claude/skills" -name "SKILL.md" 2>/dev/null | wc -l | tr -d ' ')
    CC_RULES=$(find "$tmp_dir/claude/rules" -name "*.md" 2>/dev/null | wc -l | tr -d ' ')
    CC_HOOKS=$(find "$SCRIPT_DIR/hooks" -name "*.sh" 2>/dev/null | wc -l | tr -d ' ')

    # Remove known orphaned files from older framework versions
    cleanup_known_orphans

    # Remove files from previous install that are no longer tracked
    cleanup_stale_files

    # Write manifest only after all copies succeed
    write_manifest

    # Report changed files
    if [[ ${#CHANGED_FILES[@]} -gt 0 ]]; then
        echo ""
        info "Updated files:"
        for changed in "${CHANGED_FILES[@]}"; do
            # Show short path relative to home
            local short="${changed#$HOME_DIR/}"
            success "~/$short"
        done
    fi

    # Configure global gitignore (skip in test-isolation mode)
    if [[ -z "$INSTALL_PREFIX" ]]; then
        if configure_global_gitignore; then
            success "Added global gitignore patterns (.tasks/, .claude/agent-memory/)"
        fi
    fi

    # Clean up temp dir
    rm -rf "$tmp_dir"
}

# Uninstall: Remove installed files via manifest
uninstall() {
    info "Uninstalling Agentic Coding Framework..."

    if [[ ! -f "$MANIFEST_FILE" ]]; then
        # Fallback: try legacy symlink-based uninstall for migration
        warn "No manifest found. Attempting legacy symlink removal..."
        uninstall_legacy_symlinks
        return
    fi

    local removed=0
    while IFS= read -r line; do
        [[ "$line" =~ ^#.*$ || -z "$line" ]] && continue  # Skip comments/blanks
        if [[ -f "$line" ]]; then
            rm "$line"
            success "Removed: $line"
            removed=$((removed + 1))
        fi
    done < "$MANIFEST_FILE"

    rm "$MANIFEST_FILE"

    # Remove the `a` CLI link that install creates (only if it points at us)
    if unlink_if_ours "$SCRIPT_DIR/scripts/bin/a" "$HOME_DIR/.local/bin/a"; then
        success "Removed: a link"
    fi
    if [[ -f "$HOME_DIR/.local/bin/a" && ! -L "$HOME_DIR/.local/bin/a" ]] && grep -q "agents-a-shim" "$HOME_DIR/.local/bin/a"; then
        rm "$HOME_DIR/.local/bin/a"
        success "Removed: a shim"
    fi
    local agents_bin="$HOME_DIR/.agents/bin"
    for link in current checkout node; do
        if [[ -L "$agents_bin/$link" ]]; then
            rm "$agents_bin/$link"
            success "Removed: ~/.agents/bin/$link"
        fi
    done
    if [[ -d "$agents_bin" ]]; then
        local snap_count=$(find "$agents_bin" -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ')
        info "Kept $snap_count snapshot directories in ~/.agents/bin/ (remove by hand)"
    fi

    # Clean up empty directories left behind
    cleanup_empty_dirs

    # Gitignore (skip in test-isolation mode)
    if [[ -z "$INSTALL_PREFIX" ]]; then
        if unconfigure_global_gitignore; then
            success "Removed global gitignore patterns (.tasks/, .claude/agent-memory/)"
        fi
    fi

    echo ""
    success "Uninstallation complete! Removed $removed files."
}

# Legacy support: remove symlinks from pre-manifest installs
uninstall_legacy_symlinks() {
    local removed=0

    for dir in "$CLAUDE_AGENTS_DIR" "$CLAUDE_SKILLS_TARGET_DIR" "$CLAUDE_RULES_DIR"; do
        [[ -d "$dir" ]] || continue
        for item in "$dir"/*(N); do
            [[ -L "$item" ]] || continue
            local target=$(readlink "$item")
            # Remove symlinks pointing anywhere in the AGENTS repo (covers generated/, .github/, etc.)
            if [[ "$target" == "$SCRIPT_DIR"* ]]; then
                rm "$item"
                success "Removed legacy symlink: $item"
                removed=$((removed + 1))
            fi
        done
    done

    # Old slash commands cleanup
    if [[ -d "$CLAUDE_COMMANDS_DIR" ]]; then
        rm -f "$CLAUDE_COMMANDS_DIR"/*.md
        rmdir "$CLAUDE_COMMANDS_DIR" 2>/dev/null || true
    fi

    # Gitignore (skip in test-isolation mode)
    if [[ -z "$INSTALL_PREFIX" ]]; then
        if unconfigure_global_gitignore; then
            success "Removed global gitignore patterns (.tasks/, .claude/agent-memory/)"
        fi
    fi

    echo ""
    success "Legacy uninstallation complete! Removed $removed symlinks."
}

# Install shell helpers for agent switching (symlinks to ~/.local/bin)
install_helpers() {
    local bin_dir="$HOME_DIR/.local/bin"
    local src_dir="$SCRIPT_DIR/scripts/bin"

    if [[ ! -d "$src_dir" ]]; then
        error "scripts/bin/ not found. Are you running from the repo root?"
    fi

    info "Installing agent shell helpers to $bin_dir..."
    mkdir -p "$bin_dir"

    local count=0
    for src in "$src_dir"/a-*; do
        [[ -f "$src" ]] || continue
        local name=$(basename "$src")
        if link_file "$src" "$bin_dir/$name" "$name"; then
            success "Linked helper: $name"
            count=$((count + 1))
        fi
    done

    # The pane tools (pane-send, task-probe), the coordinator's poll (engine-wait),
    # its brief compiler (brief), its away safety net (watcher) and its checked status writer (status-feed)
    # are not a-* launch shims; install.sh writes
    # helper shims for them (same mechanism as the 'a' shim) so they run the
    # installed snapshot's engine code, never the checkout's.
    for name in pane-send task-probe engine-wait watcher status-feed brief; do
        if [[ -f "$bin_dir/$name" ]] && grep -q "agents-helper-shim" "$bin_dir/$name"; then
            info "$name: installed by ./install.sh (helper shim)"
        else
            warn "$name is not installed; run ./install.sh"
        fi
    done

    # The 'a' CLI is not matched by the a-* glob; install.sh writes a shim for it.
    if [[ -f "$bin_dir/a" ]] && grep -q "agents-a-shim" "$bin_dir/a"; then
        info "a: installed by ./install.sh (shim)"
    else
        warn "a is not installed; run ./install.sh"
    fi

    echo ""
    success "Installed $count shell helpers"

    # Check if ~/.local/bin is in PATH
    case ":$PATH:" in
        *":$HOME/.local/bin:"*) ;;
        *)
            echo ""
            warn "~/.local/bin is not in your PATH"
            info "Add to your shell rc file:"
            echo '  export PATH="$HOME/.local/bin:$PATH"'
            echo ""
            info "For fish shell:"
            echo '  fish_add_path ~/.local/bin'
            ;;
    esac
}

# Remove shell helper symlinks from ~/.local/bin
uninstall_helpers() {
    local bin_dir="$HOME_DIR/.local/bin"
    local src_dir="$SCRIPT_DIR/scripts/bin"

    info "Removing agent shell helpers from $bin_dir..."

    local count=0
    for src in "$src_dir"/a-*; do
        [[ -f "$src" ]] || continue
        local name=$(basename "$src")
        if unlink_if_ours "$src" "$bin_dir/$name"; then
            success "Removed helper: $name"
            count=$((count + 1))
        fi
    done

    # The pane tools, the coordinator's poll and its away watcher install as helper shims; remove them by marker.
    for name in pane-send task-probe engine-wait watcher status-feed brief; do
        if [[ -f "$bin_dir/$name" && ! -L "$bin_dir/$name" ]] && grep -q "agents-helper-shim" "$bin_dir/$name"; then
            rm "$bin_dir/$name"
            success "Removed helper: $name"
            count=$((count + 1))
        fi
    done

    # The 'a' CLI is not matched by the a-* glob — remove it explicitly
    if [[ -f "$src_dir/a" ]]; then
        if unlink_if_ours "$src_dir/a" "$bin_dir/a"; then
            success "Removed helper: a"
            count=$((count + 1))
        fi
    fi

    echo ""
    success "Removed $count shell helpers"
}

# Install global session hooks into ~/.claude/settings.json.
# Shows the diff and asks for consent before writing; settings.json is backed
# up first. Registers the two never-refusing hooks and removes the retired
# AGENTS entries; foreign hooks and per-agent frontmatter hooks are untouched.
install_global_hooks() {
    echo ""
    info "Configuring global session hooks in ~/.claude/settings.json..."
    local hooks_args=()
    [[ "$FORCE_FLAG" == "true" ]] && hooks_args=(--force)
    local hooks_log=$(mktemp)
    local hooks_rc=0
    node "$SCRIPT_DIR/scripts/lib/adapter/claude-code/install.js" --home "$HOME_DIR" "${hooks_args[@]}" | tee "$hooks_log"
    hooks_rc=${pipestatus[1]}
    if [[ $hooks_rc -ne 0 ]]; then
        HOOKS_OUTCOME="failed"
    elif grep -q "^Skipped\." "$hooks_log"; then
        HOOKS_OUTCOME="declined"
    else
        HOOKS_OUTCOME="registered"
    fi
    rm -f "$hooks_log"
}

# Register the installed snapshot's state server at user scope through
# `claude mcp`. The pipeline's status is tee's, so set -e never fires on a
# failed registration; the outcome goes to the summary and the install exits 0.
install_mcp() {
    echo ""
    info "Registering the state server (state-manager) at user scope..."
    if [[ -n "$INSTALL_PREFIX" ]]; then
        MCP_OUTCOME="refused (INSTALL_PREFIX is set)"
        return 0
    fi
    local mcp_log=$(mktemp)
    local mcp_rc=0
    node "$SCRIPT_DIR/scripts/install-mcp.js" --home "$HOME_DIR" | tee "$mcp_log"
    mcp_rc=${pipestatus[1]}
    if [[ $mcp_rc -ne 0 ]]; then
        MCP_OUTCOME="failed (install-mcp.js exit $mcp_rc)"
    else
        MCP_OUTCOME=$(sed -n 's/^state-manager: //p' "$mcp_log" | tail -n 1)
    fi
    rm -f "$mcp_log"
}

# Closing summary: every value comes from what install() and
# install_global_hooks actually did.
print_summary() {
    local settings_line
    case "$HOOKS_OUTCOME" in
        registered) settings_line="~/.claude/settings.json: hooks registered" ;;
        skipped)    settings_line="~/.claude/settings.json untouched (pass --hooks to register hooks)" ;;
        *)          settings_line="~/.claude/settings.json untouched (hook registration $HOOKS_OUTCOME)" ;;
    esac
    local resolved
    resolved=$(node "$SCRIPT_DIR/scripts/install-snapshot.js" --resolve --home "$HOME_DIR")
    local engine_line="~/.agents/bin/$SNAP_NAME ($SNAP_STATE); current -> $SNAP_NAME"
    [[ "$SNAP_ACTIVE" == "true" ]] || engine_line="~/.agents/bin/$SNAP_NAME ($SNAP_STATE); current unchanged (its dependency tree is not built)"
    local deps_line="$DEPS_LINE"
    [[ "$SNAP_PRUNED" -gt 0 ]] && deps_line="$deps_line; $SNAP_PRUNED unused tree(s) moved to ~/.agents/trash"
    [[ -n "$SNAP_PRUNE_ERR" ]] && deps_line="$deps_line; prune failed: $SNAP_PRUNE_ERR"
    local mcp_line="untouched (pass --mcp to register the state server)"
    [[ "$INSTALL_MCP" == "true" ]] && mcp_line="state-manager: $MCP_OUTCOME"
    echo ""
    success "Installation complete!"
    echo "Refreshed:"
    echo "  engine    $engine_line"
    echo "  deps      $deps_line"
    echo "  a         ~/.local/bin/a (shim)"
    echo "  node      $SNAP_NODE"
    echo "  files     Claude Code: $CC_AGENTS agents, $CC_SKILLS skills, $CC_RULES rules, $CC_HOOKS hook stubs"
    echo "  settings  $settings_line"
    echo "  mcp       $mcp_line"
    echo "Hook stubs resolve a to: $resolved"
}

# Main
INSTALL_GLOBAL_HOOKS=false
INSTALL_MCP=false
FORCE_FLAG=false
HOOKS_OUTCOME="skipped"
MCP_OUTCOME=""
DEPS_LINE=""
for arg in "$@"; do
    if [[ "$arg" == "--hooks" ]]; then
        INSTALL_GLOBAL_HOOKS=true
    fi
    if [[ "$arg" == "--mcp" ]]; then
        INSTALL_MCP=true
    fi
    if [[ "$arg" == "--force" ]]; then
        FORCE_FLAG=true
    fi
done

# Filter out flags to find the subcommand
SUBCMD=""
for arg in "$@"; do
    if [[ "$arg" != "--hooks" && "$arg" != "--mcp" && "$arg" != "--no-global-hooks" && "$arg" != "--force" ]]; then
        SUBCMD="$arg"
        break
    fi
done

case "${SUBCMD:-install}" in
    install)
        install
        if [[ "$INSTALL_GLOBAL_HOOKS" == "true" ]]; then
            install_global_hooks
        fi
        if [[ "$INSTALL_MCP" == "true" ]]; then
            install_mcp
        fi
        print_summary
        ;;
    uninstall)
        uninstall
        ;;
    helpers)
        install_helpers
        ;;
    uninstall-helpers)
        uninstall_helpers
        ;;
    *)
        echo "Usage: $0 [install|uninstall|helpers|uninstall-helpers] [--hooks] [--mcp] [--force]"
        echo ""
        echo "Commands:"
        echo "  install            Install agents and skills globally"
        echo "  uninstall          Remove installed agents and skills"
        echo "  helpers            Install shell helpers (a-explorer, a-builder, etc.)"
        echo "  uninstall-helpers  Remove shell helper symlinks"
        echo ""
        echo "Flags:"
        echo "  --hooks            Register the global session hooks in ~/.claude/settings.json (off by default)"
        echo "  --mcp              Register the state server (state-manager) at user scope through claude mcp (off by default)"
        echo "  --force            With --hooks: skip the consent prompt"
        echo "  --no-global-hooks  Accepted and ignored (hook registration is already off by default)"
        exit 1
        ;;
esac
