export interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ConceptFrontmatter {
  type?: string;
  title?: string;
  description?: string;
  resource?: string;
  tags?: string[];
  timestamp?: string;
  prerequisites?: string[];
  related?: string[];
  [key: string]: unknown;
}

export interface ConceptNode {
  id: string;
  conceptId: string;
  type: string;
  title: string;
  description?: string;
  resource?: string;
  timestamp?: string;
  pack: string;
  packId: string;
  filePath: string;
  content: string;
  prerequisites: string[];
  related: string[];
  links: string[];
  tags: string[];
  extra?: Record<string, unknown>;
}

export interface BundleManifest {
  okf_version?: string;
  id?: string;
  name?: string;
  version?: string;
  description?: string;
  tags?: string[];
}

export interface PackInfo {
  id: string;
  name: string;
  okfVersion?: string;
  version?: string;
  description?: string;
  path: string;
  conceptCount: number;
}

export interface GraphEdge {
  from: string;
  to: string;
  type: 'prerequisite' | 'related' | 'link' | 'cross_pack';
  inferred?: boolean;
  reason?: string;
}

export interface GraphIndex {
  version: number;
  builtAt: string;
  nodes: Record<string, ConceptNode>;
  edges: GraphEdge[];
  inferredEdges?: GraphEdge[];
  packIds: string[];
}

export interface GraphQueryResult {
  nodes: ConceptNode[];
  edges: GraphEdge[];
  paths?: string[][];
}

export interface ConformanceIssue {
  packId: string;
  filePath: string;
  rule: string;
  message: string;
}

export type RouteStrategy = 'graph' | 'local_llm' | 'cloud_llm';

export interface ResponsePlan {
  strategy: RouteStrategy;
  reason: string;
  query: string;
  matchedNodes: ConceptNode[];
  packsInvolved: string[];
  complexity: 'low' | 'medium' | 'high';
}

export interface BooneResponse {
  plan: ResponsePlan;
  answer: string;
  sources: ConceptNode[];
  mode: 'text' | 'json' | 'graph';
}

export type AnswerMode = 'graph' | 'llm';

export interface BooneSettings {
  defaults?: {
    answerMode?: AnswerMode;
  };
  llm?: {
    localEndpoint?: string;
    localType?: 'ollama' | 'llamacpp' | 'custom';
    localModel?: string;
    preferLocal?: boolean;
  };
  cloud?: {
    openai?: { apiKey?: string; model?: string };
    anthropic?: { apiKey?: string; model?: string };
    gemini?: { apiKey?: string; model?: string };
    enabled?: boolean;
  };
  output?: {
    defaultMode?: 'text' | 'json';
  };
  registry?: {
    url?: string;
    path?: string;
    root?: string;
    catalogTtlMs?: number;
    autoFetch?: boolean;
  };
  setup?: {
    completedAt?: string;
  };
}

export interface DoctorReport {
  packsDir: string;
  packsFound: number;
  graphIndexValid: boolean;
  graphNodeCount: number;
  localLlmAvailable: boolean;
  localLlmType?: string;
  cloudProvidersConfigured: string[];
  registryReachable: boolean;
  catalogSource: string;
  catalogKind: 'local' | 'remote';
  catalogPackCount: number;
  defaultAnswerMode: AnswerMode;
  conformanceIssues: ConformanceIssue[];
  issues: string[];
  suggestions: string[];
}

export type CatalogPackSource =
  | {
      type: 'github';
      owner: string;
      repo: string;
      ref: string;
    }
  | {
      type: 'local';
      path: string;
    };

export interface CatalogPackEntry {
  id: string;
  name: string;
  description?: string;
  version?: string;
  tags?: string[];
  source: CatalogPackSource;
}

export interface OkfCatalog {
  catalog_version: string;
  repository: string;
  packs: CatalogPackEntry[];
}
