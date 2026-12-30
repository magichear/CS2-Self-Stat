// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
use std::collections::{HashMap, HashSet};
use std::path::Path;

use rusqlite::{Connection, Row, types::ValueRef};
use serde_json::{Map, Value, json};

type ApiResult = Result<Value, String>;

fn open_db(path: &Path) -> Result<Connection, String> {
    Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| format!("无法打开数据库 {}: {error}", path.display()))
}

fn open_db_writable(path: &Path) -> Result<Connection, String> {
    Connection::open(path)
        .map_err(|error| format!("无法打开数据库 {}: {error}", path.display()))
}

fn has_column(db: &Connection, table: &str, column: &str) -> Result<bool, String> {
    let mut statement = db
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|error| error.to_string())?;
    let names = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|error| error.to_string())?;
    for name in names {
        if name.map_err(|error| error.to_string())? == column {
            return Ok(true);
        }
    }
    Ok(false)
}

fn has_table(db: &Connection, table: &str) -> Result<bool, String> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?)",
        [table],
        |row| row.get(0),
    )
    .map_err(|error| error.to_string())
}

#[derive(Default)]
struct MatchRoundContext {
    scores: Option<(i64, i64)>,
    initial_teams: HashMap<String, String>,
    decided_rounds: Option<i64>,
}

/// Recompute lineup A/B scores from the per-round rows, which are the source of
/// truth when the plugin's in-memory counters drifted. The first full round
/// anchors each player's initial side and lineup (falling back to first
/// appearance); every decided round is attributed to exactly one lineup.
fn compute_match_round_context(db: &Connection, match_id: i64) -> Result<MatchRoundContext, String> {
    if !has_table(db, "rounds")? || !has_table(db, "round_players")? {
        return Ok(MatchRoundContext::default());
    }

    let mut statement = db
        .prepare(
            "SELECT r.round_number, r.winner_team, rp.steam_id, rp.team
             FROM rounds r
             LEFT JOIN round_players rp ON rp.round_id = r.round_id
             WHERE r.match_id = ?1
             ORDER BY r.round_number, rp.round_player_id",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([match_id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        })
        .map_err(|error| error.to_string())?;

    let mut rounds: Vec<(i64, Option<String>, Vec<(String, String)>)> = Vec::new();
    for row in rows {
        let (round_number, winner_team, steam_id, team) = row.map_err(|error| error.to_string())?;
        if rounds.last().map(|last| last.0) != Some(round_number) {
            rounds.push((round_number, winner_team, Vec::new()));
        }
        if let (Some(steam_id), Some(team)) = (steam_id, team) {
            if team == "CT" || team == "T" {
                let entry = rounds.last_mut().expect("round entry just ensured");
                entry.2.push((steam_id, team));
            }
        }
    }

    // Preserve Self-Stat v4's initial-side rule: prefer the first round where
    // both teams are present so an incomplete capture cannot flip the side.
    let first_full_round = rounds
        .iter()
        .find(|(_, _, players)| {
            players.iter().any(|(_, team)| team == "CT")
                && players.iter().any(|(_, team)| team == "T")
        })
        .map(|(round_number, _, _)| *round_number);

    fn assign_lineup(
        lineups: &mut HashMap<String, &'static str>,
        initial_teams: &mut HashMap<String, String>,
        steam_id: &str,
        team: &str,
    ) {
        if lineups.contains_key(steam_id) {
            return;
        }
        lineups.insert(steam_id.to_string(), if team == "CT" { "A" } else { "B" });
        initial_teams
            .entry(steam_id.to_string())
            .or_insert_with(|| team.to_string());
    }

    let mut lineups: HashMap<String, &'static str> = HashMap::new();
    let mut initial_teams = HashMap::new();
    if let Some(full_round) = first_full_round {
        if let Some((_, _, players)) = rounds
            .iter()
            .find(|(round_number, _, _)| *round_number == full_round)
        {
            for (steam_id, team) in players {
                assign_lineup(&mut lineups, &mut initial_teams, steam_id, team);
            }
        }
    }
    for (_, _, players) in &rounds {
        for (steam_id, team) in players {
            assign_lineup(&mut lineups, &mut initial_teams, steam_id, team);
        }
    }

    let mut score_a = 0i64;
    let mut score_b = 0i64;
    let mut decided = false;
    let mut decided_rounds = 0i64;
    for (_, winner_team, players) in &rounds {
        let Some(winner) = winner_team.as_deref() else {
            continue;
        };
        if winner != "CT" && winner != "T" {
            continue;
        }
        decided = true;
        decided_rounds += 1;
        let mut votes_a = 0i64;
        let mut votes_b = 0i64;
        for (steam_id, team) in players {
            if team != winner {
                continue;
            }
            match lineups.get(steam_id).copied() {
                Some("A") => votes_a += 1,
                Some("B") => votes_b += 1,
                _ => {}
            }
        }
        let winner_lineup = if votes_a > votes_b {
            "A"
        } else if votes_b > votes_a {
            "B"
        } else if winner == "CT" {
            "A"
        } else {
            "B"
        };
        if winner_lineup == "A" {
            score_a += 1;
        } else {
            score_b += 1;
        }
    }

    Ok(MatchRoundContext {
        scores: decided.then_some((score_a, score_b)),
        initial_teams,
        decided_rounds: (!rounds.is_empty()).then_some(decided_rounds),
    })
}

fn player_result(score_a: i64, score_b: i64, initial_team: &str) -> &'static str {
    let (mine, opponent) = if initial_team == "CT" {
        (score_a, score_b)
    } else {
        (score_b, score_a)
    };
    if mine > opponent {
        "W"
    } else if mine < opponent {
        "L"
    } else {
        "D"
    }
}

