import type { BooneResponse, AnswerMode, BooneSettings } from '../core/types.js';
import { getDefaultAnswerMode } from '../storage/settings.js';

export interface AnswerModeFlags {
  llm?: boolean;
  graph?: boolean;
}

export function resolveAnswerModeFlags(
  opts: AnswerModeFlags,
  settings: BooneSettings,
): { useLlm: boolean; forced: 'llm' | 'graph' | null; defaultMode: AnswerMode } {
  if (opts.llm && opts.graph) {
    console.error('Cannot use --llm and --graph together.');
    process.exit(1);
  }

  const defaultMode = getDefaultAnswerMode(settings);

  if (opts.graph) {
    return { useLlm: false, forced: 'graph', defaultMode };
  }
  if (opts.llm) {
    return { useLlm: true, forced: 'llm', defaultMode };
  }
  return { useLlm: defaultMode === 'llm', forced: null, defaultMode };
}

export function graphPlanReason(forced: 'llm' | 'graph' | null, defaultMode: AnswerMode): string {
  if (forced === 'graph') {
    return 'Knowledge pack content (--graph)';
  }
  if (defaultMode === 'graph') {
    return 'Knowledge pack content (default)';
  }
  return 'Knowledge pack content';
}

function modeLabel(strategy: BooneResponse['plan']['strategy']): string {
  if (strategy === 'local_llm') return 'llm';
  if (strategy === 'cloud_llm') return 'cloud';
  return 'graph';
}

export function printAnswerFooter(response: BooneResponse): void {
  const { strategy, reason } = response.plan;
  console.log(`\n[${modeLabel(strategy)} — ${reason}]`);
}
