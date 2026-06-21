import type { GraphIndex, ConceptNode } from '../core/types.js';
import { getNode } from '../okf/graph.js';
import { getAllEdges } from './edges.js';

export function findPath(
  index: GraphIndex,
  fromRef: string,
  toRef: string,
): string[] | null {
  const from = getNode(index, fromRef);
  const to = getNode(index, toRef);
  if (!from || !to) return null;

  const adjacency = buildAdjacency(index);
  const queue: Array<{ id: string; path: string[] }> = [{ id: from.id, path: [from.id] }];
  const visited = new Set<string>([from.id]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.id === to.id) return current.path;

    for (const neighbor of adjacency.get(current.id) ?? []) {
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        queue.push({ id: neighbor, path: [...current.path, neighbor] });
      }
    }
  }

  return null;
}

export function findMultiPath(
  index: GraphIndex,
  refs: string[],
): string[] | null {
  if (refs.length < 2) return null;

  let fullPath: string[] | null = null;
  for (let i = 0; i < refs.length - 1; i++) {
    const segment = findPath(index, refs[i], refs[i + 1]);
    if (!segment) return null;
    if (!fullPath) {
      fullPath = segment;
    } else {
      fullPath = [...fullPath, ...segment.slice(1)];
    }
  }
  return fullPath;
}

function buildAdjacency(index: GraphIndex): Map<string, string[]> {
  const adj = new Map<string, Set<string>>();

  function addEdge(a: string, b: string): void {
    if (!adj.has(a)) adj.set(a, new Set());
    adj.get(a)!.add(b);
  }

  for (const edge of getAllEdges(index)) {
    addEdge(edge.from, edge.to);
    addEdge(edge.to, edge.from);
  }

  const result = new Map<string, string[]>();
  for (const [key, set] of adj) {
    result.set(key, [...set]);
  }
  return result;
}

export function renderAsciiGraph(
  index: GraphIndex,
  centerNodeId: string,
  depth = 2,
): string {
  const center = index.nodes[centerNodeId];
  if (!center) return `Node not found: ${centerNodeId}`;

  const lines: string[] = [];
  const visited = new Set<string>();

  function render(nodeId: string, prefix: string, isLast: boolean, currentDepth: number): void {
    if (visited.has(nodeId) || currentDepth > depth) return;
    visited.add(nodeId);

    const node = index.nodes[nodeId];
    if (!node) return;

    const connector = isLast ? '└── ' : '├── ';
    const label = currentDepth === 0 ? node.title : `${node.title} (${node.packId})`;
    lines.push(`${prefix}${currentDepth === 0 ? '' : connector}${label}`);

    const childPrefix = prefix + (currentDepth === 0 ? '' : isLast ? '    ' : '│   ');
    const neighbors = getDirectNeighbors(index, nodeId);
    neighbors.forEach((n, i) => {
      render(n, childPrefix, i === neighbors.length - 1, currentDepth + 1);
    });
  }

  render(centerNodeId, '', true, 0);
  return lines.join('\n');
}

function getDirectNeighbors(index: GraphIndex, nodeId: string): string[] {
  const neighbors = new Set<string>();
  for (const edge of getAllEdges(index)) {
    if (edge.from === nodeId) neighbors.add(edge.to);
    if (edge.to === nodeId) neighbors.add(edge.from);
  }
  return [...neighbors];
}

export function formatPath(index: GraphIndex, path: string[]): string {
  return path
    .map((id) => {
      const node = index.nodes[id];
      return node ? `${node.title} [${node.packId}]` : id;
    })
    .join(' → ');
}

export function getPackSubgraph(index: GraphIndex, packRef: string): ConceptNode[] {
  const lower = packRef.toLowerCase();
  return Object.values(index.nodes).filter(
    (n) =>
      n.packId.toLowerCase() === lower ||
      n.packId.toLowerCase().includes(lower) ||
      n.pack.toLowerCase().includes(lower),
  );
}

export function resolvePackRef(packRef: string, packIds: string[]): string | null {
  const lower = packRef.toLowerCase();
  return (
    packIds.find((id) => id.toLowerCase() === lower) ??
    packIds.find((id) => id.toLowerCase() === `${lower}-okf`) ??
    packIds.find((id) => id.toLowerCase().includes(lower)) ??
    packIds.find((id) => lower.includes(id.replace(/-okf$/, ''))) ??
    null
  );
}

export function filterNodesByPack(
  nodes: ConceptNode[],
  packRef: string,
): ConceptNode[] {
  const lower = packRef.toLowerCase();
  return nodes.filter(
    (n) =>
      n.packId.toLowerCase() === lower ||
      n.packId.toLowerCase() === `${lower}-okf` ||
      n.packId.toLowerCase().includes(lower) ||
      n.pack.toLowerCase().includes(lower),
  );
}
