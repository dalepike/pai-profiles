/**
 * Profile management: load, list, apply profiles, agent name mapping.
 */

import { readdir, readFile, mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ProfileDef, CatalogState, ProvenanceRegistry } from "./types";
import type { Paths } from "./paths";
import type { ProfilesConfig } from "./config";
import { readJSON, writeJSON } from "./helpers";
import { buildCatalog } from "./catalog";
import { getProtectedSkills, setSkillEnabled, setAgentEnabled, setPluginEnabled } from "./actions";
import { displayCatalog } from "./display";
import { regenerateIndex } from "./index-generator";

export async function parseAgentFrontmatterName(filePath: string): Promise<string | null> {
  try {
    const content = await readFile(filePath, "utf-8");
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
    if (!fmMatch) return null;
    const nameMatch = fmMatch[1].match(/^name:\s*(.+)$/m);
    return nameMatch ? nameMatch[1].trim() : null;
  } catch {
    return null;
  }
}

export async function buildAgentNameMap(paths: Paths): Promise<{
  kebabToFile: Map<string, string>;
  fileToKebab: Map<string, string>;
}> {
  const kebabToFile = new Map<string, string>();
  const fileToKebab = new Map<string, string>();

  let entries: string[];
  try {
    entries = await readdir(paths.AGENTS_DIR);
  } catch {
    return { kebabToFile, fileToKebab };
  }

  for (const entry of entries) {
    if (entry === "agent-rules.json" || entry === ".DS_Store") continue;
    if (entry.startsWith("_")) continue;

    const isDisabled = entry.endsWith(".md.disabled");
    const isEnabled = entry.endsWith(".md") && !isDisabled;
    if (!isEnabled && !isDisabled) continue;

    const fullPath = join(paths.AGENTS_DIR, entry);
    const stats = await stat(fullPath).catch(() => null);
    if (!stats || stats.isDirectory()) continue;

    const fileName = isDisabled
      ? entry.replace(/\.md\.disabled$/, "")
      : entry.replace(/\.md$/, "");

    const kebabName = await parseAgentFrontmatterName(fullPath);
    if (kebabName) {
      kebabToFile.set(kebabName, fileName);
      fileToKebab.set(fileName, kebabName);
    }
  }

  return { kebabToFile, fileToKebab };
}

export async function loadProfile(name: string, paths: Paths): Promise<ProfileDef | null> {
  return await readJSON<ProfileDef>(join(paths.PROFILES_DIR, `${name}.json`));
}

export async function listProfiles(paths: Paths): Promise<string[]> {
  try {
    const entries = await readdir(paths.PROFILES_DIR);
    return entries
      .filter((e) => e.endsWith(".json"))
      .map((e) => e.replace(/\.json$/, ""))
      .sort();
  } catch {
    return [];
  }
}

export async function getActiveProfileName(paths: Paths): Promise<string | null> {
  const state = await readJSON<{ activeProfile?: string; name?: string }>(paths.ACTIVE_PROFILE_FILE);
  return state?.activeProfile ?? state?.name ?? null;
}

export async function saveState(catalog: CatalogState, paths: Paths): Promise<void> {
  await mkdir(paths.STATE_DIR, { recursive: true });
  await writeJSON(paths.STATE_FILE, catalog);
}

export async function applyProfile(profileName: string, paths: Paths, config: ProfilesConfig): Promise<void> {
  const profile = await loadProfile(profileName, paths);
  if (!profile) {
    const available = await listProfiles(paths);
    console.error(`\n  Error: Profile "${profileName}" not found.`);
    if (available.length > 0) {
      console.log(`\n  Available profiles: ${available.join(", ")}`);
    }
    process.exit(1);
  }

  console.log(`\nApplying profile: ${profile.name} - ${profile.description}`);

  if (profile.groups && paths.PROVENANCE_FILE) {
    await applyProfileWithGroups(profile, profileName, paths, config);
  } else {
    await applyProfileLegacy(profile, profileName, paths, config);
  }
}

async function applyProfileWithGroups(profile: ProfileDef, profileName: string, paths: Paths, config: ProfilesConfig): Promise<void> {
  const provenance = paths.PROVENANCE_FILE
    ? await readJSON<ProvenanceRegistry>(paths.PROVENANCE_FILE)
    : null;
  const catalog = await buildCatalog(paths, config);
  const protectedSkills = getProtectedSkills(config);

  const enabledSkills = new Set<string>();
  const enabledPlugins = new Set<string>();

  for (const groupName of profile.groups!) {
    const group = provenance?.packs?.[groupName];
    if (!group) {
      console.warn(`  Warning: Group "${groupName}" not found (skipped)`);
      continue;
    }

    for (const s of group.provides?.skills ?? []) enabledSkills.add(s);
    if (group.type === "plugin") enabledPlugins.add(groupName);
  }

  for (const comp of profile.components ?? []) {
    enabledSkills.add(comp);
  }

  for (const p of protectedSkills) enabledSkills.add(p);

  let changes = 0;
  for (const [name, info] of Object.entries(catalog.skills)) {
    const shouldEnable = enabledSkills.has(name);
    if (info.enabled !== shouldEnable) {
      const ok = await setSkillEnabled(name, shouldEnable, paths, config);
      if (ok) changes++;
    }
  }

  for (const [name, info] of Object.entries(catalog.plugins)) {
    const shouldEnable = enabledPlugins.has(name);
    if (info.effective !== shouldEnable) {
      const ok = await setPluginEnabled(name, shouldEnable, paths);
      if (ok) changes++;
    }
  }

  if (profile.agents?.mode === "all") {
    for (const [fileName, info] of Object.entries(catalog.agents)) {
      if (info.isPackManaged) continue;
      if (!info.enabled) {
        const ok = await setAgentEnabled(fileName, true, paths);
        if (ok) changes++;
      }
    }
  } else if (profile.agents?.mode === "allowlist") {
    const { fileToKebab } = await buildAgentNameMap(paths);
    const enabledKebabNames = new Set(profile.agents.enabled ?? []);

    for (const [fileName, info] of Object.entries(catalog.agents)) {
      if (info.isPackManaged) continue;
      const kebabName = fileToKebab.get(fileName);
      if (!kebabName) continue;

      const shouldEnable = enabledKebabNames.has(kebabName);
      if (info.enabled !== shouldEnable) {
        const ok = await setAgentEnabled(fileName, shouldEnable, paths);
        if (ok) changes++;
      }
    }
  }

  await mkdir(paths.STATE_DIR, { recursive: true });
  await writeJSON(paths.ACTIVE_PROFILE_FILE, {
    activeProfile: profileName,
    activatedAt: new Date().toISOString(),
  });

  console.log(`\n  ${changes} component(s) changed`);

  regenerateIndex(paths);

  const updated = await buildCatalog(paths, config);
  await saveState(updated, paths);
  displayCatalog(updated, paths, config, profileName);
}

