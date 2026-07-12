# CS2 Self-Stat

CS2 离线/人机对局数据采集插件 + 统计展示前端。

游戏过程中自动采集每回合所有玩家的 K/D/A、伤害、爆头、经济等数据，存入本地 SQLite 数据库；前端读取该数据库，计算 Rating、ADR、HS% 等派生指标，并通过可视化面板展示。

注：无KAST、残局、多杀等实时数据，event路线暂未走通

<details>
<summary><b>推荐阅读</b></summary>
推荐结合Bot增强插件使用：https://github.com/ed0ard/CS2-Bot-Improver

Bot增强插件示范视频：https://www.bilibili.com/video/BV1V2JF66Etf/?spm_id_from=333.1387.homepage.video_card.click&vd_source=f9d96e2e9bcc74d8d63e878479a5cb90


不使用人机增强插件时，推荐控制台命令：sv_cheats 1;mp_limitteams 0;mp_autoteambalance false;mp_freezetime 3;sv_auto_adjust_bot_difficulty false;mp_coopmission_bot_difficulty_offset 5;bot_difficulty 5;custom_bot_difficulty 5;bot_kick;bot_add_ct;bot_add_ct;bot_add_ct;bot_add_ct;bot_add_ct;mp_restartgame 1
</details>

---

## 项目结构

```
CS2-Self-Stat/
├── plugin/OfflineMatchTelemetry/   # CounterStrikeSharp C# 插件 — 采集对局数据
└── CS2SSFrontend/                  # React + TypeScript 前端 — 统计展示面板
```

两个子项目**完全独立**，通过共享的 SQLite 数据库通信：

- **插件**只负责向数据库写入原始数据，不依赖前端
- **前端**以只读方式读取数据库，计算派生统计并渲染图表

---

## 使用指南

### 前置条件

- CS2（Steam），已测试**竞技模式**离线/人机对局
- 游戏需以 `-insecure` 参数启动（离线模式）

### 1. 安装插件

下载或自行编译插件，详情见 [插件 README](plugin/OfflineMatchTelemetry/README.md)。

快速安装（已编译的情况）：

1. 将 `stage/` 目录下的全部内容复制到 CS2 游戏根目录
2. 最终文件结构应为：
   ```
   CS2/
   └── game/
       └── csgo/
           └── addons/
               └── counterstrikesharp/
                   └── plugins/
                       └── OfflineMatchTelemetry/
   ```
3. 首次启动游戏后，数据目录自动创建在：
   - **Windows**: `%USERPROFILE%\Documents\CS2SS\`
   - **Linux**: `~/Documents/CS2SS/`
4. 运行至少一局比赛，确认 `telemetry.db` 文件生成

### 2. 使用前端

<details>
<summary><b>前端效果展示</b></summary>
  <img src="./assets/image-1.png" alt="效果1" style="max-width: 100%; margin: 8px 0;">
  <img src="./assets/image-2.png" alt="效果2" style="max-width: 100%; margin: 8px 0;">
</details>

前端有两种使用方式：

#### 方式 A：开发模式（需要 Node.js）

```bash
cd CS2SSFrontend
npm install
npm run dev
```

浏览器打开 `http://localhost:5173` 即可。

#### 方式 B：构建后使用（目标机无需 Node.js/npm）

在开发机上构建：

```bash
cd CS2SSFrontend
npm install
npm run build     # 产出 dist/
```

然后在目标机上选择以下任一方案启动：

<details>
<summary><b>方案 1：使用 Python 启动（推荐，目标机有 Python 即可）</b></summary>

将以下脚本保存为 `serve.py` 放在 `CS2SSFrontend/` 目录下：

