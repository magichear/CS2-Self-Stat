using CounterStrikeSharp.API;
using CounterStrikeSharp.API.Core;
using CounterStrikeSharp.API.Modules.Utils;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging;
using System.Runtime.InteropServices;

namespace OfflineMatchTelemetry;

public class OfflineMatchTelemetryPlugin : BasePlugin
{
    private const int PollInterval = 64;
    private string _databasePath = "";
    private IntPtr _sqliteNativeLibrary;
    private int _currentMatchId;
    private string _matchMap = "";
    private int _round;
    private int _lastObservedRounds = -1;
    private int _lastWrittenRound = -1;
    private int _tickCounter;
    private int _ctScore;
    private int _tScore;
    private bool _matchActive;
    private DateTimeOffset _matchStartedAt;
    private readonly Dictionary<string, PrevStat> _prev = new();
    private List<PlayerSnapshot> _lastPlayers = [];

    public override string ModuleName => "OfflineMatchTelemetry";
    public override string ModuleVersion => "0.4.0";
    public override string ModuleAuthor => "CS2-Self-Stat";
    public override string ModuleDescription => "Offline bot match SQLite telemetry exporter";

    public override void Load(bool hotReload)
    {
        var pluginDir = Path.GetDirectoryName(GetType().Assembly.Location)
            ?? ModuleDirectory ?? Directory.GetCurrentDirectory();

        var docsDir = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        var dataDir = Path.Combine(docsDir, "CS2SS");
        Directory.CreateDirectory(dataDir);
        _databasePath = Path.Combine(dataDir, "telemetry.db");

        _sqliteNativeLibrary = NativeLibrary.Load(Path.Combine(pluginDir, "e_sqlite3.dll"));
        InitializeDatabases();
        Log("Database: {Database}", _databasePath);
        RegisterEventHandler<EventRoundStart>(OnRoundStart);
        RegisterEventHandler<EventRoundEnd>(OnRoundEnd);
        RegisterListener<Listeners.OnMapStart>(OnMapStart);
        RegisterListener<Listeners.OnMapEnd>(OnMapEnd);
        RegisterListener<Listeners.OnTick>(OnTick);
    }

    private void OnMapStart(string mapName)
    {
        if (!IsValidMap(mapName)) return;

        if (_matchActive) FinalizeMatch("MAP_CHANGED");
        ResetMatchState();
        Log("Map start: {Map}", mapName);
    }

    private HookResult OnRoundStart(EventRoundStart @event, GameEventInfo info)
    {
        try
        {
            BeginMatch();
            _round = GetTotalRoundsPlayed();
            _lastObservedRounds = _round;
            SnapshotBase();
        }
        catch (Exception ex)
        {
            Logger.LogError(ex, "[OMT] RoundStart error");
        }
        return HookResult.Continue;
    }

    private HookResult OnRoundEnd(EventRoundEnd @event, GameEventInfo info)
    {
        try
        {
            if (_matchActive) WriteRoundSummary(_round, Team(@event.Winner), @event.Reason, "event");
        }
        catch (Exception ex)
        {
            Logger.LogError(ex, "[OMT] RoundEnd error");
        }
        return HookResult.Continue;
    }

    private void OnTick()
    {
        if (++_tickCounter < PollInterval) return;
        _tickCounter = 0;

        try
        {
            var roundsPlayed = GetTotalRoundsPlayed();
            if (_lastObservedRounds == roundsPlayed) return;

            var gameRules = GetGameRules();
            BeginMatch();
            if (_lastObservedRounds >= 0)
            {
                var completedRound = roundsPlayed - 1;
                if (completedRound >= 0 && completedRound > _lastWrittenRound)
                    WriteRoundSummary(completedRound,
                        Team(gameRules?.RoundEndWinnerTeam ?? 0),
                        gameRules?.RoundEndReason, "poll");
            }

            _lastObservedRounds = roundsPlayed;
            _round = roundsPlayed;
            SnapshotBase();
        }
        catch (Exception ex)
        {
            Logger.LogError(ex, "[OMT] Poll error");
        }
    }

