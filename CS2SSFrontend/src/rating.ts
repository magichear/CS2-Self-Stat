// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
export interface RatingExtras {
  kastRounds?: number;
  tradeKills?: number;
  multikill2?: number;
  multikill3?: number;
  multikill4?: number;
  multikill5?: number;
  clutchAttempts?: number;
  clutchesWon?: number;
}

export interface RatingBreakdownItem {
  label: string;
  value: number;
}

export function calcRatingBreakdown(
  kills: number,
  deaths: number,
  assists: number,
  damage: number,
  rounds: number,
  extras: RatingExtras = {},
): RatingBreakdownItem[] {
  if (rounds <= 0) return [];
  const kpr = kills / rounds;
  const dpr = deaths / rounds;
  const apr = assists / rounds;
  const adr = damage / rounds;
  const kast = (extras.kastRounds ?? 0) / rounds;
  const tradeRate = (extras.tradeKills ?? 0) / rounds;
  const multikillImpact = (
    (extras.multikill2 ?? 0) * 0.025 +
    (extras.multikill3 ?? 0) * 0.06 +
    (extras.multikill4 ?? 0) * 0.11 +
    (extras.multikill5 ?? 0) * 0.18
  ) / rounds;
  const clutchImpact = (extras.clutchesWon ?? 0) * 0.16 / rounds;
  const clutchConversion = extras.clutchAttempts
    ? Math.min(0.05, (extras.clutchesWon ?? 0) / extras.clutchAttempts * 0.05)
    : 0;
  return [
    { label: 'KPR', value: Math.round((kpr - 0.72) * 0.52 * 100) / 100 },
    { label: 'ADR', value: Math.round((adr - 75) / 100 * 0.42 * 100) / 100 },
    { label: 'DPR', value: Math.round(-(dpr - 0.68) * 0.32 * 100) / 100 },
    { label: 'APR', value: Math.round((apr - 0.18) * 0.14 * 100) / 100 },
    { label: 'KAST', value: Math.round((kast - 0.70) * 0.30 * 100) / 100 },
    { label: 'Trade', value: Math.round(tradeRate * 0.16 * 100) / 100 },
    { label: 'Multi', value: Math.round(multikillImpact * 100) / 100 },
    { label: 'Clutch', value: Math.round((clutchImpact + clutchConversion) * 100) / 100 },
  ];
}

/**
 * Offline Rating 2.0. A 1.00 rating represents an approximately average round.
 * Core output is driven by kills, damage and deaths; KAST, support, multikills,
 * trades and clutches add smaller impact adjustments without dominating samples.
 */
export function calcRating(
  kills: number,
  deaths: number,
  assists: number,
  damage: number,
  _headshotKills: number,
  rounds: number,
  extras: RatingExtras = {},
): number {
  if (rounds <= 0) return 0;
  const kpr = kills / rounds;
  const dpr = deaths / rounds;
  const apr = assists / rounds;
  const adr = damage / rounds;
  const kast = (extras.kastRounds ?? 0) / rounds;
  const tradeRate = (extras.tradeKills ?? 0) / rounds;
  const multikillImpact = (
    (extras.multikill2 ?? 0) * 0.025 +
    (extras.multikill3 ?? 0) * 0.06 +
    (extras.multikill4 ?? 0) * 0.11 +
    (extras.multikill5 ?? 0) * 0.18
  ) / rounds;
  const clutchImpact = (extras.clutchesWon ?? 0) * 0.16 / rounds;
  const clutchConversion = extras.clutchAttempts
    ? Math.min(0.05, (extras.clutchesWon ?? 0) / extras.clutchAttempts * 0.05)
    : 0;

  const rating = 1
    + (kpr - 0.72) * 0.52
    + (adr - 75) / 100 * 0.42
    - (dpr - 0.68) * 0.32
    + (apr - 0.18) * 0.14
    + (kast - 0.70) * 0.30
    + tradeRate * 0.16
    + multikillImpact
    + clutchImpact
    + clutchConversion;

  return Math.round(Math.max(0, rating) * 100) / 100;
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

export function calcKast(kastRounds: number, rounds: number): number {
  if (rounds <= 0) return 0;
  return Math.round(kastRounds / rounds * 1000) / 10;
}

export function calcHsPct(headshotKills: number, kills: number): number {
  if (kills <= 0) return 0;
  return Math.round((headshotKills / kills) * 100);
}

export function calcWinRate(wins: number, matches: number): number {
  if (matches <= 0) return 0;
  return Math.round((wins / matches) * 1000) / 10;
}
