import { describe, it, expect } from 'vitest';
import { formatSearchResult, viewCommands } from '../src/cli/format.js';
import { makeNode } from './helpers.js';

const node = makeNode({
  id: 'javascript-okf:concepts/closures',
  title: 'Closures',
  content: '# Closures\n\nA closure retains lexical scope.',
});

describe('search result formatting', () => {
  it('includes view and explain commands', () => {
    const cmds = viewCommands(node);
    expect(cmds.view).toBe('boone graph javascript-okf:concepts/closures');
    expect(cmds.explain).toBe('boone explain Closures');
  });

  it('quotes titles that need shell escaping', () => {
    const titled = { ...node, title: 'use state' };
    expect(viewCommands(titled).explain).toBe('boone explain "use state"');
  });

  it('formats lines with preview and commands', () => {
    const lines = formatSearchResult(node);
    expect(lines.some((l) => l.includes('view full:'))).toBe(true);
    expect(lines.some((l) => l.includes('boone graph javascript-okf:concepts/closures'))).toBe(true);
  });
});
