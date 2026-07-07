import { input, select, confirm, password } from '@inquirer/prompts';
import type { BooneSettings } from '../core/types.js';
import { loadSettings, saveSettings, getCloudApiKey } from '../storage/settings.js';
import { AnthropicProvider } from '../providers/anthropic.js';
import { OpenAIProvider } from '../providers/openai.js';
import { GeminiProvider } from '../providers/gemini.js';
import type { LLMProvider } from '../llm/provider.js';

export type CloudProviderId = 'anthropic' | 'openai' | 'gemini';

export interface ConnectOptions {
  provider?: string;
  key?: string;
  model?: string;
  envOnly?: boolean;
  noTest?: boolean;
}

interface ProviderMeta {
  id: CloudProviderId;
  label: string;
  envVar: string;
  models: Array<{ name: string; value: string }>;
  make: (settings: BooneSettings) => LLMProvider;
}

const PROVIDERS: ProviderMeta[] = [
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    envVar: 'ANTHROPIC_API_KEY',
    models: [
      { name: 'Claude Sonnet 5 (balanced)', value: 'claude-sonnet-5' },
      { name: 'Claude Haiku 4.5 (fast/cheap)', value: 'claude-haiku-4-5-20251001' },
      { name: 'Claude Opus 4.8 (most capable)', value: 'claude-opus-4-8' },
    ],
    make: (s) => new AnthropicProvider(s),
  },
  {
    id: 'openai',
    label: 'OpenAI (GPT)',
    envVar: 'OPENAI_API_KEY',
    models: [
      { name: 'gpt-4o-mini (fast/cheap)', value: 'gpt-4o-mini' },
      { name: 'gpt-4o (balanced)', value: 'gpt-4o' },
    ],
    make: (s) => new OpenAIProvider(s),
  },
  {
    id: 'gemini',
    label: 'Google (Gemini)',
    envVar: 'GEMINI_API_KEY',
    models: [
      { name: 'gemini-2.0-flash (fast/cheap)', value: 'gemini-2.0-flash' },
      { name: 'gemini-2.5-pro (most capable)', value: 'gemini-2.5-pro' },
    ],
    make: (s) => new GeminiProvider(s),
  },
];

function providerById(id: string): ProviderMeta {
  const match = PROVIDERS.find((p) => p.id === id.toLowerCase() || p.label.toLowerCase().includes(id.toLowerCase()));
  if (!match) {
    throw new Error(`Unknown provider: ${id}. Use one of: ${PROVIDERS.map((p) => p.id).join(', ')}`);
  }
  return match;
}

async function testProvider(meta: ProviderMeta, settings: BooneSettings): Promise<string | null> {
  const provider = meta.make(settings);
  try {
    const reply = await provider.chat([
      { role: 'user', content: 'Reply with the single word: ok' },
    ]);
    return reply.trim() ? null : 'Provider returned an empty response';
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export async function runConnect(opts: ConnectOptions): Promise<void> {
  const settings = await loadSettings();

  const meta = opts.provider
    ? providerById(opts.provider)
    : providerById(
        await select({
          message: 'Which AI provider do you want to connect?',
          choices: PROVIDERS.map((p) => {
            const configured = Boolean(getCloudApiKey(settings, p.id));
            return { name: `${p.label}${configured ? ' (configured)' : ''}`, value: p.id };
          }),
        }),
      );

  let apiKey = opts.key;
  let useEnv = opts.envOnly ?? false;

  if (!apiKey && !useEnv) {
    const envKey = process.env[`BOONE_${meta.envVar}`] ?? process.env[meta.envVar];
    const source = await select({
      message: `How should Boone get your ${meta.label} API key?`,
      choices: [
        {
          name: `Use the ${meta.envVar} environment variable${envKey ? ' (currently set)' : ' (not currently set)'}`,
          value: 'env',
        },
        { name: 'Paste a key now (stored in ~/.boone/settings.json)', value: 'paste' },
      ],
    });
    if (source === 'paste') {
      apiKey = await password({
        message: `${meta.label} API key:`,
        mask: '*',
        validate: (v) => (v.trim().length > 0 ? true : 'Key is required'),
      });
    } else {
      useEnv = true;
    }
  }

  const model =
    opts.model ??
    (await select({
      message: `Default ${meta.label} model:`,
      choices: [...meta.models, { name: 'Other (enter manually)', value: '__custom__' }],
    }));
  const resolvedModel =
    model === '__custom__' ? await input({ message: 'Model identifier:' }) : model;

  settings.cloud = {
    ...settings.cloud,
    enabled: true,
    [meta.id]: {
      ...settings.cloud?.[meta.id],
      ...(apiKey ? { apiKey: apiKey.trim() } : {}),
      ...(useEnv ? { apiKey: undefined } : {}),
      model: resolvedModel.trim(),
    },
  };

  if (!opts.noTest) {
    process.stderr.write(`Testing ${meta.label} connection...\n`);
    const failure = await testProvider(meta, settings);
    if (failure) {
      console.error(`Connection test failed: ${failure}`);
      const saveAnyway =
        opts.key !== undefined || opts.provider !== undefined
          ? false
          : await confirm({ message: 'Save this configuration anyway?', default: false });
      if (!saveAnyway) {
        console.error('Configuration not saved.');
        process.exitCode = 1;
        return;
      }
    } else {
      console.log(`✓ ${meta.label} responded (${resolvedModel})`);
    }
  }

  await saveSettings(settings);
  console.log(`Saved. Cloud providers enabled; ${meta.id} model: ${resolvedModel}`);
  console.log(`Use it with: boone query "<question>" --llm --cloud`);
  if (useEnv) {
    console.log(`Key source: ${meta.envVar} environment variable (nothing stored on disk).`);
  }
}

export async function runConnectStatus(opts: { json?: boolean }): Promise<void> {
  const settings = await loadSettings();
  const rows = await Promise.all(
    PROVIDERS.map(async (meta) => {
      const key = getCloudApiKey(settings, meta.id);
      const stored = Boolean(settings.cloud?.[meta.id]?.apiKey);
      return {
        provider: meta.id,
        configured: Boolean(key),
        keySource: stored ? 'settings' : key ? 'env' : null,
        model: settings.cloud?.[meta.id]?.model ?? null,
      };
    }),
  );

  if (opts.json) {
    console.log(JSON.stringify({ enabled: settings.cloud?.enabled ?? false, providers: rows }, null, 2));
    return;
  }

  console.log(`Cloud providers: ${settings.cloud?.enabled ? 'enabled' : 'disabled'}\n`);
  for (const row of rows) {
    const status = row.configured ? `configured (key: ${row.keySource})` : 'not configured';
    console.log(`  ${row.provider.padEnd(10)} ${status}${row.model ? ` — model: ${row.model}` : ''}`);
  }
  if (!settings.cloud?.enabled) {
    console.log('\nRun: boone connect');
  }
}

export async function runConnectDisable(): Promise<void> {
  const settings = await loadSettings();
  settings.cloud = { ...settings.cloud, enabled: false };
  await saveSettings(settings);
  console.log('Cloud providers disabled. Local LLM and graph modes are unaffected.');
}