fn apply_scores(value: &mut Value, scores: Option<(i64, i64)>) {
    if let (Some((score_a, score_b)), Some(object)) = (scores, value.as_object_mut()) {
        object.insert("teamAScore".into(), score_a.into());
        object.insert("teamBScore".into(), score_b.into());
    }
}

fn apply_rounds_played(value: &mut Value, context: &MatchRoundContext) {
    let stored = value.get("roundsPlayed").and_then(Value::as_i64);
    let rounds = context.decided_rounds.or(stored).unwrap_or(0);
    if let Some(object) = value.as_object_mut() {
        object.insert("roundsPlayed".into(), rounds.into());
    }
}

fn effective_rounds_sql(db: &Connection, alias: &str) -> Result<String, String> {
    if !has_table(db, "rounds")? {
        return Ok(format!("COALESCE({alias}.rounds_played, 0)"));
    }
    Ok(format!(
        "CASE WHEN EXISTS (SELECT 1 FROM rounds r WHERE r.match_id = {alias}.match_id)
         THEN (SELECT COUNT(*) FROM rounds r WHERE r.match_id = {alias}.match_id AND r.winner_team IN ('CT', 'T'))
         ELSE COALESCE({alias}.rounds_played, 0) END"
    ))
}

fn camel_case(name: &str) -> String {
    let mut result = String::with_capacity(name.len());
    let mut uppercase = false;
    for character in name.chars() {
        if character == '_' {
            uppercase = true;
        } else if uppercase {
            result.extend(character.to_uppercase());
            uppercase = false;
        } else {
            result.push(character);
        }
    }
    result
}

fn sqlite_value(value: ValueRef<'_>) -> Value {
    match value {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(value) => value.into(),
        ValueRef::Real(value) => value.into(),
        ValueRef::Text(value) => String::from_utf8_lossy(value).into_owned().into(),
        ValueRef::Blob(value) => String::from_utf8_lossy(value).into_owned().into(),
    }
}

fn mapped_row(row: &Row<'_>) -> rusqlite::Result<Value> {
    let mut object = Map::new();
    let reference = row.as_ref();
    for index in 0..reference.column_count() {
        object.insert(
            camel_case(reference.column_name(index)?),
            sqlite_value(row.get_ref(index)?),
        );
    }
    Ok(Value::Object(object))
}

