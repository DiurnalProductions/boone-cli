import type { BooneSettings } from '../core/types.js';
import { BaseLLMProvider } from '../llm/provider.js';
import type { Message } from '../core/types.js';
import { getCloudApiKey } from '../storage/settings.js';

export class OpenAIProvider extends BaseLLMProvider {
  readonly name = 'openai';
  readonly type = 'cloud' as const;

  constructor(private settings: BooneSettings) {
    super();
  }

  async isAvailable(): Promise<boolean> {
    return Boolean(getCloudApiKey(this.settings, 'openai'));
  }

  async chat(messages: Message[]): Promise<string> {
    const apiKey = getCloudApiKey(this.settings, 'openai');
    if (!apiKey) throw new Error('OpenAI API key not configured');

    const model = this.settings.cloud?.openai?.model ?? 'gpt-4o-mini';

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages }),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`OpenAI error (${res.status}): ${text}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content ?? '';
  }
}