    private void OnMapEnd()
    {
        if (!_matchActive) return;

        try
        {
            var gameRules = GetGameRules();
            var lastRound = GetTotalRoundsPlayed() - 1;
            if (lastRound >= 0 && lastRound > _lastWrittenRound)
                WriteRoundSummary(lastRound,
                    Team(gameRules?.RoundEndWinnerTeam ?? 0),
                    gameRules?.RoundEndReason, "poll");
            FinalizeMatch("MAP_END");
        }
        catch (Exception ex)
        {
            Logger.LogError(ex, "[OMT] MapEnd error");
        }
        finally
        {
            ResetMatchState();
        }
    }

    private void BeginMatch()
    {
        if (_matchActive || !IsValidMap(Server.MapName)) return;

        _matchStartedAt = DateTimeOffset.UtcNow;
        _matchMap = Server.MapName;
        _currentMatchId = InsertMatch(_matchStartedAt);
        _matchActive = true;
        _ctScore = 0;
        _tScore = 0;
        _round = 0;
        _prev.Clear();
        Log("Match {MatchId} started on {Map}", _currentMatchId, Server.MapName);
    }

    private void FinalizeMatch(string endReason)
    {
        if (!_matchActive) return;

        var players = CapturePlayers();
        if (players.Count == 0) players = _lastPlayers;
        using var connection = OpenConnection();
        using var transaction = connection.BeginTransaction();
        try
        {
            using var command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = """
                UPDATE matches
                SET rounds_played = $roundsPlayed, ended_at = $endedAt, end_reason = $endReason,
                    ct_score = $ctScore, t_score = $tScore, status = 'completed'
                WHERE match_id = $matchId;
                """;
            command.Parameters.AddWithValue("$roundsPlayed", CompletedRounds());
            command.Parameters.AddWithValue("$endedAt", DateTimeOffset.UtcNow.ToString("O"));
            command.Parameters.AddWithValue("$endReason", endReason);
            command.Parameters.AddWithValue("$ctScore", _ctScore);
            command.Parameters.AddWithValue("$tScore", _tScore);
            command.Parameters.AddWithValue("$matchId", _currentMatchId);
            command.ExecuteNonQuery();

            foreach (var player in players)
            {
                using var playerCommand = connection.CreateCommand();
                playerCommand.Transaction = transaction;
                playerCommand.CommandText = """
                    INSERT INTO match_players (
                        match_id, steam_id, name, team, is_bot, alive, health, total_kills, total_deaths,
                        total_assists, total_damage, total_headshot_kills, score, money)
                    VALUES (
                        $matchId, $steamId, $name, $team, $isBot, $alive, $health, $totalKills, $totalDeaths,
                        $totalAssists, $totalDamage, $totalHeadshotKills, $score, $money)
                    ON CONFLICT (match_id, steam_id) DO UPDATE SET
                        name = excluded.name, team = excluded.team, is_bot = excluded.is_bot,
                        alive = excluded.alive, health = excluded.health, total_kills = excluded.total_kills,
                        total_deaths = excluded.total_deaths, total_assists = excluded.total_assists,
                        total_damage = excluded.total_damage, total_headshot_kills = excluded.total_headshot_kills,
                        score = excluded.score, money = excluded.money;
                    """;
                playerCommand.Parameters.AddWithValue("$matchId", _currentMatchId);
                playerCommand.Parameters.AddWithValue("$steamId", player.SteamId);
                playerCommand.Parameters.AddWithValue("$name", player.Name);
                playerCommand.Parameters.AddWithValue("$team", player.Team);
                playerCommand.Parameters.AddWithValue("$isBot", player.IsBot);
                playerCommand.Parameters.AddWithValue("$alive", player.Alive);
                playerCommand.Parameters.AddWithValue("$health", player.Health);
                playerCommand.Parameters.AddWithValue("$totalKills", player.TotalKills);
                playerCommand.Parameters.AddWithValue("$totalDeaths", player.TotalDeaths);
                playerCommand.Parameters.AddWithValue("$totalAssists", player.TotalAssists);
                playerCommand.Parameters.AddWithValue("$totalDamage", player.TotalDamage);
                playerCommand.Parameters.AddWithValue("$totalHeadshotKills", player.TotalHeadshotKills);
                playerCommand.Parameters.AddWithValue("$score", player.Score);
                playerCommand.Parameters.AddWithValue("$money", player.Money);
                playerCommand.ExecuteNonQuery();
            }
            transaction.Commit();
        }
        catch
        {
            transaction.Rollback();
            throw;
        }
        Log("Match {MatchId} ended: {Map} reason={Reason}", _currentMatchId, _matchMap, endReason);
    }

