import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname, posix } from 'node:path';
import matter from 'gray-matter';
import { conceptIdFromPath } from './links.js';

export interface ConceptDraft {
  conceptPath: string;
  type: string;
  title: string;
  description?: string;
  resource?: string;
  tags: string[];
  prerequisites: string[];
  related: string[];
  body: string;
}

function yamlQuote(value: string): string {
  if (/^[A-Za-z0-9][A-Za-z0-9 _./-]*$/.test(value) && !/^(true|false|null|yes|no)$/i.test(value)) {
    return value;
  }
  return JSON.stringify(value);
}

function renderList(items: string[]): string {
  return items.map((item) => `  - ${yamlQuote(item)}`).join('\n');
}

export function renderConceptDocument(draft: ConceptDraft, timestamp: string): string {
  const lines: string[] = ['---'];
  lines.push(`type: ${yamlQuote(draft.type)}`);
  lines.push(`title: ${yamlQuote(draft.title)}`);
  if (draft.description) lines.push(`description: ${yamlQuote(draft.description)}`);
  if (draft.resource) lines.push(`resource: ${yamlQuote(draft.resource)}`);
  if (draft.tags.length > 0) lines.push(`tags: [${draft.tags.map(yamlQuote).join(', ')}]`);
  lines.push(`timestamp: ${timestamp}`);
  if (draft.prerequisites.length > 0) {
    lines.push('prerequisites:');
    lines.push(renderList(draft.prerequisites));
  }
  if (draft.related.length > 0) {
    lines.push('related:');
    lines.push(renderList(draft.related));
  }
  lines.push('---');
  lines.push('');

  const body = draft.body.trim();
  lines.push(body.length > 0 ? body : `# ${draft.title}`);

  const bundleLocal = [...draft.prerequisites, ...draft.related].filter((r) => !r.includes(':'));
  const unlinked = bundleLocal.filter((r) => !body.includes(`/${r}.md`));
  if (unlinked.length > 0) {
    lines.push('');
    lines.push('# Related concepts');
    lines.push('');
    for (const ref of unlinked) {
      const name = posix.basename(ref).replace(/[-_]/g, ' ');
      lines.push(`* [${name}](/${ref}.md)`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

export function conceptPathToFile(conceptPath: string): string {
  return `${conceptIdFromPath(conceptPath.replace(/^\//, ''))}.md`;
}

export async function writeConcept(
  packRoot: string,
  draft: ConceptDraft,
  timestamp = new Date().toISOString(),
): Promise<string> {
  const relFile = conceptPathToFile(draft.conceptPath);
  const absFile = join(packRoot, relFile);
  await mkdir(dirname(absFile), { recursive: true });
  await writeFile(absFile, renderConceptDocument(draft, timestamp), 'utf-8');
  return absFile;
}

export async function upsertIndexEntry(
  packRoot: string,
  relFile: string,
  title: string,
  description: string | undefined,
): Promise<void> {
  const dir = posix.dirname(relFile.replace(/\\/g, '/'));
  const indexDir = dir === '.' ? packRoot : join(packRoot, dir);
  const indexPath = join(indexDir, 'index.md');
  const fileName = posix.basename(relFile);
  const entry = `* [${title}](${fileName})${description ? ` - ${description}` : ''}`;

  if (!existsSync(indexPath)) {
    await mkdir(indexDir, { recursive: true });
    await writeFile(indexPath, `# Concepts\n\n${entry}\n`, 'utf-8');
    return;
  }

  const raw = await readFile(indexPath, 'utf-8');
  const isRoot = dir === '.';
  let frontmatterBlock = '';
  let body = raw;

  if (isRoot && raw.trimStart().startsWith('---')) {
    const parsed = matter(raw);
    body = parsed.content;
    frontmatterBlock = raw.slice(0, raw.length - parsed.content.length);
  }

  if (body.includes(`](${fileName})`)) {
    return;
  }

  const lines = body.split('\n');
  let lastEntryIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*\*\s+\[/.test(lines[i])) lastEntryIdx = i;
  }

  if (lastEntryIdx >= 0) {
    lines.splice(lastEntryIdx + 1, 0, entry);
  } else {
    if (lines[lines.length - 1]?.trim() !== '') lines.push('');
    lines.push('# Concepts', '', entry);
  }

  await writeFile(indexPath, frontmatterBlock + lines.join('\n').replace(/\n*$/, '\n'), 'utf-8');
}

export async function appendLogEntry(
  packRoot: string,
  message: string,
  kind: 'Creation' | 'Update' | 'Deprecation' = 'Creation',
  date = new Date(),
): Promise<void> {
  const logPath = join(packRoot, 'log.md');
  const dateHeading = `## ${date.toISOString().slice(0, 10)}`;
  const entry = `* **${kind}**: ${message}`;

  if (!existsSync(logPath)) {
    await writeFile(logPath, `# Update Log\n\n${dateHeading}\n${entry}\n`, 'utf-8');
    return;
  }

  const raw = await readFile(logPath, 'utf-8');
  const lines = raw.split('\n');
  const dateIdx = lines.findIndex((l) => l.trim() === dateHeading);

  if (dateIdx >= 0) {
    lines.splice(dateIdx + 1, 0, entry);
  } else {
    const firstDateIdx = lines.findIndex((l) => /^##\s+\d{4}-\d{2}-\d{2}\s*$/.test(l));
    const insertAt = firstDateIdx >= 0 ? firstDateIdx : lines.length;
    const block = [dateHeading, entry, ''];
    lines.splice(insertAt, 0, ...block);
  }

  await writeFile(logPath, lines.join('\n').replace(/\n*$/, '\n'), 'utf-8');
}

export async function addConceptToPack(
  packRoot: string,
  draft: ConceptDraft,
): Promise<{ filePath: string; relFile: string }> {
  const relFile = conceptPathToFile(draft.conceptPath);
  const filePath = await writeConcept(packRoot, draft);
  await upsertIndexEntry(packRoot, relFile, draft.title, draft.description);
  await appendLogEntry(packRoot, `Added [${draft.title}](/${relFile}).`, 'Creation');
  return { filePath, relFile };
}
