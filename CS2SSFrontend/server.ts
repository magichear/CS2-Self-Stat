// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import Database from 'better-sqlite3';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function findDbPath(): string {
  if (process.env.TELEMETRY_DB_PATH) return process.env.TELEMETRY_DB_PATH;

  const candidates = [
    join(homedir(), 'Documents', 'CS2SS', 'telemetry.db'),
  ];

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }

  throw new Error(
    '找不到 telemetry.db。请确保 CS2 插件已运行过至少一局。\n' +
    '或设置环境变量 TELEMETRY_DB_PATH 指向数据库文件。\n' +
    `已搜索: ${candidates.join(', ')}`
  );
}

const DB_PATH = findDbPath();

function openDb() {
  return new Database(DB_PATH, { readonly: true, fileMustExist: true });
}

function openWritableDb() {
  return new Database(DB_PATH, { fileMustExist: true });
}

function hasColumn(db: Database.Database, table: string, column: string): boolean {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[])
    .some(info => info.name === column);
}

function hasTable(db: Database.Database, table: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
}

type Side = 'CT' | 'T';

interface MatchRoundContext {
  scores: { a: number; b: number } | null;
  initialTeams: Map<string, Side>;
  decidedRounds: number | null;
}

function computeMatchContext(db: Database.Database, matchId: number): MatchRoundContext {
  if (!hasTable(db, 'rounds') || !hasTable(db, 'round_players')) {
    return { scores: null, initialTeams: new Map(), decidedRounds: null };
  }

  const rows = db.prepare(`
    SELECT r.round_number, r.winner_team, rp.steam_id, rp.team
    FROM rounds r
    LEFT JOIN round_players rp ON rp.round_id = r.round_id
    WHERE r.match_id = ?
    ORDER BY r.round_number, rp.round_player_id
  `).all(matchId) as {
    round_number: number;
    winner_team: string | null;
    steam_id: string | null;
    team: string | null;
  }[];

  const rounds: {
    roundNumber: number;
    winnerTeam: string | null;
    players: { steamId: string; team: string }[];
  }[] = [];

  for (const row of rows) {
    let round = rounds[rounds.length - 1];
    if (!round || round.roundNumber !== row.round_number) {
      round = { roundNumber: row.round_number, winnerTeam: row.winner_team, players: [] };
      rounds.push(round);
    }
    if (row.steam_id && (row.team === 'CT' || row.team === 'T')) {
      round.players.push({ steamId: row.steam_id, team: row.team });
    }
  }

  // Preserve Self-Stat v4's initial-side rule: use the first round where both
  // teams are present, so an incomplete capture cannot flip the player's side.
  // Lineup A/B follows the same anchor, then falls back to first appearance.
  const firstFullRound = rounds.find(round =>
    round.players.some(player => player.team === 'CT')
    && round.players.some(player => player.team === 'T')
  )?.roundNumber;
  const initialTeams = new Map<string, Side>();
  const lineups = new Map<string, 'A' | 'B'>();
  const assignLineup = (steamId: string, team: Side) => {
    if (lineups.has(steamId)) return;
    lineups.set(steamId, team === 'CT' ? 'A' : 'B');
    if (!initialTeams.has(steamId)) initialTeams.set(steamId, team);
  };
  for (const round of rounds) {
    if (round.roundNumber !== firstFullRound) continue;
    for (const player of round.players) {
      assignLineup(player.steamId, player.team as Side);
    }
  }
  for (const round of rounds) {
    for (const player of round.players) {
      assignLineup(player.steamId, player.team as Side);
    }
  }

  let scoreA = 0;
  let scoreB = 0;
  let decided = false;
  let decidedRounds = 0;
  for (const round of rounds) {
    const winner = round.winnerTeam;
    if (winner !== 'CT' && winner !== 'T') continue;
    decided = true;
    decidedRounds++;
    let votesA = 0;
    let votesB = 0;
    for (const player of round.players) {
      if (player.team !== winner) continue;
      const lineup = lineups.get(player.steamId);
      if (lineup === 'A') votesA++;
      else if (lineup === 'B') votesB++;
    }
    const winnerLineup = votesA > votesB ? 'A' : votesB > votesA ? 'B' : winner === 'CT' ? 'A' : 'B';
    if (winnerLineup === 'A') scoreA++;
    else scoreB++;
  }

  return {
    scores: decided ? { a: scoreA, b: scoreB } : null,
    initialTeams,
    decidedRounds: rounds.length > 0 ? decidedRounds : null,
  };
}

function effectiveRoundsPlayed(stored: number | null | undefined, context: MatchRoundContext): number {
  return context.decidedRounds ?? stored ?? 0;
}

function effectiveRoundsSql(db: Database.Database, alias: string): string {
  if (!hasTable(db, 'rounds')) return `COALESCE(${alias}.rounds_played, 0)`;
  return `CASE WHEN EXISTS (SELECT 1 FROM rounds r WHERE r.match_id = ${alias}.match_id)
    THEN (SELECT COUNT(*) FROM rounds r WHERE r.match_id = ${alias}.match_id AND r.winner_team IN ('CT', 'T'))
    ELSE COALESCE(${alias}.rounds_played, 0) END`;
}

