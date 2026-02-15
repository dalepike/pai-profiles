/**
 * Pack status display: check component wiring, show installed/available packs.
 * Only active when packsSourceDir and provenanceFile are configured.
 */

import { readdir, stat, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentInfo, PackComponentStatus, PackStatus } from "./types";
import type { Paths } from "./paths";
import type { ProfilesConfig } from "./config";
import { readJSON } from "./helpers";
import { catalogAgents } from "./catalog";

export function getWiredHooks(settings: Record<string, unknown> | null): Set<string> {
  const wired = new Set<string>();
  if (!settings || !("hooks" in settings)) return wired;
  const hooks = settings.hooks as Record<string, unknown>;

  for (const eventHooks of Object.values(hooks) as unknown[]) {
    if (!Array.isArray(eventHooks)) continue;
    for (const group of eventHooks) {
      const groupHooks = (group as Record<string, unknown>)?.hooks;
      if (!Array.isArray(groupHooks)) continue;
      for (const hook of groupHooks) {
        const cmd = (hook as Record<string, unknown>)?.command;
        if (typeof cmd !== "string") continue;
        const match = cmd.match(/\/hooks\/([^\s]+)/);
        if (match) wired.add(match[1]);
      }
    }
  }

  return wired;
}

export async function getActiveSkills(paths: Paths): Promise<Map<string, boolean>> {
  const skills = new Map<string, boolean>();

  let entries: string[];
  try {
    entries = await readdir(paths.SKILLS_DIR);
  } catch {
    return skills;
  }

  for (const entry of entries) {
    if (entry.startsWith("_") || entry === "skill-rules.json" || entry === ".DS_Store") continue;
    const fullPath = join(paths.SKILLS_DIR, entry);
    const stats = await stat(fullPath).catch(() => null);
    if (!stats?.isDirectory()) continue;

    const hasActive = await stat(join(fullPath, "SKILL.md")).catch(() => null);
    const hasDisabled = await stat(join(fullPath, "SKILL.md.disabled")).catch(() => null);

    if (hasActive || hasDisabled) {
      skills.set(entry, !!hasActive);
    }
  }

  return skills;
}

async function getUpstreamPackVersion(packsSourceDir: string, packName: string): Promise<string | null> {
  const readmePath = join(packsSourceDir, packName, "README.md");
  try {
    const content = await readFile(readmePath, "utf-8");
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
    if (!fmMatch) return "unknown";
    const verMatch = fmMatch[1].match(/^version:\s*(.+)$/m);
    return verMatch ? verMatch[1].trim() : "unknown";
  } catch {
    return null;
  }
}

async function getUpstreamPackDescription(packsSourceDir: string, packName: string): Promise<string | null> {
  const readmePath = join(packsSourceDir, packName, "README.md");
  try {
    const content = await readFile(readmePath, "utf-8");
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
    if (!fmMatch) return null;
    const descMatch = fmMatch[1].match(/^description:\s*(.+)$/m);
    return descMatch ? descMatch[1].trim() : null;
  } catch {
    return null;
  }
}

export function checkPackComponents(
  pack: { provides?: Record<string, string[]> },
  wiredHooks: Set<string>,
  activeSkills: Map<string, boolean>,
  agents: Record<string, AgentInfo>
): PackComponentStatus[] {
  const components: PackComponentStatus[] = [];
  const provides = pack?.provides;
  if (!provides) return components;

  if (Array.isArray(provides.hooks)) {
    for (const hookName of provides.hooks) {
      const isFile = hookName.endsWith(".ts");
      if (isFile) {
        const active = wiredHooks.has(hookName);
        components.push({
          name: hookName,
          type: "hook",
          active,
          detail: active ? undefined : "not wired in settings.json",
        });
      } else {
        components.push({
          name: hookName,
          type: "hook",
          active: false,
          detail: "descriptive entry, not wired",
        });
      }
    }
  }

  if (Array.isArray(provides.skills)) {
    for (const skillName of provides.skills) {
      const isActive = activeSkills.get(skillName);
      if (isActive === undefined) {
        components.push({ name: skillName, type: "skill", active: false, detail: "not found in skills/" });
      } else {
        components.push({ name: skillName, type: "skill", active: isActive, detail: isActive ? undefined : "SKILL.md.disabled" });
      }
    }
  }

  if (Array.isArray(provides.expects_agents)) {
    for (const agentName of provides.expects_agents) {
      const info = agents[agentName];
      if (!info) {
        components.push({ name: agentName, type: "agent", active: false, detail: "agent file not found" });
      } else {
        components.push({ name: agentName, type: "agent", active: info.enabled, detail: info.enabled ? undefined : ".md.disabled" });
      }
    }
  }

  if (Array.isArray(provides.tools)) {
    for (const toolName of provides.tools) {
      components.push({ name: toolName, type: "tool", active: true });
    }
  }

  if (Array.isArray(provides.other)) {
    for (const item of provides.other) {
      components.push({ name: item, type: "other", active: true });
    }
  }

  return components;
}

