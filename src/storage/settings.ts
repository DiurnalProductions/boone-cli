import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import type { BooneSettings, AnswerMode } from '../core/types.js';
import { BOONE_HOME, SETTINGS_PATH } from './paths.js';

const DEFAULT_SETTINGS: BooneSettings = {
  llm: {
    preferLocal: true,
    localType: 'ollama',
    localEndpoint: 'http://localhost:11434',
    localModel: 'llama3.2',
  },
  cloud: {
    enabled: false,
  },
  output: {
    defaultMode: 'text',
  },
  registry: {
    url: 'https://raw.githubusercontent.com/DiurnalProductions/OKFBase/main/catalog.json',
    catalogTtlMs: 3_600_000,
    autoFetch: true,
  },
  defaults: {
    answerMode: 'graph',
  },
};

export function getDefaultAnswerMode(settings: BooneSettings): AnswerMode {
  return settings.defaults?.answerMode === 'llm' ? 'llm' : 'graph';
}

export async function ensureBooneHome(): Promise<void> {
  if (!existsSync(BOONE_HOME)) {
    await mkdir(BOONE_HOME, { recursive: true });
  }
}

export async function loadSettings(): Promise<BooneSettings> {
  await ensureBooneHome();
  if (!existsSync(SETTINGS_PATH)) {
    await saveSettings(DEFAULT_SETTINGS);
    return { ...DEFAULT_SETTINGS };
  }
  const raw = await readFile(SETTINGS_PATH, 'utf-8');
  return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
}

export async function saveSettings(settings: BooneSettings): Promise<void> {
  await ensureBooneHome();
  await writeFile(SETTINGS_PATH, JSON.stringify(settings, null, 2), 'utf-8');
}

export function getCloudApiKey(
  settings: BooneSettings,
  provider: 'openai' | 'anthropic' | 'gemini',
): string | undefined {
  const fromSettings = settings.cloud?.[provider]?.apiKey;
  if (fromSettings) return fromSettings;

  const envKeys: Record<string, string | undefined> = {
    openai: process.env.BOONE_OPENAI_API_KEY ?? process.env.OPENAI_API_KEY,
    anthropic: process.env.BOONE_ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY,
    gemini: process.env.BOONE_GEMINI_API_KEY ?? process.env.GEMINI_API_KEY,
  };
  return envKeys[provider];
}