function playerResult(scoreA: number, scoreB: number, initialTeam: string): 'W' | 'L' | 'D' {
  const [mine, opponent] = initialTeam === 'CT' ? [scoreA, scoreB] : [scoreB, scoreA];
  return mine > opponent ? 'W' : mine < opponent ? 'L' : 'D';
}

function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function sendError(res: ServerResponse, message: string, status = 500) {
  json(res, { error: message }, status);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

function apiOverview(_req: IncomingMessage, res: ServerResponse) {
  try {
    const db = openDb();
    const modeFilter = hasColumn(db, 'matches', 'mode_family') ? "AND m.mode_family = 'competitive'" : '';
    const roundsSql = effectiveRoundsSql(db, 'm');

    const matchCount = db.prepare(`SELECT COUNT(*) AS count FROM matches m WHERE status = 'completed' ${modeFilter}
      AND EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id = m.match_id)`).get() as { count: number };

    const playerStats = db.prepare(`
      SELECT
        mp.steam_id,
        mp.name,
        COUNT(DISTINCT mp.match_id) AS matches,
        SUM(mp.total_kills) AS kills,
        SUM(mp.total_deaths) AS deaths,
        SUM(mp.total_assists) AS assists,
        SUM(mp.total_damage) AS damage,
        SUM(mp.total_headshot_kills) AS headshots,
        SUM(mp.kast_rounds) AS kast_rounds,
        SUM(mp.trade_kills) AS trade_kills,
        SUM(mp.multikill_2) AS multikill_2,
        SUM(mp.multikill_3) AS multikill_3,
        SUM(mp.multikill_4) AS multikill_4,
        SUM(mp.multikill_5) AS multikill_5,
        SUM(mp.clutch_attempts) AS clutch_attempts,
        SUM(mp.clutches_won) AS clutches_won,
        SUM(${roundsSql}) AS total_rounds
      FROM match_players mp
      JOIN matches m ON m.match_id = mp.match_id
       WHERE mp.is_bot = 0 AND m.status = 'completed' ${modeFilter}
      GROUP BY mp.steam_id
    `).all() as PlayerStatsRow[];

    const stats = playerStats.map(p => ({
      steamId: p.steam_id,
      name: p.name,
      matches: p.matches,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      damage: p.damage,
      headshots: p.headshots,
      kastRounds: p.kast_rounds,
      tradeKills: p.trade_kills,
      multikill2: p.multikill_2,
      multikill3: p.multikill_3,
      multikill4: p.multikill_4,
      multikill5: p.multikill_5,
      clutchAttempts: p.clutch_attempts,
      clutchesWon: p.clutches_won,
      totalRounds: p.total_rounds,
    }));

    db.close();
    json(res, { matchCount: matchCount.count, players: stats });
  } catch (err) {
    sendError(res, String(err));
  }
}

function apiMatches(_req: IncomingMessage, res: ServerResponse) { void _req;
  try {
    const db = openDb();
    const hasFixedScores = hasColumn(db, 'matches', 'team_a_score');
    const hasMode = hasColumn(db, 'matches', 'mode_family');
    const matches = db.prepare(`
      SELECT match_id, map, started_at, ended_at, end_reason,
             rounds_played, ct_score, t_score,
             ${hasFixedScores ? 'team_a_score, team_b_score' : '0 AS team_a_score, 0 AS team_b_score'},
             ${hasMode ? 'mode_family, ruleset, game_type, game_mode, duration_seconds' : "'competitive' AS mode_family, 'round_based' AS ruleset, 0 AS game_type, 1 AS game_mode, 0 AS duration_seconds"}, status
      FROM matches m WHERE status = 'completed'
        AND EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id = m.match_id)
      ORDER BY started_at DESC
    `).all() as MatchRow[];

    const result = matches.map(m => {
      const context = computeMatchContext(db, m.match_id);
      return {
        matchId: m.match_id,
        map: m.map,
        startedAt: m.started_at,
        endedAt: m.ended_at,
        endReason: m.end_reason,
        roundsPlayed: effectiveRoundsPlayed(m.rounds_played, context),
        ctScore: m.ct_score,
        tScore: m.t_score,
        teamAScore: context.scores?.a ?? m.team_a_score,
        teamBScore: context.scores?.b ?? m.team_b_score,
        modeFamily: m.mode_family,
        ruleset: m.ruleset,
        gameType: m.game_type,
        gameMode: m.game_mode,
        durationSeconds: m.duration_seconds,
        status: m.status,
      };
    });

    db.close();
    json(res, result);
  } catch (err) {
    sendError(res, String(err));
  }
}

function apiMatchesWithStats(req: IncomingMessage, res: ServerResponse) {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    const steamId = (url.searchParams.get('steamId') || '').trim();
    if (steamId && !/^\d+$/.test(steamId)) {
      return sendError(res, 'Invalid steam id', 400);
    }

    const db = openDb();
    const hasFixedScores = hasColumn(db, 'matches', 'team_a_score');
    const hasMode = hasColumn(db, 'matches', 'mode_family');
    const hasDmSpawn = hasColumn(db, 'match_players', 'dm_spawn_count');
    const hasDmStreak = hasColumn(db, 'match_players', 'dm_max_kill_streak');
    const playerFilter = steamId ? 'AND (mp.steam_id = ? OR mp.match_id IS NULL)' : '';
    const rows = db.prepare(`
      SELECT m.match_id, m.map, m.started_at, m.ended_at, m.end_reason,
             m.rounds_played, m.ct_score, m.t_score,
             ${hasFixedScores ? 'm.team_a_score, m.team_b_score' : '0 AS team_a_score, 0 AS team_b_score'},
             ${hasMode ? 'm.mode_family, m.ruleset, m.game_type, m.game_mode, m.duration_seconds' : "'competitive' AS mode_family, 'round_based' AS ruleset, 0 AS game_type, 1 AS game_mode, 0 AS duration_seconds"},
             m.status,
             COALESCE(mp.steam_id, '') AS player_steam_id,
             COALESCE(mp.team, '') AS player_team,
             COALESCE(mp.total_kills, 0) AS player_kills,
             COALESCE(mp.total_deaths, 0) AS player_deaths,
             COALESCE(mp.total_assists, 0) AS player_assists,
             COALESCE(mp.total_damage, 0) AS player_damage,
             COALESCE(mp.total_headshot_kills, 0) AS player_headshots,
             COALESCE(mp.score, 0) AS player_score,
             COALESCE(mp.kast_rounds, 0) AS player_kast_rounds,
             COALESCE(mp.trade_kills, 0) AS player_trade_kills,
             COALESCE(mp.multikill_2, 0) AS player_mk2,
             COALESCE(mp.multikill_3, 0) AS player_mk3,
             COALESCE(mp.multikill_4, 0) AS player_mk4,
             COALESCE(mp.multikill_5, 0) AS player_mk5,
             COALESCE(mp.clutch_attempts, 0) AS player_clutch_attempts,
             COALESCE(mp.clutches_won, 0) AS player_clutches_won,
             ${hasDmSpawn ? 'COALESCE(mp.dm_spawn_count, 0)' : '0'} AS player_dm_spawn_count,
             ${hasDmStreak ? 'COALESCE(mp.dm_max_kill_streak, 0)' : '0'} AS player_dm_max_kill_streak
      FROM matches m
      LEFT JOIN match_players mp ON m.match_id = mp.match_id AND mp.is_bot = 0
      WHERE m.status = 'completed' ${playerFilter}
      ORDER BY m.started_at DESC
    `).all(...(steamId ? [steamId] : [])) as MatchWithStatsRow[];

    const result = rows.map(m => {
      const context = computeMatchContext(db, m.match_id);
      const playerInitialTeam = m.player_steam_id
        ? (context.initialTeams.get(m.player_steam_id) ?? m.player_team)
        : '';
      return {
        matchId: m.match_id,
        map: m.map,
        startedAt: m.started_at,
        endedAt: m.ended_at,
        endReason: m.end_reason,
        roundsPlayed: effectiveRoundsPlayed(m.rounds_played, context),
        ctScore: m.ct_score,
        tScore: m.t_score,
        teamAScore: context.scores?.a ?? m.team_a_score,
        teamBScore: context.scores?.b ?? m.team_b_score,
        modeFamily: m.mode_family,
        ruleset: m.ruleset,
        gameType: m.game_type,
        gameMode: m.game_mode,
        durationSeconds: m.duration_seconds,
        status: m.status,
        playerTeam: m.player_team,
        playerInitialTeam,
        result: m.player_steam_id && context.scores
          ? playerResult(context.scores.a, context.scores.b, playerInitialTeam)
          : null,
        playerKills: m.player_kills,
        playerDeaths: m.player_deaths,
        playerAssists: m.player_assists,
        playerDamage: m.player_damage,
        playerHeadshots: m.player_headshots,
        playerScore: m.player_score,
        playerKastRounds: m.player_kast_rounds,
        playerTradeKills: m.player_trade_kills,
        playerMk2: m.player_mk2,
        playerMk3: m.player_mk3,
        playerMk4: m.player_mk4,
        playerMk5: m.player_mk5,
        playerClutchAttempts: m.player_clutch_attempts,
        playerClutchesWon: m.player_clutches_won,
        playerDmSpawnCount: m.player_dm_spawn_count,
        playerDmMaxKillStreak: m.player_dm_max_kill_streak,
      };
    });

    db.close();
    json(res, result);
  } catch (err) {
    sendError(res, String(err));
  }
}

