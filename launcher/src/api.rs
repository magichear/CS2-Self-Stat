use std::path::Path;

use rusqlite::{Connection, Row, types::ValueRef};
use serde_json::{Map, Value, json};

type ApiResult = Result<Value, String>;

fn open_db(path: &Path) -> Result<Connection, String> {
    Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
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
                    SUM(mp.clutches_won) AS clutches_won, SUM(m.rounds_played) AS total_rounds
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
    query(
        &db,
        &format!(
            "SELECT match_id, map, started_at, ended_at, end_reason, rounds_played,
                    ct_score, t_score, {fixed}, {mode}, status
             FROM matches m WHERE status = 'completed'
               AND EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id = m.match_id)
             ORDER BY started_at DESC"
        ),
        &[],
    )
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
    let rounds = query(
        &db,
        &format!(
            "SELECT round_id, match_id, round_number, captured_at, source, winner_team,
                    end_reason, ct_score, t_score, {round_fixed}
             FROM rounds WHERE match_id = ? ORDER BY round_number"
        ),
        &[&match_id],
    )?;
    let mut round_players = query(
        &db,
        "SELECT rp.*, r.round_number FROM round_players rp
         JOIN rounds r ON r.round_id = rp.round_id
         WHERE rp.match_id = ? ORDER BY r.round_number, rp.steam_id",
        &[&match_id],
    )?;
    if let Some(players) = round_players.as_array_mut() {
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
    Ok(json!({
        "match": match_rows.remove(0),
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
    let player_matches = query(
        &db,
        &format!(
            "SELECT mp.*, m.map, m.started_at, m.rounds_played, m.ct_score, m.t_score
             FROM match_players mp JOIN matches m ON m.match_id = mp.match_id
             WHERE mp.steam_id = ? AND m.status = 'completed' {mode_filter}
             ORDER BY m.started_at DESC"
        ),
        &[&steam_id],
    )?;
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
    let map_stats = query(
        &db,
        &format!(
            "SELECT m.map, COUNT(*) AS matches, SUM(mp.total_kills) AS kills,
                    SUM(mp.total_deaths) AS deaths, SUM(mp.total_assists) AS assists,
                    SUM(mp.total_damage) AS damage, SUM(mp.total_headshot_kills) AS headshots,
                    SUM(m.rounds_played) AS rounds, SUM(mp.kast_rounds) AS kast_rounds,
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
    let name = player_rows[0]
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or_default();
    Ok(json!({
        "steamId": steam_id,
        "name": name,
        "total": total,
        "matches": player_matches,
        "mapStats": map_stats
    }))
}
