import type { OkfCatalog, CatalogPackEntry } from '../core/types.js';
import { getCatalogCache, setCatalogCache } from '../storage/cache.js';
import { loadSettings } from '../storage/settings.js';
import { normalizeRef } from './resolve.js';

const DEFAULT_CATALOG_URL =
  'https://raw.githubusercontent.com/DiurnalProductions/OKFBase/main/catalog.json';

export async function fetchCatalog(force = false): Promise<OkfCatalog> {
  const settings = await loadSettings();
  const url = settings.registry?.url ?? DEFAULT_CATALOG_URL;
  const ttl = settings.registry?.catalogTtlMs ?? 3_600_000;

  if (!force) {
    const cached = await getCatalogCache();
    if (cached && Date.now() - cached.fetchedAt < ttl) {
      return cached.data;
    }
  }

  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'boone-cli' },
    signal: AbortSignal.timeout(30_000),
  });

  if (!res.ok) {
    const cached = await getCatalogCache();
    if (cached) return cached.data;
    throw new Error(`Failed to fetch OKF catalog (${res.status}): ${url}`);
  }

  const data = (await res.json()) as OkfCatalog;
  await setCatalogCache(data);
  return data;
}

export async function listCatalogPacks(force = false): Promise<CatalogPackEntry[]> {
  const catalog = await fetchCatalog(force);
  return catalog.packs;
}

export async function resolveCatalogPack(ref: string): Promise<CatalogPackEntry | null> {
  const catalog = await fetchCatalog();
  const normalized = ref.toLowerCase().replace(/\.git$/, '');

  return (
    catalog.packs.find((p) => p.id.toLowerCase() === normalized) ??
    catalog.packs.find((p) => p.id.toLowerCase() === `${normalized}-okf`) ??
    catalog.packs.find((p) => p.source.repo.toLowerCase() === normalized) ??
    catalog.packs.find((p) => p.source.repo.toLowerCase() === `${normalized}-okf`) ??
    null
  );
}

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

export async function checkRegistryReachable(): Promise<boolean> {
  try {
    await fetchCatalog(true);
    return true;
  } catch {
    return false;
  }
}