function apiMatchDetail(_req: IncomingMessage, res: ServerResponse, matchId: number) {
  try {
    const db = openDb();
    const hasMatchFixedScores = hasColumn(db, 'matches', 'team_a_score');
    const hasRoundFixedScores = hasColumn(db, 'rounds', 'team_a_score');
    const hasMode = hasColumn(db, 'matches', 'mode_family');
    const hasDmStats = hasColumn(db, 'match_players', 'dm_spawn_count');
    const hasDmBursts = hasColumn(db, 'match_players', 'dm_burst_5s_2');

    const match = db.prepare(`
      SELECT *, ${hasMatchFixedScores ? 'team_a_score, team_b_score' : '0 AS team_a_score, 0 AS team_b_score'},
        ${hasMode ? 'mode_family, ruleset, game_type, game_mode, duration_seconds' : "'competitive' AS mode_family, 'round_based' AS ruleset, 0 AS game_type, 1 AS game_mode, 0 AS duration_seconds"}
      FROM matches WHERE match_id = ?
    `).get(matchId) as MatchRow | undefined;
    if (!match) { db.close(); return sendError(res, 'Match not found', 404); }
    const context = computeMatchContext(db, matchId);

    const rounds = db.prepare(`
      SELECT round_id, match_id, round_number, captured_at, source,
             winner_team, end_reason, ct_score, t_score,
             ${hasRoundFixedScores ? 'team_a_score, team_b_score' : '0 AS team_a_score, 0 AS team_b_score'}
      FROM rounds WHERE match_id = ? ORDER BY round_number
    `).all(matchId) as RoundRow[];

    const roundPlayers = db.prepare(`
      SELECT rp.*, r.round_number
      FROM round_players rp
      JOIN rounds r ON r.round_id = rp.round_id
      WHERE rp.match_id = ?
      ORDER BY r.round_number, rp.steam_id
    `).all(matchId) as (RoundPlayerRow & { round_number: number })[];
    const decidedRounds = rounds.filter(r => r.winner_team === 'CT' || r.winner_team === 'T');
    const decidedRoundIds = new Set(decidedRounds.map(r => r.round_id));
    const visibleRoundPlayers = roundPlayers.filter(rp => decidedRoundIds.has(rp.round_id));

    const matchPlayers = db.prepare(`
      SELECT *, ${hasDmStats ? 'dm_spawn_count, dm_completed_lives, dm_max_kill_streak, dm_alive_seconds, dm_longest_life_seconds' : '0 AS dm_spawn_count, 0 AS dm_completed_lives, 0 AS dm_max_kill_streak, 0 AS dm_alive_seconds, 0 AS dm_longest_life_seconds'},
        ${hasDmBursts ? 'dm_burst_5s_2, dm_burst_5s_3, dm_burst_5s_4, dm_burst_10s_2, dm_burst_10s_3, dm_burst_10s_4' : '0 AS dm_burst_5s_2, 0 AS dm_burst_5s_3, 0 AS dm_burst_5s_4, 0 AS dm_burst_10s_2, 0 AS dm_burst_10s_3, 0 AS dm_burst_10s_4'}
      FROM match_players WHERE match_id = ? ORDER BY score DESC, total_damage DESC
    `).all(matchId) as MatchPlayerRow[];
    const deathmatchLives = hasTable(db, 'deathmatch_lives')
      ? db.prepare('SELECT * FROM deathmatch_lives WHERE match_id = ? ORDER BY steam_id, life_index').all(matchId) as DeathmatchLifeRow[]
      : [];

    db.close();
    json(res, {
      match: {
        matchId: match.match_id,
        map: match.map,
        startedAt: match.started_at,
        endedAt: match.ended_at,
        endReason: match.end_reason,
        roundsPlayed: effectiveRoundsPlayed(match.rounds_played, context),
        ctScore: match.ct_score,
        tScore: match.t_score,
        teamAScore: context.scores?.a ?? match.team_a_score,
        teamBScore: context.scores?.b ?? match.team_b_score,
        modeFamily: match.mode_family,
        ruleset: match.ruleset,
        gameType: match.game_type,
        gameMode: match.game_mode,
        durationSeconds: match.duration_seconds,
        status: match.status,
      },
      rounds: decidedRounds.map(r => ({
        roundId: r.round_id,
        matchId: r.match_id,
        roundNumber: r.round_number,
        capturedAt: r.captured_at,
        source: r.source,
        winnerTeam: r.winner_team,
        endReason: r.end_reason,
        ctScore: r.ct_score,
        tScore: r.t_score,
        teamAScore: r.team_a_score,
        teamBScore: r.team_b_score,
      })),
      roundPlayers: visibleRoundPlayers.map(rp => ({
        roundPlayerId: rp.round_player_id,
        roundId: rp.round_id,
        matchId: rp.match_id,
        steamId: rp.steam_id,
        name: rp.name,
        team: rp.team,
        isBot: Boolean(rp.is_bot),
        alive: Boolean(rp.alive),
        health: rp.health,
        kills: rp.kills,
        deaths: rp.deaths,
        assists: rp.assists,
        damage: rp.damage,
        headshotKills: rp.headshot_kills,
        totalKills: rp.total_kills,
        totalDeaths: rp.total_deaths,
        totalDamage: rp.total_damage,
        score: rp.score,
        money: rp.money,
        kast: Boolean(rp.kast),
        survived: Boolean(rp.survived),
        traded: Boolean(rp.traded),
        tradeKills: rp.trade_kills,
        eventKills: rp.event_kills,
        multikill: rp.multikill,
        clutchAttempt: Boolean(rp.clutch_attempt),
        clutchWon: Boolean(rp.clutch_won),
        clutchSize: rp.clutch_size,
        roundNumber: rp.round_number,
      })),
      matchPlayers: matchPlayers.map(mp => ({
        matchPlayerId: mp.match_player_id,
        matchId: mp.match_id,
        steamId: mp.steam_id,
        name: mp.name,
        team: mp.team,
        initialTeam: context.initialTeams.get(mp.steam_id) ?? mp.team,
        isBot: Boolean(mp.is_bot),
        alive: Boolean(mp.alive),
        health: mp.health,
        totalKills: mp.total_kills,
        totalDeaths: mp.total_deaths,
        totalAssists: mp.total_assists,
        totalDamage: mp.total_damage,
        totalHeadshotKills: mp.total_headshot_kills,
        score: mp.score,
        money: mp.money,
        kastRounds: mp.kast_rounds,
        tradeKills: mp.trade_kills,
        multikill2: mp.multikill_2,
        multikill3: mp.multikill_3,
        multikill4: mp.multikill_4,
        multikill5: mp.multikill_5,
        clutchAttempts: mp.clutch_attempts,
        clutchesWon: mp.clutches_won,
        dmSpawnCount: mp.dm_spawn_count,
        dmCompletedLives: mp.dm_completed_lives,
        dmMaxKillStreak: mp.dm_max_kill_streak,
        dmAliveSeconds: mp.dm_alive_seconds,
        dmLongestLifeSeconds: mp.dm_longest_life_seconds,
        dmBurst5s2: mp.dm_burst_5s_2,
        dmBurst5s3: mp.dm_burst_5s_3,
        dmBurst5s4: mp.dm_burst_5s_4,
        dmBurst10s2: mp.dm_burst_10s_2,
        dmBurst10s3: mp.dm_burst_10s_3,
        dmBurst10s4: mp.dm_burst_10s_4,
      })),
      deathmatchLives: deathmatchLives.map(life => ({
        lifeId: life.life_id,
        matchId: life.match_id,
        steamId: life.steam_id,
        lifeIndex: life.life_index,
        spawnedAt: life.spawned_at,
        endedAt: life.ended_at,
        endKind: life.end_kind,
        durationSeconds: life.duration_seconds,
        kills: life.kills,
        damage: life.damage,
      })),
    });
  } catch (err) {
    sendError(res, String(err));
  }
}

