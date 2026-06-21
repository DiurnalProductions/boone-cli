import { describe, it, expect } from 'vitest';
import { matchCatalogPacks } from '../src/okf/registry.js';
import { formatCatalogList } from '../src/cli/catalog.js';
import type { OkfCatalog } from '../src/core/types.js';

const SAMPLE_CATALOG: OkfCatalog = {
  catalog_version: '0.1',
  repository: 'https://github.com/DiurnalProductions/OKFBase',
  packs: [
    {
      id: 'css-okf',
      name: 'CSS Knowledge Pack',
      description: 'CSS layout and cascade',
      version: '0.1',
      tags: ['css', 'frontend'],
      source: { type: 'github', owner: 'DiurnalProductions', repo: 'css-okf', ref: 'main' },
    },
    {
      id: 'javascript-okf',
      name: 'JavaScript Knowledge Pack',
      version: '0.1',
      tags: ['javascript', 'js'],
      source: { type: 'github', owner: 'DiurnalProductions', repo: 'javascript-okf', ref: 'main' },
    },
  ],
};

describe('catalog registry', () => {
  it('matches catalog packs by tag', () => {
    const matches = matchCatalogPacks(SAMPLE_CATALOG, 'css layout');
    expect(matches[0]?.id).toBe('css-okf');
  });

  it('formats catalog list with installed status', () => {
    const text = formatCatalogList(
      SAMPLE_CATALOG.packs.map((p) => ({ ...p, installed: p.id === 'css-okf' })),
      'https://example.com/catalog.json',
      false,
    );
    expect(text).toContain('[installed] css-okf');
    expect(text).toContain('[available] javascript-okf');
  });
});
