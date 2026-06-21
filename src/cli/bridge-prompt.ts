import { checkbox } from '@inquirer/prompts';
import { loadPacks } from '../okf/loader.js';

export async function promptInstalledPacks(min = 2): Promise<string[]> {
  const packs = await loadPacks();

  if (packs.length < min) {
    throw new Error(
      `Need at least ${min} installed packs. Run: boone install`,
    );
  }

  const selected = await checkbox({
    message: `Select ${min}+ packs to bridge with local LLM`,
    choices: packs.map((p) => ({
      name: `${p.id} — ${p.name} (${p.conceptCount} concepts)`,
      value: p.id,
    })),
    validate: (value) => value.length >= min || `Select at least ${min} packs`,
    pageSize: 12,
  });

  return selected;
}
