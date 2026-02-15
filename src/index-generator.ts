/**
 * Component index generator - converted from standalone script to library function.
 *
 * Scans the filesystem to build:
 *   - component-index.json (unified index)
 *   - hook-registry.json (hook registry)
 *   - skill-rules.json (upstream skill activation data)
 *   - agent-rules.json (upstream agent activation data)
 */

import { readdir, readFile, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { existsSync } from "node:fs";
import type { Paths } from "./paths";

// ── Types ──────────────────────────────────────────────────────────────

interface SkillEntry {
  name: string;
  path: string;
  description: string;
  triggers: string[];
  tier: "always" | "deferred";
  enabled: boolean;
  sizeBytes: number;
}

interface AgentEntry {
  name: string;
  path: string;
  description: string;
  triggers: string[];
  enabled: boolean;
  sizeBytes: number;
  frontmatterName: string | null;
}

interface HookEntry {
  name: string;
  event: string;
  wired: boolean;
  command: string;
}

interface PluginEntry {
  name: string;
  version: string;
  enabled: boolean;
}

interface ComponentIndex {
  generated: string;
  generator: string;
  skills: Record<string, SkillEntry>;
  agents: Record<string, AgentEntry>;
  hooks: HookEntry[];
  plugins: Record<string, PluginEntry>;
  summary: {
    totalSkills: number;
    enabledSkills: number;
    totalAgents: number;
    enabledAgents: number;
    totalHooks: number;
    wiredHooks: number;
    totalPlugins: number;
    enabledPlugins: number;
  };
}

// ── Frontmatter Parser ─────────────────────────────────────────────────

function parseFrontmatter(content: string): { name: string; description: string } | null {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;

  const fm = match[1];
  const nameMatch = fm.match(/^name:\s*(.+)$/m);
  const name = nameMatch ? nameMatch[1].trim() : "";

  let description = "";
  const descMatch = fm.match(/^description:\s*\|?\s*([\s\S]*?)(?=\n[a-z]+:|$)/m);
  if (descMatch) {
    description = descMatch[1]
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l)
      .join(" ")
      .trim();
  }

  return { name, description };
}

