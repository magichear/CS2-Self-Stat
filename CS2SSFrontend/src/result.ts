// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import type { MatchResult } from './types';

export function resultColor(result: MatchResult | null | undefined): string {
  return result === 'W' ? 'var(--win)' : result === 'L' ? 'var(--lose)' : 'var(--text-secondary)';
}
