import { confirm, select } from '@inquirer/prompts';
import type { AnswerMode } from '../core/types.js';
import { getDefaultAnswerMode, loadSettings, saveSettings } from '../storage/settings.js';
import { loadPacks } from '../okf/loader.js';
import { getCatalogWithStatus, installCatalogPacks, promptPackSelection } from './catalog.js';
import { configureLocalLlm } from './llm.js';
import { resolveLocalProvider } from '../llm/detector.js';

function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

function printWelcome(): void {
  console.log('Boone setup\n');
  console.log('Boone uses installed OKF knowledge packs as the source of truth.');
  console.log('Choose whether query and explain use pack content directly or synthesize via a local LLM.\n');
}

function printNextSteps(opts: {
  packCount: number;
  answerMode: AnswerMode;
  llmConfigured: boolean;
}): void {
  console.log('\nSetup complete.\n');
  console.log(`Default answer mode: ${opts.answerMode}`);
  console.log('\nNext steps:');

  if (opts.packCount === 0) {
    console.log('  boone install              # install packs from OKFBase');
  } else {
    console.log('  boone search <term>        # search installed packs');
    console.log('  boone query "<question>"   # uses your default answer mode');
    console.log('  boone graph <concept>      # view a concept page');
  }

  if (opts.answerMode === 'graph') {
    console.log('  boone query "<q>" --llm    # one-off LLM answer');
  } else if (!opts.llmConfigured) {
    console.log('  boone llm select           # required for LLM default mode');
  } else {
    console.log('  boone bridge <a> <b>       # infer cross-pack links');
    console.log('  boone query "<q>" --graph  # one-off pack-only answer');
  }

  console.log('  boone setup                # change defaults anytime');
  console.log('  boone doctor               # check installation health');
}

export async function runSetup(): Promise<void> {
  if (!isInteractive()) {
    console.error('boone setup requires an interactive terminal.');
    console.error('Run these manually:');
    console.error('  boone install');
    console.error('  Set defaults.answerMode in ~/.boone/settings.json');
    console.error('  boone llm select   # if using LLM default');
    process.exit(1);
  }

  printWelcome();

  const settings = await loadSettings();
  let installedPackCount = (await loadPacks()).length;
  let llmConfigured = Boolean(settings.llm?.localModel);

  // Step 1: knowledge packs
  console.log('Step 1 — Knowledge packs\n');

  try {
    const { items: catalog } = await getCatalogWithStatus();
    const availableCount = catalog.filter((p) => !p.installed).length;

    if (availableCount === 0 && installedPackCount > 0) {
      console.log(`All ${installedPackCount} catalog pack(s) already installed.\n`);
    } else if (availableCount === 0) {
      console.log('No packs available in catalog right now. Check network or run boone doctor.\n');
    } else {
      const installPacks = await confirm({
        message:
          installedPackCount > 0
            ? `Install more packs from OKFBase? (${availableCount} available)`
            : `Install packs from OKFBase? (${availableCount} available)`,
        default: installedPackCount === 0,
      });

      if (installPacks) {
        const packIds = await promptPackSelection(catalog);
        if (packIds.length > 0) {
          console.log('');
          await installCatalogPacks(packIds);
          installedPackCount = (await loadPacks()).length;
          console.log('');
        }
      } else {
        console.log('Skipped pack install.\n');
      }
    }
  } catch (err) {
    console.log(`Could not load catalog: ${err instanceof Error ? err.message : 'unknown error'}`);
    console.log('Point Boone at a local catalog: boone catalog use ./path/to/OKFBase');
    console.log('Or install packs directly: boone install ./path/to/pack\n');
  }

  // Step 2: default answer mode
  console.log('Step 2 — Default answer mode\n');
  console.log('Applies to boone query and boone explain. Override per command with --llm or --graph.\n');

  const currentMode = getDefaultAnswerMode(settings);
  const answerMode = await select<AnswerMode>({
    message: 'Default answer mode',
    choices: [
      {
        name: 'Graph-only — answers from pack content (recommended)',
        value: 'graph',
        description: 'Works offline; deterministic',
      },
      {
        name: 'Local LLM — synthesize from pack content',
        value: 'llm',
        description: 'Requires Ollama or llama.cpp',
      },
    ],
    default: currentMode,
  });

  settings.defaults = { ...settings.defaults, answerMode };
  console.log('');

  // Step 3: local LLM
  console.log('Step 3 — Local LLM\n');

  if (answerMode === 'llm') {
    console.log('LLM default mode requires a configured local model.\n');
  } else {
    console.log('Optional — needed for --llm overrides and boone bridge.\n');
  }

  const provider = await resolveLocalProvider(settings);
  if (provider && settings.llm?.localModel) {
    console.log(`Local LLM already configured: ${settings.llm.localType}/${settings.llm.localModel}\n`);
    llmConfigured = true;
  } else {
    const configureLlm = await confirm({
      message: answerMode === 'llm' ? 'Configure a local LLM now?' : 'Configure a local LLM now? (optional)',
      default: answerMode === 'llm',
    });

    if (configureLlm) {
      console.log('');
      llmConfigured = await configureLocalLlm();
      if (!llmConfigured) {
        if (answerMode === 'llm') {
          console.log('LLM not configured — query/explain will fall back to graph until you run boone llm select.\n');
        } else {
          console.log('Skipped LLM setup — run boone llm select later.\n');
        }
      } else {
        console.log('');
      }
    } else {
      console.log('Skipped LLM setup.\n');
    }
  }

  settings.setup = {
    ...settings.setup,
    completedAt: new Date().toISOString(),
  };
  await saveSettings(settings);

  printNextSteps({ packCount: installedPackCount, answerMode, llmConfigured });
}