fn query(db: &Connection, sql: &str, parameters: &[&dyn rusqlite::ToSql]) -> ApiResult {
    let mut statement = db.prepare(sql).map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(parameters, mapped_row)
        .map_err(|error| error.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map(Value::Array)
        .map_err(|error| error.to_string())
}

fn rows(value: Value) -> Vec<Value> {
    value.as_array().cloned().unwrap_or_default()
}

fn booleans(value: &mut Value, keys: &[&str]) {
    let Some(object) = value.as_object_mut() else {
        return;
    };
    for key in keys {
        if let Some(number) = object.get(*key).and_then(Value::as_i64) {
            object.insert((*key).into(), Value::Bool(number != 0));
        }
    }
}

pub fn overview(path: &Path) -> ApiResult {
    let db = open_db(path)?;
    let mode_filter = if has_column(&db, "matches", "mode_family")? {
        "AND m.mode_family = 'competitive'"
    } else {
        ""
    };
    let rounds_sql = effective_rounds_sql(&db, "m")?;
    let count: i64 = db
        .query_row(
            &format!(
                "SELECT COUNT(*) FROM matches m WHERE status = 'completed' {mode_filter}
                 AND EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id = m.match_id)"
            ),
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    let players = query(
        &db,
        &format!(
            "SELECT mp.steam_id, MAX(mp.name) AS name, COUNT(DISTINCT mp.match_id) AS matches,
                    SUM(mp.total_kills) AS kills, SUM(mp.total_deaths) AS deaths,
                    SUM(mp.total_assists) AS assists, SUM(mp.total_damage) AS damage,
                    SUM(mp.total_headshot_kills) AS headshots, SUM(mp.kast_rounds) AS kast_rounds,
                    SUM(mp.trade_kills) AS trade_kills, SUM(mp.multikill_2) AS multikill_2,
                    SUM(mp.multikill_3) AS multikill_3, SUM(mp.multikill_4) AS multikill_4,
                    SUM(mp.multikill_5) AS multikill_5, SUM(mp.clutch_attempts) AS clutch_attempts,
                    SUM(mp.clutches_won) AS clutches_won, SUM({rounds_sql}) AS total_rounds
             FROM match_players mp JOIN matches m ON m.match_id = mp.match_id
             WHERE mp.is_bot = 0 AND m.status = 'completed' {mode_filter}
             GROUP BY mp.steam_id"
        ),
        &[],
    )?;
    Ok(json!({ "matchCount": count, "players": players }))
}

pub fn matches(path: &Path) -> ApiResult {
    let db = open_db(path)?;
    let fixed = if has_column(&db, "matches", "team_a_score")? {
        "team_a_score, team_b_score"
    } else {
        "0 AS team_a_score, 0 AS team_b_score"
    };
    let mode = if has_column(&db, "matches", "mode_family")? {
        "mode_family, ruleset, game_type, game_mode, duration_seconds"
    } else {
        "'competitive' AS mode_family, 'round_based' AS ruleset, 0 AS game_type, 1 AS game_mode, 0 AS duration_seconds"
    };
    let mut result = query(
        &db,
        &format!(
            "SELECT match_id, map, started_at, ended_at, end_reason, rounds_played,
                    ct_score, t_score, {fixed}, {mode}, status
             FROM matches m WHERE status = 'completed'
               AND EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id = m.match_id)
             ORDER BY started_at DESC"
        ),
        &[],
    )?;
    if let Some(rows) = result.as_array_mut() {
        for row in rows {
            let Some(match_id) = row.get("matchId").and_then(Value::as_i64) else {
                continue;
            };
            let context = compute_match_round_context(&db, match_id)?;
            apply_scores(row, context.scores);
            apply_rounds_played(row, &context);
        }
    }
    Ok(result)
}

