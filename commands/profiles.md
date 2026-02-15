---
name: profiles
description: Show profile status, command builder, and activation overview
---

# /profiles - Profiles Manager

Show current profile status, available profiles, and generate CLI commands for profile switching.

## What to do

1. Read the active profile state from `~/.claude/profiles-state/active-profile.json` (or configured stateDir)
2. Read the component index from `~/.claude/bin/component-index.json`
3. If a `pai-profiles.json` config exists, read it for group/provenance info
4. Display:
   - Active profile name and description
   - Enabled/disabled component counts
   - Estimated token usage
   - Available profiles with descriptions
5. When user describes intent (e.g., "switch to development"), generate the CLI command and copy to clipboard

## Output format

```
Profile: development - Software development focus
Active since: 2026-02-14T19:00:00Z

Skills: 22 active, 18 dormant
Agents: 8 active, 12 dormant
Plugins: 1 active
Estimated tokens: ~85K

Available profiles:
  default          All capabilities active
  development      Software development focus  <- active
  management       Leadership and management
  security         Security research

Switch: pai-profiles <profile-name> (run outside Claude Code)
```

## Command builder

When user says things like "switch to security" or "I want to do management work":

1. Identify the matching profile
2. Generate: `pai-profiles security`
3. Copy to clipboard: `echo "pai-profiles security" | pbcopy`
4. Show what will change (groups enabled/disabled, estimated token savings)