    private void WriteRoundSummary(int round, string? winner, int? endReason, string source)
    {
        if (round <= _lastWrittenRound) return;
        if (winner == "CT") _ctScore++;
        if (winner == "T") _tScore++;

        var players = CapturePlayers();
        using var connection = OpenConnection();
        using var transaction = connection.BeginTransaction();
        try
        {
            using var roundCommand = connection.CreateCommand();
            roundCommand.Transaction = transaction;
            roundCommand.CommandText = """
                INSERT INTO rounds (match_id, round_number, captured_at, source, winner_team, end_reason, ct_score, t_score)
                VALUES ($matchId, $roundNumber, $capturedAt, $source, $winnerTeam, $endReason, $ctScore, $tScore);
                SELECT last_insert_rowid();
                """;
            roundCommand.Parameters.AddWithValue("$matchId", _currentMatchId);
            roundCommand.Parameters.AddWithValue("$roundNumber", round);
            roundCommand.Parameters.AddWithValue("$capturedAt", DateTimeOffset.UtcNow.ToString("O"));
            roundCommand.Parameters.AddWithValue("$source", source);
            roundCommand.Parameters.AddWithValue("$winnerTeam", (object?)winner ?? DBNull.Value);
            roundCommand.Parameters.AddWithValue("$endReason", (object?)endReason ?? DBNull.Value);
            roundCommand.Parameters.AddWithValue("$ctScore", _ctScore);
            roundCommand.Parameters.AddWithValue("$tScore", _tScore);
            var roundId = Convert.ToInt64(roundCommand.ExecuteScalar());

            foreach (var player in players)
            {
                using var playerCommand = connection.CreateCommand();
                playerCommand.Transaction = transaction;
                playerCommand.CommandText = """
                    INSERT INTO round_players (
                        round_id, match_id, steam_id, name, team, is_bot, alive, health, kills, deaths, assists,
                        damage, headshot_kills, total_kills, total_deaths, total_damage, score, money)
                    VALUES (
                        $roundId, $matchId, $steamId, $name, $team, $isBot, $alive, $health, $kills, $deaths, $assists,
                        $damage, $headshotKills, $totalKills, $totalDeaths, $totalDamage, $score, $money);
                    """;
                playerCommand.Parameters.AddWithValue("$roundId", roundId);
                playerCommand.Parameters.AddWithValue("$matchId", _currentMatchId);
                playerCommand.Parameters.AddWithValue("$steamId", player.SteamId);
                playerCommand.Parameters.AddWithValue("$name", player.Name);
                playerCommand.Parameters.AddWithValue("$team", player.Team);
                playerCommand.Parameters.AddWithValue("$isBot", player.IsBot);
                playerCommand.Parameters.AddWithValue("$alive", player.Alive);
                playerCommand.Parameters.AddWithValue("$health", player.Health);
                playerCommand.Parameters.AddWithValue("$kills", player.Kills);
                playerCommand.Parameters.AddWithValue("$deaths", player.Deaths);
                playerCommand.Parameters.AddWithValue("$assists", player.Assists);
                playerCommand.Parameters.AddWithValue("$damage", player.Damage);
                playerCommand.Parameters.AddWithValue("$headshotKills", player.HeadshotKills);
                playerCommand.Parameters.AddWithValue("$totalKills", player.TotalKills);
                playerCommand.Parameters.AddWithValue("$totalDeaths", player.TotalDeaths);
                playerCommand.Parameters.AddWithValue("$totalDamage", player.TotalDamage);
                playerCommand.Parameters.AddWithValue("$score", player.Score);
                playerCommand.Parameters.AddWithValue("$money", player.Money);
                playerCommand.ExecuteNonQuery();
            }
            transaction.Commit();
        }
        catch
        {
            transaction.Rollback();
            throw;
        }

        _lastWrittenRound = round;
        _lastPlayers = players;
        SnapshotBase();
        Log("Round {Round}: match={MatchId} source={Source}", round, _currentMatchId, source);
    }