function extractTriggers(description: string): string[] {
  const triggers: string[] = [];

  const useWhenMatch = description.match(/USE WHEN[^.]+/gi);
  if (useWhenMatch) {
    for (const m of useWhenMatch) {
      const words = m
        .replace(/USE WHEN/gi, "")
        .replace(/user (says|wants|mentions|asks)/gi, "")
        .replace(/['"]/g, "")
        .split(/[,\s]+/)
        .map((w) => w.toLowerCase().trim())
        .filter((w) => w.length > 2 && !["the", "and", "for", "with", "from", "about"].includes(w));
      triggers.push(...words);
    }
  }

  const keyTerms = description
    .toLowerCase()
    .match(
      /\b(scrape|parse|extract|research|blog|art|visual|mcp|osint|newsletter|voice|browser|automation|security|vuln|recon|upgrade|telos|council|eval|fabric|meeting|transcript|inbox|stakeholder|pedagogy|legislative|vault|garden|algorithm|red.?team|prompt|agent|system|cli|story)\b/g
    );
  if (keyTerms) triggers.push(...keyTerms);

  return [...new Set(triggers)];
}

// ── Always-loaded skills ──

const ALWAYS_LOADED = new Set(["CORE", "Profiles"]);

// ── Scan Skills ────────────────────────────────────────────────────────

async function scanSkills(paths: Paths): Promise<Record<string, SkillEntry>> {
  const skills: Record<string, SkillEntry> = {};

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

    try {
      const content = await readFile(filePath, "utf-8");
      const fileStats = await stat(filePath);
      const fm = parseFrontmatter(content);

      const name = fm?.name || entry;
      const description = fm?.description || "";
      const triggers = extractTriggers(description);
      const tier = ALWAYS_LOADED.has(name) ? "always" : "deferred";

      skills[name] = {
        name,
        path: `skills/${entry}/SKILL.md${enabled ? "" : ".disabled"}`,
        description,
        triggers,
        tier,
        enabled,
        sizeBytes: fileStats.size,
      };
    } catch {
      // Skip unreadable files
    }
  }

  return skills;
}

// ── Scan Agents ────────────────────────────────────────────────────────

async function scanAgents(paths: Paths): Promise<Record<string, AgentEntry>> {
  const agents: Record<string, AgentEntry> = {};

  let entries: string[];
  try {
    entries = await readdir(paths.AGENTS_DIR);
  } catch {
    return agents;
  }

  for (const entry of entries) {
    if (entry === "agent-rules.json" || entry === ".DS_Store" || entry.startsWith("_")) continue;

    const isDisabled = entry.endsWith(".md.disabled");
    const isEnabled = entry.endsWith(".md") && !isDisabled;
    if (!isEnabled && !isDisabled) continue;

    const fullPath = join(paths.AGENTS_DIR, entry);
    const stats = await stat(fullPath).catch(() => null);
    if (!stats || stats.isDirectory()) continue;

    const fileName = isDisabled
      ? entry.replace(/\.md\.disabled$/, "")
      : entry.replace(/\.md$/, "");

    try {
      const content = await readFile(fullPath, "utf-8");
      const fm = parseFrontmatter(content);

      const name = fileName;
      const frontmatterName = fm?.name || null;
      const description = fm?.description || "";
      const triggers = extractTriggers(description);

      agents[name] = {
        name,
        path: `agents/${entry}`,
        description,
        triggers,
        enabled: isEnabled,
        sizeBytes: stats.size,
        frontmatterName,
      };
    } catch {
      agents[fileName] = {
        name: fileName,
        path: `agents/${entry}`,
        description: "",
        triggers: [],
        enabled: isEnabled,
        sizeBytes: stats.size,
        frontmatterName: null,
      };
    }
  }

  return agents;
}

// ── Scan Hooks from settings.json ──────────────────────────────────────

async function scanHooks(paths: Paths): Promise<HookEntry[]> {
  const hooks: HookEntry[] = [];
  const settingsPaths = [paths.USER_SETTINGS, paths.PROJECT_SETTINGS].filter(Boolean);

  const seen = new Set<string>();

  for (const settingsPath of settingsPaths) {
    let settings: any;
    try {
      settings = JSON.parse(await readFile(settingsPath, "utf-8"));
    } catch {
      continue;
    }

    if (!settings?.hooks) continue;

    for (const [event, groups] of Object.entries(settings.hooks) as [string, any[]]) {
      if (!Array.isArray(groups)) continue;
      for (const group of groups) {
        const groupHooks = group?.hooks;
        if (!Array.isArray(groupHooks)) continue;
        for (const hook of groupHooks) {
          const cmd = hook?.command;
          if (typeof cmd !== "string") continue;

          const match = cmd.match(/\/hooks\/([^\s]+)/);
          const name = match ? match[1] : cmd.split("/").pop()?.split(" ")[0] || cmd;

          const key = `${event}:${name}`;
          if (seen.has(key)) continue;
          seen.add(key);

          hooks.push({
            name,
            event,
            wired: true,
            command: cmd,
          });
        }
      }
    }
  }

  // Also scan hooks directory for unwired hooks
  const hooksDir = join(paths.CLAUDE_DIR, "hooks");
  try {
    const hookFiles = await readdir(hooksDir);
    for (const file of hookFiles) {
      if (!file.endsWith(".ts") && !file.endsWith(".hook.ts")) continue;
      if (file.startsWith("_")) continue;

      const fStats = await stat(join(hooksDir, file)).catch(() => null);
      if (!fStats || fStats.isDirectory()) continue;

      const isWired = hooks.some((h) => h.name === file);
      if (!isWired) {
        hooks.push({
          name: file,
          event: "(unwired)",
          wired: false,
          command: "",
        });
      }
    }
  } catch {
    // hooks dir may not exist
  }

  return hooks;
}

// ── Scan Plugins ───────────────────────────────────────────────────────

async function scanPlugins(paths: Paths): Promise<Record<string, PluginEntry>> {
  const plugins: Record<string, PluginEntry> = {};

  try {
    const active = JSON.parse(await readFile(paths.PLUGINS_FILE, "utf-8"));
    for (const [name, entries] of Object.entries(active.plugins ?? {}) as [string, any[]][]) {
      const latest = entries[0];
      plugins[name] = {
        name,
        version: latest?.version ?? "unknown",
        enabled: true,
      };
    }
  } catch {
    // no active plugins
  }

  try {
    const disabled = JSON.parse(await readFile(paths.DISABLED_PLUGINS_FILE, "utf-8"));
    for (const [name, entries] of Object.entries(disabled.plugins ?? {}) as [string, any[]][]) {
      if (plugins[name]) continue;
      const latest = entries[0];
      plugins[name] = {
        name,
        version: latest?.version ?? "unknown",
        enabled: false,
      };
    }
  } catch {
    // no disabled plugins
  }

  return plugins;
}

// ── Generate Skill Rules (upstream format) ─────────────────────────────

function generateSkillRules(skills: Record<string, SkillEntry>): any {
  const rules: Record<string, any> = {};
  const priorityMap: Record<string, string> = {
    CORE: "critical",
    THEALGORITHM: "high",
    MeetingProcessor: "high",
    InboxProcessor: "high",
    Research: "high",
    Browser: "high",
  };

  for (const [name, skill] of Object.entries(skills)) {
    if (!skill.enabled) continue;

    const keywords = skill.triggers.slice(0, 10);
    const intentPatterns = extractIntentPatterns(skill.description);
    const priority = priorityMap[name] || "medium";

    rules[name] = {
      description: skill.description.slice(0, 120),
      uses: 0,
      triggers: {
        prompt: {
          keywords,
          intentPatterns,
        },
      },
      enforcement: "suggest",
      priority,
    };
  }

  return {
    version: "2.0",
    description: "Skill Activation Rules - Auto-generated by pai-profiles",
    metadata: {
      totalSkillsDefined: Object.keys(rules).length,
      lastUpdated: new Date().toISOString().split("T")[0],
      generator: "pai-profiles",
    },
    skills: rules,
  };
}

function extractIntentPatterns(description: string): string[] {
  const patterns: string[] = [];
  const quoted = description.match(/"([^"]+)"/g);
  if (quoted) {
    for (const q of quoted.slice(0, 5)) {
      const clean = q.replace(/"/g, "").toLowerCase();
      if (clean.length > 3 && clean.length < 40) {
        patterns.push(clean.replace(/\s+/g, ".*"));
      }
    }
  }
  return patterns;
}

// ── Generate Agent Rules (upstream format) ─────────────────────────────

function generateAgentRules(agents: Record<string, AgentEntry>): any {
  const rules: Record<string, any> = {};

  for (const [fileName, agent] of Object.entries(agents)) {
    if (!agent.enabled) continue;

    const name = agent.frontmatterName || fileName.toLowerCase().replace(/([A-Z])/g, "-$1").replace(/^-/, "");
    const keywords = agent.triggers.slice(0, 8);
    const intentPatterns = extractIntentPatterns(agent.description);

    rules[name] = {
      description: agent.description.slice(0, 120),
      uses: 0,
      triggers: {
        prompt: {
          keywords,
          intentPatterns,
        },
      },
      priority: "medium",
    };
  }

  return {
    version: "2.0",
    description: "Agent Activation Rules - Auto-generated by pai-profiles",
    metadata: {
      totalAgentsDefined: Object.keys(rules).length,
      lastUpdated: new Date().toISOString().split("T")[0],
      generator: "pai-profiles",
    },
    agents: rules,
  };
}

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Regenerate the component index by shelling out to itself.
 * This is the quick path used after enable/disable operations.
 */
export function regenerateIndex(paths: Paths): void {
  const { execSync } = require("node:child_process");
  const indexScript = join(paths.BIN_DIR, "generate-component-index.ts");
  if (existsSync(indexScript)) {
    try {
      execSync(`bun run "${indexScript}"`, { stdio: "pipe" });
    } catch {
      // Fall back to in-process generation
      generateIndexAsync(paths).catch(() => {
        console.warn("  Warning: Failed to regenerate component index");
      });
    }
  } else {
    // No external script, run in-process
    generateIndexAsync(paths).catch(() => {
      console.warn("  Warning: Failed to regenerate component index");
    });
  }
}

/**
 * Full index generation - can be called directly or as library function.
 */
export async function generateIndexAsync(paths: Paths, verbose = false): Promise<void> {
  if (verbose) console.log("Component Index Generator\n");

  const [skills, agents, hooks, plugins] = await Promise.all([
    scanSkills(paths),
    scanAgents(paths),
    scanHooks(paths),
    scanPlugins(paths),
  ]);

  const enabledSkills = Object.values(skills).filter((s) => s.enabled).length;
  const enabledAgents = Object.values(agents).filter((a) => a.enabled).length;
  const wiredHooks = hooks.filter((h) => h.wired).length;
  const enabledPlugins = Object.values(plugins).filter((p) => p.enabled).length;

  const index: ComponentIndex = {
    generated: new Date().toISOString(),
    generator: "pai-profiles v1.0.0",
    skills,
    agents,
    hooks,
    plugins,
    summary: {
      totalSkills: Object.keys(skills).length,
      enabledSkills,
      totalAgents: Object.keys(agents).length,
      enabledAgents,
      totalHooks: hooks.length,
      wiredHooks,
      totalPlugins: Object.keys(plugins).length,
      enabledPlugins,
    },
  };

  const INDEX_FILE = join(paths.BIN_DIR, "component-index.json");
  const HOOK_REGISTRY_FILE = join(paths.BIN_DIR, "hook-registry.json");
  const SKILL_RULES_FILE = join(paths.SKILLS_DIR, "skill-rules.json");
  const AGENT_RULES_FILE = join(paths.AGENTS_DIR, "agent-rules.json");

  await writeFile(INDEX_FILE, JSON.stringify(index, null, 2) + "\n");
  if (verbose) console.log(`  component-index.json: ${Object.keys(skills).length} skills, ${Object.keys(agents).length} agents, ${hooks.length} hooks, ${Object.keys(plugins).length} plugins`);

  const hookRegistry = {
    generated: new Date().toISOString(),
    hooks: hooks.sort((a, b) => a.event.localeCompare(b.event) || a.name.localeCompare(b.name)),
  };
  await writeFile(HOOK_REGISTRY_FILE, JSON.stringify(hookRegistry, null, 2) + "\n");
  if (verbose) console.log(`  hook-registry.json: ${hooks.length} hooks (${wiredHooks} wired)`);

  const skillRules = generateSkillRules(skills);
  await writeFile(SKILL_RULES_FILE, JSON.stringify(skillRules, null, 2) + "\n");
  if (verbose) console.log(`  skill-rules.json: ${Object.keys(skillRules.skills).length} skill rules`);

  const agentRules = generateAgentRules(agents);
  await writeFile(AGENT_RULES_FILE, JSON.stringify(agentRules, null, 2) + "\n");
  if (verbose) console.log(`  agent-rules.json: ${Object.keys(agentRules.agents).length} agent rules`);

  if (verbose) {
    console.log();
    console.log("Summary:");
    console.log(`  Skills: ${enabledSkills}/${Object.keys(skills).length} enabled`);
    console.log(`  Agents: ${enabledAgents}/${Object.keys(agents).length} enabled`);
    console.log(`  Hooks:  ${wiredHooks}/${hooks.length} wired`);
    console.log(`  Plugins: ${enabledPlugins}/${Object.keys(plugins).length} enabled`);
    console.log();
  }
}
