import type { BooneSettings } from '../core/types.js';
import { BaseLLMProvider } from '../llm/provider.js';
import type { Message } from '../core/types.js';
import { getCloudApiKey } from '../storage/settings.js';

export class GeminiProvider extends BaseLLMProvider {
  readonly name = 'gemini';
  readonly type = 'cloud' as const;

  constructor(private settings: BooneSettings) {
    super();
  }

  async isAvailable(): Promise<boolean> {
    return Boolean(getCloudApiKey(this.settings, 'gemini'));
  }

  async chat(messages: Message[]): Promise<string> {
    const apiKey = getCloudApiKey(this.settings, 'gemini');
    if (!apiKey) throw new Error('Gemini API key not configured');

    const model = this.settings.cloud?.gemini?.model ?? 'gemini-2.0-flash';

    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    const systemInstruction = messages.find((m) => m.role === 'system')?.content;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: systemInstruction ? { parts: [{ text: systemInstruction }] } : undefined,
          contents,
        }),
        signal: AbortSignal.timeout(120_000),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Gemini error (${res.status}): ${text}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  }
}
