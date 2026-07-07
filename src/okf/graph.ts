import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import type {
  ConceptNode,
  GraphEdge,
  GraphIndex,
  GraphQueryResult,
} from '../core/types.js';
import { GRAPH_INDEX_PATH } from '../storage/paths.js';
import { ensureBooneHome } from '../storage/settings.js';
import { loadPacks, parseConcepts, packNeedsRebuild, matchConcepts } from './loader.js';
import { getAllEdges } from '../graph/edges.js';
import { resolveConcept } from './resolve.js';

const INDEX_VERSION = 2;

function buildEdges(nodes: ConceptNode[]): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const nodeIds = new Set(nodes.map((n) => n.id));

  for (const node of nodes) {
    for (const link of node.links) {
      const target = nodeIds.has(link) ? link : findFuzzyNode(link, nodes);
      if (target && target !== node.id) {
        edges.push({ from: node.id, to: target, type: 'link' });
      }
    }
    for (const prereq of node.prerequisites) {
      const target = nodeIds.has(prereq) ? prereq : findFuzzyNode(prereq, nodes);
      if (target) {
        edges.push({ from: target, to: node.id, type: 'prerequisite' });
      }
    }
    for (const related of node.related) {
      const target = nodeIds.has(related) ? related : findFuzzyNode(related, nodes);
      if (target && target !== node.id) {
        edges.push({ from: node.id, to: target, type: 'related' });
      }
    }
  }

  return dedupeEdges(edges);
}

function findFuzzyNode(ref: string, nodes: ConceptNode[]): string | null {
  const conceptPart = ref.includes(':') ? ref.split(':').slice(1).join(':') : ref;
  const base = conceptPart.split('/').pop() ?? conceptPart;
  const match = nodes.find(
    (n) =>
      n.id === ref ||
      n.conceptId === conceptPart ||
      n.conceptId.split('/').pop() === base ||
      n.title.toLowerCase() === base.toLowerCase(),
  );
  return match?.id ?? null;
}

