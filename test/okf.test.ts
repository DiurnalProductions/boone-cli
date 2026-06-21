import { describe, it, expect } from 'vitest';
import { matchConcepts, parseConceptFile } from '../src/okf/loader.js';
import { buildEdges } from './helpers.js';
import type { ConceptNode } from '../src/core/types.js';
import { join } from 'node:path';

describe('OKF loader', () => {
  it('parses concept frontmatter', async () => {
    const file = join(process.cwd(), 'packs/javascript-okf/concepts/closures.md');
    const concept = await parseConceptFile(file, 'javascript-okf');
    expect(concept).not.toBeNull();
    expect(concept!.title).toBe('Closures');
    expect(concept!.prerequisites).toContain('javascript-okf:functions');
    expect(concept!.crossPack).toContain('react-okf:hooks');
  });

  it('matches concepts by term', () => {
    const nodes: ConceptNode[] = [
      {
        id: 'js:closures',
        title: 'Closures',
        pack: 'js',
        packId: 'js',
        filePath: '',
        content: 'A closure retains lexical scope',
        prerequisites: [],
        related: [],
        crossPack: [],
        tags: ['js'],
      },
    ];
    const results = matchConcepts(nodes, 'closure');
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('Closures');
  });
});

describe('graph edges', () => {
  it('builds prerequisite edges', () => {
    const nodes: ConceptNode[] = [
      {
        id: 'a:x',
        title: 'X',
        pack: 'a',
        packId: 'a',
        filePath: '',
        content: '',
        prerequisites: [],
        related: [],
        crossPack: [],
        tags: [],
      },
      {
        id: 'a:y',
        title: 'Y',
        pack: 'a',
        packId: 'a',
        filePath: '',
        content: '',
        prerequisites: ['a:x'],
        related: [],
        crossPack: [],
        tags: [],
      },
    ];
    const edges = buildEdges(nodes);
    expect(edges).toContainEqual({ from: 'a:x', to: 'a:y', type: 'prerequisite' });
  });
});