function apiPlayerDetail(_req: IncomingMessage, res: ServerResponse, steamId: string) {
  try {
    const db = openDb();
    const modeFilter = hasColumn(db, 'matches', 'mode_family') ? "AND m.mode_family = 'competitive'" : '';
    const hasFixedScores = hasColumn(db, 'matches', 'team_a_score');

    const playerMatches = db.prepare(`
      SELECT mp.*, m.map, m.started_at, m.rounds_played, m.ct_score, m.t_score,
             ${hasFixedScores ? 'm.team_a_score, m.team_b_score' : '0 AS team_a_score, 0 AS team_b_score'}
      FROM match_players mp
      JOIN matches m ON m.match_id = mp.match_id
       WHERE mp.steam_id = ? AND m.status = 'completed' ${modeFilter}
      ORDER BY m.started_at DESC
    `).all(steamId) as (MatchPlayerRow & {
      map: string; started_at: string; rounds_played: number | null;
      ct_score: number; t_score: number; team_a_score: number; team_b_score: number;
    })[];

    if (playerMatches.length === 0) { db.close(); return sendError(res, 'Player not found', 404); }

    const name = playerMatches[0].name;

    const total = {
      kills: 0, deaths: 0, assists: 0, damage: 0, headshots: 0, rounds: 0,
      kastRounds: 0, tradeKills: 0, multikill2: 0, multikill3: 0,
      multikill4: 0, multikill5: 0, clutchAttempts: 0, clutchesWon: 0,
    };
    const matchContexts = new Map<number, MatchRoundContext>();
    const matchRounds = new Map<number, number>();
    const mapStatsMap = new Map<string, {
      map: string; matches: number; kills: number; deaths: number; assists: number;
      damage: number; headshots: number; rounds: number; kastRounds: number;
      tradeKills: number; multikill2: number; multikill3: number; multikill4: number;
      multikill5: number; clutchAttempts: number; clutchesWon: number;
    }>();
    for (const pm of playerMatches) {
      const context = computeMatchContext(db, pm.match_id);
      const roundsPlayed = effectiveRoundsPlayed(pm.rounds_played, context);
      matchContexts.set(pm.match_id, context);
      matchRounds.set(pm.match_id, roundsPlayed);
      total.kills += pm.total_kills;
      total.deaths += pm.total_deaths;
      total.assists += pm.total_assists;
      total.damage += pm.total_damage;
      total.headshots += pm.total_headshot_kills;
      total.kastRounds += pm.kast_rounds;
      total.tradeKills += pm.trade_kills;
      total.multikill2 += pm.multikill_2;
      total.multikill3 += pm.multikill_3;
      total.multikill4 += pm.multikill_4;
      total.multikill5 += pm.multikill_5;
      total.clutchAttempts += pm.clutch_attempts;
      total.clutchesWon += pm.clutches_won;
      total.rounds += roundsPlayed;

      const mapStat = mapStatsMap.get(pm.map) ?? {
        map: pm.map, matches: 0, kills: 0, deaths: 0, assists: 0, damage: 0,
        headshots: 0, rounds: 0, kastRounds: 0, tradeKills: 0, multikill2: 0,
        multikill3: 0, multikill4: 0, multikill5: 0, clutchAttempts: 0, clutchesWon: 0,
      };
      mapStat.matches++;
      mapStat.kills += pm.total_kills;
      mapStat.deaths += pm.total_deaths;
      mapStat.assists += pm.total_assists;
      mapStat.damage += pm.total_damage;
      mapStat.headshots += pm.total_headshot_kills;
      mapStat.rounds += roundsPlayed;
      mapStat.kastRounds += pm.kast_rounds;
      mapStat.tradeKills += pm.trade_kills;
      mapStat.multikill2 += pm.multikill_2;
      mapStat.multikill3 += pm.multikill_3;
      mapStat.multikill4 += pm.multikill_4;
      mapStat.multikill5 += pm.multikill_5;
      mapStat.clutchAttempts += pm.clutch_attempts;
      mapStat.clutchesWon += pm.clutches_won;
      mapStatsMap.set(pm.map, mapStat);
    }
    const mapStats = [...mapStatsMap.values()].sort((a, b) => b.matches - a.matches);

    const matches = playerMatches.map(pm => {
      const context = matchContexts.get(pm.match_id)!;
      const initialTeam = context.initialTeams.get(pm.steam_id) ?? pm.team;
      return {
        matchId: pm.match_id,
        map: pm.map,
        startedAt: pm.started_at,
        roundsPlayed: matchRounds.get(pm.match_id) ?? 0,
        ctScore: pm.ct_score,
        tScore: pm.t_score,
        teamAScore: context.scores?.a ?? pm.team_a_score,
        teamBScore: context.scores?.b ?? pm.team_b_score,
        team: pm.team,
        initialTeam,
        result: context.scores
          ? playerResult(context.scores.a, context.scores.b, initialTeam)
          : null,
        totalKills: pm.total_kills,
        totalDeaths: pm.total_deaths,
        totalAssists: pm.total_assists,
        totalDamage: pm.total_damage,
        totalHeadshotKills: pm.total_headshot_kills,
        score: pm.score,
        money: pm.money,
        kastRounds: pm.kast_rounds,
        tradeKills: pm.trade_kills,
        multikill2: pm.multikill_2,
        multikill3: pm.multikill_3,
        multikill4: pm.multikill_4,
        multikill5: pm.multikill_5,
        clutchAttempts: pm.clutch_attempts,
        clutchesWon: pm.clutches_won,
      };
    });

    db.close();
    json(res, {
      steamId,
      name,
      total,
      matches,
      mapStats,
    });
  } catch (err) {
    sendError(res, String(err));
  }
}

