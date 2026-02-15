/**
 * Display functions: catalog output, hooks display, available names listing.
 */

import type { CatalogState, SkillInfo, PluginInfo, AgentInfo, ProvenanceRegistry } from "./types";
import type { Paths } from "./paths";
import type { ProfilesConfig } from "./config";
import { readJSON } from "./helpers";
import { listProfiles, loadProfile, getActiveProfileName } from "./profiles";

export function formatSize(bytes: number): string {
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function formatTokens(tokens: number): string {
  if (tokens >= 1000) return `~${Math.round(tokens / 1000)}K tokens`;
  return `~${tokens} tokens`;
}

async function buildComponentGroupMap(paths: Paths): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!paths.PROVENANCE_FILE) return map;

  const provenance = await readJSON<ProvenanceRegistry>(paths.PROVENANCE_FILE);
  if (!provenance?.packs) return map;

  for (const [groupName, entry] of Object.entries(provenance.packs)) {
    const provides = entry.provides ?? {};
    for (const skill of provides.skills ?? []) {
      map.set(skill, groupName);
    }
    for (const agent of provides.expects_agents ?? []) {
      map.set(agent, groupName);
    }
  }

  return map;
}

export async function displayCatalog(catalog: CatalogState, paths: Paths, config: ProfilesConfig, activeProfile?: string | null): Promise<void> {
  const componentGroups = await buildComponentGroupMap(paths);
  const hasGroups = componentGroups.size > 0;
  const cmdName = config.cliCommandName;

  console.log();
  console.log("Profiles Manager");
  console.log("================");
  if (activeProfile) {
    console.log(`  Profile: ${activeProfile}`);
  }

  // Skills
  console.log();
  const skillEntries = Object.entries(catalog.skills).sort((a, b) => a[0].localeCompare(b[0]));
  const enabledSkillTokens = skillEntries
    .filter(([, s]) => s.enabled)
    .reduce((sum, [, s]) => sum + Math.round(s.sizeBytes / 4), 0);
  console.log(
    `SKILLS (${catalog.summary.totalSkills} total, ${catalog.summary.enabledSkills} enabled, ${formatTokens(enabledSkillTokens)})`
  );
  for (const [name, info] of skillEntries) {
    const tag = info.enabled ? "\x1b[32m[ON] \x1b[0m" : "\x1b[31m[OFF]\x1b[0m";
    const size = formatSize(info.sizeBytes).padStart(8);
    const group = componentGroups.get(name);
    const groupTag = hasGroups && group ? `  \x1b[90m(${group})\x1b[0m` : "";
    console.log(`  ${tag}  ${name.padEnd(28)} ${size}${groupTag}`);
  }

  // Plugins
  console.log();
  console.log("PLUGINS");
  const pluginEntries = Object.entries(catalog.plugins);
  if (pluginEntries.length === 0) {
    console.log("  (none known)");
  } else {
    for (const [name, info] of pluginEntries) {
      const tag = info.effective ? "\x1b[32m[ON] \x1b[0m" : "\x1b[31m[OFF]\x1b[0m";
      const location = info.effective ? "installed" : "parked in .disabled";
      console.log(`  ${tag}  ${name}  v${info.version}  (${location})`);
    }
  }

  // Agents - split into pack-managed and custom (only if provenance is configured)
  const allAgents = Object.entries(catalog.agents).sort((a, b) => a[0].localeCompare(b[0]));
  const packAgents = allAgents.filter(([, info]) => info.isPackManaged);
  const customAgents = allAgents.filter(([, info]) => !info.isPackManaged);

  if (packAgents.length > 0) {
    const packTokens = packAgents
      .filter(([, a]) => a.enabled)
      .reduce((sum, [, a]) => sum + Math.round(a.sizeBytes / 4), 0);
    console.log();
    console.log(
      `PACK AGENTS (${packAgents.length} total, not individually toggleable, ${formatTokens(packTokens)})`
    );
    for (const [name, info] of packAgents) {
      const tag = info.enabled ? "\x1b[32m[ON] \x1b[0m" : "\x1b[31m[OFF]\x1b[0m";
      const size = formatSize(info.sizeBytes).padStart(8);
      console.log(`  ${tag}  ${name.padEnd(28)} ${size}  \x1b[90m(pack-managed)\x1b[0m`);
    }
  }

  console.log();
  const agentsToShow = packAgents.length > 0 ? customAgents : allAgents;
  const agentLabel = packAgents.length > 0 ? "CUSTOM AGENTS" : "AGENTS";
  const enabledAgents = agentsToShow.filter(([, a]) => a.enabled).length;
  const agentTokens = agentsToShow
    .filter(([, a]) => a.enabled)
    .reduce((sum, [, a]) => sum + Math.round(a.sizeBytes / 4), 0);
  console.log(
    `${agentLabel} (${agentsToShow.length} total, ${enabledAgents} enabled, ${formatTokens(agentTokens)})`
  );
  for (const [name, info] of agentsToShow) {
    const tag = info.enabled ? "\x1b[32m[ON] \x1b[0m" : "\x1b[31m[OFF]\x1b[0m";
    const size = formatSize(info.sizeBytes).padStart(8);
    console.log(`  ${tag}  ${name.padEnd(28)} ${size}`);
  }

  // Profiles
  console.log();
  const profileNames = await listProfiles(paths);
  const activeName = activeProfile ?? await getActiveProfileName(paths);
  console.log("PROFILES");
  for (const name of profileNames) {
    const profile = await loadProfile(name, paths);
    const marker = name === activeName ? " \x1b[32m<- active\x1b[0m" : "";
    const desc = profile?.description ?? "";
    const bullet = name === activeName ? "\x1b[32m\u25CF\x1b[0m" : " ";
    console.log(`  ${bullet} ${name.padEnd(16)} ${desc}${marker}`);
  }
  console.log();
  console.log(`  Switch: ${cmdName} <profile-name>`);

  // Summary
  console.log();
  console.log(
    `Estimated per-request context: ${formatTokens(catalog.summary.estimatedTokens)} (skills + plugins + agents)`
  );
  console.log();
  console.log(`State saved to configurator-state.json`);
  console.log();
}

