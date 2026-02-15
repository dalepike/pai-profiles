/**
 * Catalog functions: scan filesystem for skills, plugins, agents, and build catalog state.
 */

import { readdir, stat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { existsSync } from "node:fs";
import type { SkillInfo, PluginInfo, AgentInfo, CatalogState, ProvenanceRegistry } from "./types";
import type { Paths } from "./paths";
import type { ProfilesConfig } from "./config";
import { EMPTY_PLUGINS_REGISTRY } from "./paths";
import { readJSON } from "./helpers";

export async function catalogSkills(paths: Paths): Promise<Record<string, SkillInfo>> {
  const skills: Record<string, SkillInfo> = {};

  let entries: string[];
  try {
    entries = await readdir(paths.SKILLS_DIR);
  } catch {
    return skills;
  }

  for (const entry of entries) {
    if (entry.startsWith("_") || entry.startsWith(".") || entry === "skill-rules.json" || entry === "skill-index.json") continue;

    const dirPath = join(paths.SKILLS_DIR, entry);
    const stats = await stat(dirPath).catch(() => null);
    if (!stats?.isDirectory()) continue;

    const activePath = join(dirPath, "SKILL.md");
    const disabledPath = join(dirPath, "SKILL.md.disabled");

    let filePath: string | null = null;
    let enabled = false;

    if (existsSync(activePath)) {
      filePath = activePath;
      enabled = true;
    } else if (existsSync(disabledPath)) {
      filePath = disabledPath;
      enabled = false;
    }

    if (!filePath) continue;

    const fileStats = await stat(filePath).catch(() => null);
    let description = "";
    try {
      const content = await readFile(filePath, "utf-8");
      const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
      if (fmMatch) {
        const descMatch = fmMatch[1].match(/^description:\s*\|?\s*([\s\S]*?)(?=\n[a-z]+:|$)/m);
        if (descMatch) {
          description = descMatch[1].split("\n").map((l) => l.trim()).filter((l) => l).join(" ").trim();
        }
      }
    } catch {}

    skills[entry] = {
      enabled,
      sizeBytes: fileStats?.size ?? 0,
      description: description.slice(0, 80),
    };
  }

  return skills;
}

export async function catalogPlugins(paths: Paths): Promise<Record<string, PluginInfo>> {
  const plugins: Record<string, PluginInfo> = {};

  const installed = (await readJSON<{ plugins: Record<string, unknown[]> }>(paths.PLUGINS_FILE)) ?? EMPTY_PLUGINS_REGISTRY;
  const disabled = (await readJSON<{ plugins: Record<string, unknown[]> }>(paths.DISABLED_PLUGINS_FILE)) ?? EMPTY_PLUGINS_REGISTRY;

  for (const [name, entries] of Object.entries(installed.plugins ?? {}) as [string, any[]][]) {
    const latest = entries[0];
    plugins[name] = {
      installed: true,
      version: latest?.version ?? "unknown",
      enabledUser: true,
      enabledProject: true,
      effective: true,
    };
  }

  for (const [name, entries] of Object.entries(disabled.plugins ?? {}) as [string, any[]][]) {
    if (plugins[name]) continue;
    const latest = entries[0];
    plugins[name] = {
      installed: true,
      version: latest?.version ?? "unknown",
      enabledUser: false,
      enabledProject: false,
      effective: false,
    };
  }

  return plugins;
}

export async function loadPackAgents(paths: Paths): Promise<Set<string>> {
  const packAgents = new Set<string>();
  if (!paths.PROVENANCE_FILE) return packAgents;

  const provenance = await readJSON<ProvenanceRegistry>(paths.PROVENANCE_FILE);
  if (!provenance?.packs) return packAgents;

  for (const pack of Object.values(provenance.packs)) {
    const expects = pack?.provides?.expects_agents;
    if (Array.isArray(expects)) {
      for (const name of expects) {
        if (typeof name === "string") packAgents.add(name);
      }
    }
  }

  return packAgents;
}

export async function catalogAgents(paths: Paths): Promise<Record<string, AgentInfo>> {
  const agents: Record<string, AgentInfo> = {};
  const packAgents = await loadPackAgents(paths);

  let entries: string[];
  try {
    entries = await readdir(paths.AGENTS_DIR);
  } catch {
    return agents;
  }

  for (const entry of entries) {
    if (entry === "agent-rules.json" || entry === ".DS_Store") continue;
    if (entry.startsWith("_")) continue;

    const fullPath = join(paths.AGENTS_DIR, entry);
    const stats = await stat(fullPath).catch(() => null);
    if (!stats || stats.isDirectory()) continue;

    const isDisabled = entry.endsWith(".md.disabled");
    const isEnabled = entry.endsWith(".md") && !isDisabled;
    if (!isEnabled && !isDisabled) continue;

    const name = isDisabled
      ? entry.replace(/\.md\.disabled$/, "")
      : entry.replace(/\.md$/, "");

    agents[name] = {
      enabled: isEnabled,
      sizeBytes: stats.size,
      isPackManaged: packAgents.has(name),
    };
  }

  return agents;
}

export function estimateTokens(
  skills: Record<string, SkillInfo>,
  plugins: Record<string, PluginInfo>,
  agents: Record<string, AgentInfo>,
  config: ProfilesConfig
): number {
  let tokens = 0;

  for (const info of Object.values(skills)) {
    if (info.enabled) {
      tokens += Math.round(info.sizeBytes / 4);
    }
  }

  for (const [name, info] of Object.entries(plugins)) {
    if (info.effective) {
      tokens += config.pluginTokenEstimates[name] ?? 5000;
    }
  }

  for (const info of Object.values(agents)) {
    if (info.enabled) {
      tokens += Math.round(info.sizeBytes / 4);
    }
  }

  return tokens;
}

export async function buildCatalog(paths: Paths, config: ProfilesConfig): Promise<CatalogState> {
  const skills = await catalogSkills(paths);
  const plugins = await catalogPlugins(paths);
  const agents = await catalogAgents(paths);
  const estimatedTokens = estimateTokens(skills, plugins, agents, config);

  const enabledSkills = Object.values(skills).filter((s) => s.enabled).length;
  const enabledPlugins = Object.values(plugins).filter((p) => p.effective).length;
  const enabledAgents = Object.values(agents).filter((a) => a.enabled).length;

  return {
    catalogedAt: new Date().toISOString(),
    skills,
    plugins,
    agents,
    summary: {
      enabledSkills,
      totalSkills: Object.keys(skills).length,
      enabledPlugins,
      totalPlugins: Object.keys(plugins).length,
      enabledAgents,
      totalAgents: Object.keys(agents).length,
      estimatedTokens,
    },
  };
}
