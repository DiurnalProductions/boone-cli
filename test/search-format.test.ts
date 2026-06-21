import { describe, it, expect } from 'vitest';
import { formatSearchResult, viewCommands } from '../src/cli/format.js';
import type { ConceptNode } from '../src/core/types.js';

const node: ConceptNode = {
  id: 'javascript-okf:closures',
  title: 'Closures',
  pack: 'javascript-okf',
  packId: 'javascript-okf',
  filePath: '',
  content: '# Closures\n\nA closure retains lexical scope.',
  prerequisites: [],
  related: [],
  crossPack: [],
  tags: [],
};

describe('search result formatting', () => {
  it('includes view and explain commands', () => {
    const cmds = viewCommands(node);
    expect(cmds.view).toBe('boone graph javascript-okf:closures');
    expect(cmds.explain).toBe('boone explain Closures');
  });

  it('quotes titles that need shell escaping', () => {
    const titled = { ...node, title: 'use state' };
    expect(viewCommands(titled).explain).toBe('boone explain "use state"');
  });

  it('formats lines with preview and commands', () => {
    const lines = formatSearchResult(node);
    expect(lines.some((l) => l.includes('view full:'))).toBe(true);
    expect(lines.some((l) => l.includes('boone graph javascript-okf:closures'))).toBe(true);
  });
});
