// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
// === Response types from API ===

export type MatchResult = 'W' | 'L' | 'D';

export interface PlayerOverview {
  steamId: string;
  name: string;
  matches: number;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  headshots: number;
  totalRounds: number;
  kastRounds: number;
  tradeKills: number;
  multikill2: number;
  multikill3: number;
  multikill4: number;
  multikill5: number;
  clutchAttempts: number;
  clutchesWon: number;
}

export interface OverviewResponse {
  matchCount: number;
  players: PlayerOverview[];
}

export interface MatchSummary {
  matchId: number;
  map: string;
  startedAt: string;
  endedAt: string | null;
  endReason: string | null;
  roundsPlayed: number;
  ctScore: number;
  tScore: number;
  teamAScore: number;
  teamBScore: number;
  modeFamily: 'competitive' | 'deathmatch';
  ruleset: 'round_based' | 'round_based_unbalanced' | 'ffa' | 'team_dm' | 'respawn';
  gameType: number;
  gameMode: number;
  durationSeconds: number;
  status: string;
}

export interface RoundSummary {
  roundId: number;
  matchId: number;
  roundNumber: number;
  capturedAt: string;
  source: string;
  winnerTeam: string | null;
  endReason: number | null;
  ctScore: number;
  tScore: number;
  teamAScore: number;
  teamBScore: number;
}

export interface RoundPlayer {
  roundPlayerId: number;
  roundId: number;
  matchId: number;
  steamId: string;
  name: string;
  team: 'CT' | 'T';
  isBot: boolean;
  alive: boolean;
  health: number;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  headshotKills: number;
  totalKills: number;
  totalDeaths: number;
  totalDamage: number;
  score: number;
  money: number;
  kast: boolean;
  survived: boolean;
  traded: boolean;
  tradeKills: number;
  eventKills: number;
  multikill: number;
  clutchAttempt: boolean;
  clutchWon: boolean;
  clutchSize: number;
  roundNumber: number;
}

export interface MatchPlayer {
  matchPlayerId: number;
  matchId: number;
  steamId: string;
  name: string;
  team: 'CT' | 'T';
  initialTeam: 'CT' | 'T';
  isBot: boolean;
  alive: boolean;
  health: number;
  totalKills: number;
  totalDeaths: number;
  totalAssists: number;
  totalDamage: number;
  totalHeadshotKills: number;
  score: number;
  money: number;
  kastRounds: number;
  tradeKills: number;
  multikill2: number;
  multikill3: number;
  multikill4: number;
  multikill5: number;
  clutchAttempts: number;
  clutchesWon: number;
  dmSpawnCount: number;
  dmCompletedLives: number;
  dmMaxKillStreak: number;
  dmAliveSeconds: number;
  dmLongestLifeSeconds: number;
  dmBurst5s2: number;
  dmBurst5s3: number;
  dmBurst5s4: number;
  dmBurst10s2: number;
  dmBurst10s3: number;
  dmBurst10s4: number;
}

export interface DeathmatchLife {
  lifeId: number;
  matchId: number;
  steamId: string;
  lifeIndex: number;
  spawnedAt: string;
  endedAt: string;
  endKind: 'death' | 'session_end';
  durationSeconds: number;
  kills: number;
  damage: number;
}

export interface MatchDetailResponse {
  match: MatchSummary;
  rounds: RoundSummary[];
  roundPlayers: RoundPlayer[];
  matchPlayers: MatchPlayer[];
  deathmatchLives: DeathmatchLife[];
}

export interface PlayerMatchSummary {
  matchId: number;
  map: string;
  startedAt: string;
  roundsPlayed: number;
  ctScore: number;
  tScore: number;
  teamAScore: number;
  teamBScore: number;
  team: string;
  initialTeam: string;
  result: MatchResult | null;
  totalKills: number;
  totalDeaths: number;
  totalAssists: number;
  totalDamage: number;
  totalHeadshotKills: number;
  score: number;
  money: number;
  kastRounds: number;
  tradeKills: number;
  multikill2: number;
  multikill3: number;
  multikill4: number;
  multikill5: number;
  clutchAttempts: number;
  clutchesWon: number;
}

