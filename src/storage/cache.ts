import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import type { OkfCatalog } from '../core/types.js';
import { CACHE_PATH } from './paths.js';
import { ensureBooneHome } from './settings.js';

interface CacheData {
  llmResponses: Record<string, { answer: string; cachedAt: string }>;
  packHashes: Record<string, string>;
  catalog?: { fetchedAt: number; data: OkfCatalog };
}

const EMPTY_CACHE: CacheData = {
  llmResponses: {},
  packHashes: {},
};

async function loadCache(): Promise<CacheData> {
  await ensureBooneHome();
  if (!existsSync(CACHE_PATH)) return { ...EMPTY_CACHE };
  try {
    return { ...EMPTY_CACHE, ...JSON.parse(await readFile(CACHE_PATH, 'utf-8')) };
  } catch {
    return { ...EMPTY_CACHE };
  }
}

async function saveCache(cache: CacheData): Promise<void> {
  await ensureBooneHome();
  await writeFile(CACHE_PATH, JSON.stringify(cache, null, 2), 'utf-8');
}

export async function getCachedLlmResponse(key: string): Promise<string | null> {
  const cache = await loadCache();
  return cache.llmResponses[key]?.answer ?? null;
}

export async function setCachedLlmResponse(key: string, answer: string): Promise<void> {
  const cache = await loadCache();
  cache.llmResponses[key] = { answer, cachedAt: new Date().toISOString() };
  await saveCache(cache);
}

export async function getPackHash(packId: string): Promise<string | undefined> {
  const cache = await loadCache();
  return cache.packHashes[packId];
}

export async function setPackHash(packId: string, hash: string): Promise<void> {
  const cache = await loadCache();
  cache.packHashes[packId] = hash;
  await saveCache(cache);
}

export async function getCatalogCache(): Promise<{ fetchedAt: number; data: OkfCatalog } | null> {
  const cache = await loadCache();
  return cache.catalog ?? null;
}

export async function setCatalogCache(data: OkfCatalog): Promise<void> {
  const cache = await loadCache();
  cache.catalog = { fetchedAt: Date.now(), data };
  await saveCache(cache);
}
