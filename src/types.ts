/**
 * Shared type definitions for the Profiles Manager.
 */

export interface PluginInfo {
  installed: boolean;
  version: string;
  enabledUser: boolean;
  enabledProject: boolean;
  effective: boolean;
}

export interface AgentInfo {
  enabled: boolean;
  sizeBytes: number;
  isPackManaged: boolean;
}

export interface SkillInfo {
  enabled: boolean;
  sizeBytes: number;
  description: string;
}

export interface CatalogState {
  catalogedAt: string;
  skills: Record<string, SkillInfo>;
  plugins: Record<string, PluginInfo>;
  agents: Record<string, AgentInfo>;
  summary: {
    enabledSkills: number;
    totalSkills: number;
    enabledPlugins: number;
    totalPlugins: number;
    enabledAgents: number;
    totalAgents: number;
    estimatedTokens: number;
  };
}

export interface ProfileDef {
  version?: string;
  name: string;
  description: string;
  groups?: string[];
  components?: string[];
  skills?: { mode: string; enabled?: string[] };
  agents?: { mode: string; enabled?: string[] };
  hooks?: { mode: string; enabled?: string[] };
  plugins?: { mode: string; enabled?: string[] };
}

export interface PackComponentStatus {
  name: string;
  type: "hook" | "skill" | "agent" | "tool" | "other";
  active: boolean;
  detail?: string;
}

export interface PackStatus {
  name: string;
  version: string;
  category: string;
  upstreamVersion: string | null;
  components: PackComponentStatus[];
  allActive: boolean;
}

export interface ProvenancePackEntry {
  version: string;
  category: string;
  type?: "pack" | "plugin" | "custom";
  provides: {
    skills?: string[];
    hooks?: string[];
    expects_agents?: string[];
    tools?: string[];
    mcp_tools?: string[];
    other?: string[];
  };
}

export interface ProvenanceRegistry {
  version: string;
  description: string;
  packs: Record<string, ProvenancePackEntry>;
  external: Record<string, unknown>;
  custom: Record<string, unknown>;
  archived?: Record<string, unknown>;
}
