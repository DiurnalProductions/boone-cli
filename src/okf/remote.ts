import { mkdir, rm, cp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as tar from 'tar';
import type { CatalogPackEntry } from '../core/types.js';
import { BOONE_HOME, PACKS_DIR } from '../storage/paths.js';
import { ensureBooneHome } from '../storage/settings.js';

export async function downloadGithubPack(
  source: CatalogPackEntry['source'],
): Promise<string> {
  const url = `https://codeload.github.com/${source.owner}/${source.repo}/tar.gz/${source.ref}`;
  const workDir = join(BOONE_HOME, '.tmp', `${source.repo}-${Date.now()}`);
  const archivePath = join(workDir, 'archive.tar.gz');
  const extractDir = join(workDir, 'extract');

  await mkdir(workDir, { recursive: true });
  await mkdir(extractDir, { recursive: true });

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'boone-cli' },
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) {
      throw new Error(
        `Failed to download ${source.owner}/${source.repo}@${source.ref} (${res.status})`,
      );
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    await writeFile(archivePath, buffer);

    await tar.x({
      file: archivePath,
      cwd: extractDir,
      strip: 1,
    });

    return extractDir;
  } catch (err) {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

export async function installDownloadedPack(
  extractedPath: string,
  packId: string,
): Promise<string> {
  await ensureBooneHome();
  await mkdir(PACKS_DIR, { recursive: true });

  const destPath = join(PACKS_DIR, packId);
  await cp(extractedPath, destPath, { recursive: true, force: true });
  return destPath;
}

export async function cleanupTempDir(extractedPath: string): Promise<void> {
  const tmpRoot = join(BOONE_HOME, '.tmp');
  if (extractedPath.startsWith(tmpRoot)) {
    const workDir = join(extractedPath, '..');
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  } else if (extractedPath.startsWith(tmpdir())) {
    await rm(extractedPath, { recursive: true, force: true }).catch(() => {});
  }
}

export async function fetchAndExtractPack(entry: CatalogPackEntry): Promise<string> {
  if (entry.source.type !== 'github') {
    throw new Error(`Unsupported pack source type: ${entry.source.type}`);
  }

  const extracted = await downloadGithubPack(entry.source);
  try {
    return await installDownloadedPack(extracted, entry.id);
  } finally {
    await cleanupTempDir(extracted);
  }
}
