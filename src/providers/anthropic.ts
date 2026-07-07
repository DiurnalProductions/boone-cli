import type { BooneSettings } from '../core/types.js';
import { BaseLLMProvider } from '../llm/provider.js';
import type { Message } from '../core/types.js';
import { getCloudApiKey } from '../storage/settings.js';

export class AnthropicProvider extends BaseLLMProvider {
  readonly name = 'anthropic';
  readonly type = 'cloud' as const;

  constructor(private settings: BooneSettings) {
    super();
  }

  async isAvailable(): Promise<boolean> {
    return Boolean(getCloudApiKey(this.settings, 'anthropic'));
  }

  async chat(messages: Message[]): Promise<string> {
    const apiKey = getCloudApiKey(this.settings, 'anthropic');
    if (!apiKey) throw new Error('Anthropic API key not configured');

    const model = this.settings.cloud?.anthropic?.model ?? 'claude-haiku-4-5-20251001';
    const system = messages.find((m) => m.role === 'system')?.content;
    const chatMessages = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system,
        messages: chatMessages,
      }),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Anthropic error (${res.status}): ${text}`);
    }

    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    return data.content?.find((c) => c.type === 'text')?.text ?? '';
  }
}
