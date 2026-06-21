import { checkbox, confirm } from '@inquirer/prompts';
import type { CatalogPackEntry, PackInfo } from '../core/types.js';
import {
  clearCatalogContextCache,
  getCatalogContext,
  resetCatalogToDefault,
  setLocalCatalogPath,
} from '../okf/registry.js';
import { loadPacks, installPack } from '../okf/loader.js';
import { buildGraphIndex } from '../okf/graph.js';

export interface CatalogListItem extends CatalogPackEntry {
  installed: boolean;
}

export async function getCatalogWithStatus(force = false): Promise<{
  items: CatalogListItem[];
  source: string;
  kind: 'local' | 'remote';
}> {
  const ctx = await getCatalogContext(force);
  const installed = await loadPacks();
  const installedIds = new Set(installed.map((p) => p.id));

  return {
    source: ctx.label,
    kind: ctx.kind,
    items: ctx.catalog.packs.map((pack) => ({
      ...pack,
      installed: installedIds.has(pack.id),
    })),
  };
}

export function formatCatalogList(
  items: CatalogListItem[],
  source: string,
  json = false,
): string | object {
  if (json) {
    return {
      source,
      packs: items.map(({ installed, ...pack }) => ({ ...pack, installed })),
    };
  }

  if (items.length === 0) {
    return 'No packs in catalog.';
  }

  const lines = [`Catalog (${source})\n`];
  for (const pack of items) {
    const status = pack.installed ? '[installed]' : '[available]';
    const tags = pack.tags?.length ? `  tags: ${pack.tags.join(', ')}` : '';
    const sourceLabel =
      pack.source.type === 'local' ? `  source: local:${pack.source.path}` : undefined;
    lines.push(`${status} ${pack.id}`);
    lines.push(`         ${pack.name} v${pack.version ?? '?'}`);
    if (pack.description) lines.push(`         ${pack.description}`);
    if (tags) lines.push(tags);
    if (sourceLabel) lines.push(sourceLabel);
    lines.push('');
  }

  lines.push(`Run: boone catalog install   # interactive selection`);
  lines.push(`Run: boone install <pack-id>  # install one or more by id`);
  return lines.join('\n');
}

function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

export async function promptPackSelection(
  items: CatalogListItem[],
): Promise<string[]> {
  const available = items.filter((p) => !p.installed);

  if (available.length === 0) {
    console.log('All catalog packs are already installed.');
    return [];
  }

  const selected = await checkbox({
    message: 'Select packs to install from catalog',
    choices: available.map((pack) => ({
      name: `${pack.id} — ${pack.name}`,
      value: pack.id,
      description: pack.description?.slice(0, 72),
    })),
    pageSize: 12,
    loop: false,
  });

  return selected;
}

export async function installCatalogPacks(
  packIds: string[],
  options: { update?: boolean } = {},
): Promise<PackInfo[]> {
  const results: PackInfo[] = [];

  for (const id of packIds) {
    try {
      const pack = await installPack(id, { update: options.update });
      results.push(pack);
      console.log(`✓ ${pack.name} (${pack.conceptCount} concepts)`);
    } catch (err) {
      console.error(`✗ ${id}: ${err instanceof Error ? err.message : 'install failed'}`);
    }
  }

  if (results.length > 0) {
    await buildGraphIndex(true);
  }

  return results;
}

export async function runCatalogList(options: { json?: boolean; refresh?: boolean }): Promise<void> {
  if (options.refresh) {
    clearCatalogContextCache();
  }

  const { items, source } = await getCatalogWithStatus(options.refresh);

  if (options.json) {
    console.log(JSON.stringify(formatCatalogList(items, source, true), null, 2));
    return;
  }

  console.log(formatCatalogList(items, source, false));
}

export async function runCatalogInstall(options: {
  packs?: string[];
  update?: boolean;
  yes?: boolean;
}): Promise<void> {
  const { items } = await getCatalogWithStatus();

  let packIds = options.packs ?? [];

  if (packIds.length === 0) {
    if (!isInteractive()) {
      console.error(
        'No packs specified. In non-interactive mode, pass pack ids:\n  boone catalog install css-okf typescript-okf',
      );
      process.exit(1);
    }
    packIds = await promptPackSelection(items);
  }

  if (packIds.length === 0) {
    return;
  }

  if (!options.yes && isInteractive()) {
    const proceed = await confirm({
      message: `Install ${packIds.length} pack(s) from catalog?`,
      default: true,
    });
    if (!proceed) {
      console.log('Cancelled.');
      return;
    }
  }

  console.log('');
  const installed = await installCatalogPacks(packIds, { update: options.update });
  console.log(`\nInstalled ${installed.length} of ${packIds.length} pack(s).`);
}

export async function runCatalogUse(
  path: string | undefined,
  options: { reset?: boolean; root?: string },
): Promise<void> {
  if (options.reset) {
    clearCatalogContextCache();
    const ctx = await resetCatalogToDefault();
    console.log(`Using remote catalog: ${ctx.url}`);
    console.log(`${ctx.catalog.packs.length} pack(s) available`);
    return;
  }

  if (!path) {
    console.error('Pass a path to catalog.json or an OKFBase repo directory.');
    console.error('Reset to OKFBase remote: boone catalog use --reset');
    process.exit(1);
  }

  clearCatalogContextCache();
  const ctx = await setLocalCatalogPath(path, { root: options.root });
  console.log(`Using local catalog: ${ctx.catalogPath}`);
  console.log(`Pack root: ${ctx.catalogRoot}`);
  console.log(`${ctx.catalog.packs.length} pack(s) available`);
}
