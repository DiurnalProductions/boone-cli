import { input, select, confirm, editor } from '@inquirer/prompts';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadPacks, slugify } from '../okf/loader.js';
import { buildGraphIndex, getGraphIndex } from '../okf/graph.js';
import { resolveConcept } from '../okf/resolve.js';
import { addConceptToPack, type ConceptDraft } from '../okf/author.js';

export interface AddOptions {
  pack?: string;
  dir?: string;
  path?: string;
  type?: string;
  title?: string;
  description?: string;
  resource?: string;
  tags?: string;
  prereqs?: string;
  related?: string;
  body?: string;
  yes?: boolean;
}

function splitList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function resolveTargetRoot(opts: AddOptions): Promise<{ root: string; packId: string; installed: boolean }> {
  if (opts.dir) {
    const root = resolve(opts.dir);
    if (!existsSync(root)) {
      throw new Error(`Bundle directory not found: ${root}`);
    }
    return { root, packId: root.split('/').pop() ?? 'bundle', installed: false };
  }

  const packs = await loadPacks();
  if (packs.length === 0) {
    throw new Error('No packs installed. Install one first (boone install) or pass --dir <bundle-path>.');
  }

  if (opts.pack) {
    const match = packs.find(
      (p) => p.id === opts.pack || p.id === `${opts.pack}-okf` || p.id.includes(opts.pack!),
    );
    if (!match) {
      throw new Error(`Pack not found: ${opts.pack}. Installed: ${packs.map((p) => p.id).join(', ')}`);
    }
    return { root: match.path, packId: match.id, installed: true };
  }

  const packId = await select({
    message: 'Which pack should the new concept go into?',
    choices: packs.map((p) => ({
      name: `${p.name} (${p.id}, ${p.conceptCount} concepts)`,
      value: p.id,
    })),
  });
  const pack = packs.find((p) => p.id === packId)!;
  return { root: pack.path, packId: pack.id, installed: true };
}

async function resolveRefs(raw: string[], packId: string, label: string): Promise<string[]> {
  if (raw.length === 0) return [];
  const index = await getGraphIndex();
  const resolved: string[] = [];

  for (const ref of raw) {
    if (ref.includes('/') || ref.includes(':')) {
      resolved.push(ref);
      continue;
    }
    const hit = resolveConcept(index, ref);
    if (hit.node && hit.node.packId === packId) {
      resolved.push(hit.node.conceptId);
    } else if (hit.node) {
      resolved.push(hit.node.id);
    } else {
      process.stderr.write(`  note: ${label} "${ref}" does not match an existing concept; keeping as written\n`);
      resolved.push(`concepts/${slugify(ref)}`);
    }
  }

  return resolved;
}

export async function runAdd(opts: AddOptions): Promise<void> {
  const target = await resolveTargetRoot(opts);

  const title =
    opts.title ??
    (await input({
      message: 'Concept title:',
      validate: (v) => (v.trim().length > 0 ? true : 'Title is required'),
    }));

  const defaultPath = `concepts/${slugify(title)}`;
  const conceptPath =
    opts.path ??
    (await input({
      message: 'Concept path within the bundle (becomes its concept ID):',
      default: defaultPath,
    }));

  const targetFile = join(target.root, `${conceptPath.replace(/^\//, '').replace(/\.md$/, '')}.md`);
  if (existsSync(targetFile) && !opts.yes) {
    const overwrite = await confirm({
      message: `${conceptPath}.md already exists. Overwrite?`,
      default: false,
    });
    if (!overwrite) {
      console.log('Aborted.');
      return;
    }
  }

  const type =
    opts.type ??
    (await input({
      message: 'Concept type (required by OKF v0.1, e.g. Concept, Playbook, Reference, API Endpoint):',
      default: 'Concept',
      validate: (v) => (v.trim().length > 0 ? true : '`type` is required by the OKF spec (§4.1)'),
    }));

  const description =
    opts.description ??
    (await input({ message: 'One-line description (recommended):' }));

  const resource =
    opts.resource ??
    (await input({ message: 'Canonical resource URI (optional, Enter to skip):' }));

  const tags = splitList(
    opts.tags ?? (await input({ message: 'Tags (comma-separated, optional):' })),
  );

  const prereqsRaw = splitList(
    opts.prereqs ??
      (await input({ message: 'Prerequisite concepts (comma-separated names/paths, optional):' })),
  );
  const relatedRaw = splitList(
    opts.related ??
      (await input({ message: 'Related concepts (comma-separated names/paths, optional):' })),
  );

  const prerequisites = await resolveRefs(prereqsRaw, target.packId, 'prerequisite');
  const related = await resolveRefs(relatedRaw, target.packId, 'related');

  let body = opts.body;
  if (body === undefined) {
    const useEditor = await confirm({
      message: 'Write the markdown body in your $EDITOR? (No = enter a summary inline)',
      default: true,
    });
    if (useEditor) {
      body = await editor({
        message: 'Concept body (markdown):',
        default: `# ${title}\n\n${description || ''}\n\n# Examples\n\n`,
        waitForUserInput: false,
      });
    } else {
      const summary = await input({ message: 'Summary paragraph:' });
      body = `# ${title}\n\n${summary}`;
    }
  }

  const draft: ConceptDraft = {
    conceptPath,
    type: type.trim(),
    title: title.trim(),
    description: description?.trim() || undefined,
    resource: resource?.trim() || undefined,
    tags,
    prerequisites,
    related,
    body,
  };

  const { filePath, relFile } = await addConceptToPack(target.root, draft);

  console.log(`\nWrote concept: ${filePath}`);
  console.log(`  concept ID: ${relFile.replace(/\.md$/, '')}`);
  console.log('  updated: index.md, log.md');

  if (target.installed) {
    const index = await buildGraphIndex(true);
    console.log(`Recompiled graph index: ${Object.keys(index.nodes).length} nodes`);
    console.log(`\nTry: boone graph "${title}"`);
  } else {
    console.log('Bundle is not an installed pack; graph index unchanged.');
    console.log(`Install it with: boone install ${target.root}`);
  }
}
