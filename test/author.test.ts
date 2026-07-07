import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import matter from 'gray-matter';
import { addConceptToPack, renderConceptDocument, appendLogEntry } from '../src/okf/author.js';
import { parseConceptFile, checkPackConformance } from '../src/okf/loader.js';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'boone-author-'));
  await mkdir(join(root, 'concepts'), { recursive: true });
  await writeFile(
    join(root, 'index.md'),
    '---\nokf_version: "0.1"\nid: test-okf\nname: Test Pack\n---\n\n# Test Pack\n\n# Concepts\n\n* [Existing](concepts/existing.md) - already here\n',
    'utf-8',
  );
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const draft = {
  conceptPath: 'concepts/event_loop',
  type: 'Concept',
  title: 'Event Loop',
  description: 'How JavaScript schedules work: tasks, microtasks, and rendering.',
  tags: ['js', 'runtime'],
  prerequisites: ['concepts/functions'],
  related: ['react-okf:concepts/hooks'],
  body: '# Event Loop\n\nThe event loop drains the task queue.',
};

describe('renderConceptDocument', () => {
  it('emits spec-conformant frontmatter with required type', () => {
    const doc = renderConceptDocument(draft, '2026-07-06T00:00:00Z');
    const { data } = matter(doc);
    expect(data.type).toBe('Concept');
    expect(data.title).toBe('Event Loop');
    expect(data.id).toBeUndefined();
    expect(data.prerequisites).toEqual(['concepts/functions']);
  });

  it('quotes values containing colons', () => {
    const doc = renderConceptDocument(draft, '2026-07-06T00:00:00Z');
    expect(() => matter(doc)).not.toThrow();
    expect(matter(doc).data.description).toBe(draft.description);
  });

  it('adds body links for unlinked bundle-local relationships', () => {
    const doc = renderConceptDocument(draft, '2026-07-06T00:00:00Z');
    expect(doc).toContain('](/concepts/functions.md)');
  });
});

describe('addConceptToPack', () => {
  it('writes the concept, updates index.md, and appends log.md', async () => {
    const { filePath, relFile } = await addConceptToPack(root, draft);
    expect(relFile).toBe('concepts/event_loop.md');

    const parsed = await parseConceptFile(filePath, 'test-okf', root);
    expect(parsed).not.toBeNull();
    expect(parsed!.conceptId).toBe('concepts/event_loop');
    expect(parsed!.type).toBe('Concept');
    expect(parsed!.links).toContain('test-okf:concepts/functions');

    const dirIndex = await readFile(join(root, 'concepts', 'index.md'), 'utf-8');
    expect(dirIndex).toContain('[Event Loop](event_loop.md)');
    expect(dirIndex.trimStart().startsWith('---')).toBe(false);

    const log = await readFile(join(root, 'log.md'), 'utf-8');
    expect(log).toContain('**Creation**');
    expect(log).toContain('[Event Loop](/concepts/event_loop.md)');
    expect(log).toMatch(/## \d{4}-\d{2}-\d{2}/);

    const issues = await checkPackConformance(root, 'test-okf');
    expect(issues).toEqual([]);
  });

  it('preserves root index.md frontmatter when adding a root-level concept', async () => {
    await addConceptToPack(root, { ...draft, conceptPath: 'overview_extras' });
    const rootIndex = await readFile(join(root, 'index.md'), 'utf-8');
    const { data } = matter(rootIndex);
    expect(data.okf_version).toBe('0.1');
    expect(data.id).toBe('test-okf');
    expect(rootIndex).toContain('[Event Loop](overview_extras.md)');
  });
});

describe('appendLogEntry', () => {
  it('groups entries under the same date heading', async () => {
    await appendLogEntry(root, 'First.', 'Creation', new Date('2026-07-06'));
    await appendLogEntry(root, 'Second.', 'Update', new Date('2026-07-06'));
    const log = await readFile(join(root, 'log.md'), 'utf-8');
    expect(log.match(/## 2026-07-06/g)).toHaveLength(1);
    expect(log.indexOf('Second.')).toBeLessThan(log.indexOf('First.'));
  });
});
