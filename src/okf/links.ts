import { posix } from 'node:path';

const MARKDOWN_LINK = /\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const RESERVED_BASENAMES = new Set(['index.md', 'log.md']);

export function isExternalTarget(target: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#');
}

export function isReservedFile(relPath: string): boolean {
  return RESERVED_BASENAMES.has(posix.basename(relPath));
}

export function conceptIdFromPath(relPath: string): string {
  return relPath.replace(/\\/g, '/').replace(/\.md$/i, '');
}

export function resolveLinkTarget(target: string, fromConceptId: string): string | null {
  const withoutAnchor = target.split('#')[0];
  if (!withoutAnchor) return null;
  if (isExternalTarget(withoutAnchor)) return null;

  let bundlePath: string;
  if (withoutAnchor.startsWith('/')) {
    bundlePath = posix.normalize(withoutAnchor.slice(1));
  } else {
    const fromDir = posix.dirname(fromConceptId);
    bundlePath = posix.normalize(posix.join(fromDir === '.' ? '' : fromDir, withoutAnchor));
  }

  if (bundlePath.startsWith('..')) return null;
  if (!bundlePath.toLowerCase().endsWith('.md')) return null;
  if (isReservedFile(bundlePath)) return null;

  return conceptIdFromPath(bundlePath);
}

export function extractConceptLinks(body: string, fromConceptId: string): string[] {
  const targets = new Set<string>();
  for (const match of body.matchAll(MARKDOWN_LINK)) {
    const resolved = resolveLinkTarget(match[2], fromConceptId);
    if (resolved && resolved !== fromConceptId) {
      targets.add(resolved);
    }
  }
  return [...targets];
}
