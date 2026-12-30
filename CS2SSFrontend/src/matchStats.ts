// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import type { MatchResult, MatchWithStats, PlayerMatchStats } from './types';
import { calcAdr, calcHsPct, calcKd, calcKda, calcRating } from './rating';

export function matchResult(match: MatchWithStats): MatchResult | null {
  return match.modeFamily === 'deathmatch' ? null : match.result;
}

export function orientedScore(match: MatchWithStats): [number, number] {
  if (match.playerInitialTeam === 'CT') return [match.teamAScore, match.teamBScore];
  if (match.playerInitialTeam === 'T') return [match.teamBScore, match.teamAScore];
  return [0, 0];
}

export function toPlayerMatchStats(match: MatchWithStats): PlayerMatchStats {
  const deathmatch = match.modeFamily === 'deathmatch';
  const minutes = Math.max(1 / 60, match.durationSeconds / 60);
  const [playerWins, opponentWins] = orientedScore(match);
  const result = matchResult(match);
  const rating = deathmatch ? 0 : calcRating(
    match.playerKills,
    match.playerDeaths,
    match.playerAssists,
    match.playerDamage,
    match.playerHeadshots,
    match.roundsPlayed,
    {
      kastRounds: match.playerKastRounds,
      tradeKills: match.playerTradeKills,
      multikill2: match.playerMk2,
      multikill3: match.playerMk3,
      multikill4: match.playerMk4,
      multikill5: match.playerMk5,
      clutchAttempts: match.playerClutchAttempts,
      clutchesWon: match.playerClutchesWon,
    },
  );
  return {
    matchId: match.matchId,
    map: match.map,
    startedAt: match.startedAt,
    roundsPlayed: match.roundsPlayed,
    ctScore: match.ctScore,
    tScore: match.tScore,
    team: match.playerInitialTeam,
    kills: match.playerKills,
    deaths: match.playerDeaths,
    assists: match.playerAssists,
    damage: match.playerDamage,
    headshotKills: match.playerHeadshots,
    rating,
    adr: deathmatch ? match.playerDamage / minutes : calcAdr(match.playerDamage, match.roundsPlayed),
    kd: calcKd(match.playerKills, match.playerDeaths),
    kda: calcKda(match.playerKills, match.playerDeaths, match.playerAssists),
    kpr: deathmatch ? match.playerKills / minutes : match.playerKills / Math.max(1, match.roundsPlayed),
    dpr: deathmatch ? match.playerDeaths / minutes : match.playerDeaths / Math.max(1, match.roundsPlayed),
    apr: deathmatch ? match.playerAssists / minutes : match.playerAssists / Math.max(1, match.roundsPlayed),
    hsPct: calcHsPct(match.playerHeadshots, match.playerKills),
    playerWins,
    opponentWins,
    won: result === 'W',
    result,
    modeFamily: match.modeFamily,
    score: match.playerScore,
    durationSeconds: match.durationSeconds,
  };
}
