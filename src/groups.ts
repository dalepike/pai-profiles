/**
 * Group commands: list, enable, disable groups as atomic units.
 * Only active when provenanceFile is configured.
 */

import type { ProvenanceRegistry, ProvenancePackEntry } from "./types";
import type { Paths } from "./paths";
import type { ProfilesConfig } from "./config";
import { readJSON } from "./helpers";
import { getProtectedSkills, setSkillEnabled, setAgentEnabled, setPluginEnabled } from "./actions";
import { buildCatalog } from "./catalog";
import { displayCatalog } from "./display";
import { saveState, getActiveProfileName } from "./profiles";
import { regenerateIndex } from "./index-generator";

export async function handleGroupCommand(args: string[], paths: Paths, config: ProfilesConfig): Promise<void> {
  if (!paths.PROVENANCE_FILE) {
    console.error("\n  Groups are not configured. Set provenanceFile in pai-profiles.json to enable.");
    process.exit(1);
  }

  const subcmd = args[0];
  const groupName = args[1];
  const cmdName = config.cliCommandName;

  if (!subcmd) {
    console.log("Usage:");
    console.log(`  ${cmdName} group list                    List all groups`);
    console.log(`  ${cmdName} group enable <name>           Enable all components in a group`);
    console.log(`  ${cmdName} group disable <name>          Disable all components in a group`);
    return;
  }

  switch (subcmd) {
    case "list":
      return listGroups(paths, config);
    case "enable":
      return toggleGroup(groupName, true, paths, config);
    case "disable":
      return toggleGroup(groupName, false, paths, config);
    default:
      console.error(`  Unknown group command: ${subcmd}`);
      console.log("  Valid commands: list, enable, disable");
      process.exit(1);
  }
}

async function toggleGroup(groupName: string | undefined, enable: boolean, paths: Paths, config: ProfilesConfig): Promise<void> {
  const cmdName = config.cliCommandName;
  if (!groupName) {
    console.error(`Usage: ${cmdName} group ${enable ? "enable" : "disable"} <name>`);
    process.exit(1);
  }

  const provenance = await readJSON<ProvenanceRegistry>(paths.PROVENANCE_FILE!);
  const group = provenance?.packs?.[groupName];

  if (!group) {
    console.error(`\n  Error: Group "${groupName}" not found.`);
    const available = Object.keys(provenance?.packs ?? {}).sort();
    console.log(`  Available groups: ${available.join(", ")}`);
    process.exit(1);
  }

  const protectedSkills = getProtectedSkills(config);
  let changed = 0;
  let skipped = 0;
  const provides = group.provides ?? {};

  for (const skill of provides.skills ?? []) {
    if (!enable && protectedSkills.has(skill)) {
      console.warn(`  Skipping protected skill: ${skill}`);
      skipped++;
      continue;
    }
    const ok = await setSkillEnabled(skill, enable, paths, config);
    if (ok) changed++;
  }

  for (const agent of provides.expects_agents ?? []) {
    const ok = await setAgentEnabled(agent, enable, paths);
    if (ok) changed++;
  }

  if (group.type === "plugin") {
    const ok = await setPluginEnabled(groupName, enable, paths);
    if (ok) changed++;
  }

  const hooks = provides.hooks ?? [];
  const wirableHooks = hooks.filter((h: string) => h.endsWith(".ts"));
  if (wirableHooks.length > 0) {
    console.log(`  Note: ${wirableHooks.length} hook(s) require manual ${enable ? "wiring in" : "unwiring from"} settings.json`);
  }

  const action = enable ? "enabled" : "disabled";
  console.log(`\n  ${changed} component(s) ${action}${skipped > 0 ? `, ${skipped} skipped (protected)` : ""} in group ${groupName}`);

  regenerateIndex(paths);

  const updated = await buildCatalog(paths, config);
  await saveState(updated, paths);
  const activeProfile = await getActiveProfileName(paths);
  displayCatalog(updated, paths, config, activeProfile);
}

