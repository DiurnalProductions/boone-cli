import type {
  BooneResponse,
  BooneSettings,
  ConceptNode,
  ConformanceIssue,
  DoctorReport,
  GraphIndex,
  ResponsePlan,
  RouteStrategy,
} from './types.js';
import { getDefaultAnswerMode } from '../storage/settings.js';
import { getGraphIndex, queryGraph, getNode, getPrerequisiteChain, getNeighbors } from '../okf/index.js';
import { matchConcepts } from '../okf/loader.js';
import { extractContentSnippet, isApiIdentifier, normalizeRef } from '../okf/resolve.js';
import { shellQuote } from '../core/strings.js';
import { detectLLMProviders } from '../llm/detector.js';
import type { LLMProvider } from '../llm/provider.js';
import { loadSettings } from '../storage/settings.js';
import { getCachedLlmResponse, setCachedLlmResponse } from '../storage/cache.js';
import { loadPacks } from '../okf/loader.js';
import { loadGraphIndex } from '../okf/graph.js';
import { PACKS_DIR } from '../storage/paths.js';
import { checkRegistryReachable, loadCatalogContext } from '../okf/registry.js';

function assessComplexity(query: string, nodes: ConceptNode[]): 'low' | 'medium' | 'high' {
  const packs = new Set(nodes.map((n) => n.packId));
  const wordCount = query.split(/\s+/).length;

  if (packs.size > 2 || wordCount > 20) return 'high';
  if (packs.size > 1 || wordCount > 10 || query.includes(' vs ') || query.includes('compare')) return 'medium';
  return 'low';
}

function buildContext(nodes: ConceptNode[]): string {
  return nodes
    .slice(0, 8)
    .map((n) => `## ${n.title} (${n.packId})\n${n.content.slice(0, 1500)}`)
    .join('\n\n');
}

