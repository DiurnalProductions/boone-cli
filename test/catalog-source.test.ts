import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  resolveCatalogFilePath,
  resolveLocalPackPath,
  loadCatalogContext,
} from '../src/okf/catalog-source.js';
import type { OkfCatalog } from '../src/core/types.js';

describe('local catalog source', () => {
  let root = '';

  beforeAll(async () => {
    root = join(tmpdir(), `boone-catalog-test-${Date.now()}`);
    const packDir = join(root, 'packs', 'demo-okf');
    await mkdir(packDir, { recursive: true });
    await writeFile(join(packDir, 'okf.json'), JSON.stringify({ id: 'demo-okf', name: 'Demo Pack' }));
    await writeFile(join(packDir, 'concept.md'), '# Demo\n\nHello');

    const catalog: OkfCatalog = {
      catalog_version: '0.1',
      repository: root,
      packs: [
        {
          id: 'demo-okf',
          name: 'Demo Pack',
          source: { type: 'local', path: 'packs/demo-okf' },
        },
      ],
    };

    await writeFile(join(root, 'catalog.json'), JSON.stringify(catalog, null, 2));
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('resolves catalog.json from a repo directory', () => {
    expect(resolveCatalogFilePath(root)).toBe(join(root, 'catalog.json'));
  });

  it('resolves local pack paths relative to catalog root', () => {
    expect(resolveLocalPackPath('packs/demo-okf', root)).toBe(join(root, 'packs', 'demo-okf'));
  });

  it('loads a local catalog from settings path', async () => {
    const ctx = await loadCatalogContext({
      settings: {
        registry: { path: root },
      },
    });

    expect(ctx.kind).toBe('local');
    expect(ctx.catalog.packs).toHaveLength(1);
    expect(ctx.catalog.packs[0].id).toBe('demo-okf');
  });
});
