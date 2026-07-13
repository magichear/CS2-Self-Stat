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

function hasColumn(db: Database.Database, table: string, column: string): boolean {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[])
    .some(info => info.name === column);
}

function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function sendError(res: ServerResponse, message: string, status = 500) {
  json(res, { error: message }, status);
}

function apiOverview(_req: IncomingMessage, res: ServerResponse) {
  try {
    const db = openDb();

    const matchCount = db.prepare(`SELECT COUNT(*) AS count FROM matches WHERE status = 'completed'`).get() as { count: number };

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
        SUM(m.rounds_played) AS total_rounds
      FROM match_players mp
      JOIN matches m ON m.match_id = mp.match_id
      WHERE mp.is_bot = 0 AND m.status = 'completed'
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
    const matches = db.prepare(`
      SELECT match_id, map, started_at, ended_at, end_reason,
             rounds_played, ct_score, t_score,
             ${hasFixedScores ? 'team_a_score, team_b_score' : '0 AS team_a_score, 0 AS team_b_score'}, status
      FROM matches WHERE status = 'completed'
      ORDER BY started_at DESC
    `).all() as MatchRow[];

    const result = matches.map(m => ({
      matchId: m.match_id,
      map: m.map,
      startedAt: m.started_at,
      endedAt: m.ended_at,
      endReason: m.end_reason,
      roundsPlayed: m.rounds_played,
      ctScore: m.ct_score,
      tScore: m.t_score,
      teamAScore: m.team_a_score,
      teamBScore: m.team_b_score,
      status: m.status,
    }));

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

    const match = db.prepare(`
      SELECT *, ${hasMatchFixedScores ? 'team_a_score, team_b_score' : '0 AS team_a_score, 0 AS team_b_score'}
      FROM matches WHERE match_id = ?
    `).get(matchId) as MatchRow | undefined;
    if (!match) { db.close(); return sendError(res, 'Match not found', 404); }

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

    const matchPlayers = db.prepare(`
      SELECT * FROM match_players WHERE match_id = ? ORDER BY total_damage DESC
    `).all(matchId) as MatchPlayerRow[];

    db.close();
    json(res, {
      match: {
        matchId: match.match_id,
        map: match.map,
        startedAt: match.started_at,
        endedAt: match.ended_at,
        endReason: match.end_reason,
        roundsPlayed: match.rounds_played,
        ctScore: match.ct_score,
        tScore: match.t_score,
        teamAScore: match.team_a_score,
        teamBScore: match.team_b_score,
        status: match.status,
      },
      rounds: rounds.map(r => ({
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
      roundPlayers: roundPlayers.map(rp => ({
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
      })),
    });
  } catch (err) {
    sendError(res, String(err));
  }
}

function apiPlayerDetail(_req: IncomingMessage, res: ServerResponse, steamId: string) {
  try {
    const db = openDb();

    const playerMatches = db.prepare(`
      SELECT mp.*, m.map, m.started_at, m.rounds_played, m.ct_score, m.t_score
      FROM match_players mp
      JOIN matches m ON m.match_id = mp.match_id
      WHERE mp.steam_id = ? AND m.status = 'completed'
      ORDER BY m.started_at DESC
    `).all(steamId) as (MatchPlayerRow & { map: string; started_at: string; rounds_played: number; ct_score: number; t_score: number })[];

    if (playerMatches.length === 0) { db.close(); return sendError(res, 'Player not found', 404); }

    const name = playerMatches[0].name;

    const total = {
      kills: 0, deaths: 0, assists: 0, damage: 0, headshots: 0, rounds: 0,
      kastRounds: 0, tradeKills: 0, multikill2: 0, multikill3: 0,
      multikill4: 0, multikill5: 0, clutchAttempts: 0, clutchesWon: 0,
    };
    for (const pm of playerMatches) {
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
      total.rounds += pm.rounds_played;
    }

    const mapStats = db.prepare(`
      SELECT m.map, COUNT(*) AS matches,
             SUM(mp.total_kills) AS kills, SUM(mp.total_deaths) AS deaths,
             SUM(mp.total_assists) AS assists, SUM(mp.total_damage) AS damage,
              SUM(mp.total_headshot_kills) AS headshots, SUM(m.rounds_played) AS rounds,
              SUM(mp.kast_rounds) AS kast_rounds, SUM(mp.trade_kills) AS trade_kills,
              SUM(mp.clutch_attempts) AS clutch_attempts, SUM(mp.clutches_won) AS clutches_won,
              SUM(mp.multikill_2) AS multikill_2, SUM(mp.multikill_3) AS multikill_3,
              SUM(mp.multikill_4) AS multikill_4, SUM(mp.multikill_5) AS multikill_5
      FROM match_players mp
      JOIN matches m ON m.match_id = mp.match_id
      WHERE mp.steam_id = ? AND m.status = 'completed'
      GROUP BY m.map ORDER BY matches DESC
    `).all(steamId) as MapStatRow[];

    db.close();
    json(res, {
      steamId,
      name,
      total,
      matches: playerMatches.map(pm => ({
        matchId: pm.match_id,
        map: pm.map,
        startedAt: pm.started_at,
        roundsPlayed: pm.rounds_played,
        ctScore: pm.ct_score,
        tScore: pm.t_score,
        team: pm.team,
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
      })),
      mapStats: mapStats.map(ms => ({
        map: ms.map,
        matches: ms.matches,
        kills: ms.kills,
        deaths: ms.deaths,
        assists: ms.assists,
        damage: ms.damage,
        headshots: ms.headshots,
        rounds: ms.rounds,
        kastRounds: ms.kast_rounds,
        tradeKills: ms.trade_kills,
        multikill2: ms.multikill_2,
        multikill3: ms.multikill_3,
        multikill4: ms.multikill_4,
        multikill5: ms.multikill_5,
        clutchAttempts: ms.clutch_attempts,
        clutchesWon: ms.clutches_won,
      })),
    });
  } catch (err) {
    sendError(res, String(err));
  }
}

export function apiMiddleware(req: IncomingMessage, res: ServerResponse): boolean {
  const url = req.url || '';
  if (!url.startsWith('/api/')) return false;

  if (url === '/api/overview' || url.startsWith('/api/overview?')) {
    apiOverview(req, res);
    return true;
  }

  const matchDetail = url.match(/^\/api\/matches\/(\d+)/);
  if (matchDetail) {
    apiMatchDetail(req, res, Number(matchDetail[1]));
    return true;
  }

  if (url === '/api/matches' || url.startsWith('/api/matches?')) {
    apiMatches(req, res);
    return true;
  }

  const playerDetail = url.match(/^\/api\/players\/(\d+)/);
  if (playerDetail) {
    apiPlayerDetail(req, res, playerDetail[1]);
    return true;
  }

  res.writeHead(404);
  res.end();
  return true;
}

// Raw DB types
interface MatchRow {
  match_id: number; map: string; started_at: string; ended_at: string | null;
  end_reason: string | null; rounds_played: number; ct_score: number;
  t_score: number; team_a_score: number; team_b_score: number; status: string;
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
}
interface PlayerStatsRow {
  steam_id: string; name: string; matches: number; kills: number;
  deaths: number; assists: number; damage: number; headshots: number;
  total_rounds: number; kast_rounds: number; trade_kills: number;
  multikill_2: number; multikill_3: number; multikill_4: number; multikill_5: number;
  clutch_attempts: number; clutches_won: number;
}
interface MapStatRow {
  map: string; matches: number; kills: number; deaths: number;
  assists: number; damage: number; headshots: number; rounds: number;
  kast_rounds: number; trade_kills: number; multikill_2: number; multikill_3: number;
  multikill_4: number; multikill_5: number; clutch_attempts: number; clutches_won: number;
}