export async function displayHooks(paths: Paths): Promise<void> {
  const { join } = await import("node:path");

  const hookRegistryPath = join(paths.BIN_DIR, "hook-registry.json");
  const registry = await readJSON<{ hooks: Array<{ name: string; event: string; wired: boolean }> }>(hookRegistryPath);

  console.log();
  console.log("Hook Registry");
  console.log("=============");

  if (!registry?.hooks || registry.hooks.length === 0) {
    console.log("  (no hooks found - run index generation first)");
    console.log();
    return;
  }

  let currentEvent = "";

  for (const hook of registry.hooks) {
    if (hook.event !== currentEvent) {
      currentEvent = hook.event;
      console.log();
      console.log(`  ${currentEvent}:`);
    }
    const tag = hook.wired ? "\x1b[32m[WIRED]  \x1b[0m" : "\x1b[90m[UNWIRED]\x1b[0m";
    console.log(`    ${tag}  ${hook.name}`);
  }

  console.log();
  console.log(`  Total: ${registry.hooks.length} hooks (${registry.hooks.filter((h) => h.wired).length} wired)`);
  console.log();
}

export function printAvailableNames(
  skills: Record<string, SkillInfo>,
  plugins: Record<string, PluginInfo>,
  agents: Record<string, AgentInfo>
): void {
  console.log();
  console.log("Available skills:");
  for (const name of Object.keys(skills).sort()) {
    console.log(`  ${name}`);
  }
  console.log();
  console.log("Available plugins:");
  for (const name of Object.keys(plugins)) {
    console.log(`  ${name}`);
  }
  console.log();
  console.log("Available agents:");
  for (const name of Object.keys(agents).sort()) {
    const suffix = agents[name].isPackManaged ? " \x1b[90m(pack-managed)\x1b[0m" : "";
    console.log(`  ${name}${suffix}`);
  }
}
