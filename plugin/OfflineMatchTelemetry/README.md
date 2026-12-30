# OfflineMatchTelemetry

CounterStrikeSharp 独立插件。它在 CS2 离线/人机对局中采集每回合所有玩家的 K/D/A、伤害、爆头、KAST、多杀和残局等数据，并写入用户文档目录下的 SQLite 数据库 `telemetry.db`。

当前插件版本为 `0.8.3`，目标框架为 `.NET 8`，验证环境使用 `CounterStrikeSharp.API 1.0.367`。支持竞技与死斗两种统计模型。

`CS2SSFrontend` 以只读方式读取此数据库并计算派生指标；插件不依赖前端实现。插件写出的 KAST、多杀、补枪和残局属于实时状态机产生的回合级衍生数据，不是原始 GameEvent 明细。

## 数据库

插件首次加载时自动在用户文档目录创建：

```text
%USERPROFILE%\Documents\CS2SS\
  telemetry.db
  telemetry.db-wal
  telemetry.db-shm
```

SQLite 的 WAL 模式允许前端在插件运行期间读取已提交数据。前端修改自己的统计、标注或缓存表时，应避免修改插件拥有的原始采集表。

### `matches`

每场比赛一行，`match_id` 是数据库全局自增主键。

| 字段 | 说明 |
|---|---|
| `match_id` | 单局主键，`rounds` 与 `round_players` 的关联键 |
| `map` | 地图名 |
| `started_at` / `ended_at` | UTC ISO 8601 起止时间 |
| `end_reason` | `MAP_END` 或 `MAP_CHANGED` |
| `rounds_played` | 引擎报告的完成回合数 |
| `ct_score` / `t_score` | CT/T 阵营分别赢得的回合数，不代表跨换边的两支队伍比分 |
| `team_a_score` / `team_b_score` | 固定队伍比分；A 为首回合 CT 队伍，B 为首回合 T 队伍，换边后身份不变 |
| `status` | `in_progress` 或 `completed` |
| `mode_family` / `ruleset` | `competitive/round_based`、`competitive/round_based_unbalanced` 或 `deathmatch/ffa|team_dm|respawn` |
| `game_type` / `game_mode` | 会话开始时读取的 CS2 模式编号 |
| `duration_seconds` | 会话持续秒数 |

### `rounds`

每个完成回合一行，通过 `match_id` 外键关联 `matches`。

| 字段 | 说明 |
|---|---|
| `round_id` | 回合主键 |
| `match_id` | 所属单局外键 |
| `round_number` | 引擎回合序号，从 0 开始 |
| `captured_at` | 快照的 UTC ISO 8601 时间 |
| `source` | `event` 为回合事件，`poll` 为轮询兜底 |
| `winner_team` | `T`、`CT` 或 `NULL` |
| `end_reason` | CS2 原始回合结束原因，或 `NULL` |
| `ct_score` / `t_score` | 截止该回合的阵营比分 |
| `team_a_score` / `team_b_score` | 截止该回合的固定队伍比分 |

### `round_players`

每个回合每名 T/CT 玩家一行，通过 `round_id` 与 `match_id` 关联。除原有快照外，事件统计字段包括：

| 字段 | 说明 |
|---|---|
| `kast` | 本回合有击杀、助攻、存活或被队友在 5 秒内补枪中的任一项 |
| `survived` / `traded` | 本回合存活 / 自己死亡后由队友在 5 秒内完成补枪 |
| `trade_kills` | 自己在队友死亡后 5 秒内击杀原击杀者的次数 |
| `event_kills` | 状态机统计的有效敌方击杀；可来自 `player_death`，当前环境主要由实体死亡与计分板增量重建 |
| `multikill` | 单回合至少 2 杀时的击杀数，否则为 0 |
| `clutch_attempt` / `clutch_won` | 是否进入并赢得 1vN |
| `clutch_size` | 进入残局时仍存活的敌人数 N |

`steam_id` 在单局内用于识别同一玩家；启用 BotHider 时它可能是伪造值。

### `match_players`

每场每名玩家一行，通过 `match_id` 外键关联 `matches`。新增 `kast_rounds`、`multikill_2` 至 `multikill_5`、`trade_kills`、`clutch_attempts` 和 `clutches_won` 汇总字段。插件会为旧数据库自动添加缺失列。

死斗专属字段：`dm_spawn_count`、`dm_completed_lives`、`dm_max_kill_streak`、`dm_alive_seconds`、`dm_longest_life_seconds`，以及 `dm_burst_5s_2/3/4`、`dm_burst_10s_2/3/4`。死斗仍使用基础累计 K/D/A、Damage、爆头和 Score，但竞技事件字段保持 0。

### `deathmatch_lives`

每条死斗生命一行，记录 `life_index`、起止时间、`end_kind`、持续秒数、击杀和伤害。正常死亡的 `end_kind` 为 `death`，会话结束时仍存活则为 `session_end`。

