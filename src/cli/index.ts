#!/usr/bin/env node
import { Command } from 'commander';
import { createRouter, runDoctor } from '../core/router.js';
import { getGraphIndex, loadPacks, installPack, matchConcepts, rankConcepts } from '../okf/index.js';
import { buildGraphIndex } from '../okf/graph.js';
import {
  findMultiPath,
  renderAsciiGraph,
  formatPath,
  getPackSubgraph,
  filterNodesByPack,
} from '../graph/traversal.js';
import { getNode, getPrerequisiteChain, resolveConceptRef } from '../okf/graph.js';
import { formatNearHits, formatNearMatchNotice, formatSearchResult, viewCommands } from './format.js';
import { existsSync } from 'node:fs';
import { runCatalogList, runCatalogInstall, runCatalogUse } from './catalog.js';
import { runLlmList, runLlmSelect, runLlmStatus, runLlmUse } from './llm.js';
import { runBridge } from './bridge.js';
import { runSetup } from './setup.js';
import { loadSettings } from '../storage/settings.js';
import { graphPlanReason, printAnswerFooter, resolveAnswerModeFlags } from './answer-mode.js';

const program = new Command();

program
  .name('boone')
  .description('Terminal-native cognitive assistant for OKF knowledge systems')
  .version('0.1.0');

function output(data: unknown, json: boolean): void {
  if (json) {
    console.log(JSON.stringify(data, null, 2));
  } else if (typeof data === 'string') {
    console.log(data);
  } else {
    console.log(JSON.stringify(data, null, 2));
  }
}

program
  .command('query')
  .description('Query installed knowledge packs (respects default answer mode; override with --llm or --graph)')
  .argument('<question>', 'Question to answer')
  .option('--json', 'Output as JSON')
  .option('--llm', 'Use local LLM (overrides default)')
  .option('--graph', 'Use pack content only (overrides default)')
  .option('--cloud', 'With --llm, use cloud providers instead of local (requires cloud enabled in settings)')
  .action(async (question: string, opts: { json?: boolean; llm?: boolean; graph?: boolean; cloud?: boolean }) => {
    const settings = await loadSettings();
    const { useLlm, forced, defaultMode } = resolveAnswerModeFlags(opts, settings);
    const router = await createRouter(settings);
    const response = await router.execute(question, {
      mode: opts.json ? 'json' : 'text',
      useLlm,
      useCloud: opts.cloud,
      graphReason: graphPlanReason(forced, defaultMode),
      llmSource: forced === 'llm' ? 'flag' : forced === null && useLlm ? 'default' : undefined,
    });

    if (opts.json) {
      output(response, true);
    } else {
      console.log(response.answer);
      printAnswerFooter(response);
    }
  });

program
  .command('search')
  .description('Search concepts in installed packs')
  .argument('<term>', 'Search term')
  .option('-p, --pack <pack-id>', 'Limit search to a specific pack (e.g. javascript-okf)')
  .option('--json', 'Output as JSON')
  .option('-l, --limit <n>', 'Max results', '10')
  .action(async (term: string, opts: { json?: boolean; limit: string; pack?: string }) => {
    const index = await getGraphIndex();
    let nodePool = Object.values(index.nodes);

    if (opts.pack) {
      nodePool = filterNodesByPack(nodePool, opts.pack);
      if (nodePool.length === 0) {
        const installed = (await loadPacks()).map((p) => p.id);
        console.error(`Pack not found: ${opts.pack}`);
        if (installed.length > 0) {
          console.error(`Installed packs: ${installed.join(', ')}`);
        }
        process.exit(1);
      }
    }

    const nodes = matchConcepts(nodePool, term).slice(0, parseInt(opts.limit, 10));

    if (opts.json) {
      output(
        {
          term,
          pack: opts.pack ?? null,
          results: nodes.map((node) => ({
            ...node,
            commands: viewCommands(node),
          })),
        },
        true,
      );
      return;
    }

    if (nodes.length === 0) {
      const scope = opts.pack ? ` in ${opts.pack}` : '';
      const fuzzy = rankConcepts(nodePool, term)
        .filter((r) => r.score >= 25)
        .slice(0, 5)
        .map((r) => r.node);
      if (fuzzy.length > 0) {
        console.log(`No strong matches for "${term}"${scope}`);
        console.log(formatNearHits(term, fuzzy));
        return;
      }
      console.log(`No results for "${term}"${scope}`);
      return;
    }

    if (opts.pack) {
      console.log(`Results in ${opts.pack}:\n`);
    }

    for (const node of nodes) {
      for (const line of formatSearchResult(node)) {
        console.log(line);
      }
      console.log('');
    }
  });

