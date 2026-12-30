import type { MatchResult } from './types';

export function resultColor(result: MatchResult | null | undefined): string {
  return result === 'W' ? 'var(--win)' : result === 'L' ? 'var(--lose)' : 'var(--text-secondary)';
}