function apiDeathmatchOverview(_req: IncomingMessage, res: ServerResponse, steamId: string) {
  try {
    const db = openDb();
    const hasMode = hasColumn(db, 'matches', 'mode_family');
    const hasDuration = hasColumn(db, 'matches', 'duration_seconds');
    const hasRuleset = hasColumn(db, 'matches', 'ruleset');
    const hasDmSpawn = hasColumn(db, 'match_players', 'dm_spawn_count');
    const hasDmAlive = hasColumn(db, 'match_players', 'dm_alive_seconds');
    const hasDmStreak = hasColumn(db, 'match_players', 'dm_max_kill_streak');
    const hasDmLongest = hasColumn(db, 'match_players', 'dm_longest_life_seconds');
    const hasDmBursts = hasColumn(db, 'match_players', 'dm_burst_5s_2');
    const duration = hasDuration ? 'm.duration_seconds' : '0';
    const ruleset = hasRuleset ? 'm.ruleset' : "'respawn'";
    const modeFilter = hasMode ? "AND m.mode_family = 'deathmatch'" : 'AND 0';
    const spawn = hasDmSpawn ? 'COALESCE(SUM(mp.dm_spawn_count), 0)' : '0';
    const alive = hasDmAlive ? 'COALESCE(SUM(mp.dm_alive_seconds), 0)' : '0';
    const maxStreak = hasDmStreak ? 'COALESCE(MAX(mp.dm_max_kill_streak), 0)' : '0';
    const maxLongest = hasDmLongest ? 'COALESCE(MAX(mp.dm_longest_life_seconds), 0)' : '0';
    const burst = (column: string) => hasDmBursts ? `COALESCE(SUM(mp.${column}), 0)` : '0';

    const total = db.prepare(`
      SELECT COUNT(*) AS session_count,
             COALESCE(SUM(mp.total_kills), 0) AS total_kills,
             COALESCE(SUM(mp.total_deaths), 0) AS total_deaths,
             COALESCE(SUM(mp.total_damage), 0) AS total_damage,
             COALESCE(SUM(mp.total_headshot_kills), 0) AS total_headshots,
             COALESCE(SUM(mp.score), 0) AS total_score,
             ${spawn} AS total_spawns,
             ${alive} AS total_alive_sec,
             COALESCE(SUM(${duration}), 0) AS total_session_sec,
             ${maxStreak} AS max_streak,
             ${maxLongest} AS max_longest_life,
             ${burst('dm_burst_5s_2')} AS total_burst5_2,
             ${burst('dm_burst_5s_3')} AS total_burst5_3,
             ${burst('dm_burst_5s_4')} AS total_burst5_4,
             ${burst('dm_burst_10s_2')} AS total_burst10_2,
             ${burst('dm_burst_10s_3')} AS total_burst10_3,
             ${burst('dm_burst_10s_4')} AS total_burst10_4
      FROM match_players mp
      JOIN matches m ON mp.match_id = m.match_id
      WHERE mp.steam_id = ? AND m.status = 'completed' ${modeFilter}
    `).get(steamId) as DmTotalRow;

    const perMap = db.prepare(`
      SELECT m.map,
             COUNT(*) AS sessions,
             AVG(1.0 * mp.total_kills / MAX(${duration}, 1) * 60) AS avg_kpm,
             AVG(1.0 * mp.total_damage / MAX(${duration}, 1) * 60) AS avg_dpm,
             AVG(1.0 * mp.total_kills / MAX(mp.total_deaths, 1)) AS avg_kd,
             ${hasDmStreak ? 'COALESCE(MAX(mp.dm_max_kill_streak), 0)' : '0'} AS max_streak
      FROM match_players mp
      JOIN matches m ON mp.match_id = m.match_id
      WHERE mp.steam_id = ? AND m.status = 'completed' ${modeFilter}
      GROUP BY m.map
      ORDER BY sessions DESC
    `).all(steamId) as DmMapRow[];

    const sessions = db.prepare(`
      SELECT m.match_id, m.map, ${ruleset} AS ruleset,
             mp.total_kills AS kills, mp.total_deaths AS deaths,
             mp.total_damage AS damage, mp.score AS score,
             1.0 * mp.total_kills / MAX(${duration}, 1) * 60 AS kpm,
             1.0 * mp.total_damage / MAX(${duration}, 1) * 60 AS dpm,
             1.0 * mp.total_kills / MAX(mp.total_deaths, 1) AS kd,
             1.0 * mp.total_headshot_kills / MAX(mp.total_kills, 1) * 100 AS headshot_pct,
             ${hasDmStreak ? 'COALESCE(mp.dm_max_kill_streak, 0)' : '0'} AS streak,
             ${duration} AS duration_seconds,
             m.started_at
      FROM match_players mp
      JOIN matches m ON mp.match_id = m.match_id
      WHERE mp.steam_id = ? AND m.status = 'completed' ${modeFilter}
      ORDER BY m.started_at DESC
    `).all(steamId) as DmSessionRow[];

    db.close();
    json(res, {
      sessionCount: total.session_count,
      totalKills: total.total_kills,
      totalDeaths: total.total_deaths,
      totalDamage: total.total_damage,
      totalHeadshots: total.total_headshots,
      totalScore: total.total_score,
      totalSpawns: total.total_spawns,
      totalAliveSec: total.total_alive_sec,
      totalSessionSec: total.total_session_sec,
      maxStreak: total.max_streak,
      maxLongestLife: total.max_longest_life,
      totalBurst5_2: total.total_burst5_2,
      totalBurst5_3: total.total_burst5_3,
      totalBurst5_4: total.total_burst5_4,
      totalBurst10_2: total.total_burst10_2,
      totalBurst10_3: total.total_burst10_3,
      totalBurst10_4: total.total_burst10_4,
      perMap: perMap.map(row => ({
        map: row.map,
        sessions: row.sessions,
        avgKpm: row.avg_kpm,
        avgDpm: row.avg_dpm,
        avgKd: row.avg_kd,
        maxStreak: row.max_streak,
      })),
      sessions: sessions.map(row => ({
        matchId: row.match_id,
        map: row.map,
        ruleset: row.ruleset,
        kills: row.kills,
        deaths: row.deaths,
        damage: row.damage,
        score: row.score,
        kpm: row.kpm,
        dpm: row.dpm,
        kd: row.kd,
        headshotPct: row.headshot_pct,
        streak: row.streak,
        durationSeconds: row.duration_seconds,
        startedAt: row.started_at,
      })),
    });
  } catch (err) {
    sendError(res, String(err));
  }
}