async function applyProfileLegacy(profile: ProfileDef, profileName: string, paths: Paths, config: ProfilesConfig): Promise<void> {
  const { fileToKebab } = await buildAgentNameMap(paths);
  const catalog = await buildCatalog(paths, config);
  let skillChanges = 0;
  let agentChanges = 0;
  let pluginChanges = 0;

  if (profile.skills) {
    if (profile.skills.mode === "all") {
      for (const [name, info] of Object.entries(catalog.skills)) {
        if (!info.enabled) {
          const ok = await setSkillEnabled(name, true, paths, config);
          if (ok) skillChanges++;
        }
      }
    } else if (profile.skills.mode === "allowlist") {
      const enabledSkills = new Set(profile.skills.enabled ?? []);

      for (const [name, info] of Object.entries(catalog.skills)) {
        const shouldEnable = enabledSkills.has(name);
        if (info.enabled !== shouldEnable) {
          const ok = await setSkillEnabled(name, shouldEnable, paths, config);
          if (ok) skillChanges++;
        }
      }
    }
  }

  if (profile.agents?.mode === "all") {
    for (const [fileName, info] of Object.entries(catalog.agents)) {
      if (info.isPackManaged) continue;
      if (!info.enabled) {
        const ok = await setAgentEnabled(fileName, true, paths);
        if (ok) agentChanges++;
      }
    }
  } else if (profile.agents?.mode === "allowlist") {
    const enabledKebabNames = new Set(profile.agents.enabled ?? []);

    for (const [fileName, info] of Object.entries(catalog.agents)) {
      if (info.isPackManaged) continue;
      const kebabName = fileToKebab.get(fileName);
      if (!kebabName) {
        console.warn(`  Warning: Agent ${fileName} has no frontmatter name, skipping`);
        continue;
      }

      const shouldEnable = enabledKebabNames.has(kebabName);
      if (info.enabled !== shouldEnable) {
        const ok = await setAgentEnabled(fileName, shouldEnable, paths);
        if (ok) agentChanges++;
      }
    }
  }

  if (profile.plugins) {
    if (profile.plugins.mode === "all") {
      for (const [name, info] of Object.entries(catalog.plugins)) {
        if (!info.effective) {
          const ok = await setPluginEnabled(name, true, paths);
          if (ok) pluginChanges++;
        }
      }
    } else if (profile.plugins.mode === "allowlist") {
      const enabledPlugins = new Set(profile.plugins.enabled ?? []);

      for (const [name, info] of Object.entries(catalog.plugins)) {
        const shouldEnable = enabledPlugins.has(name);
        if (info.effective !== shouldEnable) {
          const ok = await setPluginEnabled(name, shouldEnable, paths);
          if (ok) pluginChanges++;
        }
      }
    }
  }

  if (profile.hooks && profile.hooks.mode === "allowlist") {
    const cmdName = config.cliCommandName;
    console.log(`  Note: Hook profile toggling is informational only (use ${cmdName} enable/disable --hook)`);
  }

  await mkdir(paths.STATE_DIR, { recursive: true });
  await writeJSON(paths.ACTIVE_PROFILE_FILE, {
    activeProfile: profileName,
    activatedAt: new Date().toISOString(),
  });

  console.log(`\n  ${skillChanges} skill(s), ${agentChanges} agent(s), ${pluginChanges} plugin(s) changed`);

  regenerateIndex(paths);

  const updated = await buildCatalog(paths, config);
  await saveState(updated, paths);
  displayCatalog(updated, paths, config, profileName);
}

export async function showProfileStatus(paths: Paths, config: ProfilesConfig): Promise<void> {
  const activeName = await getActiveProfileName(paths);
  const available = await listProfiles(paths);
  const cmdName = config.cliCommandName;

  console.log();
  console.log("Session Profiles");
  console.log("================");
  console.log();
  console.log(`  Active: ${activeName ?? "(none - manual configuration)"}`);
  console.log();
  console.log("  Available:");

  for (const name of available) {
    const profile = await loadProfile(name, paths);
    const marker = name === activeName ? " \x1b[32m\u2190 active\x1b[0m" : "";
    const desc = profile?.description ?? "";
    console.log(`    ${name.padEnd(16)} ${desc}${marker}`);
  }

  console.log();
  console.log(`  Switch: ${cmdName} <profile-name>`);
  console.log();
}
