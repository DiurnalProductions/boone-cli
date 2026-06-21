import { readFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import type { BooneSettings, OkfCatalog } from '../core/types.js';
import { getCatalogCache, setCatalogCache } from '../storage/cache.js';
import { loadSettings, saveSettings } from '../storage/settings.js';

export const DEFAULT_CATALOG_URL =
  'https://raw.githubusercontent.com/DiurnalProductions/OKFBase/main/catalog.json';

export interface CatalogContext {
  kind: 'local' | 'remote';
  label: string;
  catalogPath?: string;
  catalogRoot: string;
  url?: string;
  catalog: OkfCatalog;
}

export function expandUserPath(input: string): string {
  if (input.startsWith('~/')) {
    return join(homedir(), input.slice(2));
  }
  if (input === '~') {
    return homedir();
  }
  return input;
}

export function resolveCatalogFilePath(input: string): string {
  const absolute = resolve(expandUserPath(input));

  if (existsSync(absolute)) {
    const fileStat = statSync(absolute);
    if (fileStat.isFile()) {
      return absolute;
    }
    if (fileStat.isDirectory()) {
      const nested = join(absolute, 'catalog.json');
      if (existsSync(nested)) {
        return nested;
      }
    }
  }

  throw new Error(
    `Catalog not found: ${input}\nExpected a catalog.json file or a directory containing catalog.json`,
  );
}

export function resolveLocalPackPath(packPath: string, catalogRoot: string): string {
  const expanded = expandUserPath(packPath);
  if (isAbsolute(expanded)) {
    return resolve(expanded);
  }
  return resolve(catalogRoot, expanded);
}

export function getConfiguredCatalogLocation(settings: BooneSettings): {
  kind: 'local' | 'remote';
  path?: string;
  url: string;
} {
  const path = settings.registry?.path?.trim();
  if (path) {
    return { kind: 'local', path, url: settings.registry?.url ?? DEFAULT_CATALOG_URL };
  }
  return {
    kind: 'remote',
    url: settings.registry?.url ?? DEFAULT_CATALOG_URL,
  };
}

async function readLocalCatalog(catalogPath: string): Promise<OkfCatalog> {
  const raw = await readFile(catalogPath, 'utf-8');
  return JSON.parse(raw) as OkfCatalog;
}

async function fetchRemoteCatalog(url: string, force: boolean, ttl: number): Promise<OkfCatalog> {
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
    throw new Error(`Failed to fetch catalog (${res.status}): ${url}`);
  }

  const data = (await res.json()) as OkfCatalog;
  await setCatalogCache(data);
  return data;
}

export async function loadCatalogContext(
  options: { force?: boolean; settings?: BooneSettings } = {},
): Promise<CatalogContext> {
  const settings = options.settings ?? (await loadSettings());
  const ttl = settings.registry?.catalogTtlMs ?? 3_600_000;
  const location = getConfiguredCatalogLocation(settings);

  if (location.kind === 'local' && location.path) {
    const catalogPath = resolveCatalogFilePath(location.path);
    const catalogRoot = settings.registry?.root
      ? resolve(expandUserPath(settings.registry.root))
      : dirname(catalogPath);
    const catalog = await readLocalCatalog(catalogPath);

    return {
      kind: 'local',
      label: catalogPath,
      catalogPath,
      catalogRoot,
      url: location.url,
      catalog,
    };
  }

  const url = location.url;
  const catalog = await fetchRemoteCatalog(url, options.force ?? false, ttl);

  return {
    kind: 'remote',
    label: url,
    catalogRoot: '',
    url,
    catalog,
  };
}

export async function checkCatalogAvailable(settings?: BooneSettings): Promise<boolean> {
  try {
    await loadCatalogContext({ force: true, settings });
    return true;
  } catch {
    return false;
  }
}

export async function setLocalCatalogPath(
  input: string,
  options: { root?: string } = {},
): Promise<CatalogContext> {
  const settings = await loadSettings();
  const catalogPath = resolveCatalogFilePath(input);

  settings.registry = {
    ...settings.registry,
    path: catalogPath,
    ...(options.root ? { root: resolve(expandUserPath(options.root)) } : {}),
  };

  await saveSettings(settings);
  return loadCatalogContext({ force: true, settings });
}

export async function resetCatalogToDefault(): Promise<CatalogContext> {
  const settings = await loadSettings();
  settings.registry = {
    ...settings.registry,
    path: undefined,
    root: undefined,
    url: DEFAULT_CATALOG_URL,
  };

  await saveSettings(settings);
  return loadCatalogContext({ force: true, settings });
}