function dedupeEdges(edges: GraphEdge[]): GraphEdge[] {
  const seen = new Set<string>();
  return edges.filter((e) => {
    const key = `${e.from}|${e.to}|${e.type}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function buildGraphIndex(force = false): Promise<GraphIndex> {
  const packs = await loadPacks();
  if (packs.length === 0) {
    return { version: INDEX_VERSION, builtAt: new Date().toISOString(), nodes: {}, edges: [], packIds: [] };
  }

  if (!force) {
    const existing = await loadGraphIndex();
    if (existing) {
      let needsRebuild = false;
      for (const pack of packs) {
        if (await packNeedsRebuild(pack.id, pack.path)) {
          needsRebuild = true;
          break;
        }
      }
      if (!needsRebuild && Object.keys(existing.nodes).length > 0) {
        return existing;
      }
    }
  }

  const priorInferred = (await loadGraphIndex())?.inferredEdges ?? [];

  const allNodes: ConceptNode[] = [];
  for (const pack of packs) {
    const concepts = await parseConcepts(pack.path, pack.id);
    allNodes.push(...concepts);
  }

  const nodes: Record<string, ConceptNode> = {};
  for (const node of allNodes) {
    nodes[node.id] = node;
  }

  const index: GraphIndex = {
    version: INDEX_VERSION,
    builtAt: new Date().toISOString(),
    nodes,
    edges: buildEdges(allNodes),
    inferredEdges: priorInferred.filter(
      (e) => nodes[e.from] && nodes[e.to],
    ),
    packIds: packs.map((p) => p.id),
  };

  await saveGraphIndex(index);
  return index;
}

export async function loadGraphIndex(): Promise<GraphIndex | null> {
  await ensureBooneHome();
  if (!existsSync(GRAPH_INDEX_PATH)) return null;
  try {
    const raw = await readFile(GRAPH_INDEX_PATH, 'utf-8');
    const index = JSON.parse(raw) as GraphIndex;
    if (index.version !== INDEX_VERSION) return null;
    return index;
  } catch {
    return null;
  }
}

export async function saveGraphIndex(index: GraphIndex): Promise<void> {
  await ensureBooneHome();
  await writeFile(GRAPH_INDEX_PATH, JSON.stringify(index, null, 2), 'utf-8');
}

export async function getGraphIndex(): Promise<GraphIndex> {
  const cached = await loadGraphIndex();
  if (cached && Object.keys(cached.nodes).length > 0) {
    const packs = await loadPacks();
    for (const pack of packs) {
      if (await packNeedsRebuild(pack.id, pack.path)) {
        return buildGraphIndex(true);
      }
    }
    return cached;
  }
  return buildGraphIndex();
}

export function queryGraph(index: GraphIndex, query: string): GraphQueryResult {
  const nodeList = Object.values(index.nodes);
  const matched = matchConcepts(nodeList, query);

  const matchedIds = new Set(matched.map((n) => n.id));
  const edges = getAllEdges(index).filter((e) => matchedIds.has(e.from) || matchedIds.has(e.to));

  const relatedNodes = new Map<string, ConceptNode>();
  for (const edge of edges) {
    if (index.nodes[edge.from]) relatedNodes.set(edge.from, index.nodes[edge.from]);
    if (index.nodes[edge.to]) relatedNodes.set(edge.to, index.nodes[edge.to]);
  }

  const allNodes = [...matched];
  for (const [id, node] of relatedNodes) {
    if (!matchedIds.has(id)) allNodes.push(node);
  }

  return { nodes: allNodes, edges };
}

export function getNode(
  index: GraphIndex,
  ref: string,
  options: { exact?: boolean } = {},
): ConceptNode | null {
  if (index.nodes[ref]) return index.nodes[ref];

  if (options.exact) {
    const lower = ref.toLowerCase();
    for (const node of Object.values(index.nodes)) {
      const conceptId = node.conceptId.toLowerCase();
      if (
        node.id.toLowerCase() === lower ||
        conceptId === lower ||
        conceptId.split('/').pop() === lower ||
        node.title.toLowerCase() === lower
      ) {
        return node;
      }
    }
    return null;
  }

  return resolveConcept(index, ref).node;
}

export function resolveConceptRef(
  index: GraphIndex,
  ref: string,
  options?: { exact?: boolean },
) {
  const direct =
    index.nodes[ref] ??
    Object.values(index.nodes).find((n) => n.id.toLowerCase() === ref.toLowerCase());
  if (direct) {
    return { node: direct, nearHits: [], autoResolved: false, query: ref };
  }

  if (options?.exact) {
    const node = getNode(index, ref, { exact: true });
    return { node, nearHits: [], autoResolved: false, query: ref };
  }
  return resolveConcept(index, ref);
}

export function getPrerequisiteChain(index: GraphIndex, nodeId: string): ConceptNode[] {
  const chain: ConceptNode[] = [];
  const visited = new Set<string>();
  const emitted = new Set<string>();
  const prereqEdges = getAllEdges(index).filter((e) => e.type === 'prerequisite');

  function walk(id: string): void {
    if (visited.has(id)) return;
    visited.add(id);

    const prereqs = prereqEdges.filter((e) => e.to === id).map((e) => e.from);
    for (const prereq of prereqs) {
      walk(prereq);
      const node = index.nodes[prereq];
      if (node && !emitted.has(prereq)) {
        emitted.add(prereq);
        chain.push(node);
      }
    }
  }

  walk(nodeId);
  return chain;
}

export function getNeighbors(index: GraphIndex, nodeId: string): { prerequisites: ConceptNode[]; related: ConceptNode[]; crossPack: ConceptNode[] } {
  const prerequisites: ConceptNode[] = [];
  const related: ConceptNode[] = [];
  const crossPack: ConceptNode[] = [];

  for (const edge of getAllEdges(index)) {
    if (edge.to === nodeId && edge.type === 'prerequisite') {
      const n = index.nodes[edge.from];
      if (n) prerequisites.push(n);
    }
    if ((edge.from === nodeId || edge.to === nodeId) && edge.type === 'related') {
      const otherId = edge.from === nodeId ? edge.to : edge.from;
      const n = index.nodes[otherId];
      if (n) related.push(n);
    }
    if (edge.from === nodeId && edge.type === 'cross_pack') {
      const n = index.nodes[edge.to];
      if (n) crossPack.push(n);
    }
  }

  return { prerequisites, related, crossPack };
}