async function apiDeleteMatches(req: IncomingMessage, res: ServerResponse) {
  try {
    const body = await readJsonBody(req) as { matchIds?: unknown };
    if (!Array.isArray(body.matchIds) || body.matchIds.length === 0) {
      return sendError(res, 'No match IDs provided for deletion', 400);
    }
    const ids = body.matchIds.map(Number);
    if (ids.some(id => !Number.isInteger(id) || id <= 0)) {
      return sendError(res, 'Invalid match IDs', 400);
    }

    const db = openWritableDb();
    try {
      db.pragma('foreign_keys = ON');
      const placeholders = ids.map(() => '?').join(',');
      const run = db.transaction((matchIds: number[]) => {
        let deleted = 0;
        for (const table of ['deathmatch_lives', 'round_players', 'rounds', 'match_players', 'matches']) {
          if (!hasTable(db, table)) continue;
          const info = db.prepare(`DELETE FROM ${table} WHERE match_id IN (${placeholders})`).run(...matchIds);
          if (table === 'matches') deleted = info.changes;
        }
        return deleted;
      });
      const deleted = run(ids);
      db.close();
      json(res, { deleted });
    } catch (err) {
      db.close();
      throw err;
    }
  } catch (err) {
    const invalidJson = err instanceof SyntaxError;
    sendError(res, invalidJson ? 'Invalid JSON body' : String(err), invalidJson ? 400 : 500);
  }
}

