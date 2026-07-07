import { describe, it, expect } from 'vitest';
import { matchConcepts, parseConceptFile, checkPackConformance } from '../src/okf/loader.js';
import { extractConceptLinks, resolveLinkTarget } from '../src/okf/links.js';
import { buildEdges, makeNode } from './helpers.js';
import { join } from 'node:path';

describe('OKF loader', () => {
  it('derives the concept ID from the file path (spec §2)', async () => {
    const packRoot = join(process.cwd(), 'packs/javascript-okf');
    const file = join(packRoot, 'concepts/closures.md');
    const concept = await parseConceptFile(file, 'javascript-okf', packRoot);
    expect(concept).not.toBeNull();
    expect(concept!.conceptId).toBe('concepts/closures');
    expect(concept!.id).toBe('javascript-okf:concepts/closures');
    expect(concept!.type).toBe('Concept');
    expect(concept!.title).toBe('Closures');
    expect(concept!.prerequisites).toContain('javascript-okf:concepts/functions');
    expect(concept!.related).toContain('react-okf:concepts/hooks');
  });

  it('extracts body links as graph edges (spec §5)', async () => {
    const packRoot = join(process.cwd(), 'packs/javascript-okf');
    const file = join(packRoot, 'concepts/closures.md');
    const concept = await parseConceptFile(file, 'javascript-okf', packRoot);
    expect(concept!.links).toContain('javascript-okf:concepts/functions');
    expect(concept!.links).toContain('javascript-okf:concepts/scope');
  });

  it('skips reserved files (spec §3.1)', async () => {
    const packRoot = join(process.cwd(), 'packs/javascript-okf');
    const index = await parseConceptFile(join(packRoot, 'index.md'), 'javascript-okf', packRoot);
    const log = await parseConceptFile(join(packRoot, 'log.md'), 'javascript-okf', packRoot);
    const nestedIndex = await parseConceptFile(
      join(packRoot, 'concepts/index.md'),
      'javascript-okf',
      packRoot,
    );
    expect(index).toBeNull();
    expect(log).toBeNull();
    expect(nestedIndex).toBeNull();
  });

  it('reports zero conformance issues for the bundled packs (spec §9)', async () => {
    for (const pack of ['javascript-okf', 'react-okf']) {
      const issues = await checkPackConformance(join(process.cwd(), 'packs', pack), pack);
      expect(issues).toEqual([]);
    }
  });

  it('matches concepts by term', () => {
    const nodes = [
      makeNode({
        id: 'js:concepts/closures',
        title: 'Closures',
        content: 'A closure retains lexical scope',
        tags: ['js'],
      }),
    ];
    const results = matchConcepts(nodes, 'closure');
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('Closures');
  });
});

describe('link resolution', () => {
  it('resolves bundle-relative links', () => {
    expect(resolveLinkTarget('/concepts/functions.md', 'concepts/closures')).toBe('concepts/functions');
  });

  it('resolves relative links', () => {
    expect(resolveLinkTarget('./functions.md', 'concepts/closures')).toBe('concepts/functions');
    expect(resolveLinkTarget('functions.md', 'concepts/closures')).toBe('concepts/functions');
  });

  it('ignores external and reserved targets', () => {
    expect(resolveLinkTarget('https://example.com/x.md', 'concepts/a')).toBeNull();
    expect(resolveLinkTarget('#anchor', 'concepts/a')).toBeNull();
    expect(resolveLinkTarget('/index.md', 'concepts/a')).toBeNull();
    expect(resolveLinkTarget('/log.md', 'concepts/a')).toBeNull();
  });

  it('extracts unique link targets from a body', () => {
    const body =
      'See [functions](/concepts/functions.md) and [scope](/concepts/scope.md) and [functions again](/concepts/functions.md).';
    expect(extractConceptLinks(body, 'concepts/closures').sort()).toEqual([
      'concepts/functions',
      'concepts/scope',
    ]);
  });
});

describe('graph edges', () => {
  it('builds prerequisite edges', () => {
    const nodes = [
      makeNode({ id: 'a:concepts/x', title: 'X' }),
      makeNode({ id: 'a:concepts/y', title: 'Y', prerequisites: ['a:concepts/x'] }),
    ];
    const edges = buildEdges(nodes);
    expect(edges).toContainEqual({ from: 'a:concepts/x', to: 'a:concepts/y', type: 'prerequisite' });
  });

  it('builds link edges from body links', () => {
    const nodes = [
      makeNode({ id: 'a:concepts/x', title: 'X' }),
      makeNode({ id: 'a:concepts/y', title: 'Y', links: ['a:concepts/x'] }),
    ];
    const edges = buildEdges(nodes);
    expect(edges).toContainEqual({ from: 'a:concepts/y', to: 'a:concepts/x', type: 'link' });
  });
});