## 采集策略

- 注册 `EventRoundStart` / `EventRoundEnd` / `EventPlayerDeath` / `EventPlayerSpawn`；标准事件可用时优先使用。
- 游戏环境未回调回合事件时，每约一秒轮询 `TotalRoundsPlayed` 作为兜底，仍采集 K/D/A、伤害和玩家快照；同时从 `CCSGameRules.RoundEndWinnerTeam` 与 `RoundEndReason` 读取上一回合胜方与结束原因，比分自动累计。
- 游戏环境完全不回调 GameEvent 时，插件还会逐 tick 检测玩家存活状态和计分板 K/A 增量，重建死亡、击杀、助攻、KAST、多杀和残局。该路径不包含武器等只有原始事件才提供的字段。
- 实体死亡与计分板击杀可能在不同 tick 更新；插件会延迟最多 2 秒完成归因，并在回合结束时用计分板增量校准个人击杀和助攻。
- 换边时玩家队伍和复活状态会分多个 tick 更新。插件会持续同步当前队伍，并只在双方至少各有一名玩家且全部存活、阵容稳定后启用当回合残局检测；人数不等的自定义阵容会记为 `round_based_unbalanced`。
- `OnMapStart` 收到空白地图名或 CounterStrikeSharp 的 `"<empty>"` 占位值时直接忽略：不记录日志、不重置状态、不创建或结束比赛。
- 一局结束时更新 `matches` 的结束时间、最终比分、回合数及状态；已写入的回合与玩家数据通过外键关联到该单局。

## 死斗采集

- 官方死斗通过 `game_type=1`、`game_mode=2` 识别；双方死亡重生均启用时也归入重生类死斗。
- `mp_teammates_are_enemies=1` 记为 FFA；`mp_dm_teammode=1` 记为团队死斗。
- 死斗不写入伪造的 `rounds/round_players`，地图上的连续计时过程作为一个会话。
- 每 tick 跟踪死亡与复活边界，累计生命数、存活时间和每条生命内的最长连杀。
- 生命明细记录每条生命的击杀、伤害和时长；5 秒/10 秒爆发统计限定在同一条生命内。
- 地图结束前持续缓存计分板快照，即使玩家实体先于 `OnMapEnd` 销毁也能写入 `match_players`。
- KAST、补枪、残局和竞技多杀不适用于反复重生模式，因此不计算。

## 快速功能验证

插件基于验证环境使用的 `CounterStrikeSharp.API 1.0.367` 构建。进入一局后在服务端控制台执行：

```text
css_omt_status
```

命令会显示 `events`、`start`、`end`、`death`、`spawn`、`rosterReady`，以及当前追踪玩家和双方存活数。当前验证环境中标准 GameEvent 不回调，因此 `events/start/end=0` 属于已知现象；`death/spawn` 还包含实体轮询识别结果。

1. 回合开始后执行一次，确认 `tracked > 0`、`rosterReady=True`。
2. 击杀一个 Bot 后再次执行，确认 `death` 增加且对应阵营的 `alive` 减少；即使 `events` 仍为 0，也表示实体轮询兜底已经识别死亡。
3. 完成回合后确认日志出现 `Round ... source=poll` 或 `source=event`；随后查看该回合的 `round_players` 新字段。
4. 若插件存活但所有计数始终为 0，优先检查 CounterStrikeSharp 是否通过 VDF 随游戏启动、运行时版本是否与游戏版本兼容，而不是继续调整统计逻辑。

开发期可用以下 SQL 快速查看最新结果：

```sql
SELECT r.round_number, rp.name, rp.kast, rp.survived, rp.traded, rp.trade_kills,
       rp.event_kills, rp.multikill, rp.clutch_attempt, rp.clutch_won, rp.clutch_size
FROM round_players rp
JOIN rounds r ON r.round_id = rp.round_id
ORDER BY rp.round_player_id DESC
LIMIT 20;
```

## 安装与构建

```cmd
make.bat build      # Debug 构建
make.bat publish    # Release 发布并生成 stage/ 部署目录
make.bat package    # 构建插件、前端和 Rust 启动器，生成仓库根目录 CS2SS/
make.bat clean      # 删除 bin、obj、stage
```

执行 `make.bat publish` 后，将 `stage/` 中的内容复制到 CS2 根目录。发布目录包含 SQLite 所需的 `Microsoft.Data.Sqlite` 与 `SQLitePCLRaw` 运行时依赖，不能只复制插件 DLL。

运行时数据库位于：

```text
%USERPROFILE%\Documents\CS2SS\telemetry.db
```

## 许可

本项目采用 [MIT + No Capture License (MITNC-1.1)](../../LICENSE) 授权，完整条款见 [`LICENSE`](../../LICENSE)。
