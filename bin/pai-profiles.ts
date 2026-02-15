#!/usr/bin/env bun
/**
 * Profiles Manager CLI
 *
 * Catalogs and toggles skills, agents, hooks, and plugins.
 * Run OUTSIDE of Claude Code to control what loads in the next session.
 *
 * Usage:
 *   pai-profiles                              Show full catalog
 *   pai-profiles status                       Same as above
 *   pai-profiles packs                        Show pack install/wiring status
 *   pai-profiles hooks                        List hooks with event and wired/unwired state
 *   pai-profiles group list                   List all groups with status
 *   pai-profiles group enable <name>          Enable all components in a group
 *   pai-profiles group disable <name>         Disable all components in a group
 *   pai-profiles <profile-name>               Apply a named profile (shortcut)
 *   pai-profiles profile                      Show current profile + available list
 *   pai-profiles profile <name>               Apply a named profile
 *   pai-profiles enable <name>                Enable a skill, agent, or plugin
 *   pai-profiles disable <name>               Disable a skill, agent, or plugin
 *   pai-profiles enable-all skills|agents     Enable all skills or agents
 *   pai-profiles disable-all skills|agents    Disable all skills or agents
 *   pai-profiles enable <hook> --hook         Enable a hook (wire in settings.json)
 *   pai-profiles disable <hook> --hook        Disable a hook (unwire from settings.json)
 *   pai-profiles index                        Regenerate component index
 */

import { loadConfig } from "../src/config";
import { createPaths, resolveProjectSettings } from "../src/paths";
import { buildCatalog } from "../src/catalog";
import { getProtectedSkills, setSkillEnabled, setAgentEnabled, setPluginEnabled, findComponent } from "../src/actions";
import { displayCatalog, displayHooks, printAvailableNames } from "../src/display";
import { applyProfile, showProfileStatus, listProfiles, getActiveProfileName, saveState, buildAgentNameMap } from "../src/profiles";
import { displayPacks } from "../src/packs";
import { handleGroupCommand } from "../src/groups";
import { regenerateIndex, generateIndexAsync } from "../src/index-generator";

