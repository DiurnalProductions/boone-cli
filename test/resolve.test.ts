import { describe, it, expect } from 'vitest';
import { scoreConceptRef, resolveConcept } from '../src/okf/resolve.js';
import type { GraphIndex } from '../src/core/types.js';
import { makeNode } from './helpers.js';

const closures = makeNode({
  id: 'javascript-okf:concepts/closures',
  title: 'Closures',
  content: 'closure content',
  tags: ['js'],
});

const index: GraphIndex = {
  version: 2,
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
    expect(result.node?.id).toBe('javascript-okf:concepts/closures');
    expect(result.autoResolved).toBe(true);
  });

  it('resolves the path-based concept ID exactly', () => {
    expect(scoreConceptRef('concepts/closures', closures)).toBeGreaterThanOrEqual(200);
    const result = resolveConcept(index, 'concepts/closures');
    expect(result.node?.id).toBe('javascript-okf:concepts/closures');
    expect(result.autoResolved).toBe(false);
  });

  it('resolves the path basename exactly', () => {
    const result = resolveConcept(index, 'closures');
    expect(result.node?.id).toBe('javascript-okf:concepts/closures');
    expect(result.autoResolved).toBe(false);
  });

  it('requires exact match when exact option used via getNode', async () => {
    const { getNode } = await import('../src/okf/graph.js');
    expect(getNode(index, 'closure', { exact: true })).toBeNull();
    expect(getNode(index, 'closures', { exact: true })).not.toBeNull();
    expect(getNode(index, 'concepts/closures', { exact: true })).not.toBeNull();
  });

  it('resolves nested concept paths', () => {
    const nested = makeNode({
      id: 'html-okf:concepts/forms/inputs',
      title: 'Input Elements',
      content: 'input elements content',
      tags: ['html'],
    });
    const nestedIndex: GraphIndex = {
      version: 2,
      builtAt: '',
      nodes: { [nested.id]: nested },
      edges: [],
      packIds: ['html-okf'],
    };

    expect(scoreConceptRef('html-okf:concepts/forms/inputs', nested)).toBeGreaterThanOrEqual(200);
    expect(resolveConcept(nestedIndex, 'inputs').node?.id).toBe('html-okf:concepts/forms/inputs');
  });
});
