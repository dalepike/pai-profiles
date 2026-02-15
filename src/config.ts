/**
 * Configuration loading and defaults for the Profiles Manager.
 *
 * Config is loaded from (in priority order):
 *   1. .claude/pai-profiles.json (project-level)
 *   2. ~/.claude/pai-profiles.json (user-level)
 *   3. Built-in defaults (works with zero config)
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { existsSync } from "node:fs";

export interface ProfilesConfig {
  profilesDir: string;
  protectedSkills: string[];
  pluginTokenEstimates: Record<string, number>;
  provenanceFile: string | null;
  packsSourceDir: string | null;
  stateDir: string;
  cliCommandName: string;
}

const DEFAULTS: ProfilesConfig = {
  profilesDir: join(homedir(), ".claude", "profiles"),
  protectedSkills: ["CORE", "Profiles"],
  pluginTokenEstimates: {},
  provenanceFile: null,
  packsSourceDir: null,
  stateDir: join(homedir(), ".claude", "profiles-state"),
  cliCommandName: "pai-profiles",
};

export function expandHome(p: string): string {
  if (p.startsWith("~/")) return join(homedir(), p.slice(2));
  return p;
}

async function readJSON<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf-8")) as T;
  } catch {
    return null;
  }
}

export async function loadConfig(): Promise<ProfilesConfig> {
  const HOME = homedir();
  const candidates = [
    join(process.cwd(), ".claude", "pai-profiles.json"),
    join(HOME, ".claude", "pai-profiles.json"),
  ];

  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;

    const raw = await readJSON<Partial<ProfilesConfig>>(candidate);
    if (!raw) continue;

    return {
      profilesDir: raw.profilesDir ? expandHome(raw.profilesDir) : DEFAULTS.profilesDir,
      protectedSkills: raw.protectedSkills ?? DEFAULTS.protectedSkills,
      pluginTokenEstimates: raw.pluginTokenEstimates ?? DEFAULTS.pluginTokenEstimates,
      provenanceFile: raw.provenanceFile ? expandHome(raw.provenanceFile) : DEFAULTS.provenanceFile,
      packsSourceDir: raw.packsSourceDir ? expandHome(raw.packsSourceDir) : DEFAULTS.packsSourceDir,
      stateDir: raw.stateDir ? expandHome(raw.stateDir) : DEFAULTS.stateDir,
      cliCommandName: raw.cliCommandName ?? DEFAULTS.cliCommandName,
    };
  }

  return { ...DEFAULTS };
}