export function apiMiddleware(req: IncomingMessage, res: ServerResponse): boolean {
  const url = new URL(req.url || '/', 'http://localhost');
  const path = url.pathname;
  if (!path.startsWith('/api/')) return false;

  if (req.method === 'DELETE' && path === '/api/matches') {
    void apiDeleteMatches(req, res);
    return true;
  }
  if (req.method !== 'GET') {
    sendError(res, 'Method not allowed', 405);
    return true;
  }

  if (path === '/api/overview') {
    apiOverview(req, res);
    return true;
  }

  if (path === '/api/matches-with-stats') {
    apiMatchesWithStats(req, res);
    return true;
  }

  if (path === '/api/matches') {
    apiMatches(req, res);
    return true;
  }

  const deathmatchOverview = path.match(/^\/api\/players\/(\d+)\/deathmatch$/);
  if (deathmatchOverview) {
    apiDeathmatchOverview(req, res, deathmatchOverview[1]);
    return true;
  }

  const matchDetail = path.match(/^\/api\/matches\/(\d+)$/);
  if (matchDetail) {
    apiMatchDetail(req, res, Number(matchDetail[1]));
    return true;
  }

  const playerDetail = path.match(/^\/api\/players\/(\d+)$/);
  if (playerDetail) {
    apiPlayerDetail(req, res, playerDetail[1]);
    return true;
  }

  sendError(res, 'API not found', 404);
  return true;
}

