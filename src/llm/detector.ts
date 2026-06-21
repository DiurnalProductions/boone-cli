import type { BooneSettings } from '../core/types.js';
import type { LLMProvider } from './provider.js';
import { OllamaProvider } from '../providers/ollama.js';
import { LlamaCppProvider } from '../providers/llamacpp.js';
import { OpenAIProvider } from '../providers/openai.js';
import { AnthropicProvider } from '../providers/anthropic.js';
import { GeminiProvider } from '../providers/gemini.js';

export interface DetectedLLM {
  local: LLMProvider | null;
  cloud: LLMProvider[];
}

export interface LocalRuntimeOption {
  type: 'ollama' | 'llamacpp';
  name: string;
  endpoint: string;
  available: boolean;
  models: string[];
}

export async function detectLLMProviders(settings: BooneSettings): Promise<DetectedLLM> {
  const local = await resolveLocalProvider(settings);

  const cloud: LLMProvider[] = [];
  if (settings.cloud?.enabled) {
    const cloudProviders = [
      new OpenAIProvider(settings),
      new AnthropicProvider(settings),
      new GeminiProvider(settings),
    ];
    for (const provider of cloudProviders) {
      if (await provider.isAvailable()) {
        cloud.push(provider);
      }
    }
  }

  return { local, cloud };
}

export async function resolveLocalProvider(settings: BooneSettings): Promise<LLMProvider | null> {
  const preferred = settings.llm?.localType ?? 'ollama';
  const ollama = new OllamaProvider(settings);
  const llamacpp = new LlamaCppProvider(settings);

  const order =
    preferred === 'llamacpp' ? [llamacpp, ollama] : [ollama, llamacpp];

  for (const provider of order) {
    if (await provider.isAvailable()) {
      return provider;
    }
  }
  return null;
}

export async function listLocalRuntimes(settings: BooneSettings): Promise<LocalRuntimeOption[]> {
  const ollamaSettings = {
    ...settings,
    llm: { ...settings.llm, localType: 'ollama' as const, localEndpoint: settings.llm?.localType === 'ollama' ? settings.llm?.localEndpoint : 'http://localhost:11434' },
  };
  const llamacppSettings = {
    ...settings,
    llm: { ...settings.llm, localType: 'llamacpp' as const, localEndpoint: settings.llm?.localType === 'llamacpp' ? settings.llm?.localEndpoint : 'http://localhost:8080' },
  };

  const ollama = new OllamaProvider(ollamaSettings);
  const llamacpp = new LlamaCppProvider(llamacppSettings);

  const [ollamaAvailable, llamacppAvailable] = await Promise.all([
    ollama.isAvailable(),
    llamacpp.isAvailable(),
  ]);

  const [ollamaModels, llamacppModels] = await Promise.all([
    ollamaAvailable ? ollama.listModels() : Promise.resolve([]),
    llamacppAvailable ? llamacpp.listModels() : Promise.resolve([]),
  ]);

  return [
    {
      type: 'ollama',
      name: 'Ollama',
      endpoint: ollamaSettings.llm!.localEndpoint!,
      available: ollamaAvailable,
      models: ollamaModels,
    },
    {
      type: 'llamacpp',
      name: 'llama.cpp server',
      endpoint: llamacppSettings.llm!.localEndpoint!,
      available: llamacppAvailable,
      models: llamacppModels,
    },
  ];
}
