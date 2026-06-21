import { readFile, readdir, stat } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import matter from 'gray-matter';
import { glob } from 'glob';
import type {
  ConceptFrontmatter,
  ConceptNode,
  PackInfo,
  PackManifest,
} from '../core/types.js';
import { PACKS_DIR } from '../storage/paths.js';
import { ensureBooneHome } from '../storage/settings.js';
import { getPackHash, setPackHash } from '../storage/cache.js';
import { scoreConceptRef, normalizeRef } from './resolve.js';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function resolveRef(ref: string, packId: string): string {
  if (ref.includes('/')) {
    const [pack, concept] = ref.split('/');
    return `${pack}:${concept}`;
  }
  return `${packId}:${ref}`;
}

export async function parseConceptFile(
  filePath: string,
  packId: string,
): Promise<ConceptNode | null> {
  const raw = await readFile(filePath, 'utf-8');
  const { data, content } = matter(raw);
  const fm = data as ConceptFrontmatter;

  const fileBase = basename(filePath, '.md');
  const id = fm.id ?? fileBase;
  const title = fm.title ?? id;

  return {
    id: `${packId}:${id}`,
    title,
    pack: fm.pack ?? packId,
    packId,
    filePath,
    content: content.trim(),
    prerequisites: (fm.prerequisites ?? []).map((r) => resolveRef(String(r), packId)),
    related: (fm.related ?? []).map((r) => resolveRef(String(r), packId)),
    crossPack: (fm.cross_pack ?? []).map((r) => resolveRef(String(r), packId)),
    tags: (fm.tags ?? []).map(String),
  };
}

async function readPackManifest(packPath: string): Promise<PackManifest | null> {
  const candidates = ['okf.yaml', 'okf.json', 'manifest.yaml', 'pack.json'];
  for (const name of candidates) {
    const path = join(packPath, name);
    if (!existsSync(path)) continue;

    const raw = await readFile(path, 'utf-8');
    if (name.endsWith('.json')) {
      return JSON.parse(raw) as PackManifest;
    }
    const { parse } = await import('yaml');
    return parse(raw) as PackManifest;
  }
  return null;
}

async function hashPack(packPath: string): Promise<string> {
  const files = await glob('**/*', { cwd: packPath, nodir: true, absolute: true });
  const hash = createHash('sha256');
  for (const file of files.sort()) {
    hash.update(await readFile(file));
  }
  return hash.digest('hex').slice(0, 16);
}

export async function loadPacks(): Promise<PackInfo[]> {
  await ensureBooneHome();
  if (!existsSync(PACKS_DIR)) {
    return [];
  }

  const entries = await readdir(PACKS_DIR, { withFileTypes: true });
  const packs: PackInfo[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const packPath = join(PACKS_DIR, entry.name);
    const manifest = await readPackManifest(packPath);
    const mdFiles = await glob('**/*.md', { cwd: packPath, nodir: true });
    packs.push({
      id: manifest?.id ?? entry.name,
      name: manifest?.name ?? entry.name,
      version: manifest?.version,
      description: manifest?.description,
      path: packPath,
      conceptCount: mdFiles.length,
    });
  }

  return packs;
}

export async function parseConcepts(packPath: string, packId: string): Promise<ConceptNode[]> {
  const mdFiles = await glob('**/*.md', { cwd: packPath, nodir: true, absolute: true });
  const concepts: ConceptNode[] = [];

  for (const file of mdFiles) {
    const concept = await parseConceptFile(file, packId);
    if (concept) concepts.push(concept);
  }

  return concepts;
}

export async function packNeedsRebuild(packId: string, packPath: string): Promise<boolean> {
  const currentHash = await hashPack(packPath);
  const cachedHash = await getPackHash(packId);
  if (cachedHash !== currentHash) {
    await setPackHash(packId, currentHash);
    return true;
  }
  return false;
}

export function findConceptFiles(packPath: string): Promise<string[]> {
  return glob('**/*.md', { cwd: packPath, nodir: true, absolute: true });
}

