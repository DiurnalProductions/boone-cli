import type { ConceptNode } from '../core/types.js';
import { shellQuote } from '../core/strings.js';

export function conceptGraphRef(node: ConceptNode): string {
  return node.id;
}

export function viewCommands(node: ConceptNode): { view: string; explain: string } {
  const ref = conceptGraphRef(node);
  const quotedRef = shellQuote(ref);
  return {
    view: `boone graph ${quotedRef}`,
    explain: `boone explain ${shellQuote(node.title)}`,
  };
}

export function formatSearchResult(node: ConceptNode): string[] {
  const lines: string[] = [];
  const preview = node.content
    .split('\n')
    .find((l) => l.trim() && !l.startsWith('#'));

  lines.push(`${node.title} [${node.packId}]`);
  if (preview) {
    lines.push(`  ${preview.trim().slice(0, 80)}`);
  }

  const cmds = viewCommands(node);
  lines.push(`  view full:  ${cmds.view}`);
  lines.push(`  explain:    ${cmds.explain}`);

  return lines;
}

export function formatNearHits(query: string, hits: ConceptNode[]): string {
  if (hits.length === 0) {
    return `No results for "${query}".`;
  }

  const lines = [`No exact match for "${query}". Did you mean:\n`];

  for (const node of hits) {
    const cmds = viewCommands(node);
    lines.push(`  ${node.title} [${node.packId}]`);
    lines.push(`    ${cmds.view}`);
  }

  return lines.join('\n');
}

export function formatNearMatchNotice(query: string, node: ConceptNode): string {
  const q = query.toLowerCase();
  const conceptId = (node.id.split(':')[1] ?? node.id).toLowerCase();
  if (
    q === node.id.toLowerCase() ||
    q === node.title.toLowerCase() ||
    q === conceptId ||
    node.id.toLowerCase().endsWith(`:${q}`)
  ) {
    return '';
  }
  return `(near match for "${query}" → ${node.title})`;
}