    private int InsertMatch(DateTimeOffset startedAt)
    {
        using var connection = OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO matches (map, started_at, status) VALUES ($map, $startedAt, 'in_progress');
            SELECT last_insert_rowid();
            """;
        command.Parameters.AddWithValue("$map", _matchMap);
        command.Parameters.AddWithValue("$startedAt", startedAt.ToString("O"));
        return Convert.ToInt32(command.ExecuteScalar());
    }

    private void InitializeDatabases()
    {
        using var connection = OpenConnection();
        using var command = connection.CreateCommand();
        command.CommandText = """
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS matches (
                match_id INTEGER PRIMARY KEY AUTOINCREMENT,
                map TEXT NOT NULL,
                started_at TEXT NOT NULL,
                ended_at TEXT,
                end_reason TEXT,
                rounds_played INTEGER,
                ct_score INTEGER NOT NULL DEFAULT 0,
                t_score INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed'))
            );
            CREATE TABLE IF NOT EXISTS rounds (
                round_id INTEGER PRIMARY KEY AUTOINCREMENT,
                match_id INTEGER NOT NULL REFERENCES matches(match_id),
                round_number INTEGER NOT NULL,
                captured_at TEXT NOT NULL,
                source TEXT NOT NULL CHECK (source IN ('event', 'poll')),
                winner_team TEXT,
                end_reason INTEGER,
                ct_score INTEGER NOT NULL,
                t_score INTEGER NOT NULL,
                UNIQUE (match_id, round_number)
            );
            CREATE INDEX IF NOT EXISTS ix_rounds_match_id ON rounds (match_id);
            CREATE TABLE IF NOT EXISTS round_players (
                round_player_id INTEGER PRIMARY KEY AUTOINCREMENT,
                round_id INTEGER NOT NULL REFERENCES rounds(round_id),
                match_id INTEGER NOT NULL REFERENCES matches(match_id),
                steam_id TEXT NOT NULL,
                name TEXT NOT NULL,
                team TEXT NOT NULL,
                is_bot INTEGER NOT NULL,
                alive INTEGER NOT NULL,
                health INTEGER NOT NULL,
                kills INTEGER NOT NULL,
                deaths INTEGER NOT NULL,
                assists INTEGER NOT NULL,
                damage INTEGER NOT NULL,
                headshot_kills INTEGER NOT NULL,
                total_kills INTEGER NOT NULL,
                total_deaths INTEGER NOT NULL,
                total_damage INTEGER NOT NULL,
                score INTEGER NOT NULL,
                money INTEGER NOT NULL,
                UNIQUE (round_id, steam_id)
            );
            CREATE INDEX IF NOT EXISTS ix_round_players_match_id ON round_players (match_id);
            CREATE TABLE IF NOT EXISTS match_players (
                match_player_id INTEGER PRIMARY KEY AUTOINCREMENT,
                match_id INTEGER NOT NULL REFERENCES matches(match_id),
                steam_id TEXT NOT NULL,
                name TEXT NOT NULL,
                team TEXT NOT NULL,
                is_bot INTEGER NOT NULL,
                alive INTEGER NOT NULL,
                health INTEGER NOT NULL,
                total_kills INTEGER NOT NULL,
                total_deaths INTEGER NOT NULL,
                total_assists INTEGER NOT NULL,
                total_damage INTEGER NOT NULL,
                total_headshot_kills INTEGER NOT NULL,
                score INTEGER NOT NULL,
                money INTEGER NOT NULL,
                UNIQUE (match_id, steam_id)
            );
            CREATE INDEX IF NOT EXISTS ix_match_players_match_id ON match_players (match_id);
            """;
        command.ExecuteNonQuery();
    }

    private SqliteConnection OpenConnection()
    {
        var connection = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = _databasePath,
            ForeignKeys = true
        }.ToString());
        connection.Open();
        return connection;
    }

    public override void Unload(bool hotReload)
    {
        if (_sqliteNativeLibrary != IntPtr.Zero)
        {
            NativeLibrary.Free(_sqliteNativeLibrary);
            _sqliteNativeLibrary = IntPtr.Zero;
        }
    }

    private void ResetMatchState()
    {
        _matchActive = false;
        _currentMatchId = 0;
        _matchMap = "";
        _round = 0;
        _lastObservedRounds = -1;
        _lastWrittenRound = -1;
        _tickCounter = 0;
        _ctScore = 0;
        _tScore = 0;
        _prev.Clear();
        _lastPlayers = [];
    }

    private int GetTotalRoundsPlayed() => Utilities
        .FindAllEntitiesByDesignerName<CCSGameRulesProxy>("cs_gamerules")
        .FirstOrDefault()?.GameRules?.TotalRoundsPlayed ?? 0;

    private CCSGameRules? GetGameRules() => Utilities
        .FindAllEntitiesByDesignerName<CCSGameRulesProxy>("cs_gamerules")
        .FirstOrDefault()?.GameRules;

    private int CompletedRounds() => Math.Max(_lastWrittenRound + 1, Math.Max(_lastObservedRounds, GetTotalRoundsPlayed()));
    private static bool IsValidMap(string? mapName) => !string.IsNullOrWhiteSpace(mapName)
        && !string.Equals(mapName, "<empty>", StringComparison.OrdinalIgnoreCase);

    private List<PlayerSnapshot> CapturePlayers()
    {
        var players = new List<PlayerSnapshot>();
        foreach (var player in Utilities.FindAllEntitiesByDesignerName<CCSPlayerController>("cs_player_controller"))
        {
            if (!player.IsValid || player.Team is not CsTeam.Terrorist and not CsTeam.CounterTerrorist) continue;
            var stats = player.ActionTrackingServices?.MatchStats;
            var steamId = player.SteamID.ToString();
            var previous = _prev.GetValueOrDefault(steamId);
            players.Add(new(
                steamId, player.PlayerName, Team(player.Team)!, player.IsBot, player.PawnIsAlive,
                player.PlayerPawn?.Value?.Health ?? 0,
                (stats?.Kills ?? 0) - previous.Kills, (stats?.Deaths ?? 0) - previous.Deaths,
                (stats?.Assists ?? 0) - previous.Assists, (stats?.Damage ?? 0) - previous.Damage,
                (stats?.HeadShotKills ?? 0) - previous.HeadShotKills,
                stats?.Kills ?? 0, stats?.Deaths ?? 0, stats?.Assists ?? 0, stats?.Damage ?? 0,
                stats?.HeadShotKills ?? 0,
                player.Score, player.InGameMoneyServices?.Account ?? 0));
        }
        return players;
    }

    private void SnapshotBase()
    {
        _prev.Clear();
        foreach (var player in Utilities.FindAllEntitiesByDesignerName<CCSPlayerController>("cs_player_controller"))
        {
            if (!player.IsValid || player.Team is not CsTeam.Terrorist and not CsTeam.CounterTerrorist) continue;
            var stats = player.ActionTrackingServices?.MatchStats;
            _prev[player.SteamID.ToString()] = new(
                stats?.Kills ?? 0, stats?.Deaths ?? 0, stats?.Assists ?? 0,
                stats?.Damage ?? 0, stats?.HeadShotKills ?? 0);
        }
    }

    private static string? Team(int team) => Team((CsTeam)team);
    private static string? Team(CsTeam team) => team switch
    {
        CsTeam.Terrorist => "T",
        CsTeam.CounterTerrorist => "CT",
        _ => null
    };

    private void Log(string message, params object?[] arguments) => Logger.LogInformation("[OMT] " + message, arguments);
    private record struct PrevStat(int Kills, int Deaths, int Assists, int Damage, int HeadShotKills);
    private record PlayerSnapshot(
        string SteamId, string Name, string Team, bool IsBot, bool Alive, int Health,
        int Kills, int Deaths, int Assists, int Damage, int HeadshotKills,
        int TotalKills, int TotalDeaths, int TotalAssists, int TotalDamage, int TotalHeadshotKills,
        int Score, int Money);
}
