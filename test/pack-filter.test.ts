import { describe, it, expect } from 'vitest';
import { filterNodesByPack } from '../src/graph/traversal.js';
import type { ConceptNode } from '../src/core/types.js';

const nodes: ConceptNode[] = [
  {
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
  },
  {
    id: 'react-okf:hooks',
    title: 'Hooks',
    pack: 'react-okf',
    packId: 'react-okf',
    filePath: '',
    content: 'hooks content',
    prerequisites: [],
    related: [],
    crossPack: [],
    tags: ['react'],
  },
];

describe('filterNodesByPack', () => {
  it('filters nodes to a specific pack', () => {
    const filtered = filterNodesByPack(nodes, 'javascript-okf');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].title).toBe('Closures');
  });

  it('matches partial pack names', () => {
    const filtered = filterNodesByPack(nodes, 'react');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].title).toBe('Hooks');
  });
});
