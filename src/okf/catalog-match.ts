import type { CatalogPackEntry, OkfCatalog } from '../core/types.js';
import { normalizeRef } from './resolve.js';

export function matchCatalogPacks(catalog: OkfCatalog, query: string): CatalogPackEntry[] {
  const terms = normalizeRef(query)
    .split(/\s+/)
    .filter((t) => t.length > 1);

  return catalog.packs
    .map((pack) => {
      let score = 0;
      const id = pack.id.toLowerCase();
      const name = pack.name.toLowerCase();
      const tags = (pack.tags ?? []).map((t) => t.toLowerCase());
      const desc = (pack.description ?? '').toLowerCase();

      for (const term of terms) {
        if (id === term || id === `${term}-okf`) score += 100;
        if (id.includes(term)) score += 40;
        if (name.includes(term)) score += 30;
        if (tags.some((t) => t === term || t.includes(term))) score += 50;
        if (desc.includes(term)) score += 10;
      }
      return { pack, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ pack }) => pack);
}
