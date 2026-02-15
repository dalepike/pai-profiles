---
name: Profiles
description: Unified interface for capability profiles. Manage profiles, inspect activation rules, and view system status. USE WHEN user says "context status", "switch profile", "list profiles", "activation overview", "activation triggers", "what mode", "switch to development", "switch to management", or wants to understand or change active capabilities.
---

# Profiles - Capability Management

Reporting and command builder for the profiles system. Shows what's active, what's available, and generates CLI commands for profile switching.

## Two-Layer Architecture

- **Layer 1 (CLI, external):** Hard-toggle via file rename (`.md` <-> `.md.disabled`). Saves real tokens. Run outside Claude Code.
- **Layer 2 (Profiles skill, in-session):** Reporting + command builder. Cannot rename files. Generates CLI commands and copies to clipboard.

For maximum token savings, use `pai-profiles <profile-name>` outside Claude Code before starting a session.

## Data Sources

| Source | Path | Purpose |
|--------|------|---------|
| Component Index | `.claude/bin/component-index.json` | Current state of all components |
| Config | `.claude/pai-profiles.json` or `~/.claude/pai-profiles.json` | Plugin configuration |
| Profiles | Configured `profilesDir` (default: `~/.claude/profiles`) | Profile definitions |
| Active State | Configured `stateDir` (default: `~/.claude/profiles-state`) | Which profile is active |
| Provenance | Configured `provenanceFile` (optional) | Group definitions |

## Operations

### status

Show active profile, loaded groups, component counts, and token estimate.

**Steps:**
1. Read active profile state
2. Read component index for enabled/disabled state
3. If provenance configured, read group membership
4. Report current state

**Trigger phrases:** "context status", "what mode am I in", "what's active", "activation status"

### profiles

List all available profiles with descriptions.

**Trigger phrases:** "list profiles", "what profiles exist", "available profiles"

### groups

Show all groups with component membership (only when provenance is configured).

**Trigger phrases:** "show groups", "what groups exist", "pack status"

### command builder

Interpret user intent, generate CLI commands, copy to clipboard.

**When user describes intent** (e.g., "focus on security work", "switch to management"):

1. Read component index for current state
2. Identify the matching profile or group command
3. Generate the CLI command
4. Copy to clipboard using `pbcopy`
5. Display with preview of what will change

**Trigger phrases:** "switch to development", "focus on security", "disable management skills"

### triggers

Show the keywords and intent patterns that activate each skill.

**Trigger phrases:** "activation triggers", "what triggers what", "show me the keywords"

## Profile Schema (v2.0 with groups)

```json
{
  "version": "2.0",
  "name": "profile-name",
  "description": "What this profile is for",
  "groups": ["group-a", "group-b"],
  "components": ["StandaloneSkill"],
  "agents": {
    "mode": "allowlist",
    "enabled": ["researcher", "engineer"]
  },
  "hooks": { "mode": "all" },
  "skills": { "mode": "allowlist", "enabled": [] },
  "plugins": { "mode": "allowlist", "enabled": [] }
}
```

**Key rules:**
- When `groups` is present, skills are resolved from groups + `components`
- `agents` is still listed explicitly (not part of groups)
- Protected skills (configured in pai-profiles.json) are always active
- Profiles without `groups` use legacy mode (direct skill allowlists)

## CLI Reference

Commands run outside Claude Code:

```
pai-profiles                     Full catalog display
pai-profiles <profile>           Apply a profile (hard-toggle)
pai-profiles enable <name>       Enable a single component
pai-profiles disable <name>      Disable a single component
pai-profiles group list          List all groups with status
pai-profiles group enable <name> Enable all components in a group
pai-profiles group disable <name> Disable all components in a group
pai-profiles hooks               Show hook registry
pai-profiles packs               Show pack install status
pai-profiles index               Regenerate component index
```