function stripLeadingHeading(content: string): string {
  return content.replace(/^#\s+.+\n+/, '').trim();
}

function isExactConceptMatch(query: string, node: ConceptNode): boolean {
  const q = normalizeRef(query);
  const conceptId = node.conceptId.toLowerCase();
  return (
    node.title.toLowerCase() === q ||
    conceptId === q ||
    conceptId.split('/').pop() === q ||
    node.id.toLowerCase() === q
  );
}

function graphOnlyAnswer(query: string, nodes: ConceptNode[], index: GraphIndex): string {
  if (nodes.length === 0) {
    return `No matching concepts found for "${query}".\n\nTry: boone search <term> or boone install <pack>`;
  }

  const primary = nodes[0];
  const exactMatch = isExactConceptMatch(query, primary);
  const identifierQuery = isApiIdentifier(query.trim());
  const neighbors = getNeighbors(index, primary.id);
  const prereqChain = [...new Map(getPrerequisiteChain(index, primary.id).map((n) => [n.id, n])).values()];

  const lines: string[] = [];

  if (!exactMatch) {
    lines.push(`> Best match for "${query}" — no dedicated concept page; showing **${primary.title}** [${primary.packId}]`);
    lines.push('');
  }

  lines.push(`# ${primary.title}`);
  lines.push('');

  const snippet = !exactMatch ? extractContentSnippet(primary.content, query.trim()) : null;
  if (snippet) {
    lines.push(stripLeadingHeading(snippet));
    lines.push('');
    lines.push(`_Full concept:_ \`boone graph ${shellQuote(primary.id)}\``);
  } else {
    lines.push(stripLeadingHeading(primary.content).slice(0, 2000));
  }
  lines.push('');

  const showPrereqs = !identifierQuery && prereqChain.length > 0;
  if (showPrereqs) {
    lines.push('## Prerequisites');
    for (const p of prereqChain.slice(0, 6)) {
      lines.push(`- ${p.title} (${p.packId})`);
    }
    lines.push('');
  } else if (identifierQuery && prereqChain.length > 0) {
    lines.push('## See also');
    lines.push(`- Prerequisites: ${prereqChain.slice(0, 3).map((p) => p.title).join(', ')}`);
    lines.push(`- \`boone graph ${shellQuote(primary.id)}\` for full context`);
    lines.push('');
  }

  if (neighbors.related.length > 0) {
    lines.push('## Related');
    for (const r of neighbors.related.slice(0, 5)) {
      lines.push(`- ${r.title} (${r.packId})`);
    }
    lines.push('');
  }

  if (neighbors.crossPack.length > 0) {
    lines.push('## Cross-pack links');
    for (const c of neighbors.crossPack.slice(0, 5)) {
      lines.push(`- ${c.title} (${c.packId})`);
    }
  }

  if (nodes.length > 1) {
    lines.push('');
    lines.push('## Other matches');
    for (const n of nodes.slice(1, 5)) {
      lines.push(`- ${n.title} (${n.packId}) — \`boone graph ${shellQuote(n.id)}\``);
    }
  }

  return lines.join('\n');
}

export class BooneRouter {
  constructor(
    private settings: BooneSettings,
    private index: GraphIndex,
    private localLlm: LLMProvider | null,
    private cloudLlms: LLMProvider[],
  ) {}

  route(query: string, matchedNodes: ConceptNode[], options: { useCloud?: boolean }): ResponsePlan {
    const nodes = matchedNodes;
    const packsInvolved = [...new Set(nodes.map((n) => n.packId))];
    const complexity = assessComplexity(query, nodes);

    let strategy: RouteStrategy = 'graph';
    let reason = 'LLM requested but unavailable — showing pack content';

    if (options.useCloud && this.cloudLlms.length > 0 && this.settings.cloud?.enabled) {
      strategy = 'cloud_llm';
      reason = 'Cloud LLM (--llm --cloud)';
    } else if (this.localLlm) {
      strategy = 'local_llm';
      reason = nodes.length === 0
        ? 'No graph matches — local LLM generation'
        : 'Local LLM synthesis from pack content';
    }

    return { strategy, reason, query, matchedNodes: nodes, packsInvolved, complexity };
  }

  async execute(
    query: string,
    options: {
      mode?: 'text' | 'json' | 'graph';
      useLlm?: boolean;
      useCloud?: boolean;
      graphReason?: string;
      llmSource?: 'default' | 'flag';
    } = {},
  ): Promise<BooneResponse> {
    const mode = options.mode ?? 'text';
    const graphResult = queryGraph(this.index, query);
    const useLlm = options.useLlm ?? false;

    const plan: ResponsePlan = useLlm
      ? this.route(query, graphResult.nodes, { useCloud: options.useCloud })
      : {
          strategy: 'graph',
          reason: options.graphReason ?? 'Knowledge pack content',
          query,
          matchedNodes: graphResult.nodes,
          packsInvolved: [...new Set(graphResult.nodes.map((n) => n.packId))],
          complexity: assessComplexity(query, graphResult.nodes),
        };

    if (useLlm && options.llmSource && plan.strategy === 'local_llm') {
      plan.reason += options.llmSource === 'default' ? ' (default)' : ' (--llm)';
    }
    if (useLlm && options.llmSource === 'default' && plan.strategy === 'cloud_llm') {
      plan.reason += ' (default)';
    }

    let answer: string;
    const sources = plan.matchedNodes;

    switch (plan.strategy) {
      case 'graph':
        answer = graphOnlyAnswer(query, plan.matchedNodes, this.index);
        break;

      case 'local_llm':
      case 'cloud_llm': {
        const provider =
          plan.strategy === 'local_llm'
            ? this.localLlm
            : this.cloudLlms[0];

        if (!provider) {
          answer = graphOnlyAnswer(query, plan.matchedNodes, this.index);
          plan.strategy = 'graph';
          plan.reason = 'LLM requested but unavailable — showing pack content';
          if (options.useLlm) {
            answer += '\n\n_Tip: run `boone llm select` or `boone setup` to configure a local LLM._';
          }
          break;
        }

        const cacheKey = `${plan.strategy}:${query}:${sources.map((s) => s.id).join(',')}`;
        const cached = await getCachedLlmResponse(cacheKey);
        if (cached) {
          answer = cached;
          break;
        }

        const context = buildContext(sources);
        const messages = [
          {
            role: 'system' as const,
            content:
              'You are Boone, a terminal-native knowledge assistant. Answer using the provided OKF knowledge graph context. Be concise and precise. Cite concept names when relevant.',
          },
          {
            role: 'user' as const,
            content: context
              ? `Context from knowledge packs:\n\n${context}\n\n---\n\nQuestion: ${query}`
              : `Question: ${query}`,
          },
        ];

        try {
          answer = await provider.chat(messages);
          await setCachedLlmResponse(cacheKey, answer);
        } catch (err) {
          answer = graphOnlyAnswer(query, plan.matchedNodes, this.index);
          answer += `\n\n[LLM fallback: ${err instanceof Error ? err.message : 'unknown error'}]`;
          plan.strategy = 'graph';
          plan.reason = 'LLM failed — fell back to graph-only';
        }
        break;
      }
    }

    return { plan, answer, sources, mode };
  }
}

export async function createRouter(settings?: BooneSettings): Promise<BooneRouter> {
  const resolvedSettings = settings ?? (await loadSettings());
  const index = await getGraphIndex();
  const { local, cloud } = await detectLLMProviders(resolvedSettings);
  return new BooneRouter(resolvedSettings, index, local, cloud);
}

export async function runDoctor(): Promise<DoctorReport> {
  const settings = await loadSettings();
  const packs = await loadPacks();
  const graphIndex = await loadGraphIndex();
  const { local, cloud } = await detectLLMProviders(settings);

  const issues: string[] = [];
  const suggestions: string[] = [];

  if (packs.length === 0) {
    issues.push('No OKF packs installed');
    suggestions.push('Run setup: boone setup');
    suggestions.push('Or browse catalog: boone catalog');
  }

  if (!graphIndex || Object.keys(graphIndex.nodes).length === 0) {
    issues.push('Graph index empty or missing');
    suggestions.push('Rebuild index: boone doctor --rebuild');
  }

  if (!local) {
    suggestions.push('Optional: configure local LLM for --llm and bridge: boone llm select');
  } else if (!settings.llm?.localModel) {
    suggestions.push('Select a model: boone llm select');
  }

  if (!settings.cloud?.enabled) {
    suggestions.push('Enable cloud providers in ~/.boone/settings.json (opt-in)');
  }

  const cloudConfigured: string[] = [];
  if (settings.cloud?.openai?.apiKey || process.env.OPENAI_API_KEY) cloudConfigured.push('openai');
  if (settings.cloud?.anthropic?.apiKey || process.env.ANTHROPIC_API_KEY) cloudConfigured.push('anthropic');
  if (settings.cloud?.gemini?.apiKey || process.env.GEMINI_API_KEY) cloudConfigured.push('gemini');

  const { checkPackConformance } = await import('../okf/loader.js');
  const conformanceIssues: ConformanceIssue[] = [];
  for (const pack of packs) {
    conformanceIssues.push(...(await checkPackConformance(pack.path, pack.id)));
  }
  if (conformanceIssues.length > 0) {
    issues.push(`${conformanceIssues.length} OKF v0.1 conformance issue(s) in installed packs`);
    suggestions.push('See conformanceIssues in: boone doctor --json');
  }

  const registryReachable = await checkRegistryReachable();
  let catalogPackCount = 0;
  let catalogSource = 'unknown';
  let catalogKind: 'local' | 'remote' = 'remote';
  if (registryReachable) {
    try {
      const ctx = await loadCatalogContext();
      catalogPackCount = ctx.catalog.packs.length;
      catalogSource = ctx.label;
      catalogKind = ctx.kind;
    } catch {
      /* ignore */
    }
  } else {
    const location = settings.registry?.path ? 'local catalog path' : 'registry.url';
    suggestions.push(`Catalog unavailable — check ${location} in settings or run: boone catalog use <path>`);
  }

  return {
    packsDir: PACKS_DIR,
    packsFound: packs.length,
    graphIndexValid: Boolean(graphIndex && Object.keys(graphIndex.nodes).length > 0),
    graphNodeCount: graphIndex ? Object.keys(graphIndex.nodes).length : 0,
    localLlmAvailable: Boolean(local),
    localLlmType: local ? `${local.name}${settings.llm?.localModel ? `/${settings.llm.localModel}` : ''}` : undefined,
    cloudProvidersConfigured: cloudConfigured,
    registryReachable,
    catalogSource,
    catalogKind,
    catalogPackCount,
    defaultAnswerMode: getDefaultAnswerMode(settings),
    conformanceIssues,
    issues,
    suggestions,
  };
}

export { getNode, getPrerequisiteChain, getNeighbors };