// Raw DB types
interface MatchRow {
  match_id: number; map: string; started_at: string; ended_at: string | null;
  end_reason: string | null; rounds_played: number | null; ct_score: number;
  t_score: number; team_a_score: number; team_b_score: number; status: string;
  mode_family: string; ruleset: string; game_type: number; game_mode: number; duration_seconds: number;
}
interface MatchWithStatsRow extends MatchRow {
  player_steam_id: string; player_team: string;
  player_kills: number; player_deaths: number; player_assists: number;
  player_damage: number; player_headshots: number; player_score: number;
  player_kast_rounds: number; player_trade_kills: number;
  player_mk2: number; player_mk3: number; player_mk4: number; player_mk5: number;
  player_clutch_attempts: number; player_clutches_won: number;
  player_dm_spawn_count: number; player_dm_max_kill_streak: number;
}
interface RoundRow {
  round_id: number; match_id: number; round_number: number; captured_at: string;
  source: string; winner_team: string | null; end_reason: number | null;
  ct_score: number; t_score: number; team_a_score: number; team_b_score: number;
}
interface RoundPlayerRow {
  round_player_id: number; round_id: number; match_id: number;
  steam_id: string; name: string; team: string; is_bot: number;
  alive: number; health: number; kills: number; deaths: number;
  assists: number; damage: number; headshot_kills: number;
  total_kills: number; total_deaths: number; total_damage: number;
  score: number; money: number; kast: number; survived: number; traded: number;
  trade_kills: number; event_kills: number; multikill: number;
  clutch_attempt: number; clutch_won: number; clutch_size: number;
}
interface MatchPlayerRow {
  match_player_id: number; match_id: number; steam_id: string;
  name: string; team: string; is_bot: number; alive: number;
  health: number; total_kills: number; total_deaths: number;
  total_assists: number; total_damage: number;
  total_headshot_kills: number; score: number; money: number; kast_rounds: number;
  trade_kills: number; multikill_2: number; multikill_3: number; multikill_4: number;
  multikill_5: number; clutch_attempts: number; clutches_won: number;
  dm_spawn_count: number; dm_completed_lives: number; dm_max_kill_streak: number;
  dm_alive_seconds: number; dm_longest_life_seconds: number;
  dm_burst_5s_2: number; dm_burst_5s_3: number; dm_burst_5s_4: number;
  dm_burst_10s_2: number; dm_burst_10s_3: number; dm_burst_10s_4: number;
}
interface DeathmatchLifeRow {
  life_id: number; match_id: number; steam_id: string; life_index: number;
  spawned_at: string; ended_at: string; end_kind: string;
  duration_seconds: number; kills: number; damage: number;
}
interface PlayerStatsRow {
  steam_id: string; name: string; matches: number; kills: number;
  deaths: number; assists: number; damage: number; headshots: number;
  total_rounds: number; kast_rounds: number; trade_kills: number;
  multikill_2: number; multikill_3: number; multikill_4: number; multikill_5: number;
  clutch_attempts: number; clutches_won: number;
}
interface DmTotalRow {
  session_count: number; total_kills: number; total_deaths: number;
  total_damage: number; total_headshots: number; total_score: number;
  total_spawns: number; total_alive_sec: number; total_session_sec: number;
  max_streak: number; max_longest_life: number;
  total_burst5_2: number; total_burst5_3: number; total_burst5_4: number;
  total_burst10_2: number; total_burst10_3: number; total_burst10_4: number;
}
interface DmMapRow {
  map: string; sessions: number; avg_kpm: number; avg_dpm: number;
  avg_kd: number; max_streak: number;
}
interface DmSessionRow {
  match_id: number; map: string; ruleset: string; kills: number; deaths: number;
  damage: number; score: number; kpm: number; dpm: number; kd: number;
  headshot_pct: number; streak: number; duration_seconds: number; started_at: string;
}
