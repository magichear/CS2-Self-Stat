# CS2SSFrontend 统计平台 — 规划与设计

## 一、可用数据与可计算指标

### 已有原始字段

| 表 | 关键字段 |
|---|---------|
| `matches` | match_id, map, started_at, ended_at, rounds_played, ct_score, t_score, status |
| `rounds` | round_id, match_id, round_number, winner_team, end_reason, ct_score, t_score, source |
| `round_players` | round_id, match_id, steam_id, name, team, is_bot, alive, health, kills, deaths, assists, damage, headshot_kills, total_kills, total_deaths, total_damage, score, money |
| `match_players` | match_id, steam_id, name, team, is_bot, alive, health, total_kills, total_deaths, total_assists, total_damage, total_headshot_kills, score, money |

### 可计算指标

| 指标 | 公式 | 数据来源 |
|---|------|------|
| **K/D** | total_kills / max(1, total_deaths) | match_players |
| **KDA** | (total_kills + total_assists) / max(1, total_deaths) | match_players |
| **ADR** | total_damage / rounds_played | match_players + matches |
| **KPR** | total_kills / rounds_played | match_players + matches |
| **DPR** | total_deaths / rounds_played | match_players + matches |
| **APR** | total_assists / rounds_played | match_players + matches |
| **HS%** | total_headshot_kills / max(1, total_kills) × 100 | match_players |
| **Rating** | 自定义公式（见下） | 综合 |
| **Win%** | 胜场数 / 总场数 × 100 | rounds.winner_team + round_players.team |
| **MVP** | rounds 中 score 最高的玩家占比 | round_players.score |

### 暂不可算指标（缺事件级数据）

| 指标 | 缺失数据 |
|---|---------|
### 计分逻辑

- 所有胜/负统计基于 `src/config.ts` 中的真实玩家 SteamID 为**主视角**。
- 玩家每回合胜 = 该回合玩家所在阵营 == 回合胜方（支持中途换边自动追踪）。
- 玩家表现按「我方」(与配置玩家同队) /「敌方」(与配置玩家不同队) 分组，基于每回合实际阵营（非快照值）判定。
- 对局总比分显示: `我方赢X : 敌方赢Y`，回合详情同格式。
- 回合详情额外展示配置玩家逐回合累计 K、D、伤害、金钱。
| **KAST** | 无回合存活/trade/assist 事件 |
| **残局** | 无存活人数时序 |
| **多杀质量** | 无击杀间死亡记录 |
| **道具** | 无 GRENADE_THROW / FLASH_PLAYER 事件 |
| **武器** | 无 WEAPON_FIRE 事件 |

### 自定义 Rating 公式

参考 HLTV 2.0 思路，基于可用数据做减法：

```
Rating = (KPR × 0.5 + ADR/100 × 0.5 - DPR × 0.2 + APR × 0.1) × 1.5 + 0.2
```

| 水平 | 参考 Rating |
|---|:--|
| 平庸 | ~0.9 |
| 及格 | ~1.1 |
| 优秀 | ~1.5 |
| 统治 | ~2.2 |

---

## 二、技术选型

| 层 | 选择 | 理由 |
|---|---|------|
| 框架 | React 19（已有） | — |
| 语言 | TypeScript（已有） | — |
| 构建 | Vite 6（已有） | — |
| 路由 | `react-router-dom` v7 | SPA 多页面，数据加载 API |
| 图表 | `recharts` | React 原生、声明式、CS 风格配色友好 |
| 样式 | CSS Modules | 零运行时、作用域隔离、不需额外依赖 |
| SQLite | `better-sqlite3` + Vite 中间件 | 同步 API，Node.js 原生性能 |
| 统计 DB | 前端可写入独立的 `stats.db` | 缓存派生统计数据，避免重复计算 |

### 数据架构

```text
telemetry.db          (插件独占写入)
    │
    ▼
Vite 中间件            (读取 SQLite → JSON API)
    │  GET /api/overview
    │  GET /api/matches
    │  GET /api/matches/:id
    │  GET /api/players/:steamId
    ▼
React 前端            (客户端计算 Rating 等 + Recharts 渲染)
    │
    ▼ (可选)
stats.db              (前端维护的派生数据库: 缓存/标注/注释)
```

---

## 三、页面路由与布局