async function listGroups(paths: Paths, config: ProfilesConfig): Promise<void> {
  const provenance = await readJSON<ProvenanceRegistry>(paths.PROVENANCE_FILE!);
  if (!provenance?.packs) {
    console.log("\n  No groups found in provenance registry");
    return;
  }

  const catalog = await buildCatalog(paths, config);

  const packs: [string, ProvenancePackEntry][] = [];
  const plugins: [string, ProvenancePackEntry][] = [];
  const custom: [string, ProvenancePackEntry][] = [];

  for (const [name, entry] of Object.entries(provenance.packs)) {
    switch (entry.type) {
      case "plugin":
        plugins.push([name, entry]);
        break;
      case "custom":
        custom.push([name, entry]);
        break;
      default:
        packs.push([name, entry]);
        break;
    }
  }

  const allGroups = [...packs, ...plugins, ...custom];
  let fullyActive = 0;
  let partial = 0;
  let inactive = 0;

  for (const [, entry] of allGroups) {
    const status = getGroupStatus(entry, catalog);
    if (status === "active") fullyActive++;
    else if (status === "partial") partial++;
    else inactive++;
  }

  console.log();
  console.log(`GROUPS (${allGroups.length} total, ${fullyActive} fully active, ${partial} partial, ${inactive} inactive)`);

  if (packs.length > 0) {
    console.log();
    console.log("  PACKS:");
    for (const [name, entry] of packs.sort((a, b) => a[0].localeCompare(b[0]))) {
      printGroupLine(name, entry, catalog);
    }
  }

  if (plugins.length > 0) {
    console.log();
    console.log("  PLUGINS:");
    for (const [name, entry] of plugins.sort((a, b) => a[0].localeCompare(b[0]))) {
      printGroupLine(name, entry, catalog);
    }
  }

  if (custom.length > 0) {
    console.log();
    console.log("  CUSTOM:");
    for (const [name, entry] of custom.sort((a, b) => a[0].localeCompare(b[0]))) {
      printGroupLine(name, entry, catalog);
    }
  }

  console.log();
}

type GroupStatus = "active" | "partial" | "inactive";

function getGroupStatus(entry: ProvenancePackEntry, catalog: { skills: Record<string, { enabled: boolean }>; plugins: Record<string, { effective: boolean }> }): GroupStatus {
  const provides = entry.provides ?? {};
  const skills = provides.skills ?? [];
  const pluginType = entry.type === "plugin";

  if (skills.length === 0 && !pluginType) return "active";

  let total = 0;
  let active = 0;

  for (const s of skills) {
    total++;
    if (catalog.skills[s]?.enabled) active++;
  }

  if (pluginType) {
    total++;
    const pluginEntries = Object.entries(catalog.plugins);
    const isActive = pluginEntries.some(([, p]) => p.effective);
    if (isActive) active++;
  }

  if (total === 0) return "active";
  if (active === total) return "active";
  if (active === 0) return "inactive";
  return "partial";
}

function printGroupLine(name: string, entry: ProvenancePackEntry, catalog: { skills: Record<string, { enabled: boolean }>; plugins: Record<string, { effective: boolean }> }): void {
  const status = getGroupStatus(entry, catalog);
  const provides = entry.provides ?? {};
  const skills = provides.skills ?? [];
  const hooks = provides.hooks ?? [];
  const tools = provides.tools ?? [];

  let countStr = "";
  if (skills.length > 0) {
    const activeCount = skills.filter((s) => catalog.skills[s]?.enabled).length;
    countStr = `${activeCount}/${skills.length} skills`;
  } else if (entry.type === "plugin") {
    countStr = "plugin";
  } else if (hooks.length > 0) {
    countStr = `${hooks.length} hooks`;
  } else if (tools.length > 0) {
    countStr = `${tools.length} tools`;
  }

  const icon = status === "active" ? "\x1b[32m\u2713\x1b[0m" : status === "partial" ? "\x1b[33m\u25CB\x1b[0m" : "\x1b[90m-\x1b[0m";
  const category = `\x1b[90m${(entry.category ?? "").padEnd(14)}\x1b[0m`;

  console.log(`    ${icon} ${name.padEnd(36)} ${category} ${countStr}`);
}
