import { describe, expect, it } from 'vitest';
import { graphPlanReason } from '../src/cli/answer-mode.js';
import { getDefaultAnswerMode } from '../src/storage/settings.js';

describe('answer mode settings', () => {
  it('defaults to graph when unset', () => {
    expect(getDefaultAnswerMode({})).toBe('graph');
    expect(getDefaultAnswerMode({ defaults: {} })).toBe('graph');
    expect(getDefaultAnswerMode({ defaults: { answerMode: 'llm' } })).toBe('llm');
  });

  it('describes graph routing source', () => {
    expect(graphPlanReason('graph', 'graph')).toBe('Knowledge pack content (--graph)');
    expect(graphPlanReason(null, 'graph')).toBe('Knowledge pack content (default)');
    expect(graphPlanReason(null, 'llm')).toBe('Knowledge pack content');
  });
});
