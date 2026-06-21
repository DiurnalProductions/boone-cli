import { getGraphIndex } from '../okf/graph.js';
import { bridgePacks, formatBridgeResult, saveInferredLinks } from '../graph/inference.js';
import { requireLocalLlm } from './llm.js';
import { promptInstalledPacks } from './bridge-prompt.js';

function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

export async function runBridge(options: {
  packs?: string[];
  save?: boolean;
  json?: boolean;
  quiet?: boolean;
}): Promise<void> {
  let packRefs = options.packs ?? [];

  if (packRefs.length === 0) {
    if (!isInteractive()) {
      console.error('Specify packs: boone bridge javascript-okf react-okf');
      process.exit(1);
    }
    packRefs = await promptInstalledPacks(2);
  }

  const { settings, provider } = await requireLocalLlm();
  const index = await getGraphIndex();
  const modelName = settings.llm?.localModel ?? provider.name;

  if (!options.quiet) {
    console.error(`Using ${settings.llm?.localType ?? provider.name} / ${modelName}\n`);
  }

  const result = await bridgePacks(index, provider, packRefs, modelName);

  if (options.save !== false && result.links.length > 0) {
    await saveInferredLinks(index, result.links);
    if (!options.quiet) {
      console.error(`Saved ${result.links.length} inferred link(s) to graph index.\n`);
    }
  }

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (!options.quiet) {
    console.log(formatBridgeResult(result));
    if (options.save === false) {
      console.log('\n(dry run — use --save to persist links)');
    }
  }
}