program
  .command('graph')
  .description('Navigate the knowledge graph around a concept or pack')
  .argument('<target>', 'Concept or pack name')
  .option('--viz', 'ASCII graph visualization')
  .option('--exact', 'Require an exact concept name match')
  .option('--json', 'Output as JSON')
  .action(async (target: string, opts: { viz?: boolean; json?: boolean; exact?: boolean }) => {
    const index = await getGraphIndex();
    const resolved = resolveConceptRef(index, target, { exact: opts.exact });
    const node = resolved.node;
    const packNodes = getPackSubgraph(index, target);

    if (opts.json) {
      if (node) {
        const chain = getPrerequisiteChain(index, node.id);
        output({ node, prerequisites: chain, pack: null, nearMatch: resolved.autoResolved, query: target }, true);
      } else {
        output({ node: null, pack: packNodes, nearHits: resolved.nearHits, query: target }, true);
      }
      return;
    }

    if (node) {
      const notice = formatNearMatchNotice(target, node);
      if (notice) console.error(notice + '\n');

      if (opts.viz) {
        console.log(renderAsciiGraph(index, node.id));
      } else {
        console.log(`# ${node.title} (${node.packId})\n`);
        console.log(node.content.replace(/^#\s+.+\n+/, '').trim());
        const chain = getPrerequisiteChain(index, node.id);
        if (chain.length > 0) {
          console.log('\n## Prerequisite chain');
          console.log(chain.map((n) => n.title).join(' → ') + ` → ${node.title}`);
        }
      }
    } else if (packNodes.length > 0 && resolved.nearHits.length === 0) {
      console.log(`# Pack: ${target} (${packNodes.length} concepts)\n`);
      for (const n of packNodes.slice(0, 20)) {
        console.log(`- ${n.title}`);
      }
      if (packNodes.length > 20) console.log(`  ... and ${packNodes.length - 20} more`);
    } else if (resolved.nearHits.length > 0) {
      console.error(formatNearHits(target, resolved.nearHits));
      process.exit(1);
    } else {
      console.error(`Not found: ${target}`);
      process.exit(1);
    }
  });

program
  .command('path')
  .description('Find path between concepts')
  .argument('<concepts...>', 'Concept names (e.g. js closures react hooks)')
  .option('--json', 'Output as JSON')
  .option('--bridge', 'Infer cross-pack links with local LLM if no path exists')
  .action(async (concepts: string[], opts: { json?: boolean; bridge?: boolean }) => {
    let index = await getGraphIndex();
    let path = findMultiPath(index, concepts);

    if (!path && opts.bridge) {
      const packs = await loadPacks();
      if (packs.length >= 2) {
        await runBridge({
          packs: packs.map((p) => p.id),
          save: true,
          quiet: true,
        });
        index = await getGraphIndex();
        path = findMultiPath(index, concepts);
      }
    }

    if (!path) {
      console.error(`No path found between: ${concepts.join(' → ')}`);
      if (!opts.bridge) {
        console.error('Try: boone bridge <pack-a> <pack-b>  or  boone path ... --bridge');
      }
      process.exit(1);
    }

    if (opts.json) {
      output({ concepts, path, formatted: formatPath(index, path) }, true);
    } else {
      console.log(formatPath(index, path));
    }
  });

program
  .command('bridge [packs...]')
  .description('Use local LLM to infer cross-pack graph links between installed packs')
  .option('--save', 'Save inferred links to graph index', true)
  .option('--no-save', 'Preview links without saving')
  .option('--json', 'Output as JSON')
  .action(async (packs: string[], opts: { save?: boolean; json?: boolean }) => {
    await runBridge({ packs, save: opts.save, json: opts.json });
  });

const llm = program.command('llm').description('Configure local LLM for inference');

llm
  .command('select')
  .description('Interactively select local LLM runtime and model')
  .action(async () => {
    await runLlmSelect();
  });

llm
  .command('list')
  .description('List models from available local LLM runtimes')
  .option('--json', 'Output as JSON')
  .action(async (opts: { json?: boolean }) => {
    await runLlmList(opts);
  });

llm
  .command('status')
  .description('Show current local LLM configuration')
  .option('--json', 'Output as JSON')
  .action(async (opts: { json?: boolean }) => {
    await runLlmStatus(opts);
  });

llm
  .command('use <model>')
  .description('Set the active local model')
  .option('--type <runtime>', 'Runtime: ollama or llamacpp')
  .action(async (model: string, opts: { type?: string }) => {
    await runLlmUse(model, opts);
  });

program
  .command('explain')
  .description('Explain a concept (respects default answer mode; override with --llm or --graph)')
  .argument('<concept>', 'Concept to explain')
  .option('--json', 'Output as JSON')
  .option('--llm', 'Use local LLM (overrides default)')
  .option('--graph', 'Use pack content only (overrides default)')
  .option('--cloud', 'With --llm, use cloud providers instead of local')
  .action(async (concept: string, opts: { json?: boolean; llm?: boolean; graph?: boolean; cloud?: boolean }) => {
    const settings = await loadSettings();
    const { useLlm, forced, defaultMode } = resolveAnswerModeFlags(opts, settings);
    const query = `Explain ${concept} clearly and concisely`;
    const router = await createRouter(settings);
    const response = await router.execute(query, {
      mode: opts.json ? 'json' : 'text',
      useLlm,
      useCloud: opts.cloud,
      graphReason: graphPlanReason(forced, defaultMode),
      llmSource: forced === 'llm' ? 'flag' : forced === null && useLlm ? 'default' : undefined,
    });

    if (opts.json) {
      output(response, true);
    } else {
      console.log(response.answer);
      printAnswerFooter(response);
    }
  });

program
  .command('setup')
  .description('Interactive setup: install packs and optionally configure a local LLM')
  .action(async () => {
    await runSetup();
  });

program
  .command('install [packs...]')
  .description('Install OKF pack(s) from OKFBase catalog, or a local directory path')
  .option('--update', 'Re-download and replace existing packs')
  .option('-y, --yes', 'Skip install confirmation')
  .action(async (packs: string[], opts: { update?: boolean; yes?: boolean }) => {
    if (packs.length === 0) {
      await runCatalogInstall({ update: opts.update, yes: opts.yes });
      return;
    }

    const isLocalInstall =
      packs.length === 1 &&
      (existsSync(packs[0]) || packs[0].startsWith('.') || packs[0].startsWith('/'));

    if (isLocalInstall) {
      const pack = await installPack(packs[0], { update: opts.update });
      await buildGraphIndex(true);
      console.log(`Installed: ${pack.name} (${pack.conceptCount} concepts)`);
      console.log(`  id: ${pack.id}`);
      console.log(`  path: ${pack.path}`);
      return;
    }

    await runCatalogInstall({ packs, update: opts.update, yes: opts.yes });
  });

const catalog = program
  .command('catalog')
  .description('Browse and install packs from the configured catalog (remote or local)');

catalog
  .command('use [path]')
  .description('Use a local catalog.json or repo directory (pass --reset for default OKFBase)')
  .option('--reset', 'Reset to the default remote OKFBase catalog')
  .option('--root <dir>', 'Root for resolving relative local pack paths in the catalog')
  .action(async (path: string | undefined, opts: { reset?: boolean; root?: string }) => {
    await runCatalogUse(path, opts);
  });

catalog
  .command('list', { isDefault: true })
  .description('List packs available in the configured catalog')
  .option('--json', 'Output as JSON')
  .option('--refresh', 'Refresh catalog from source')
  .action(async (opts: { json?: boolean; refresh?: boolean }) => {
    await runCatalogList(opts);
  });

catalog
  .command('install [packs...]')
  .description('Install pack(s) from catalog (interactive if no ids given)')
  .option('--update', 'Re-download and replace existing packs')
  .option('-y, --yes', 'Skip install confirmation')
  .action(async (packs: string[], opts: { update?: boolean; yes?: boolean }) => {
    await runCatalogInstall({ packs, update: opts.update, yes: opts.yes });
  });

program
  .command('list')
  .description('List knowledge packs')
  .argument('[subcommand]', 'packs (installed) or available (catalog)')
  .option('--json', 'Output as JSON')
  .option('--refresh', 'Refresh catalog (with available)')
  .action(async (subcommand: string | undefined, opts: { json?: boolean; refresh?: boolean }) => {
    const cmd = subcommand ?? 'packs';

    if (cmd === 'available') {
      await runCatalogList({ json: opts.json, refresh: opts.refresh });
      return;
    }

    if (cmd !== 'packs') {
      console.error(`Unknown subcommand: ${cmd}. Use: boone list packs | boone list available`);
      process.exit(1);
    }

    const packs = await loadPacks();

    if (opts.json) {
      output({ packs }, true);
      return;
    }

    if (packs.length === 0) {
      console.log('No packs installed.');
      console.log('Browse OKFBase:  boone catalog');
      console.log('Install packs:   boone install');
      return;
    }

    console.log('Installed packs:\n');
    for (const pack of packs) {
      console.log(`  ${pack.name} (${pack.id})`);
      console.log(`    concepts: ${pack.conceptCount}`);
      if (pack.version) console.log(`    version: ${pack.version}`);
      if (pack.description) console.log(`    ${pack.description}`);
    }
  });

program
  .command('doctor')
  .description('Diagnose Boone installation and configuration')
  .option('--rebuild', 'Rebuild graph index')
  .option('--json', 'Output as JSON')
  .action(async (opts: { rebuild?: boolean; json?: boolean }) => {
    if (opts.rebuild) {
      const index = await buildGraphIndex(true);
      console.log(`Rebuilt graph index: ${Object.keys(index.nodes).length} nodes`);
    }

    const report = await runDoctor();

    if (opts.json) {
      output(report, true);
      return;
    }

    console.log('Boone Doctor\n');
    console.log(`  Packs dir:     ${report.packsDir}`);
    console.log(`  Packs found:   ${report.packsFound}`);
    console.log(`  Graph index:   ${report.graphIndexValid ? 'valid' : 'missing/invalid'} (${report.graphNodeCount} nodes)`);
    console.log(`  Local LLM:     ${report.localLlmAvailable ? `available (${report.localLlmType})` : 'not detected'}`);
    console.log(`  Answer mode:   ${report.defaultAnswerMode} (default for query/explain)`);
    console.log(`  Cloud keys:    ${report.cloudProvidersConfigured.length > 0 ? report.cloudProvidersConfigured.join(', ') : 'none'}`);
    console.log(`  Catalog:       ${report.catalogKind === 'local' ? 'local' : 'remote'} — ${report.catalogSource}`);
    console.log(`  Catalog packs: ${report.registryReachable ? report.catalogPackCount : 'unavailable'}`);

    if (report.issues.length > 0) {
      console.log('\nIssues:');
      for (const issue of report.issues) console.log(`  ✗ ${issue}`);
    } else {
      console.log('\n  ✓ No critical issues');
    }

    if (report.suggestions.length > 0) {
      console.log('\nSuggestions:');
      for (const s of report.suggestions) console.log(`  → ${s}`);
    }

    if (report.conformanceIssues.length > 0) {
      console.log('\nOKF conformance:');
      for (const c of report.conformanceIssues.slice(0, 10)) {
        console.log(`  ✗ [${c.packId}] ${c.filePath} — ${c.message} (${c.rule})`);
      }
      if (report.conformanceIssues.length > 10) {
        console.log(`  ... and ${report.conformanceIssues.length - 10} more`);
      }
    }
  });

const connect = program
  .command('connect')
  .description('Connect Boone to a cloud AI provider (Anthropic/Claude, OpenAI, Gemini)')
  .option('--provider <id>', 'anthropic | openai | gemini (skips the picker)')
  .option('--key <api-key>', 'API key to store in ~/.boone/settings.json')
  .option('--env-only', 'Use the provider environment variable; store no key on disk')
  .option('--model <model>', 'Default model for this provider')
  .option('--no-test', 'Skip the connection test')
  .action(async (opts: { provider?: string; key?: string; envOnly?: boolean; model?: string; test?: boolean }) => {
    const { runConnect } = await import('./connect.js');
    try {
      await runConnect({ ...opts, noTest: opts.test === false });
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    }
  });

connect
  .command('status')
  .description('Show configured cloud AI providers')
  .option('--json', 'Output as JSON')
  .action(async (opts: { json?: boolean }) => {
    const { runConnectStatus } = await import('./connect.js');
    await runConnectStatus(opts);
  });

connect
  .command('disable')
  .description('Disable cloud providers (keys are kept)')
  .action(async () => {
    const { runConnectDisable } = await import('./connect.js');
    await runConnectDisable();
  });

program
  .command('mcp')
  .description('Run the Boone MCP server on stdio (for Claude Desktop, Claude Code, and other MCP clients)')
  .action(async () => {
    const { runMcpServer } = await import('../mcp/index.js');
    await runMcpServer();
  });

program
  .command('add')
  .description('Author a new concept into a pack (writes the concept, updates index.md and log.md, recompiles the graph)')
  .option('-p, --pack <pack-id>', 'Target installed pack')
  .option('--dir <path>', 'Target a bundle directory on disk instead of an installed pack')
  .option('--path <concept-path>', 'Concept path within the bundle (e.g. concepts/my_topic)')
  .option('--type <type>', 'OKF concept type (required field per spec)')
  .option('--title <title>', 'Concept title')
  .option('--description <text>', 'One-line description')
  .option('--resource <uri>', 'Canonical resource URI')
  .option('--tags <list>', 'Comma-separated tags')
  .option('--prereqs <list>', 'Comma-separated prerequisite concept refs')
  .option('--related <list>', 'Comma-separated related concept refs')
  .option('--body <markdown>', 'Markdown body (skips editor prompt)')
  .option('-y, --yes', 'Overwrite existing files without confirmation')
  .action(async (opts) => {
    const { runAdd } = await import('./add.js');
    try {
      await runAdd(opts);
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    }
  });

program.parse();