export interface MapStat {
  map: string;
  matches: number;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  headshots: number;
  rounds: number;
  kastRounds: number;
  tradeKills: number;
  multikill2: number;
  multikill3: number;
  multikill4: number;
  multikill5: number;
  clutchAttempts: number;
  clutchesWon: number;
}

export interface PlayerDetailResponse {
  steamId: string;
  name: string;
  total: {
    kills: number;
    deaths: number;
    assists: number;
    damage: number;
    headshots: number;
    rounds: number;
    kastRounds: number;
    tradeKills: number;
    multikill2: number;
    multikill3: number;
    multikill4: number;
    multikill5: number;
    clutchAttempts: number;
    clutchesWon: number;
  };
  matches: PlayerMatchSummary[];
  mapStats: MapStat[];
}

export interface MatchWithStats extends MatchSummary {
  playerTeam: string;
  playerInitialTeam: string;
  result: MatchResult | null;
  playerKills: number;
  playerDeaths: number;
  playerAssists: number;
  playerDamage: number;
  playerHeadshots: number;
  playerScore: number;
  playerKastRounds: number;
  playerTradeKills: number;
  playerMk2: number;
  playerMk3: number;
  playerMk4: number;
  playerMk5: number;
  playerClutchAttempts: number;
  playerClutchesWon: number;
  playerDmSpawnCount: number;
  playerDmMaxKillStreak: number;
}

export interface DmMapStat {
  map: string;
  sessions: number;
  avgKpm: number;
  avgDpm: number;
  avgKd: number;
  maxStreak: number;
}

export interface DmSessionPoint {
  matchId: number;
  map: string;
  ruleset: string;
  kills: number;
  deaths: number;
  damage: number;
  score: number;
  kpm: number;
  dpm: number;
  kd: number;
  headshotPct: number;
  streak: number;
  durationSeconds: number;
  startedAt: string;
}

export interface DeathmatchOverviewResponse {
  sessionCount: number;
  totalKills: number;
  totalDeaths: number;
  totalDamage: number;
  totalHeadshots: number;
  totalScore: number;
  totalSpawns: number;
  totalAliveSec: number;
  totalSessionSec: number;
  maxStreak: number;
  maxLongestLife: number;
  totalBurst5_2: number;
  totalBurst5_3: number;
  totalBurst5_4: number;
  totalBurst10_2: number;
  totalBurst10_3: number;
  totalBurst10_4: number;
  perMap: DmMapStat[];
  sessions: DmSessionPoint[];
}

// === Computed stats ===

export interface PlayerMatchStats {
  matchId: number;
  map: string;
  startedAt: string;
  roundsPlayed: number;
  ctScore: number;
  tScore: number;
  team: string;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  headshotKills: number;
  rating: number;
  adr: number;
  kd: number;
  kda: number;
  kpr: number;
  dpr: number;
  apr: number;
  hsPct: number;
  playerWins: number;
  opponentWins: number;
  won: boolean;
  result?: MatchResult | null;
  modeFamily?: 'competitive' | 'deathmatch';
  score?: number;
  durationSeconds?: number;
}

export interface PlayerTotals {
  matches: number;
  wins: number;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  headshots: number;
  rounds: number;
  avgRating: number;
  avgAdr: number;
  kd: number;
  kda: number;
  kpr: number;
  dpr: number;
  apr: number;
  hsPct: number;
  winRate: number;
  matchHistory: PlayerMatchStats[];
}

export interface MapPerformance {
  map: string;
  matches: number;
  avgRating: number;
  avgAdr: number;
  avgKd: number;
  winRate: number;
}
