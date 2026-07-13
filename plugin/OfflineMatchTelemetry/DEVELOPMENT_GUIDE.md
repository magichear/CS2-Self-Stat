# OfflineMatchTelemetry 开发指南

## 工程定位

`OfflineMatchTelemetry` 是独立的 CounterStrikeSharp 插件项目，目标框架为 `net8.0`。它单独构建、发布和部署，不依赖仓库内其他插件源码。

当前实现集中在：

```text
plugin/OfflineMatchTelemetry/
├── OfflineMatchTelemetry.csproj
├── OfflineMatchTelemetry.cs
├── README.md
├── DEVELOPMENT_GUIDE.md
├── AGENTS.md
├── make.bat
└── NuGet.config
```

插件使用：

- `CounterStrikeSharp.API 1.0.367`
- `Microsoft.Data.Sqlite 8.0.11`
- Windows x64 SQLite 原生库

API 版本固定用于当前 CS2 测试环境。迁移到其他 CS2 版本时，应同步验证游戏侧 CounterStrikeSharp、gamedata 和 NuGet API 的兼容性。

## 环境检查

在 WSL 中开发时先确认环境：

```bash
uname -a
pwd
"/mnt/c/Program Files/dotnet/dotnet.exe" --info
```

当前已验证 Windows SDK 包含 .NET 8，项目可从 WSL 调用 Windows `dotnet.exe` 构建。原生 Linux 没有 `dotnet` 时不要假设它可用。

## 构建

Windows：

```cmd
make.bat build
make.bat publish
make.bat package
make.bat clean
```

等价命令：

```bash
dotnet build OfflineMatchTelemetry.csproj -c Debug
dotnet publish OfflineMatchTelemetry.csproj -c Release
```

`publish` 后 MSBuild 的 `StageForGameDeploy` target 会生成：

```text
stage/game/csgo/addons/counterstrikesharp/plugins/OfflineMatchTelemetry/
```

stage 只包含插件与 SQLite 依赖，不包含 `CounterStrikeSharp.API.dll`；运行时 API 由游戏侧 CounterStrikeSharp 提供。

## 部署

将 `stage/` 下的内容复制到 CS2 根目录，最终路径为：

```text
<CS2>/game/csgo/addons/counterstrikesharp/plugins/OfflineMatchTelemetry/
```

不要只部署 `OfflineMatchTelemetry.dll`。至少还需要发布 target 生成的 `.deps.json`、Microsoft.Data.Sqlite、SQLitePCLRaw 和 `e_sqlite3.dll`。

根据仓库协作约束，自动化工具不应在未经明确授权时修改游戏安装目录。

## 当前采集架构

插件注册以下 CounterStrikeSharp handler/listener：

- `EventRoundStart`
- `EventRoundEnd`
- `EventPlayerDeath`
- `EventPlayerSpawn`
- `OnMapStart`
- `OnMapEnd`
- `OnTick`

当前离线测试环境中，标准 GameEvent handler 没有回调，但 listener、游戏规则和玩家实体读取正常。因此实现采用双路径：

1. 标准 GameEvent 可用时直接更新状态。
2. GameEvent 不可用时，逐 tick 检测 `PawnIsAlive` 变化，并用 `MatchStats.Kills/Assists` 增量归因。
3. 每 64 tick 检查 `TotalRoundsPlayed`，作为回合边界与写库兜底。

实体死亡与计分板增量可能不在同一 tick。未立即归因的死亡会等待最多 2 秒；回合结束时再用计分板增量校准个人击杀和助攻。

## 状态机要点

- KAST：击杀、助攻、存活、死亡后 5 秒内被队友补枪，满足任一项即计入。
- `traded`：被补枪者的回合布尔值。
- `trade_kills`：补枪者完成补枪的次数。
- 多杀：有效敌方击杀按单回合统计，2K 至 5K+ 分桶。
- 残局：己方仅剩一名存活玩家且对方仍有 N 人时进入 1vN。
- 残局成功：候选人所在阵营获胜，且候选人在回合结束状态仍存活。
- 换边时逐 tick 同步队伍；只有双方完整、人数相等且全部复活后才启用该回合残局判定。
- Team A 为首回合 CT 队伍，Team B 为首回合 T 队伍，用于跨换边固定比分。

竞技状态机针对经典、无重生的双方回合制模式。死斗使用独立的连续会话状态机，不复用 KAST、补枪、残局或回合多杀。

死斗模式检测读取 `game_type`、`game_mode`、`mp_respawn_on_death_t/ct`、`mp_teammates_are_enemies` 和 `mp_dm_teammode`。模式元数据写入 `matches`，生命级聚合写入 `match_players` 的 `dm_*` 字段。

## 数据库

数据库路径：

```text
%USERPROFILE%\Documents\CS2SS\telemetry.db
```

初始化使用 `CREATE TABLE IF NOT EXISTS`，新增列通过 `PRAGMA table_info` 检测后执行 `ALTER TABLE ADD COLUMN`。新增持久化字段时必须：

1. 更新新数据库的建表定义或明确依赖增量列添加。
2. 为已有数据库调用 `AddColumnIfMissing`。
3. 更新 INSERT/UPDATE 参数。
4. 更新插件 README schema。
5. 更新 `CS2SSFrontend/server.ts` 和 `src/types.ts`。

插件拥有 `matches`、`rounds`、`round_players`、`match_players` 四张表。详细字段见 README。

## 快速验证

启动人机竞技对局后执行：

```text
css_omt_status
```

关键字段：

- `events`：真实 GameEvent 回调总数
- `start/end`：回合 GameEvent 回调数
- `death/spawn`：包含实体轮询识别的累计死亡/复活次数
- `tracked`：当前回合状态机玩家数
- `alive`：状态机中的双方存活数
- `rosterReady`：阵容是否稳定，是否允许残局判定

当前验证环境中 `events/start/end` 保持 0 是已知现象。验证实体兜底时应观察：

1. 开局后 `tracked=10`、`alive=T5/CT5`、`rosterReady=True`。
2. 击杀后 `death` 增加，存活数下降。
3. 回合结束后日志出现 `source=poll` 的 Round 记录。
4. 数据库中 KAST、多杀、补枪和残局字段符合现场。

日志目录：

```text
<CS2>/game/csgo/addons/counterstrikesharp/logs/
```

重点检查 `log-OfflineMatchTelemetry<日期>.txt` 与 `log-cssharp<日期>.txt`。

## 发布前检查

```bash
dotnet build OfflineMatchTelemetry.csproj -c Debug
dotnet publish OfflineMatchTelemetry.csproj -c Release
git diff --check
```

确认：

- 0 compiler errors，理想情况下 0 warnings
- stage 中包含 8 个插件/SQLite 文件
- 未把 `CounterStrikeSharp.API.dll` 部署进插件目录
- 插件版本号与行为变更一致
- README 中统计定义与 schema 已同步

## 已知限制

- 标准 GameEvent 在当前测试环境中不可用，武器、命中部位、开火数和详细道具数据尚不能采集。
- 世界伤害、自杀和友伤不计为有效敌方击杀或补枪。
- 2 秒延迟归因在极端同时死亡场景中可能存在歧义。
- `Unload` 和异常进程退出仍可能留下 `in_progress` 比赛；当前主要依赖地图结束完成比赛。
- Bot 的合成 SteamID 是否稳定取决于其他插件和游戏环境。
