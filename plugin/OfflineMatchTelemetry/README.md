# OfflineMatchTelemetry

CounterStrikeSharp 独立插件。它在 CS2 离线/人机对局中采集每回合所有玩家的 K/D/A、伤害、爆头等数据，并直接写入插件目录下的 SQLite 数据库 `telemetry.db`。

`CS2SSFrontend` 可读取并维护此数据库中的派生统计；插件只负责插入原始对局数据，不依赖前端实现。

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
| `ct_score` / `t_score` | 最终阵营比分；轮询兜底时可能为 `0` |
| `status` | `in_progress` 或 `completed` |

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

### `round_players`

每个回合每名 T/CT 玩家一行，通过 `round_id` 与 `match_id` 关联。字段包含玩家标识与显示名、队伍、Bot 标记、存活/血量、回合 K/D/A/Damage/爆头击杀、累计 K/D/Damage、计分板得分及金钱。

`steam_id` 在单局内用于识别同一玩家；启用 BotHider 时它可能是伪造值。

### `match_players`

每场每名玩家一行，通过 `match_id` 外键关联 `matches`。它保存比赛结束时的最终累计 K/D/A、Damage、爆头击杀、得分、金钱以及最终存活/血量状态，对应原 JSONL 结束行的玩家汇总数据。

## 采集策略

- 优先使用 `EventRoundStart` / `EventRoundEnd`，可记录回合胜方、结束原因和比分。
- 游戏环境未回调回合事件时，每约一秒轮询 `TotalRoundsPlayed` 作为兜底，仍采集 K/D/A、伤害和玩家快照；同时从 `CCSGameRules.RoundEndWinnerTeam` 与 `RoundEndReason` 读取上一回合胜方与结束原因，比分自动累计。
- `OnMapStart` 收到空白地图名或 CounterStrikeSharp 的 `"<empty>"` 占位值时直接忽略：不记录日志、不重置状态、不创建或结束比赛。
- 一局结束时更新 `matches` 的结束时间、最终比分、回合数及状态；已写入的回合与玩家数据通过外键关联到该单局。

## 安装与构建

```cmd
make.bat build      # Debug 构建
make.bat publish    # Release 发布并生成 stage/ 部署目录
make.bat clean      # 删除 bin、obj、stage
```

执行 `make.bat publish` 后，将 `stage/` 中的内容复制到 CS2 根目录。发布目录包含 SQLite 所需的 `Microsoft.Data.Sqlite` 与 `SQLitePCLRaw` 运行时依赖，不能只复制插件 DLL。

运行时数据库位于：

```text
%USERPROFILE%\Documents\CS2SS\telemetry.db
```
