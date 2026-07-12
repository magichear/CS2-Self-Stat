/**
 * 自定义 Offline Rating，基于可用 K/D/A/Damage 数据。
 *
 * 公式: rating = (KPR × 0.5 + ADR/100 × 0.5 - DPR × 0.2 + APR × 0.1) × 1.5 + 0.2
 *
 * 参考值:
 *   平庸 (0.7 KPR, 75 ADR, 0.7 DPR) → ~0.9
 *   及格 (0.85 KPR, 85 ADR, 0.6 DPR) → ~1.1
 *   优秀 (1.0 KPR, 100 ADR, 0.5 DPR) → ~1.5
 *   统治 (0.85 KPR, 180 ADR, 0.15 DPR) → ~2.2
 */

export function calcRating(kills: number, deaths: number, assists: number, damage: number, _headshotKills: number, rounds: number): number {
  if (rounds <= 0) return 0;
  const kpr = kills / rounds;
  const dpr = deaths / rounds;
  const apr = assists / rounds;
  const adr = damage / rounds;

  const raw = kpr * 0.5 + (adr / 100) * 0.5 - dpr * 0.2 + apr * 0.1;
  if (raw <= 0) return 0;
  return Math.round((raw * 1.5 + 0.2) * 100) / 100;
}

export function calcKd(kills: number, deaths: number): number {
  return Math.round((kills / Math.max(1, deaths)) * 100) / 100;
}

export function calcKda(kills: number, deaths: number, assists: number): number {
  return Math.round(((kills + assists) / Math.max(1, deaths)) * 100) / 100;
}

export function calcAdr(damage: number, rounds: number): number {
  if (rounds <= 0) return 0;
  return Math.round((damage / rounds) * 10) / 10;
}

export function calcHsPct(headshotKills: number, kills: number): number {
  if (kills <= 0) return 0;
  return Math.round((headshotKills / kills) * 100);
}

export function calcWinRate(wins: number, matches: number): number {
  if (matches <= 0) return 0;
  return Math.round((wins / matches) * 1000) / 10;
}