| 路由 | 页面 | 说明 |
|---|------|------|
| `/` | 总览仪表盘 | 统计卡片、Rating 趋势、地图表现、最近比赛 |
| `/matches` | 比赛列表 | 表格 + 筛选（地图、日期、玩家） |
| `/matches/:id` | 单局详情 | 玩家表格、伤害曲线、经济变化 |
| `/players/:steamId` | 玩家详情 | 雷达图、比赛历史、趋势、地图对比 |

### 1. 总览仪表盘 `/`

```
┌──────────────────────────────────────────────────┐
│  CS2 Self Stat                          [设置]   │
├──────────┬──────────┬──────────┬──────────────────┤
│ 总场次   │  胜率    │ Avg      │ Avg              │
│   12     │  58.3%   │ Rating   │ ADR              │
│          │          │  1.08    │  87.3            │
├──────────┴──────────┴──────────┴──────────────────┤
│  Rating 趋势 (折线图, 按比赛)                      │
│  ▓▓▓▓▓▓▓░░░░▓▓▓▓▓▓▓▓▓▓░░░                        │
├──────────────────────────────────────────────────┤
│  地图表现 (横向柱状图)                             │
│  de_mirage  ██████████░░░░░░ 1.12  (8场)          │
│  de_dust2   ████████░░░░░░░░ 0.98  (3场)          │
│  de_inferno ████████████░░░░ 1.25  (1场)          │
├──────────────────────────────────────────────────┤
│  最近比赛                                         │
│  ┌──────────┬──────┬──────┬──────┬──────┬──────┐  │
│  │ de_mirage│ 1:12 │ 4/0/1│ 27.5 │ 0%   │ 1.15 │  │
│  │ de_dust2 │ 8:7  │ 15/15│  89  │ 30%  │ 1.05 │  │
│  └──────────┴──────┴──────┴──────┴──────┴──────┘  │
└──────────────────────────────────────────────────┘
```

### 2. 比赛列表 `/matches`

表格字段：地图 | 日期 | 比分 | 回合数 | K | D | A | ADR | HS% | Rating

筛选器：地图下拉、日期范围、玩家搜索

### 3. 单局详情 `/matches/:id`

```
┌──────────────────────────────────────────────────┐
│  ← 返回    de_mirage    13 回合    CT 1 : 12 T   │
│  2026-07-12 12:23 → 12:29 (6分钟)                 │
├──────────────────────────────────────────────────┤
│  玩家表现表格                                      │
│  # 玩家        K/D/A   ADR   HS%   Rating         │
│  1 Magichear   4/0/1   27.5   0%   1.15           │
│  2 rushman     5/13/1  64.0  40%   0.72           │
│  ...                                              │
├──────────────────────────────────────────────────┤
│  逐回合伤害曲线 (多线折线图)                         │
│  ░░░▓▓▓░░░▓▓▓░░▓▓▓░░░░▓▓▓                         │
├──────────────────────────────────────────────────┤
│  经济变化 (折线图, 可选)                             │
│  ▓▓░░░▓▓▓░░▓▓▓▓░░░░▓▓                             │
└──────────────────────────────────────────────────┘
```

### 4. 玩家详情 `/players/:steamId`

- 头像区：名称、SteamID、总场次、胜率
- 雷达图：Rating / K/D / ADR / KPR / HS% / Win%（六维）
- 比赛历史表格（同比赛列表，但仅该玩家）
- Rating 趋势折线图（按比赛）
- 地图表现对比（横向柱状图）

---

## 四、组件树

```text
App
├── Layout
│   ├── Sidebar / TopNav
│   └── <Outlet />
│
├── Dashboard            (/)
│   ├── StatCard ×4
│   ├── RatingTrendChart
│   ├── MapPerformanceChart
│   └── RecentMatches
│
├── MatchList            (/matches)
│   ├── MatchFilter
│   └── MatchTable
│
├── MatchDetail          (/matches/:id)
│   ├── MatchHeader
│   ├── PlayerTable
│   ├── DamageCurveChart
│   └── EconomyChart
│
└── PlayerDetail         (/players/:steamId)
    ├── PlayerHeader
    ├── RadarChart
    ├── PlayerMatchHistory
    ├── TrendChart
    └── MapComparisonChart
```

---

## 五、实施路线

