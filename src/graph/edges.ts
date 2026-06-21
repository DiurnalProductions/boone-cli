import type { GraphEdge, GraphIndex } from '../core/types.js';

export function getAllEdges(index: GraphIndex): GraphEdge[] {
  return [...index.edges, ...(index.inferredEdges ?? [])];
}

export function mergeInferredEdges(
  index: GraphIndex,
  newEdges: GraphEdge[],
): GraphEdge[] {
  const existing = index.inferredEdges ?? [];
  const seen = new Set(existing.map((e) => `${e.from}|${e.to}|${e.type}`));
  const merged = [...existing];

  for (const edge of newEdges) {
    const key = `${edge.from}|${edge.to}|${edge.type}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(edge);
    }
  }

  return merged;
}
