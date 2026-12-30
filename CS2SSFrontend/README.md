# CS2SSFrontend

CS2 Self-Stat 的本地统计前端。React 客户端通过 Vite 中间件读取 `telemetry.db`，展示比赛、玩家表现和事件衍生指标。

## 技术栈

- React 19
- TypeScript
- Vite 6
- React Router 7
- Recharts
- CSS Modules
- `better-sqlite3`，只读访问插件数据库

## 运行

要求 Node.js 20 或更高版本；当前 `better-sqlite3 12.11.1` 不支持 Node 18。

```bash
npm install
npm run dev
```

默认数据库路径：

```text
%USERPROFILE%\Documents\CS2SS\telemetry.db
```

可通过环境变量覆盖：

```text
TELEMETRY_DB_PATH=<数据库绝对路径>
```

开发模式下在 `public/config.json` 中配置主视角玩家：

```json
{
  "steamId": "7xxxxxxxxxxxxxxxx"
}
```

修改 `server.ts` 后应重启 `npm run dev`。客户端组件支持 HMR，但服务端中间件不会在所有情况下可靠热重载。

## 构建检查

```bash
npm run build
npm run lint
```

`npm run build` 只生成静态客户端文件。开发环境的 `/api/*` 由 Vite 中间件 `server.ts` 提供；对外分发由 Rust 启动器内嵌构建产物并提供同样的 API。

## Windows 单文件分发

在 Windows 主机执行：

```bash
cd plugin\OfflineMatchTelemetry
make.bat package
```

构建依赖 WSL 内可用的 Node.js、Rust 和 `gcc-mingw-w64-x86-64`，不能只在 Windows 侧安装这些工具。

脚本会生成 `CS2SS/CS2SS.exe` 和插件部署目录 `CS2SS/stage/`。目标电脑双击 EXE，在 GUI 中保存 SteamID64、启动服务并打开浏览器。

配置文件存储在：

```text
%USERPROFILE%\Documents\CS2SS\config.json
```

启动器默认读取 `%USERPROFILE%\Documents\CS2SS\telemetry.db`，也接受：

```text
TELEMETRY_DB_PATH=<数据库绝对路径>
```

服务仅监听 `127.0.0.1` 的随机可用端口。关闭 GUI 后服务自动退出。

## API

| 路由 | 内容 |
|---|---|
| `GET /api/overview` | 完成比赛数和真人玩家累计统计 |
| `GET /api/matches` | 完成比赛列表 |
| `GET /api/matches/:id` | 比赛、回合、逐回合玩家和整场玩家数据 |
| `GET /api/players/:steamId` | 玩家历史与地图聚合 |

API 以只读模式打开 SQLite。固定队伍比分列不存在时，服务端返回 0，客户端对旧比赛回退到逐回合胜负计算。

事件统计字段要求数据库经过 `OfflineMatchTelemetry v0.5.1+` 迁移；固定队伍比分来自 `v0.6.0+`。如果数据库缺少事件列，应先启动当前插件让它执行增量迁移。

## 数据字段

### 比赛

- `ctScore/tScore`：CT/T 阵营赢得的回合数
- `teamAScore/teamBScore`：跨换边固定队伍比分
- Team A 是首回合 CT 队伍，Team B 是首回合 T 队伍

### 逐回合玩家

- K/D/A、Damage、爆头、累计数据、金钱和存活状态
- `kast`、`survived`、`traded`
- `tradeKills`
- `eventKills`、`multikill`
- `clutchAttempt`、`clutchWon`、`clutchSize`

`eventKills` 是事件状态机使用的有效敌方击杀。当前测试环境中它主要由实体死亡和计分板增量重建，并不意味着一定来自 `player_death` 回调。

### 整场玩家

- `kastRounds`
- `tradeKills`
- `multikill2` 至 `multikill5`
- `clutchAttempts`、`clutchesWon`

## 指标定义

| 指标 | 定义 |
|---|---|
| K/D | `kills / max(1, deaths)` |
| KDA | `(kills + assists) / max(1, deaths)` |
| ADR | `damage / rounds` |
| KPR/DPR/APR | 每回合击杀/死亡/助攻 |
| HS% | `headshotKills / max(1, kills) * 100` |
| KAST% | `kastRounds / rounds * 100` |
| 残局转化 | `clutchesWon / clutchAttempts` |

### Offline Rating 2.0

Rating 以 1.00 作为近似平均基线，并限制在 0 至 3.00：

```text
rating = 1
  + (KPR - 0.72) * 0.52
  + (ADR - 75) / 100 * 0.42
  - (DPR - 0.68) * 0.32
  + (APR - 0.18) * 0.14
  + (KAST - 0.70) * 0.30
  + tradeRate * 0.16
  + multikillImpact
  + clutchImpact
  + clutchConversion
```

多杀权重按 2K/3K/4K/5K+ 递增；残局包含成功次数和转化率的小幅加成。该 Rating 是项目自定义指标，不是 HLTV Rating，也不应与第三方平台数值直接比较。

历史比赛若在事件字段引入前采集，这些字段为 0，Rating 会缺少对应加成。

## 页面

| 路由 | 页面 |
|---|---|
| `/` | 竞技档案/死斗训练双标签总览，各自展示专用指标和趋势 |
| `/matches` | 比赛列表；支持地图、模式、日期范围筛选和 10/20/50 条分页 |
| `/matches/:id` | 固定队伍比分、竞技表现表、高光、伤害曲线和回合时间线 |
| `/players/:steamId` | 玩家累计统计、地图表现和比赛历史 |

比赛详情不再从累计计分板 `score` 推断 MVP，因为该方法不能表示真实的单回合 MVP。

### 死斗模式

比赛列表用 `DM` 标识死斗会话。死斗详情使用独立排行榜，展示：

- 引擎 Score
- K/D/A、K/D、HS%
- 每分钟击杀 KPM、每分钟伤害 DPM
- 重生次数、完成生命数
- 最长连续击杀
- 最长单次存活时间
- 平均生命、每生命击杀/伤害、存活时间占比
- 5 秒/10 秒 2K、3K、4K+ 爆发
- 最佳生命列表：击杀、伤害、持续时间和结束方式

竞技总览、Rating 趋势、地图 Rating 和玩家竞技历史只聚合 `modeFamily=competitive`。死斗不会计算 KAST、补枪、残局、回合多杀或 Offline Rating 2.0。

死斗总览独立展示 KPM/KD、Score/DPM 趋势与训练记录。死斗排行榜除序号和玩家名外，会高亮每项最佳值；死亡和重生取最低值，其余指标取最高值。

## 目录

```text
CS2SSFrontend/
├── server.ts                 # SQLite 查询与 JSON API
├── vite.config.ts            # 注册 API 中间件
├── public/config.json        # 开发模式主视角 SteamID
├── public/assets/steam-id-guide.png
└── src/
    ├── api.ts
    ├── rating.ts
    ├── types.ts
    ├── components/
    └── pages/
```

## 已知限制

- 当前前端按整场 `roundsPlayed` 计算每回合指标；中途加入或离开的玩家会产生分母偏差。
- 历史 schema 的新增列无法还原，只能保留默认值。
- 当前主包包含 Recharts，Vite 会提示压缩前 bundle 大于 500 kB；这是性能优化项，不影响功能。

## 许可

本项目采用 [MIT + No Capture License (MITNC-1.1)](../LICENSE) 授权，完整条款见 [`LICENSE`](../LICENSE)。