```python
import flask, sqlite3, re
from pathlib import Path

app = flask.Flask(__name__, static_folder='dist', static_url_path='')

DB = Path.home() / 'Documents' / 'CS2SS' / 'telemetry.db'

def _to_camel(key: str) -> str:
    return re.sub(r'_([a-z])', lambda m: m.group(1).upper(), key)

def _map_keys(row: dict) -> dict:
    return {_to_camel(k): v for k, v in row.items()}

def query(sql, params=()):
    conn = sqlite3.connect(str(DB))
    conn.row_factory = sqlite3.Row
    cur = conn.execute(sql, params)
    rows = [dict(r) for r in cur.fetchall()]
    conn.close()
    return rows

@app.route('/api/overview')
def overview():
    match_count = query("SELECT COUNT(*) AS count FROM matches WHERE status = 'completed'")[0]['count']
    players = query('''
        SELECT mp.steam_id, mp.name, COUNT(DISTINCT mp.match_id) AS matches,
               SUM(mp.total_kills) AS kills, SUM(mp.total_deaths) AS deaths,
               SUM(mp.total_assists) AS assists, SUM(mp.total_damage) AS damage,
               SUM(mp.total_headshot_kills) AS headshots, SUM(m.rounds_played) AS total_rounds
        FROM match_players mp JOIN matches m ON m.match_id = mp.match_id
        WHERE mp.is_bot = 0 AND m.status = 'completed'
        GROUP BY mp.steam_id
    ''')
    return flask.jsonify({'matchCount': match_count, 'players': [_map_keys(p) for p in players]})

@app.route('/api/matches')
def matches():
    rows = query("SELECT * FROM matches WHERE status = 'completed' ORDER BY started_at DESC")
    return flask.jsonify([_map_keys(r) for r in rows])

@app.route('/api/matches/<int:match_id>')
def match_detail(match_id):
    match = query('SELECT * FROM matches WHERE match_id = ?', (match_id,))
    if not match:
        return flask.jsonify({'error': 'Not found'}), 404
    rounds = query('SELECT * FROM rounds WHERE match_id = ? ORDER BY round_number', (match_id,))
    round_players = query('''
        SELECT rp.*, r.round_number FROM round_players rp
        JOIN rounds r ON r.round_id = rp.round_id
        WHERE rp.match_id = ? ORDER BY r.round_number, rp.steam_id
    ''', (match_id,))
    match_players = query('SELECT * FROM match_players WHERE match_id = ? ORDER BY total_damage DESC', (match_id,))
    return flask.jsonify({
        'match': _map_keys(match[0]),
        'rounds': [_map_keys(r) for r in rounds],
        'roundPlayers': [_map_keys(rp) for rp in round_players],
        'matchPlayers': [_map_keys(mp) for mp in match_players],
    })

@app.route('/api/players/<steam_id>')
def player_detail(steam_id):
    rows = query('''
        SELECT mp.*, m.map, m.started_at, m.rounds_played, m.ct_score, m.t_score
        FROM match_players mp JOIN matches m ON m.match_id = mp.match_id
        WHERE mp.steam_id = ? AND m.status = 'completed' ORDER BY m.started_at DESC
    ''', (steam_id,))
    if not rows:
        return flask.jsonify({'error': 'Not found'}), 404
    mapped = [_map_keys(r) for r in rows]
    total = {
        'kills': sum(r['total_kills'] for r in rows),
        'deaths': sum(r['total_deaths'] for r in rows),
        'assists': sum(r['total_assists'] for r in rows),
        'damage': sum(r['total_damage'] for r in rows),
        'headshots': sum(r['total_headshot_kills'] for r in rows),
        'rounds': sum(r['rounds_played'] for r in rows),
    }
    matches_list = [{
        'matchId': r['match_id'], 'map': r['map'], 'startedAt': r['started_at'],
        'roundsPlayed': r['rounds_played'], 'ctScore': r['ct_score'], 'tScore': r['t_score'],
        'team': r['team'], 'totalKills': r['total_kills'], 'totalDeaths': r['total_deaths'],
        'totalAssists': r['total_assists'], 'totalDamage': r['total_damage'],
        'totalHeadshotKills': r['total_headshot_kills'], 'score': r['score'], 'money': r['money'],
    } for r in rows]
    map_stats = query('''
        SELECT m.map, COUNT(*) AS matches,
               SUM(mp.total_kills) AS kills, SUM(mp.total_deaths) AS deaths,
               SUM(mp.total_assists) AS assists, SUM(mp.total_damage) AS damage,
               SUM(mp.total_headshot_kills) AS headshots, SUM(m.rounds_played) AS rounds
        FROM match_players mp JOIN matches m ON m.match_id = mp.match_id
        WHERE mp.steam_id = ? AND m.status = 'completed'
        GROUP BY m.map ORDER BY matches DESC
    ''', (steam_id,))
    return flask.jsonify({
        'steamId': steam_id,
        'name': rows[0]['name'],
        'total': total,
        'matches': matches_list,
        'mapStats': [_map_keys(ms) for ms in map_stats],
    })

@app.route('/')
@app.route('/<path:path>')
def static_files(path='index.html'):
    return flask.send_from_directory('dist', path)

app.run(host='0.0.0.0', port=5173)
```

