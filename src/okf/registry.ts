import type { BooneSettings, CatalogPackEntry, OkfCatalog } from '../core/types.js';
import { loadCatalogContext, type CatalogContext } from './catalog-source.js';

let activeCatalogContext: CatalogContext | null = null;

export async function getCatalogContext(force = false, settings?: BooneSettings): Promise<CatalogContext> {
  if (!force && activeCatalogContext) {
    return activeCatalogContext;
  }
  activeCatalogContext = await loadCatalogContext({ force, settings });
  return activeCatalogContext;
}

export function clearCatalogContextCache(): void {
  activeCatalogContext = null;
}

export async function fetchCatalog(force = false, settings?: BooneSettings): Promise<OkfCatalog> {
  const ctx = await getCatalogContext(force, settings);
  return ctx.catalog;
}

export async function listCatalogPacks(force = false, settings?: BooneSettings): Promise<CatalogPackEntry[]> {
  const catalog = await fetchCatalog(force, settings);
  return catalog.packs;
}

export async function resolveCatalogPack(ref: string): Promise<CatalogPackEntry | null> {
  const catalog = await fetchCatalog();
  const normalized = ref.toLowerCase().replace(/\.git$/, '');

  return (
    catalog.packs.find((p) => p.id.toLowerCase() === normalized) ??
    catalog.packs.find((p) => p.id.toLowerCase() === `${normalized}-okf`) ??
    catalog.packs.find((p) => p.source.type === 'github' && p.source.repo.toLowerCase() === normalized) ??
    catalog.packs.find((p) => p.source.type === 'github' && p.source.repo.toLowerCase() === `${normalized}-okf`) ??
    null
  );
}

export { matchCatalogPacks } from './catalog-match.js';
export {
  checkCatalogAvailable as checkRegistryReachable,
  loadCatalogContext,
  setLocalCatalogPath,
  resetCatalogToDefault,
  getConfiguredCatalogLocation,
  resolveCatalogFilePath,
  resolveLocalPackPath,
  DEFAULT_CATALOG_URL,
} from './catalog-source.js';
export type { CatalogContext } from './catalog-source.js';