pub fn matches_with_stats(path: &Path, steam_id: Option<&str>) -> ApiResult {
    let db = open_db(path)?;
    let fixed = if has_column(&db, "matches", "team_a_score")? {
        "m.team_a_score, m.team_b_score"
    } else {
        "0 AS team_a_score, 0 AS team_b_score"
    };
    let mode = if has_column(&db, "matches", "mode_family")? {
        "m.mode_family, m.ruleset, m.game_type, m.game_mode, m.duration_seconds"
    } else {
        "'competitive' AS mode_family, 'round_based' AS ruleset, 0 AS game_type, 1 AS game_mode, 0 AS duration_seconds"
    };
    let dm_spawn = if has_column(&db, "match_players", "dm_spawn_count")? {
        "COALESCE(mp.dm_spawn_count, 0)"
    } else {
        "0"
    };
    let dm_streak = if has_column(&db, "match_players", "dm_max_kill_streak")? {
        "COALESCE(mp.dm_max_kill_streak, 0)"
    } else {
        "0"
    };
    let steam_filter = if steam_id.is_some() {
        "AND (mp.steam_id = ? OR mp.match_id IS NULL)"
    } else {
        ""
    };
    let sql = format!(
        "SELECT m.match_id, m.map, m.started_at, m.ended_at, m.end_reason,
                m.rounds_played, m.ct_score, m.t_score, {fixed}, {mode}, m.status,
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
                {dm_spawn} AS player_dm_spawn_count,
                {dm_streak} AS player_dm_max_kill_streak
         FROM matches m
         LEFT JOIN match_players mp ON m.match_id = mp.match_id AND mp.is_bot = 0
         WHERE m.status = 'completed' {steam_filter}
         ORDER BY m.started_at DESC"
    );
    let mut result = if let Some(id) = steam_id {
        let id = id.to_string();
        query(&db, &sql, &[&id])?
    } else {
        query(&db, &sql, &[])?
    };

    if let Some(rows) = result.as_array_mut() {
        for row in rows {
            let Some(match_id) = row.get("matchId").and_then(Value::as_i64) else {
                continue;
            };
            let player_steam_id = row
                .get("playerSteamId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let player_team = row
                .get("playerTeam")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let mode_family = row
                .get("modeFamily")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let context = compute_match_round_context(&db, match_id)?;
            let initial_team = context
                .initial_teams
                .get(&player_steam_id)
                .cloned()
                .unwrap_or(player_team);
            let result_value = if !player_steam_id.is_empty() && mode_family != "deathmatch" {
                context
                    .scores
                    .map(|(score_a, score_b)| {
                        Value::String(player_result(score_a, score_b, &initial_team).to_string())
                    })
                    .unwrap_or(Value::Null)
            } else {
                Value::Null
            };
            apply_scores(row, context.scores);
            apply_rounds_played(row, &context);
            if let Some(object) = row.as_object_mut() {
                object.insert("playerInitialTeam".into(), initial_team.into());
                object.insert("result".into(), result_value);
                object.remove("playerSteamId");
            }
        }
    }

    Ok(result)
}

pub fn match_detail(path: &Path, match_id: i64) -> ApiResult {
    let db = open_db(path)?;
    let match_fixed = if has_column(&db, "matches", "team_a_score")? {
        "team_a_score, team_b_score"
    } else {
        "0 AS team_a_score, 0 AS team_b_score"
    };
    let round_fixed = if has_column(&db, "rounds", "team_a_score")? {
        "team_a_score, team_b_score"
    } else {
        "0 AS team_a_score, 0 AS team_b_score"
    };
    let mode = if has_column(&db, "matches", "mode_family")? {
        "mode_family, ruleset, game_type, game_mode, duration_seconds"
    } else {
        "'competitive' AS mode_family, 'round_based' AS ruleset, 0 AS game_type, 1 AS game_mode, 0 AS duration_seconds"
    };
    let mut match_rows = rows(query(
        &db,
        &format!("SELECT *, {match_fixed}, {mode} FROM matches WHERE match_id = ?"),
        &[&match_id],
    )?);
    if match_rows.is_empty() {
        return Err("Match not found".into());
    }
    let context = compute_match_round_context(&db, match_id)?;
    let rounds: Vec<Value> = rows(query(
        &db,
        &format!(
            "SELECT round_id, match_id, round_number, captured_at, source, winner_team,
                    end_reason, ct_score, t_score, {round_fixed}
             FROM rounds WHERE match_id = ? ORDER BY round_number"
        ),
        &[&match_id],
    )?)
    .into_iter()
    .filter(|round| {
        matches!(
            round.get("winnerTeam").and_then(Value::as_str),
            Some("CT") | Some("T")
        )
    })
    .collect();
    let decided_round_ids: HashSet<i64> = rounds
        .iter()
        .filter_map(|round| round.get("roundId").and_then(Value::as_i64))
        .collect();
    let mut round_players = query(
        &db,
        "SELECT rp.*, r.round_number FROM round_players rp
         JOIN rounds r ON r.round_id = rp.round_id
         WHERE rp.match_id = ? ORDER BY r.round_number, rp.steam_id",
        &[&match_id],
    )?;
    if let Some(players) = round_players.as_array_mut() {
        players.retain(|player| {
            matches!(
                player.get("roundId").and_then(Value::as_i64),
                Some(id) if decided_round_ids.contains(&id)
            )
        });
        for player in players {
            booleans(
                player,
                &[
                    "isBot",
                    "alive",
                    "kast",
                    "survived",
                    "traded",
                    "clutchAttempt",
                    "clutchWon",
                ],
            );
        }
    }
    let dm = if has_column(&db, "match_players", "dm_spawn_count")? {
        "dm_spawn_count, dm_completed_lives, dm_max_kill_streak, dm_alive_seconds, dm_longest_life_seconds"
    } else {
        "0 AS dm_spawn_count, 0 AS dm_completed_lives, 0 AS dm_max_kill_streak, 0 AS dm_alive_seconds, 0 AS dm_longest_life_seconds"
    };
    let bursts = if has_column(&db, "match_players", "dm_burst_5s_2")? {
        "dm_burst_5s_2, dm_burst_5s_3, dm_burst_5s_4, dm_burst_10s_2, dm_burst_10s_3, dm_burst_10s_4"
    } else {
        "0 AS dm_burst_5s_2, 0 AS dm_burst_5s_3, 0 AS dm_burst_5s_4, 0 AS dm_burst_10s_2, 0 AS dm_burst_10s_3, 0 AS dm_burst_10s_4"
    };
    let mut match_players = query(
        &db,
        &format!(
            "SELECT *, {dm}, {bursts} FROM match_players
             WHERE match_id = ? ORDER BY score DESC, total_damage DESC"
        ),
        &[&match_id],
    )?;
    if let Some(players) = match_players.as_array_mut() {
        for player in players {
            booleans(player, &["isBot", "alive"]);
            let steam_id = player
                .get("steamId")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let team = player
                .get("team")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let initial_team = context
                .initial_teams
                .get(&steam_id)
                .cloned()
                .unwrap_or(team);
            if let Some(object) = player.as_object_mut() {
                object.insert("initialTeam".into(), initial_team.into());
            }
        }
    }
    let deathmatch_lives = if has_table(&db, "deathmatch_lives")? {
        query(
            &db,
            "SELECT * FROM deathmatch_lives WHERE match_id = ? ORDER BY steam_id, life_index",
            &[&match_id],
        )?
    } else {
        Value::Array(Vec::new())
    };
    let mut match_value = match_rows.remove(0);
    apply_scores(&mut match_value, context.scores);
    apply_rounds_played(&mut match_value, &context);
    Ok(json!({
        "match": match_value,
        "rounds": rounds,
        "roundPlayers": round_players,
        "matchPlayers": match_players,
        "deathmatchLives": deathmatch_lives
    }))
}

pub fn player_detail(path: &Path, steam_id: &str) -> ApiResult {
    let db = open_db(path)?;
    let mode_filter = if has_column(&db, "matches", "mode_family")? {
        "AND m.mode_family = 'competitive'"
    } else {
        ""
    };
    let fixed = if has_column(&db, "matches", "team_a_score")? {
        "m.team_a_score, m.team_b_score"
    } else {
        "0 AS team_a_score, 0 AS team_b_score"
    };
    let rounds_sql = effective_rounds_sql(&db, "m")?;
    let mut player_matches = query(
        &db,
        &format!(
            "SELECT mp.*, m.map, m.started_at, m.rounds_played, m.ct_score, m.t_score, {fixed}
             FROM match_players mp JOIN matches m ON m.match_id = mp.match_id
             WHERE mp.steam_id = ? AND m.status = 'completed' {mode_filter}
             ORDER BY m.started_at DESC"
        ),
        &[&steam_id],
    )?;
    if let Some(rows) = player_matches.as_array_mut() {
        for row in rows {
            let Some(match_id) = row.get("matchId").and_then(Value::as_i64) else {
                continue;
            };
            let team = row
                .get("team")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let context = compute_match_round_context(&db, match_id)?;
            let initial_team = context
                .initial_teams
                .get(steam_id)
                .cloned()
                .unwrap_or(team);
            let result_value = context
                .scores
                .map(|(score_a, score_b)| {
                    Value::String(player_result(score_a, score_b, &initial_team).to_string())
                })
                .unwrap_or(Value::Null);
            apply_scores(row, context.scores);
            apply_rounds_played(row, &context);
            if let Some(object) = row.as_object_mut() {
                object.insert("initialTeam".into(), initial_team.into());
                object.insert("result".into(), result_value);
            }
        }
    }

    let (name, total) = {
        let player_rows = player_matches
            .as_array()
            .ok_or_else(|| "Invalid player response".to_string())?;
        if player_rows.is_empty() {
            return Err("Player not found".into());
        }
        let fields = [
            ("kills", "totalKills"),
            ("deaths", "totalDeaths"),
            ("assists", "totalAssists"),
            ("damage", "totalDamage"),
            ("headshots", "totalHeadshotKills"),
            ("rounds", "roundsPlayed"),
            ("kastRounds", "kastRounds"),
            ("tradeKills", "tradeKills"),
            ("multikill2", "multikill2"),
            ("multikill3", "multikill3"),
            ("multikill4", "multikill4"),
            ("multikill5", "multikill5"),
            ("clutchAttempts", "clutchAttempts"),
            ("clutchesWon", "clutchesWon"),
        ];
        let mut total = Map::new();
        for (output, input) in fields {
            let sum = player_rows
                .iter()
                .filter_map(|row| row.get(input).and_then(Value::as_i64))
                .sum::<i64>();
            total.insert(output.into(), sum.into());
        }
        let name = player_rows[0]
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        (name, total)
    };

    let map_stats = query(
        &db,
        &format!(
            "SELECT m.map, COUNT(*) AS matches, SUM(mp.total_kills) AS kills,
                    SUM(mp.total_deaths) AS deaths, SUM(mp.total_assists) AS assists,
                    SUM(mp.total_damage) AS damage, SUM(mp.total_headshot_kills) AS headshots,
                    SUM({rounds_sql}) AS rounds, SUM(mp.kast_rounds) AS kast_rounds,
                    SUM(mp.trade_kills) AS trade_kills, SUM(mp.multikill_2) AS multikill_2,
                    SUM(mp.multikill_3) AS multikill_3, SUM(mp.multikill_4) AS multikill_4,
                    SUM(mp.multikill_5) AS multikill_5, SUM(mp.clutch_attempts) AS clutch_attempts,
                    SUM(mp.clutches_won) AS clutches_won
             FROM match_players mp JOIN matches m ON m.match_id = mp.match_id
             WHERE mp.steam_id = ? AND m.status = 'completed' {mode_filter}
             GROUP BY m.map ORDER BY matches DESC"
        ),
        &[&steam_id],
    )?;
    Ok(json!({
        "steamId": steam_id,
        "name": name,
        "total": total,
        "matches": player_matches,
        "mapStats": map_stats
    }))
}

pub fn dm_overview(path: &Path, steam_id: &str) -> ApiResult {
    let db = open_db(path)?;
    let mode_filter = if has_column(&db, "matches", "mode_family")? {
        "AND m.mode_family = 'deathmatch'"
    } else {
        "AND 0"
    };
    let duration = if has_column(&db, "matches", "duration_seconds")? {
        "m.duration_seconds"
    } else {
        "0"
    };
    let ruleset = if has_column(&db, "matches", "ruleset")? {
        "m.ruleset"
    } else {
        "'respawn'"
    };
    let has_spawn = has_column(&db, "match_players", "dm_spawn_count")?;
    let has_alive = has_column(&db, "match_players", "dm_alive_seconds")?;
    let has_streak = has_column(&db, "match_players", "dm_max_kill_streak")?;
    let has_longest = has_column(&db, "match_players", "dm_longest_life_seconds")?;
    let has_bursts = has_column(&db, "match_players", "dm_burst_5s_2")?;
    let spawn = if has_spawn {
        "COALESCE(SUM(mp.dm_spawn_count), 0)"
    } else {
        "0"
    };
    let alive = if has_alive {
        "COALESCE(SUM(mp.dm_alive_seconds), 0)"
    } else {
        "0"
    };
    let max_streak = if has_streak {
        "COALESCE(MAX(mp.dm_max_kill_streak), 0)"
    } else {
        "0"
    };
    let max_longest = if has_longest {
        "COALESCE(MAX(mp.dm_longest_life_seconds), 0)"
    } else {
        "0"
    };
    let burst = |column: &str| {
        if has_bursts {
            format!("COALESCE(SUM(mp.{column}), 0)")
        } else {
            "0".to_string()
        }
    };
    let steam_id_value = steam_id.to_string();

    let total_rows = query(
        &db,
        &format!(
            "SELECT COUNT(*) AS session_count,
                    COALESCE(SUM(mp.total_kills), 0) AS total_kills,
                    COALESCE(SUM(mp.total_deaths), 0) AS total_deaths,
                    COALESCE(SUM(mp.total_damage), 0) AS total_damage,
                    COALESCE(SUM(mp.total_headshot_kills), 0) AS total_headshots,
                    COALESCE(SUM(mp.score), 0) AS total_score,
                    {spawn} AS total_spawns,
                    {alive} AS total_alive_sec,
                    COALESCE(SUM({duration}), 0) AS total_session_sec,
                    {max_streak} AS max_streak,
                    {max_longest} AS max_longest_life,
                    {} AS total_burst5_2,
                    {} AS total_burst5_3,
                    {} AS total_burst5_4,
                    {} AS total_burst10_2,
                    {} AS total_burst10_3,
                    {} AS total_burst10_4
             FROM match_players mp
             JOIN matches m ON mp.match_id = m.match_id
             WHERE mp.steam_id = ? AND m.status = 'completed' {mode_filter}",
            burst("dm_burst_5s_2"),
            burst("dm_burst_5s_3"),
            burst("dm_burst_5s_4"),
            burst("dm_burst_10s_2"),
            burst("dm_burst_10s_3"),
            burst("dm_burst_10s_4"),
        ),
        &[&steam_id_value],
    )?;
    let empty_total = json!({
        "sessionCount": 0, "totalKills": 0, "totalDeaths": 0, "totalDamage": 0,
        "totalHeadshots": 0, "totalScore": 0, "totalSpawns": 0, "totalAliveSec": 0,
        "totalSessionSec": 0, "maxStreak": 0, "maxLongestLife": 0,
        "totalBurst5_2": 0, "totalBurst5_3": 0, "totalBurst5_4": 0,
        "totalBurst10_2": 0, "totalBurst10_3": 0, "totalBurst10_4": 0
    });
    let total = total_rows
        .as_array()
        .and_then(|rows| rows.first())
        .cloned()
        .unwrap_or(empty_total);

    let per_map = query(
        &db,
        &format!(
            "SELECT m.map AS map, COUNT(*) AS sessions,
                    AVG(1.0 * mp.total_kills / MAX({duration}, 1) * 60) AS avg_kpm,
                    AVG(1.0 * mp.total_damage / MAX({duration}, 1) * 60) AS avg_dpm,
                    AVG(1.0 * mp.total_kills / MAX(mp.total_deaths, 1)) AS avg_kd,
                    {} AS max_streak
             FROM match_players mp
             JOIN matches m ON mp.match_id = m.match_id
             WHERE mp.steam_id = ? AND m.status = 'completed' {mode_filter}
             GROUP BY m.map
             ORDER BY sessions DESC",
            if has_streak {
                "COALESCE(MAX(mp.dm_max_kill_streak), 0)"
            } else {
                "0"
            }
        ),
        &[&steam_id_value],
    )?;

    let sessions = query(
        &db,
        &format!(
            "SELECT m.match_id AS match_id, m.map AS map, {ruleset} AS ruleset,
                    mp.total_kills AS kills, mp.total_deaths AS deaths,
                    mp.total_damage AS damage, mp.score AS score,
                    1.0 * mp.total_kills / MAX({duration}, 1) * 60 AS kpm,
                    1.0 * mp.total_damage / MAX({duration}, 1) * 60 AS dpm,
                    1.0 * mp.total_kills / MAX(mp.total_deaths, 1) AS kd,
                    1.0 * mp.total_headshot_kills / MAX(mp.total_kills, 1) * 100 AS headshot_pct,
                    {} AS streak,
                    {duration} AS duration_seconds, m.started_at AS started_at
             FROM match_players mp
             JOIN matches m ON mp.match_id = m.match_id
             WHERE mp.steam_id = ? AND m.status = 'completed' {mode_filter}
             ORDER BY m.started_at DESC",
            if has_streak {
                "COALESCE(mp.dm_max_kill_streak, 0)"
            } else {
                "0"
            }
        ),
        &[&steam_id_value],
    )?;

    Ok(json!({
        "sessionCount": total.get("sessionCount").cloned().unwrap_or(json!(0)),
        "totalKills": total.get("totalKills").cloned().unwrap_or(json!(0)),
        "totalDeaths": total.get("totalDeaths").cloned().unwrap_or(json!(0)),
        "totalDamage": total.get("totalDamage").cloned().unwrap_or(json!(0)),
        "totalHeadshots": total.get("totalHeadshots").cloned().unwrap_or(json!(0)),
        "totalScore": total.get("totalScore").cloned().unwrap_or(json!(0)),
        "totalSpawns": total.get("totalSpawns").cloned().unwrap_or(json!(0)),
        "totalAliveSec": total.get("totalAliveSec").cloned().unwrap_or(json!(0)),
        "totalSessionSec": total.get("totalSessionSec").cloned().unwrap_or(json!(0)),
        "maxStreak": total.get("maxStreak").cloned().unwrap_or(json!(0)),
        "maxLongestLife": total.get("maxLongestLife").cloned().unwrap_or(json!(0)),
        "totalBurst5_2": total.get("totalBurst5_2").cloned().unwrap_or(json!(0)),
        "totalBurst5_3": total.get("totalBurst5_3").cloned().unwrap_or(json!(0)),
        "totalBurst5_4": total.get("totalBurst5_4").cloned().unwrap_or(json!(0)),
        "totalBurst10_2": total.get("totalBurst10_2").cloned().unwrap_or(json!(0)),
        "totalBurst10_3": total.get("totalBurst10_3").cloned().unwrap_or(json!(0)),
        "totalBurst10_4": total.get("totalBurst10_4").cloned().unwrap_or(json!(0)),
        "perMap": per_map,
        "sessions": sessions
    }))
}

pub fn delete_matches(path: &Path, match_ids: Vec<i64>) -> Result<usize, String> {
    if match_ids.is_empty() {
        return Err("No match IDs provided for deletion".into());
    }
    if match_ids.iter().any(|id| *id <= 0) {
        return Err("Invalid match IDs".into());
    }

    let db = open_db_writable(path)?;
    db.execute_batch("PRAGMA foreign_keys = ON")
        .map_err(|error| error.to_string())?;
    let placeholders: Vec<String> = (1..=match_ids.len())
        .map(|index| format!("?{index}"))
        .collect();
    let in_clause = placeholders.join(",");
    let tx = db
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    let mut deleted = 0usize;
    for table in [
        "deathmatch_lives",
        "round_players",
        "rounds",
        "match_players",
        "matches",
    ] {
        if !has_table(&db, table)? {
            continue;
        }
        let changed = tx
            .execute(
                &format!("DELETE FROM {table} WHERE match_id IN ({in_clause})"),
                rusqlite::params_from_iter(match_ids.iter()),
            )
            .map_err(|error| format!("Delete {table} failed: {error}"))?;
        if table == "matches" {
            deleted = changed;
        }
    }
    tx.commit().map_err(|error| error.to_string())?;
    Ok(deleted)
}
