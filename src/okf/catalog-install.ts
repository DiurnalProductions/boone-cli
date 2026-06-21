import { existsSync } from 'node:fs';
import type { CatalogPackEntry } from '../core/types.js';
import { installPackFromPath } from './loader.js';
import { downloadGithubPack, installDownloadedPack, cleanupTempDir } from './remote.js';
import { resolveLocalPackPath } from './catalog-source.js';

export async function installPackFromCatalogEntry(
  entry: CatalogPackEntry,
  catalogRoot: string,
): Promise<string> {
  if (entry.source.type === 'github') {
    const extracted = await downloadGithubPack(entry.source);
    try {
      return await installDownloadedPack(extracted, entry.id);
    } finally {
      await cleanupTempDir(extracted);
    }
  }

  if (entry.source.type === 'local') {
    const sourcePath = resolveLocalPackPath(entry.source.path, catalogRoot);
    if (!existsSync(sourcePath)) {
      throw new Error(`Local pack path not found: ${sourcePath}`);
    }
    const pack = await installPackFromPath(sourcePath);
    return pack.path;
  }

  throw new Error(`Unsupported pack source type: ${(entry.source as { type: string }).type}`);
}
