import { describe, it, expect } from 'vitest';

// Test JSON parsing logic via a minimal inline replica
function parseInferenceResponse(raw: string) {
  const jsonMatch = raw.match(/\[[\s\S]*\]/);
  if (!jsonMatch) return [];
  const parsed = JSON.parse(jsonMatch[0]) as Array<{
    from?: string;
    to?: string;
    relationship?: string;
    reason?: string;
  }>;
  return parsed.filter((item) => item.from && item.to);
}

describe('inference response parsing', () => {
  it('parses JSON array from LLM output', () => {
    const raw = `Here are links:
[{"from":"javascript-okf:closures","to":"react-okf:hooks","relationship":"prerequisite","reason":"hooks use closures"}]`;
    const links = parseInferenceResponse(raw);
    expect(links).toHaveLength(1);
    expect(links[0].from).toBe('javascript-okf:closures');
  });
});