| 阶段 | 内容 | 新增/修改文件 |
|---|------|------|
| **P0** | 安装依赖、Vite 中间件读取 SQLite、API 路由 | `server.ts`, `vite.config.ts`, `package.json` |
| **P1** | 类型定义、数据模型、API 层封装 | `src/types.ts`, `src/api.ts` |
| **P2** | 全局 CSS 主题、Layout 框架、路由 | `src/index.css`, `src/Layout.tsx`, `src/App.tsx` |
| **P3** | Dashboard 页面：卡片 + 趋势图 + 地图表现 + 最近比赛 | `src/pages/Dashboard.tsx`, `src/components/StatCard.tsx`, ... |
| **P4** | 比赛列表页：表格 + 筛选 | `src/pages/MatchList.tsx`, `src/components/MatchFilter.tsx` |
| **P5** | 单局详情：玩家表格 + 伤害曲线 + 经济图 | `src/pages/MatchDetail.tsx`, `src/components/PlayerTable.tsx`, `src/components/DamageCurveChart.tsx` |
| **P6** | 玩家详情：雷达图 + 历史 + 趋势 | `src/pages/PlayerDetail.tsx`, `src/components/RadarChart.tsx` |

---

## 六、配色与设计规范

### 色彩

| 语义 | 色值 | 用途 |
|---|------|------|
| 背景 | `#f4edf8` | 浅紫色页面底色 |
| 卡片 | `#ffffff` | 面板底色 |
| 侧边栏 | `#f8f3fc` | 导航背景 |
| 边框 | `#e1d4ee` | 卡片/表格分割线 |
| CT | `#4a8ed4` | CT 阵营色 |
| T | `#c49b2a` | T 阵营色 |
| 高 Rating | `#27ae60` | ≥ 1.10 |
| 中 Rating | `#e67e22` | 0.90 ~ 1.10 |
| 低 Rating | `#c0392b` | < 0.90 |
| 文字主 | `#2c2540` | 正文 |
| 文字次 | `#8b7fa8` | 标签/次要信息 |
| 强调 | `#8e5cb8` | 紫色强调/高亮 |
| 胜利 | `#27ae60` | 我方胜场 |
| 失败 | `#c0392b` | 敌方胜场 |

### 字体

```css
font-family: 'Inter', -apple-system, 'Segoe UI', sans-serif;
font-size: 14px (正文) / 12px (辅助) / 24px (标题)
```

### 卡片规范

```css
.card {
  background: #1a1a2e;
  border: 1px solid #2a2a4a;
  border-radius: 8px;
  padding: 16px;
}
```

---

## 七、目录结构

```text
CS2SSFrontend/
├── PLAN.md                  # 本文件
├── package.json
├── vite.config.ts           # + Vite 中间件（开发环境）
├── server.ts                # SQLite API 服务（仅 dev server 运行）
├── tsconfig.json
├── index.html
└── src/
    ├── main.tsx
    ├── App.tsx              # 路由器
    ├── index.css            # 全局浅紫主题
    ├── config.ts            # 玩家 SteamID 配置
    ├── types.ts             # 类型定义
    ├── api.ts               # API 请求封装
    ├── rating.ts            # Rating / K/D / ADR 计算
    ├── reasons.ts           # 回合结束原因中文映射
    ├── maps.ts              # 地图名中文映射
    ├── Layout.tsx
    ├── Layout.module.css
    ├── pages/
    │   ├── Dashboard.tsx
    │   ├── Dashboard.module.css
    │   ├── MatchList.tsx
    │   ├── MatchList.module.css
    │   ├── MatchDetail.tsx
    │   ├── MatchDetail.module.css
    │   ├── PlayerDetail.tsx
    │   └── PlayerDetail.module.css
    └── components/
        ├── StatCard.tsx
        ├── StatCard.module.css
        ├── RatingTrendChart.tsx
        ├── MapPerformanceChart.tsx
        └── RecentMatches.tsx
```

---

## 八、配置与运行

### 玩家 SteamID

编辑 `public/config.json`，填入真实玩家的 SteamID64：

```json
{
  "steamId": "76561198422356846"
}
```

所有胜/负统计以该玩家为主视角，支持中途换边自动追踪。

构建后，`config.json` 会复制到 `dist/config.json`，可直接编辑该文件而无需重新构建。

### 启动

```powershell
cd D:\Code\CS2-Self-Stat\CS2SSFrontend
npm install
npm run dev
```

### 数据库路径

插件写入 `%USERPROFILE%\Documents\CS2SS\telemetry.db`，前端 `server.ts` 通过 `homedir()` 自动检测同路径，无需手动配置。
