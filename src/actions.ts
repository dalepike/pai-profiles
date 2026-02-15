/**
 * Component toggle actions: enable/disable skills, agents, plugins.
 */

import { rename, stat, unlink } from "node:fs/promises";
import { join, basename } from "node:path";
import type { SkillInfo, PluginInfo, AgentInfo } from "./types";
import type { Paths } from "./paths";
import type { ProfilesConfig } from "./config";
import { EMPTY_PLUGINS_REGISTRY } from "./paths";
import { readJSON, writeJSON, isEnoent } from "./helpers";

export function getProtectedSkills(config: ProfilesConfig): Set<string> {
  return new Set(config.protectedSkills);
}

export async function setSkillEnabled(name: string, enabled: boolean, paths: Paths, config: ProfilesConfig): Promise<boolean> {
  const protectedSkills = getProtectedSkills(config);
  if (!enabled && protectedSkills.has(name)) {
    console.warn(`  Skipping protected skill: ${name}`);
    return true;
  }

  const skillDir = join(paths.SKILLS_DIR, name);
  const currentFile = enabled
    ? join(skillDir, "SKILL.md.disabled")
    : join(skillDir, "SKILL.md");
  const targetFile = enabled
    ? join(skillDir, "SKILL.md")
    : join(skillDir, "SKILL.md.disabled");

  try {
    await rename(currentFile, targetFile);
    console.log(`  ${enabled ? "Enabled" : "Disabled"} skill: ${name}`);
    return true;
  } catch (err: unknown) {
    if (isEnoent(err)) {
      const alreadyExists = await stat(targetFile).catch(() => null);
      if (alreadyExists) {
        console.log(`  ${name} is already ${enabled ? "enabled" : "disabled"}`);
        return true;
      }
      console.error(`  Error: Skill "${name}" not found`);
    } else {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  Error renaming skill: ${msg}`);
    }
    return false;
  }
}

export async function setPluginEnabled(name: string, enabled: boolean, paths: Paths): Promise<boolean> {
  if (enabled) {
    return await installPlugin(name, paths);
  } else {
    return await uninstallPlugin(name, paths);
  }
}

async function uninstallPlugin(name: string, paths: Paths): Promise<boolean> {
  const active = await readJSON<{ plugins: Record<string, unknown[]> }>(paths.PLUGINS_FILE);
  if (!active?.plugins?.[name]) {
    const disabled = await readJSON<{ plugins: Record<string, unknown[]> }>(paths.DISABLED_PLUGINS_FILE);
    if (disabled?.plugins?.[name]) {
      console.log(`  ${name} is already disabled`);
      return true;
    }
    console.error(`  Error: Plugin "${name}" not found in registry`);
    return false;
  }

  const disabled = (await readJSON<{ plugins: Record<string, unknown[]> }>(paths.DISABLED_PLUGINS_FILE)) ?? { ...EMPTY_PLUGINS_REGISTRY } as { version: number; plugins: Record<string, unknown[]> };
  if (!disabled.plugins) disabled.plugins = {};
  disabled.plugins[name] = active.plugins[name];
  await writeJSON(paths.DISABLED_PLUGINS_FILE, disabled);

  delete active.plugins[name];
  await writeJSON(paths.PLUGINS_FILE, active);

  await removePluginFromSettings(name, paths);

  console.log(`  Disabled plugin: ${name} (moved to ${basename(paths.DISABLED_PLUGINS_FILE)})`);
  return true;
}

async function installPlugin(name: string, paths: Paths): Promise<boolean> {
  const disabled = await readJSON<{ plugins: Record<string, unknown[]> }>(paths.DISABLED_PLUGINS_FILE);
  if (!disabled?.plugins?.[name]) {
    const active = await readJSON<{ plugins: Record<string, unknown[]> }>(paths.PLUGINS_FILE);
    if (active?.plugins?.[name]) {
      console.log(`  ${name} is already enabled`);
      return true;
    }
    console.error(`  Error: Plugin "${name}" not found in disabled registry`);
    return false;
  }

  const entry = disabled.plugins[name];

  const installPath = (entry as any[])[0]?.installPath;
  if (installPath) {
    const cacheExists = await stat(installPath).catch(() => null);
    if (!cacheExists) {
      console.error(`  Error: Cache directory missing at ${installPath}`);
      console.error(`  Plugin may need to be reinstalled via Claude Code.`);
      return false;
    }
  }

  const active = (await readJSON<{ plugins: Record<string, unknown[]> }>(paths.PLUGINS_FILE)) ?? { ...EMPTY_PLUGINS_REGISTRY } as { version: number; plugins: Record<string, unknown[]> };
  if (!active.plugins) active.plugins = {};
  active.plugins[name] = entry;
  await writeJSON(paths.PLUGINS_FILE, active);

  delete disabled.plugins[name];
  if (Object.keys(disabled.plugins).length === 0) {
    await unlink(paths.DISABLED_PLUGINS_FILE).catch(() => {});
  } else {
    await writeJSON(paths.DISABLED_PLUGINS_FILE, disabled);
  }

  await addPluginToSettings(name, paths);

  console.log(`  Enabled plugin: ${name} (restored to ${basename(paths.PLUGINS_FILE)})`);
  return true;
}

async function removePluginFromSettings(name: string, paths: Paths): Promise<void> {
  for (const settingsPath of [paths.USER_SETTINGS, paths.PROJECT_SETTINGS]) {
    if (!settingsPath) continue;
    const settings = await readJSON<Record<string, unknown>>(settingsPath);
    if (!settings) continue;
    const ep = settings.enabledPlugins as Record<string, unknown> | undefined;
    if (ep && name in ep) {
      delete ep[name];
      await writeJSON(settingsPath, settings);
    }
  }
}

async function addPluginToSettings(name: string, paths: Paths): Promise<void> {
  for (const settingsPath of [paths.USER_SETTINGS, paths.PROJECT_SETTINGS]) {
    if (!settingsPath) continue;
    const settings = await readJSON<Record<string, unknown>>(settingsPath);
    if (!settings) continue;
    if (!settings.enabledPlugins) settings.enabledPlugins = {};
    (settings.enabledPlugins as Record<string, unknown>)[name] = true;
    await writeJSON(settingsPath, settings);
  }
}

export async function setAgentEnabled(name: string, enabled: boolean, paths: Paths): Promise<boolean> {
  const currentFile = enabled
    ? join(paths.AGENTS_DIR, `${name}.md.disabled`)
    : join(paths.AGENTS_DIR, `${name}.md`);
  const targetFile = enabled
    ? join(paths.AGENTS_DIR, `${name}.md`)
    : join(paths.AGENTS_DIR, `${name}.md.disabled`);

  try {
    await rename(currentFile, targetFile);
    console.log(`  ${enabled ? "Enabled" : "Disabled"} agent: ${name}`);
    return true;
  } catch (err: unknown) {
    if (isEnoent(err)) {
      const alreadyExists = await stat(targetFile).catch(() => null);
      if (alreadyExists) {
        console.log(`  ${name} is already ${enabled ? "enabled" : "disabled"}`);
        return true;
      }
      console.error(`  Error: Agent "${name}" not found`);
    } else {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  Error renaming ${basename(currentFile)}: ${msg}`);
    }
    return false;
  }
}

export function findComponent(
  name: string,
  skills: Record<string, SkillInfo>,
  plugins: Record<string, PluginInfo>,
  agents: Record<string, AgentInfo>,
  kebabToFile?: Map<string, string>
): { type: "skill" | "plugin" | "agent"; name: string } | null {
  if (skills[name]) return { type: "skill", name };
  if (plugins[name]) return { type: "plugin", name };
  if (agents[name]) return { type: "agent", name };

  if (kebabToFile) {
    const fileName = kebabToFile.get(name);
    if (fileName && agents[fileName]) return { type: "agent", name: fileName };
  }

  const lower = name.toLowerCase();
  const skillMatch = Object.keys(skills).find((n) => n.toLowerCase() === lower);
  if (skillMatch) return { type: "skill", name: skillMatch };

  const agentMatch = Object.keys(agents).find((n) => n.toLowerCase() === lower);
  if (agentMatch) return { type: "agent", name: agentMatch };

  const pluginMatch = Object.keys(plugins).find((p) => p.includes(name));
  if (pluginMatch) return { type: "plugin", name: pluginMatch };

  return null;
}
