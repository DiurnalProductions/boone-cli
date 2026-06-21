import type { Message } from '../core/types.js';

export interface LLMProvider {
  readonly name: string;
  readonly type: 'local' | 'cloud';
  isAvailable(): Promise<boolean>;
  generate(prompt: string): Promise<string>;
  chat(messages: Message[]): Promise<string>;
}

export abstract class BaseLLMProvider implements LLMProvider {
  abstract readonly name: string;
  abstract readonly type: 'local' | 'cloud';

  abstract isAvailable(): Promise<boolean>;
  abstract chat(messages: Message[]): Promise<string>;

  async generate(prompt: string): Promise<string> {
    return this.chat([{ role: 'user', content: prompt }]);
  }
}