安装 Flask 并运行：

```bash
pip install flask
python serve.py
```

打开 `http://<目标机IP>:5173` 访问。
</details>

<details>
<summary><b>方案 2：编译为单文件可执行文件（目标机零依赖）</b></summary>

在本机使用 [pkg](https://github.com/vercel/pkg) 将 `server.ts` 打包为独立 exe：

```bash
npm install -g pkg
npx pkg server.ts --output cs2ss-server --targets node18-win-x64
```

将生成的 `cs2ss-server.exe` + `dist/` 目录 + `telemetry.db` 一并复制到目标机，双击运行即可。
</details>

<details>
<summary><b>方案 3：使用 Bun 编译</b></summary>

```bash
bun build --compile ./server.ts --outfile cs2ss-server
```

同样生成单文件可执行文件，零外部依赖。
</details>

#### 配置玩家 SteamID

编辑 `CS2SSFrontend/public/config.json` 或构建后的 `dist/config.json`，填入你的 SteamID（打开steam，点击你蓝色的用户名进入主页，下面链接里最后的那串数字就是你的steamID）：

![alt text](./assets/image.png)

```json
{
  "steamId": "7xxxxxxxxxxxxxxxx"
}
```

所有胜/负统计、敌我分组均以此玩家为主视角。`config.json` 是运行时配置，**分发 `dist/` 后直接编辑该文件即可，无需重新构建**。

---

## 开发指南

### 技术栈总览

| 子项目 | 语言 | 框架 | 构建 | 数据库 |
|--------|------|------|------|--------|
| 插件 | C# | CounterStrikeSharp API | .NET 8 / `make.bat` | SQLite (`Microsoft.Data.Sqlite`) |
| 前端 | TypeScript | React 19 + Vite 6 + Recharts | `npm run build` | SQLite (`better-sqlite3` 只读) |

### 数据流

```
CS2 游戏进程
    ↓ (CounterStrikeSharp 事件)
OfflineMatchTelemetry 插件
    ↓ (写入)
telemetry.db  (WAL 模式，允许并发读取)
    ↓ (只读 SQLite → JSON API)
server.ts (Vite 中间件 / 独立 Node 服务)
    ↓ (HTTP JSON)
React 前端 (客户端计算 Rating/ADR/HS% 等)
```

### 环境配置

#### 插件开发

详见 [插件开发指南](plugin/OfflineMatchTelemetry/DEVELOPMENT_GUIDE.md) 与 [插件 README](plugin/OfflineMatchTelemetry/README.md)。

```bash
# 要求：.NET 8 SDK
cd plugin/OfflineMatchTelemetry
make.bat build      # Debug 构建
make.bat publish    # Release 发布 + 生成 stage/ 部署目录
```

#### 前端开发

```bash
# 要求：Node.js ≥ 18
cd CS2SSFrontend
npm install
npm run dev         # 开发服务器 (HMR + API 中间件)
npm run build       # 生产构建 → dist/
npm run preview     # 预览构建产物
npm run lint        # ESLint 检查
```

### 子项目详情

| 文档 | 内容 |
|------|------|
| [插件 README](plugin/OfflineMatchTelemetry/README.md) | 数据库表结构、采集策略、构建安装 |
| [插件开发指南](plugin/OfflineMatchTelemetry/DEVELOPMENT_GUIDE.md) | 研发环境、调试、部署工作流 |
| [前端 README](CS2SSFrontend/README.md) | 指标公式、组件树、页面路由、配色规范 |

### 二次开发要点

- **插件**为单文件实现 (`OfflineMatchTelemetry.cs`)，所有采集逻辑集中在 `OfflineMatchTelemetryPlugin` 类中
- **前端 API 层**位于 `CS2SSFrontend/src/api.ts`，如需新增查询接口需同步修改 `server.ts`
- **派生指标**在 `CS2SSFrontend/src/rating.ts` 中计算，包含 Rating、K/D、ADR、HS%、WinRate 等
- **前端配置** — `public/config.json`（构建后为 `dist/config.json`）中的 `steamId` 控制敌我判定逻辑，可直接编辑无需重新构建
- 插件使用 SQLite WAL 模式，前端可在插件运行时并发读取数据库

---

## 许可

本项目仅供个人学习与参考使用。
