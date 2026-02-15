/**
 * Config-driven path resolution for the Profiles Manager.
 *
 * All paths are derived from ProfilesConfig - no hardcoded locations.
 */

import { join } from "node:path";
import { homedir } from "node:os";
import { realpath } from "node:fs/promises";
import { dirname } from "node:path";
import type { ProfilesConfig } from "./config";

export interface Paths {
  HOME: string;
  CLAUDE_DIR: string;
  SKILLS_DIR: string;
  AGENTS_DIR: string;
  PLUGINS_DIR: string;
  PLUGINS_FILE: string;
  DISABLED_PLUGINS_FILE: string;
  USER_SETTINGS: string;
  BIN_DIR: string;
  INDEX_FILE: string;
  PROVENANCE_FILE: string | null;
  PROFILES_DIR: string;
  STATE_DIR: string;
  STATE_FILE: string;
  ACTIVE_PROFILE_FILE: string;
  PAI_SOURCE_DIR: string | null;
  PROJECT_SETTINGS: string;
}

export const EMPTY_PLUGINS_REGISTRY = { version: 2, plugins: {} };

export function createPaths(config: ProfilesConfig): Paths {
  const HOME = homedir();
  const CLAUDE_DIR = join(HOME, ".claude");
  const PLUGINS_DIR = join(CLAUDE_DIR, "plugins");
  const BIN_DIR = join(CLAUDE_DIR, "bin");

  return {
    HOME,
    CLAUDE_DIR,
    SKILLS_DIR: join(CLAUDE_DIR, "skills"),
    AGENTS_DIR: join(CLAUDE_DIR, "agents"),
    PLUGINS_DIR,
    PLUGINS_FILE: join(PLUGINS_DIR, "installed_plugins.json"),
    DISABLED_PLUGINS_FILE: join(PLUGINS_DIR, "installed_plugins.json.disabled"),
    USER_SETTINGS: join(CLAUDE_DIR, "settings.json"),
    BIN_DIR,
    INDEX_FILE: join(BIN_DIR, "component-index.json"),
    PROVENANCE_FILE: config.provenanceFile,
    PROFILES_DIR: config.profilesDir,
    STATE_DIR: config.stateDir,
    STATE_FILE: join(config.stateDir, "configurator-state.json"),
    ACTIVE_PROFILE_FILE: join(config.stateDir, "active-profile.json"),
    PAI_SOURCE_DIR: config.packsSourceDir,
    PROJECT_SETTINGS: "",  // resolved async
  };
}

export async function resolveProjectSettings(paths: Paths): Promise<string> {
  try {
    const realAgents = await realpath(paths.AGENTS_DIR);
    const paiRoot = dirname(dirname(realAgents));
    return join(paiRoot, ".claude", "settings.json");
  } catch {
    return join(paths.CLAUDE_DIR, "..", "settings.json");
  }
}
