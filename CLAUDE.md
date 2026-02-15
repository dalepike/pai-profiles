# pai-profiles - Development Instructions

## Overview

Standalone Claude Code plugin for managing capability profiles. Extracted from PAI_extension.

## Architecture

- `src/config.ts` - Config loading from `pai-profiles.json` with defaults
- `src/types.ts` - Shared type definitions
- `src/paths.ts` - Config-driven path factory (no hardcoded paths)
- `src/helpers.ts` - JSON read/write utilities
- `src/catalog.ts` - Filesystem scanning for skills/plugins/agents
- `src/actions.ts` - Enable/disable toggle operations
- `src/profiles.ts` - Profile load/apply/list with group support
- `src/display.ts` - Terminal output formatting
- `src/groups.ts` - Group commands (conditional on provenanceFile)
- `src/packs.ts` - Pack status display (conditional on packsSourceDir)
- `src/index-generator.ts` - Component index generation (library + CLI)
- `bin/pai-profiles.ts` - CLI entry point

## Key Design Decisions

1. **Config-driven paths**: All paths come from `ProfilesConfig`, loaded from `pai-profiles.json`. No hardcoded PAI-specific paths.
2. **Conditional features**: Groups/packs only activate when `provenanceFile` is configured. Without it, the plugin offers basic profile switching.
3. **All functions accept `paths` and `config` params**: No module-level mutable state.

## Development

```bash
bun run bin/pai-profiles.ts          # Run directly
bun run bin/pai-profiles.ts status   # Show catalog
```

## Testing

```bash
# Zero-config test (should work with defaults)
bun run bin/pai-profiles.ts

# With PAI config
cp examples/pai-profiles.json ~/.claude/pai-profiles.json
bun run bin/pai-profiles.ts
```
