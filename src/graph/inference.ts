import type { ConceptNode, GraphEdge, GraphIndex } from '../core/types.js';
import type { LLMProvider } from '../llm/provider.js';
import { getPackSubgraph } from './traversal.js';
import { getAllEdges } from './edges.js';
import { mergeInferredEdges } from './edges.js';
import { saveGraphIndex } from '../okf/graph.js';
import { loadPacks } from '../okf/loader.js';

const MAX_CONCEPTS_PER_PACK = 20;

export interface InferredLink {
  from: string;
  to: string;
  type: GraphEdge['type'];
  reason: string;
  confidence?: number;
}

export interface BridgeResult {
  packs: string[];
  links: InferredLink[];
  model: string;
}

function resolvePackId(ref: string, packIds: string[]): string | null {
  const lower = ref.toLowerCase();
  return (
    packIds.find((id) => id.toLowerCase() === lower) ??
    packIds.find((id) => id.toLowerCase().includes(lower)) ??
    packIds.find((id) => lower.includes(id.replace(/-okf$/, ''))) ??
    null
  );
}

function summarizeConcept(node: ConceptNode): string {
  const preview = node.content.replace(/^#.*\n/m, '').trim().slice(0, 180);
  return `- ${node.id} | ${node.title}\n  ${preview}`;
}

function buildPackSummary(nodes: ConceptNode[], packId: string): string {
  const sampled = nodes.slice(0, MAX_CONCEPTS_PER_PACK);
  const lines = sampled.map(summarizeConcept);
  if (nodes.length > MAX_CONCEPTS_PER_PACK) {
    lines.push(`  ... and ${nodes.length - MAX_CONCEPTS_PER_PACK} more concepts`);
  }
  return `### ${packId} (${nodes.length} concepts)\n${lines.join('\n')}`;
}

function parseInferenceResponse(raw: string): InferredLink[] {
  const jsonMatch = raw.match(/\[[\s\S]*\]/);
  if (!jsonMatch) return [];

  try {
    const parsed = JSON.parse(jsonMatch[0]) as Array<{
      from?: string;
      to?: string;
      relationship?: string;
      type?: string;
      reason?: string;
      confidence?: number;
    }>;

    return parsed
      .filter((item) => item.from && item.to)
      .map((item) => ({
        from: item.from!,
        to: item.to!,
        type: normalizeEdgeType(item.relationship ?? item.type ?? 'cross_pack'),
        reason: item.reason ?? 'Inferred by local LLM',
        confidence: item.confidence,
      }));
  } catch {
    return [];
  }
}

function normalizeEdgeType(value: string): GraphEdge['type'] {
  const v = value.toLowerCase();
  if (v.includes('prereq')) return 'prerequisite';
  if (v === 'related') return 'related';
  return 'cross_pack';
}

function validateLinks(links: InferredLink[], index: GraphIndex): InferredLink[] {
  return links.filter((link) => index.nodes[link.from] && index.nodes[link.to]);
}

async function inferPackPair(
  provider: LLMProvider,
  index: GraphIndex,
  packA: string,
  packB: string,
): Promise<InferredLink[]> {
  const nodesA = getPackSubgraph(index, packA);
  const nodesB = getPackSubgraph(index, packB);

  if (nodesA.length === 0 || nodesB.length === 0) return [];

  const prompt = `You are Boone, a knowledge graph assistant. Analyze concepts from two OKF packs and infer semantic relationships BETWEEN them.

${buildPackSummary(nodesA, packA)}

${buildPackSummary(nodesB, packB)}

Return ONLY a JSON array (no markdown prose) of cross-pack links:
[
  {
    "from": "pack-a:concept-id",
    "to": "pack-b:concept-id",
    "relationship": "prerequisite|related|cross_pack",
    "confidence": 0.85,
    "reason": "brief explanation"
  }
]

Rules:
- Use exact concept ids from above (format pack-id:concept-id)
- Only link concepts from DIFFERENT packs
- Include 3-12 high-confidence links
- prerequisite: concept A should be understood before B
- related: concepts share ideas
- cross_pack: conceptual bridge across domains`;

  const response = await provider.chat([
    {
      role: 'system',
      content: 'You output valid JSON arrays only. No commentary outside JSON.',
    },
    { role: 'user', content: prompt },
  ]);

  return validateLinks(parseInferenceResponse(response), index);
}

export async function bridgePacks(
  index: GraphIndex,
  provider: LLMProvider,
  packRefs: string[],
  modelName: string,
): Promise<BridgeResult> {
  const installed = await loadPacks();
  const packIds = installed.map((p) => p.id);

  const resolved = packRefs
    .map((ref) => resolvePackId(ref, packIds))
    .filter((id): id is string => Boolean(id));

  const unique = [...new Set(resolved)];
  if (unique.length < 2) {
    throw new Error(
      `Need at least 2 installed packs. Installed: ${packIds.join(', ') || 'none'}`,
    );
  }

  const allLinks: InferredLink[] = [];

  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      process.stderr.write(`Inferring links: ${unique[i]} ↔ ${unique[j]}...\n`);
      const links = await inferPackPair(provider, index, unique[i], unique[j]);
      allLinks.push(...links);
    }
  }

  return {
    packs: unique,
    links: allLinks,
    model: modelName,
  };
}

export async function saveInferredLinks(
  index: GraphIndex,
  links: InferredLink[],
): Promise<GraphIndex> {
  const edges: GraphEdge[] = links.map((link) => ({
    from: link.from,
    to: link.to,
    type: link.type,
    inferred: true,
    reason: link.reason,
  }));

  const updated: GraphIndex = {
    ...index,
    inferredEdges: mergeInferredEdges(index, edges),
  };

  await saveGraphIndex(updated);
  return updated;
}

export function formatBridgeResult(result: BridgeResult): string {
  if (result.links.length === 0) {
    return 'No cross-pack links inferred.';
  }

  const lines = [
    `Inferred ${result.links.length} cross-pack link(s) using ${result.model}\n`,
  ];

  for (const link of result.links) {
    lines.push(`• ${link.from} → ${link.to} [${link.type}]`);
    lines.push(`  ${link.reason}`);
  }

  return lines.join('\n');
}
