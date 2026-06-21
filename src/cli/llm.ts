import { select } from '@inquirer/prompts';
import type { BooneSettings } from '../core/types.js';
import { loadSettings, saveSettings } from '../storage/settings.js';
import { listLocalRuntimes, resolveLocalProvider } from '../llm/detector.js';

function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

export async function runLlmStatus(opts: { json?: boolean }): Promise<void> {
  const settings = await loadSettings();
  const runtimes = await listLocalRuntimes(settings);
  const provider = await resolveLocalProvider(settings);

  const status = {
    configured: {
      type: settings.llm?.localType ?? 'ollama',
      endpoint: settings.llm?.localEndpoint,
      model: settings.llm?.localModel,
    },
    active: provider
      ? { runtime: provider.name, model: settings.llm?.localModel }
      : null,
    runtimes,
  };

  if (opts.json) {
    console.log(JSON.stringify(status, null, 2));
    return;
  }

  console.log('Local LLM configuration\n');
  console.log(`  Runtime:   ${settings.llm?.localType ?? 'ollama'}`);
  console.log(`  Endpoint:  ${settings.llm?.localEndpoint ?? '(default)'}`);
  console.log(`  Model:     ${settings.llm?.localModel ?? '(not set)'}`);
  console.log(`  Active:    ${provider ? `${provider.name} ready` : 'not available'}\n`);

  for (const runtime of runtimes) {
    console.log(`  ${runtime.name} (${runtime.endpoint})`);
    console.log(`    status: ${runtime.available ? 'online' : 'offline'}`);
    if (runtime.models.length > 0) {
      console.log(`    models: ${runtime.models.slice(0, 5).join(', ')}${runtime.models.length > 5 ? '...' : ''}`);
    }
  }

  if (!provider) {
    console.log('\nStart Ollama or llama.cpp, then run: boone llm select');
  }
}

export async function runLlmList(opts: { json?: boolean }): Promise<void> {
  const settings = await loadSettings();
  const runtimes = await listLocalRuntimes(settings);

  if (opts.json) {
    console.log(JSON.stringify({ runtimes }, null, 2));
    return;
  }

  for (const runtime of runtimes) {
    console.log(`\n${runtime.name} — ${runtime.available ? 'online' : 'offline'}`);
    if (runtime.models.length === 0) {
      console.log('  (no models found)');
      continue;
    }
    for (const model of runtime.models) {
      const selected = settings.llm?.localModel === model ? ' *' : '';
      console.log(`  ${model}${selected}`);
    }
  }
}

export async function runLlmUse(model: string, opts: { type?: string }): Promise<void> {
  const settings = await loadSettings();
  settings.llm = {
    ...settings.llm,
    localModel: model,
    preferLocal: true,
    ...(opts.type ? { localType: opts.type as 'ollama' | 'llamacpp' } : {}),
  };
  await saveSettings(settings);
  console.log(`Model set to: ${model}`);
}

export async function configureLocalLlm(options: { quiet?: boolean } = {}): Promise<boolean> {
  const settings = await loadSettings();
  const runtimes = await listLocalRuntimes(settings);
  const available = runtimes.filter((r) => r.available && r.models.length > 0);

  if (available.length === 0) {
    if (!options.quiet) {
      console.log('No local LLM runtimes detected.');
      console.log('Start Ollama (ollama serve) or a llama.cpp server, then run: boone llm select');
    }
    return false;
  }

  const runtimeType = await select({
    message: 'Select local LLM runtime',
    choices: available.map((r) => ({
      name: `${r.name} (${r.models.length} models)`,
      value: r.type,
    })),
  });

  const runtime = available.find((r) => r.type === runtimeType)!;

  const model = await select({
    message: 'Select model for inference',
    choices: runtime.models.map((m) => ({ name: m, value: m })),
    pageSize: 12,
  });

  const defaultEndpoints: Record<string, string> = {
    ollama: 'http://localhost:11434',
    llamacpp: 'http://localhost:8080',
  };

  settings.llm = {
    ...settings.llm,
    localType: runtimeType,
    localEndpoint: runtime.endpoint || defaultEndpoints[runtimeType],
    localModel: model,
    preferLocal: true,
  };

  await saveSettings(settings);

  if (!options.quiet) {
    console.log(`\nLocal LLM configured:`);
    console.log(`  runtime:  ${runtimeType}`);
    console.log(`  endpoint: ${settings.llm.localEndpoint}`);
    console.log(`  model:    ${model}`);
    console.log(`\nUse --llm on query/explain, or build cross-pack graphs: boone bridge <pack-a> <pack-b>`);
  }

  return true;
}

export async function runLlmSelect(): Promise<void> {
  if (!isInteractive()) {
    console.error('Interactive selection requires a TTY. Use: boone llm use <model>');
    process.exit(1);
  }

  const configured = await configureLocalLlm();
  if (!configured) {
    process.exit(1);
  }
}

export async function requireLocalLlm(): Promise<{
  settings: BooneSettings;
  provider: NonNullable<Awaited<ReturnType<typeof resolveLocalProvider>>>;
}> {
  const settings = await loadSettings();

  if (!settings.llm?.localModel) {
    throw new Error('No local model selected. Run: boone llm select');
  }

  const provider = await resolveLocalProvider(settings);
  if (!provider) {
    throw new Error(
      `Local LLM not available at ${settings.llm.localEndpoint ?? 'default endpoint'}. Is ${settings.llm.localType ?? 'ollama'} running?`,
    );
  }

  return { settings, provider };
}
