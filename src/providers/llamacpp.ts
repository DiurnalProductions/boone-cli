import type { BooneSettings } from '../core/types.js';
import { BaseLLMProvider } from '../llm/provider.js';
import type { Message } from '../core/types.js';

export class LlamaCppProvider extends BaseLLMProvider {
  readonly name = 'llamacpp';
  readonly type = 'local' as const;

  constructor(private settings: BooneSettings) {
    super();
  }

  private get endpoint(): string {
    const base = this.settings.llm?.localEndpoint ?? 'http://localhost:8080';
    return base.replace(/\/$/, '');
  }

  async isAvailable(): Promise<boolean> {
    try {
      const res = await fetch(`${this.endpoint}/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) return true;

      const modelsRes = await fetch(`${this.endpoint}/v1/models`, {
        signal: AbortSignal.timeout(2000),
      });
      return modelsRes.ok;
    } catch {
      return false;
    }
  }

  async listModels(): Promise<string[]> {
    try {
      const res = await fetch(`${this.endpoint}/v1/models`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return [];

      const data = (await res.json()) as { data?: Array<{ id?: string }> };
      return (data.data ?? []).map((m) => m.id).filter((id): id is string => Boolean(id));
    } catch {
      return [];
    }
  }

  async chat(messages: Message[]): Promise<string> {
    const res = await fetch(`${this.endpoint}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.settings.llm?.localModel ?? 'default',
        messages,
      }),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`llama.cpp server error (${res.status}): ${text}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content ?? '';
  }
}
