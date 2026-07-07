import { readFile, readdir, stat } from 'node:fs/promises';
import { join, basename, relative, posix } from 'node:path';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import matter from 'gray-matter';
import { glob } from 'glob';
import type {
  BundleManifest,
  ConceptFrontmatter,
  ConceptNode,
  ConformanceIssue,
  PackInfo,
} from '../core/types.js';
import { PACKS_DIR } from '../storage/paths.js';
import { ensureBooneHome } from '../storage/settings.js';
import { getPackHash, setPackHash } from '../storage/cache.js';
import { scoreConceptRef, normalizeRef } from './resolve.js';
import { conceptIdFromPath, extractConceptLinks, isReservedFile } from './links.js';

const SKIPPED_ROOT_FILES = new Set(['readme.md', 'contributing.md', 'license.md']);
const KNOWN_FRONTMATTER_KEYS = new Set([
  'type',
  'title',
  'description',
  'resource',
  'tags',
  'timestamp',
  'prerequisites',
  'related',
]);

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function resolveRef(ref: string, packId: string): string {
  const trimmed = ref.trim();
  if (trimmed.includes(':')) {
    return trimmed;
  }
  return `${packId}:${conceptIdFromPath(trimmed.replace(/^\//, ''))}`;
}

function titleFromFilename(conceptId: string): string {
  const base = posix.basename(conceptId);
  return base
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function parseConceptSource(
  raw: string,
  conceptId: string,
  packId: string,
  filePath: string,
): ConceptNode {
  const { data, content } = matter(raw);
  const fm = data as ConceptFrontmatter;

  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fm)) {
    if (!KNOWN_FRONTMATTER_KEYS.has(key)) {
      extra[key] = value;
    }
  }

  const body = content.trim();
  const title = fm.title ? String(fm.title) : titleFromFilename(conceptId);

  return {
    id: `${packId}:${conceptId}`,
    conceptId,
    type: fm.type ? String(fm.type) : 'Concept',
    title,
    description: fm.description ? String(fm.description) : undefined,
    resource: fm.resource ? String(fm.resource) : undefined,
    timestamp: fm.timestamp !== undefined ? String(fm.timestamp) : undefined,
    pack: packId,
    packId,
    filePath,
    content: body,
    prerequisites: (fm.prerequisites ?? []).map((r) => resolveRef(String(r), packId)),
    related: (fm.related ?? []).map((r) => resolveRef(String(r), packId)),
    links: extractConceptLinks(body, conceptId).map((c) => `${packId}:${c}`),
    tags: (fm.tags ?? []).map(String),
    extra: Object.keys(extra).length > 0 ? extra : undefined,
  };
}

export async function parseConceptFile(
  filePath: string,
  packId: string,
  packRoot: string,
): Promise<ConceptNode | null> {
  const relPath = relative(packRoot, filePath).replace(/\\/g, '/');
  if (isReservedFile(relPath)) return null;
  if (!relPath.includes('/') && SKIPPED_ROOT_FILES.has(relPath.toLowerCase())) return null;

  const raw = await readFile(filePath, 'utf-8');
  return parseConceptSource(raw, conceptIdFromPath(relPath), packId, filePath);
}

export async function readBundleManifest(packPath: string): Promise<BundleManifest | null> {
  const indexPath = join(packPath, 'index.md');
  if (!existsSync(indexPath)) return null;

  const raw = await readFile(indexPath, 'utf-8');
  try {
    const { data } = matter(raw);
    const manifest = data as BundleManifest;
    if (Object.keys(data).length === 0) return null;
    return manifest;
  } catch {
    return null;
  }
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
    packs.push(await describePack(packPath, entry.name));
  }

  return packs;
}

async function describePack(packPath: string, fallbackId: string): Promise<PackInfo> {
  const manifest = await readBundleManifest(packPath);
  const conceptFiles = await findConceptFiles(packPath);
  return {
    id: manifest?.id ?? fallbackId,
    name: manifest?.name ?? fallbackId,
    okfVersion: manifest?.okf_version,
    version: manifest?.version,
    description: manifest?.description,
    path: packPath,
    conceptCount: conceptFiles.length,
  };
}

export async function findConceptFiles(packPath: string): Promise<string[]> {
  const mdFiles = await glob('**/*.md', { cwd: packPath, nodir: true, absolute: true });
  return mdFiles.filter((file) => {
    const relPath = relative(packPath, file).replace(/\\/g, '/');
    if (isReservedFile(relPath)) return false;
    if (!relPath.includes('/') && SKIPPED_ROOT_FILES.has(relPath.toLowerCase())) return false;
    return true;
  });
}

export async function parseConcepts(packPath: string, packId: string): Promise<ConceptNode[]> {
  const files = await findConceptFiles(packPath);
  const concepts: ConceptNode[] = [];

  for (const file of files) {
    const concept = await parseConceptFile(file, packId, packPath);
    if (concept) concepts.push(concept);
  }

  return concepts;
}

export async function checkPackConformance(
  packPath: string,
  packId: string,
): Promise<ConformanceIssue[]> {
  const issues: ConformanceIssue[] = [];
  const files = await findConceptFiles(packPath);

  for (const file of files) {
    const raw = await readFile(file, 'utf-8');
    let data: Record<string, unknown>;
    try {
      data = matter(raw).data as Record<string, unknown>;
    } catch {
      issues.push({
        packId,
        filePath: file,
        rule: '§9.1',
        message: 'Frontmatter is not parseable YAML',
      });
      continue;
    }

    if (!raw.trimStart().startsWith('---')) {
      issues.push({
        packId,
        filePath: file,
        rule: '§9.1',
        message: 'Concept document is missing a YAML frontmatter block',
      });
      continue;
    }

    const type = data.type;
    if (typeof type !== 'string' || type.trim() === '') {
      issues.push({
        packId,
        filePath: file,
        rule: '§9.2',
        message: 'Frontmatter is missing a non-empty `type` field',
      });
    }
  }

  const indexFiles = await glob('**/index.md', { cwd: packPath, nodir: true, absolute: true });
  for (const file of indexFiles) {
    const relPath = relative(packPath, file).replace(/\\/g, '/');
    if (relPath === 'index.md') continue;
    const raw = await readFile(file, 'utf-8');
    if (raw.trimStart().startsWith('---')) {
      issues.push({
        packId,
        filePath: file,
        rule: '§6/§11',
        message: 'Frontmatter is only permitted in the bundle-root index.md',
      });
    }
  }

  return issues;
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
  const info = await describePack(destPath, packId ?? basename(destPath));
  await setPackHash(info.id, await hashPack(destPath));
  return info;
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

export { slugify };