export function conceptIdFromQuery(query: string, packId?: string): string {
  const normalized = slugify(query);
  return packId ? `${packId}:${normalized}` : normalized;
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'what', 'how', 'why', 'when',
  'where', 'who', 'which', 'do', 'does', 'did', 'can', 'could', 'should', 'would',
  'in', 'on', 'at', 'to', 'for', 'of', 'with', 'about', 'explain', 'tell', 'me',
]);

function extractSearchTerms(query: string): string[] {
  const cleaned = query.replace(/[?!,'"]/g, '').replace(/\.$/, '');
  const terms = cleaned
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));

  // Preserve camelCase API identifiers like useState as a single term
  const apiMatch = cleaned.match(/\b[a-z][a-zA-Z0-9]*\b/g);
  if (apiMatch) {
    for (const id of apiMatch) {
      if (/[A-Z]/.test(id) && !terms.includes(id.toLowerCase())) {
        terms.push(id);
      }
    }
  }

  return terms;
}

export function matchConcepts(nodes: ConceptNode[], query: string): ConceptNode[] {
  const terms = extractSearchTerms(query);
  const q = normalizeRef(query);
  const raw = query.trim();

  return nodes
    .map((node) => {
      let score = scoreConceptRef(raw, node);
      score = Math.max(score, scoreConceptRef(q, node));
      for (const term of terms) {
        score = Math.max(score, scoreConceptRef(term, node));
      }
      if (terms.length > 1) {
        const content = node.content.toLowerCase();
        if (terms.every((t) => content.includes(t))) score += 15;
      }
      return { node, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ node }) => node);
}

export async function finalizePackInstall(destPath: string, packId?: string): Promise<PackInfo> {
  const manifest = await readPackManifest(destPath);
  const mdFiles = await glob('**/*.md', { cwd: destPath, nodir: true });
  const resolvedId = manifest?.id ?? packId ?? basename(destPath);
  await setPackHash(resolvedId, await hashPack(destPath));

  return {
    id: resolvedId,
    name: manifest?.name ?? resolvedId,
    version: manifest?.version,
    description: manifest?.description,
    path: destPath,
    conceptCount: mdFiles.length,
  };
}

export async function installPackFromPath(source: string): Promise<PackInfo> {
  await ensureBooneHome();
  const { mkdir, cp } = await import('node:fs/promises');

  if (!existsSync(PACKS_DIR)) {
    await mkdir(PACKS_DIR, { recursive: true });
  }

  const packName = basename(source.replace(/\/$/, ''));
  const destPath = join(PACKS_DIR, packName);

  if (!existsSync(source)) {
    throw new Error(`Pack source not found: ${source}`);
  }

  const sourceStat = await stat(source);
  if (!sourceStat.isDirectory()) {
    throw new Error(`Pack source must be a directory: ${source}`);
  }

  await cp(source, destPath, { recursive: true, force: true });
  return finalizePackInstall(destPath, packName);
}

export async function installPack(
  source: string,
  options: { update?: boolean } = {},
): Promise<PackInfo> {
  const { resolveCatalogPack, getCatalogContext, clearCatalogContextCache } = await import('./registry.js');
  const { installPackFromCatalogEntry } = await import('./catalog-install.js');

  const catalogEntry = await resolveCatalogPack(source);
  if (catalogEntry) {
    if (!options.update) {
      const installed = await loadPacks();
      const existing = installed.find((p) => p.id === catalogEntry.id);
      if (existing) {
        return existing;
      }
    }

    const ctx = await getCatalogContext();
    const origin = ctx.kind === 'local' ? 'local catalog' : 'catalog';
    process.stderr.write(`Installing ${catalogEntry.name} from ${origin}...\n`);
    const destPath = await installPackFromCatalogEntry(catalogEntry, ctx.catalogRoot);
    clearCatalogContextCache();
    return finalizePackInstall(destPath, catalogEntry.id);
  }

  if (source.startsWith('http://') || source.startsWith('https://')) {
    throw new Error(
      `URL install not supported directly. Use a catalog pack id (e.g. css-okf) or a local path.`,
    );
  }

  return installPackFromPath(source);
}

export { slugify, resolveRef };
