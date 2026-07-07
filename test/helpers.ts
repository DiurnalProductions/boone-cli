import type { ConceptNode, GraphEdge } from '../src/core/types.js';

export function makeNode(overrides: Partial<ConceptNode> & { id: string }): ConceptNode {
  const [packId, ...rest] = overrides.id.split(':');
  const conceptId = rest.join(':') || overrides.id;
  return {
    id: overrides.id,
    conceptId,
    type: 'Concept',
    title: conceptId.split('/').pop() ?? conceptId,
    pack: packId,
    packId,
    filePath: '',
    content: '',
    prerequisites: [],
    related: [],
    links: [],
    tags: [],
    ...overrides,
  };
}

export function buildEdges(nodes: ConceptNode[]): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const nodeIds = new Set(nodes.map((n) => n.id));

  for (const node of nodes) {
    for (const prereq of node.prerequisites) {
      if (nodeIds.has(prereq)) {
        edges.push({ from: prereq, to: node.id, type: 'prerequisite' });
      }
    }
    for (const link of node.links) {
      if (nodeIds.has(link)) {
        edges.push({ from: node.id, to: link, type: 'link' });
      }
    }
  }
  return edges;
}
