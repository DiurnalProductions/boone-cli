import type { ConceptNode, GraphEdge } from '../src/core/types.js';

export function buildEdges(nodes: ConceptNode[]): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const nodeIds = new Set(nodes.map((n) => n.id));

  for (const node of nodes) {
    for (const prereq of node.prerequisites) {
      if (nodeIds.has(prereq)) {
        edges.push({ from: prereq, to: node.id, type: 'prerequisite' });
      }
    }
  }
  return edges;
}
