import { loadPacks, installPack, matchConcepts } from './loader.js';
import { buildGraphIndex } from './graph.js';
import { fetchCatalog, matchCatalogPacks, resolveCatalogPack } from './registry.js';
import { loadSettings } from '../storage/settings.js';

export interface FetchPacksResult {
  installed: string[];
  skipped: string[];
}

export async function fetchPacksForQuery(
  query: string,
  options: { force?: boolean; maxPacks?: number } = {},
): Promise<FetchPacksResult> {
  const settings = await loadSettings();
  if (!options.force && settings.registry?.autoFetch === false) {
    return { installed: [], skipped: [] };
  }

  const catalog = await fetchCatalog();
  const installed = await loadPacks();
  const installedIds = new Set(installed.map((p) => p.id));

  const matches = matchCatalogPacks(catalog, query).filter((p) => !installedIds.has(p.id));
  const maxPacks = options.maxPacks ?? 2;
  const toInstall = matches.slice(0, maxPacks);

  const installedIds_result: string[] = [];
  const skipped: string[] = [];

  for (const entry of toInstall) {
    try {
      process.stderr.write(`[boone] Fetching pack: ${entry.id} from OKFBase\n`);
      await installPack(entry.id, { update: true });
      installedIds_result.push(entry.id);
    } catch (err) {
      skipped.push(entry.id);
      process.stderr.write(
        `[boone] Failed to fetch ${entry.id}: ${err instanceof Error ? err.message : 'unknown error'}\n`,
      );
    }
  }

  if (installedIds_result.length > 0) {
    await buildGraphIndex(true);
  }

  return { installed: installedIds_result, skipped };
}

export async function ensurePackInstalled(packRef: string): Promise<boolean> {
  const entry = await resolveCatalogPack(packRef);
  if (!entry) return false;

  const installed = await loadPacks();
  if (installed.some((p) => p.id === entry.id)) return true;

  await installPack(entry.id, { update: true });
  await buildGraphIndex(true);
  return true;
}

export async function suggestCatalogPacks(query: string): Promise<string[]> {
  const catalog = await fetchCatalog();
  const installed = await loadPacks();
  const installedIds = new Set(installed.map((p) => p.id));
  return matchCatalogPacks(catalog, query)
    .filter((p) => !installedIds.has(p.id))
    .slice(0, 3)
    .map((p) => p.id);
}

export function hasGraphMatches(query: string, nodeList: ReturnType<typeof Object.values>): boolean {
  return matchConcepts(nodeList as Parameters<typeof matchConcepts>[0], query).length > 0;
}
