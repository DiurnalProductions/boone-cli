import { describe, it, expect } from 'vitest';
import { scoreConceptRef, resolveConcept } from '../src/okf/resolve.js';
import type { ConceptNode, GraphIndex } from '../src/core/types.js';

const closures: ConceptNode = {
  id: 'javascript-okf:closures',
  title: 'Closures',
  pack: 'javascript-okf',
  packId: 'javascript-okf',
  filePath: '',
  content: 'closure content',
  prerequisites: [],
  related: [],
  crossPack: [],
  tags: ['js'],
};

const index: GraphIndex = {
  version: 1,
  builtAt: '',
  nodes: { [closures.id]: closures },
  edges: [],
  packIds: ['javascript-okf'],
};

describe('fuzzy concept resolution', () => {
  it('scores closure as a near match for closures', () => {
    expect(scoreConceptRef('closure', closures)).toBeGreaterThan(70);
  });

  it('auto-resolves closure to closures', () => {
    const result = resolveConcept(index, 'closure');
    expect(result.node?.id).toBe('javascript-okf:closures');
    expect(result.autoResolved).toBe(true);
  });

  it('requires exact match when exact option used via getNode', async () => {
    const { getNode } = await import('../src/okf/graph.js');
    expect(getNode(index, 'closure', { exact: true })).toBeNull();
    expect(getNode(index, 'closures', { exact: true })).not.toBeNull();
  });

  it('resolves dotted OKF concept ids', () => {
    const htmlInputs: ConceptNode = {
      id: 'html-okf:html.inputs',
      title: 'Input Elements',
      pack: 'html-okf',
      packId: 'html-okf',
      filePath: '',
      content: 'input elements content',
      prerequisites: [],
      related: [],
      crossPack: [],
      tags: ['html'],
    };
    const dottedIndex: GraphIndex = {
      version: 1,
      builtAt: '',
      nodes: { [htmlInputs.id]: htmlInputs },
      edges: [],
      packIds: ['html-okf'],
    };

    expect(scoreConceptRef('html-okf:html.inputs', htmlInputs)).toBeGreaterThanOrEqual(200);
    expect(resolveConcept(dottedIndex, 'html-okf:html.inputs').node?.id).toBe('html-okf:html.inputs');
  });
});
