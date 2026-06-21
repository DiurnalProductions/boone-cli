import type { BooneSettings } from '../core/types.js';
import { BaseLLMProvider } from '../llm/provider.js';
import type { Message } from '../core/types.js';

export class OllamaProvider extends BaseLLMProvider {
  readonly name = 'ollama';
  readonly type = 'local' as const;

  constructor(private settings: BooneSettings) {
    super();
  }

  private get endpoint(): string {
    return this.settings.llm?.localEndpoint ?? 'http://localhost:11434';
  }

  private get model(): string {
    return this.settings.llm?.localModel ?? 'llama3.2';
  }

  async isAvailable(): Promise<boolean> {
    try {
      const res = await fetch(`${this.endpoint}/api/tags`, {
        signal: AbortSignal.timeout(2000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async listModels(): Promise<string[]> {
    const res = await fetch(`${this.endpoint}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];

    const data = (await res.json()) as { models?: Array<{ name?: string }> };
    return (data.models ?? []).map((m) => m.name).filter((n): n is string => Boolean(n));
  }

  async chat(messages: Message[]): Promise<string> {
    const res = await fetch(`${this.endpoint}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        messages,
        stream: false,
      }),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Ollama error (${res.status}): ${text}`);
    }

    const data = (await res.json()) as { message?: { content?: string } };
    return data.message?.content ?? '';
  }
}