export async function displayPacks(paths: Paths, config: ProfilesConfig): Promise<void> {
  if (!paths.PROVENANCE_FILE) {
    console.error("\n  Pack status is not configured. Set provenanceFile in pai-profiles.json to enable.");
    process.exit(1);
  }

  const provenance = await readJSON<{ packs: Record<string, any> }>(paths.PROVENANCE_FILE);
  const projectSettings = await readJSON<Record<string, unknown>>(paths.PROJECT_SETTINGS);
  const userSettings = await readJSON<Record<string, unknown>>(paths.USER_SETTINGS);
  const wiredHooks = getWiredHooks(projectSettings);
  for (const h of getWiredHooks(userSettings)) wiredHooks.add(h);
  const activeSkills = await getActiveSkills(paths);
  const agents = await catalogAgents(paths);

  const installed: PackStatus[] = [];
  const installedNames = new Set<string>();

  if (provenance?.packs) {
    for (const [packName, pack] of Object.entries(provenance.packs)) {
      installedNames.add(packName);
      const components = checkPackComponents(pack, wiredHooks, activeSkills, agents);
      const upstreamVersion = paths.PAI_SOURCE_DIR
        ? await getUpstreamPackVersion(paths.PAI_SOURCE_DIR, packName)
        : null;

      installed.push({
        name: packName,
        version: pack.version ?? "unknown",
        category: pack.category ?? "Unknown",
        upstreamVersion,
        components,
        allActive: components.length === 0 || components.every((c) => c.active),
      });
    }
  }

  installed.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

  const available: { name: string; version: string; description: string }[] = [];
  if (paths.PAI_SOURCE_DIR) {
    let upstreamEntries: string[];
    try {
      upstreamEntries = await readdir(paths.PAI_SOURCE_DIR);
    } catch {
      upstreamEntries = [];
    }

    for (const entry of upstreamEntries) {
      if (!entry.startsWith("pai-")) continue;
      if (installedNames.has(entry)) continue;
      const fullPath = join(paths.PAI_SOURCE_DIR, entry);
      const stats = await stat(fullPath).catch(() => null);
      if (!stats?.isDirectory()) continue;

      const ver = await getUpstreamPackVersion(paths.PAI_SOURCE_DIR, entry);
      const desc = await getUpstreamPackDescription(paths.PAI_SOURCE_DIR, entry);
      available.push({ name: entry, version: ver ?? "unknown", description: desc ?? "" });
    }
    available.sort((a, b) => a.name.localeCompare(b.name));
  }

  const installedWithUpstream = installed.filter((p) => p.upstreamVersion !== null);
  const installedNoUpstream = installed.filter((p) => p.upstreamVersion === null);

  console.log();
  console.log("Pack Status");
  console.log("===========");

  console.log();
  console.log(`INSTALLED PACKS (${installed.length})`);

  for (const pack of installedWithUpstream) {
    const versionInfo =
      pack.upstreamVersion && pack.upstreamVersion !== pack.version
        ? `  \x1b[33m(upstream: v${pack.upstreamVersion})\x1b[0m`
        : "";
    const statusIcon = pack.allActive ? "\x1b[32m\u2713\x1b[0m" : "\x1b[33m\u25CB\x1b[0m";
    console.log();
    console.log(
      `  ${statusIcon} ${pack.name.padEnd(30)} v${pack.version}${versionInfo}  \x1b[90m${pack.category}\x1b[0m`
    );

    for (const comp of pack.components) {
      if (comp.active) {
        console.log(`    \x1b[32m[ON]\x1b[0m  ${comp.name} \x1b[90m(${comp.type})\x1b[0m`);
      } else {
        const reason = comp.detail ? ` - ${comp.detail}` : "";
        console.log(`    \x1b[90m[--]\x1b[0m  \x1b[90m${comp.name} (${comp.type})${reason}\x1b[0m`);
      }
    }
  }

  if (installedNoUpstream.length > 0) {
    console.log();
    console.log(`INSTALLED BUT NOT IN UPSTREAM (${installedNoUpstream.length})`);
    for (const pack of installedNoUpstream) {
      const statusIcon = pack.allActive ? "\x1b[32m\u2713\x1b[0m" : "\x1b[33m\u25CB\x1b[0m";
      console.log();
      console.log(
        `  ${statusIcon} ${pack.name.padEnd(30)} v${pack.version}  \x1b[90m${pack.category}\x1b[0m`
      );
      for (const comp of pack.components) {
        if (comp.active) {
          console.log(`    \x1b[32m[ON]\x1b[0m  ${comp.name} \x1b[90m(${comp.type})\x1b[0m`);
        } else {
          const reason = comp.detail ? ` - ${comp.detail}` : "";
          console.log(`    \x1b[90m[--]\x1b[0m  \x1b[90m${comp.name} (${comp.type})${reason}\x1b[0m`);
        }
      }
    }
  }

  if (available.length > 0) {
    console.log();
    console.log(`AVAILABLE - NOT INSTALLED (${available.length})`);
    console.log();
    for (const pack of available) {
      const desc = pack.description.length > 70 ? pack.description.slice(0, 67) + "..." : pack.description;
      console.log(`  ${pack.name.padEnd(34)} v${pack.version}  \x1b[90m${desc}\x1b[0m`);
    }
  }

  console.log();
}