async function main() {
  const config = await loadConfig();
  const paths = createPaths(config);
  paths.PROJECT_SETTINGS = await resolveProjectSettings(paths);

  const args = process.argv.slice(2);
  const command = args[0] ?? "status";
  const cmdName = config.cliCommandName;

  if (command === "status" || args.length === 0) {
    const catalog = await buildCatalog(paths, config);
    await saveState(catalog, paths);
    const activeProfile = await getActiveProfileName(paths);
    displayCatalog(catalog, paths, config, activeProfile);
    return;
  }

  if (command === "hooks") {
    await displayHooks(paths);
    return;
  }

  if (command === "packs") {
    await displayPacks(paths, config);
    return;
  }

  if (command === "group") {
    await handleGroupCommand(args.slice(1), paths, config);
    return;
  }

  if (command === "index") {
    await generateIndexAsync(paths, true);
    return;
  }

  if (command === "profile") {
    const profileName = args[1];
    if (!profileName) {
      await showProfileStatus(paths, config);
      return;
    }
    await applyProfile(profileName, paths, config);
    return;
  }

  if (command === "enable" || command === "disable") {
    const enabled = command === "enable";
    const target = args[1];

    if (!target) {
      console.error(`Usage: ${cmdName} ${command} <name>`);
      process.exit(1);
    }

    if (args.includes("--hook")) {
      console.log(`  Hook wire/unwire is not yet implemented. Use settings.json directly.`);
      process.exit(0);
    }

    const catalog = await buildCatalog(paths, config);
    const { kebabToFile } = await buildAgentNameMap(paths);

    const component = findComponent(target, catalog.skills, catalog.plugins, catalog.agents, kebabToFile);
    if (!component) {
      console.error(`\n  Unknown component: "${target}"`);
      printAvailableNames(catalog.skills, catalog.plugins, catalog.agents);
      process.exit(1);
    }

    if (component.type === "agent" && catalog.agents[component.name]?.isPackManaged) {
      console.error(`\n  Error: "${component.name}" is managed by a pack and cannot be individually toggled.`);
      console.error(`  Use pack management to control pack-managed agents.`);
      process.exit(1);
    }

    let ok: boolean;
    if (component.type === "skill") {
      ok = await setSkillEnabled(component.name, enabled, paths, config);
    } else if (component.type === "plugin") {
      ok = await setPluginEnabled(component.name, enabled, paths);
    } else {
      ok = await setAgentEnabled(component.name, enabled, paths);
    }

    if (!ok) process.exit(1);

    regenerateIndex(paths);

    const updated = await buildCatalog(paths, config);
    await saveState(updated, paths);
    const activeProfile = await getActiveProfileName(paths);
    displayCatalog(updated, paths, config, activeProfile);
    return;
  }

  if (command === "enable-all" || command === "disable-all") {
    const enabled = command === "enable-all";
    const scope = args[1];

    if (scope !== "agents" && scope !== "skills") {
      console.error(`Usage: ${cmdName} ${command} skills|agents`);
      process.exit(1);
    }

    const catalog = await buildCatalog(paths, config);
    const protectedSkills = getProtectedSkills(config);
    let changed = 0;

    if (scope === "agents") {
      for (const [name, info] of Object.entries(catalog.agents)) {
        if (info.isPackManaged) continue;
        if (info.enabled !== enabled) {
          const ok = await setAgentEnabled(name, enabled, paths);
          if (ok) changed++;
        }
      }
    } else {
      for (const [name, info] of Object.entries(catalog.skills)) {
        if (protectedSkills.has(name)) continue;
        if (info.enabled !== enabled) {
          const ok = await setSkillEnabled(name, enabled, paths, config);
          if (ok) changed++;
        }
      }
    }

    console.log(`\n  ${changed} ${scope}(s) ${enabled ? "enabled" : "disabled"}`);

    regenerateIndex(paths);

    const updated = await buildCatalog(paths, config);
    await saveState(updated, paths);
    const activeProfile = await getActiveProfileName(paths);
    displayCatalog(updated, paths, config, activeProfile);
    return;
  }

  // Unknown command - check if it's a profile name
  const profiles = await listProfiles(paths);
  if (profiles.includes(command)) {
    await applyProfile(command, paths, config);
    return;
  }

  console.error(`Unknown command: ${command}`);
  console.log();
  console.log("Usage:");
  console.log(`  ${cmdName}                              Show full catalog`);
  console.log(`  ${cmdName} status                       Same as above`);
  console.log(`  ${cmdName} hooks                        List hooks with wired/unwired state`);
  console.log(`  ${cmdName} packs                        Show pack install/wiring status`);
  console.log(`  ${cmdName} group list                   List all groups with status`);
  console.log(`  ${cmdName} group enable <name>          Enable all components in a group`);
  console.log(`  ${cmdName} group disable <name>         Disable all components in a group`);
  console.log(`  ${cmdName} <profile-name>               Apply a named profile`);
  console.log(`  ${cmdName} profile                      Show active profile and list`);
  console.log(`  ${cmdName} profile <name>               Apply a named profile`);
  console.log(`  ${cmdName} enable <name>                Enable a skill, agent, or plugin`);
  console.log(`  ${cmdName} disable <name>               Disable a skill, agent, or plugin`);
  console.log(`  ${cmdName} enable-all skills|agents     Enable all skills or agents`);
  console.log(`  ${cmdName} disable-all skills|agents    Disable all skills or agents`);
  console.log(`  ${cmdName} index                        Regenerate component index`);
  if (profiles.length > 0) {
    console.log();
    console.log(`  Available profiles: ${profiles.join(", ")}`);
  }
  process.exit(1);
}

main().catch((err) => {
  console.error("Fatal error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
