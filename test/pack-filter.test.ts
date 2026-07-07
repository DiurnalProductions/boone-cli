import { describe, it, expect } from 'vitest';
import { filterNodesByPack } from '../src/graph/traversal.js';
import { makeNode } from './helpers.js';

const nodes = [
  makeNode({
    id: 'javascript-okf:concepts/closures',
    title: 'Closures',
    content: 'closure content',
    tags: ['js'],
  }),
  makeNode({
    id: 'react-okf:concepts/hooks',
    title: 'Hooks',
    content: 'hooks content',
    tags: ['react'],
  }),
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
