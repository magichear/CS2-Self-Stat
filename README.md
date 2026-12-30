# CS2 Self-Stat

> 注：每局游戏结束后，必须退回游戏本体主菜单界面，否则数据无法正常记录（即不要结束一把游戏后在倒计时结束的选边界面续开，这种连续的多把对局可能会被算为同一局而被错误累计）
欢迎联系我或提PR

面向 CS2 离线/人机竞技对局的本地数据采集与分析工具。

项目由 CounterStrikeSharp 插件和 React 前端组成。插件实时采集每回合玩家快照与事件衍生状态，写入本地 SQLite；前端通过只读 API 展示 Rating、ADR、KAST、多杀、补枪和残局等指标。

<details>
<summary><b>推荐阅读与 Bot 对局配置</b></summary>

推荐结合 Bot 增强插件使用：<https://github.com/ed0ard/CS2-Bot-Improver>

Bot 增强插件示范视频：<https://www.bilibili.com/video/BV1V2JF66Etf/>

不使用 Bot 增强插件时，可参考以下控制台命令快速创建 5v5 高难度人机对局：

```text
sv_cheats 1; mp_limitteams 0; mp_autoteambalance false; mp_freezetime 3; sv_auto_adjust_bot_difficulty false; mp_coopmission_bot_difficulty_offset 5; bot_difficulty 5; custom_bot_difficulty 5; bot_kick; bot_add_ct; bot_add_ct; bot_add_ct; bot_add_ct; bot_add_ct; mp_restartgame 1
```

</details>

<details>
<summary><b>前端效果展示<u>（必读）</u></b></summary>
<table>
  <tr>
    <td align="center" width="50%">
      首次启动，请填写你的SteamId（完全存储于你本地，全程不联网；其余数据同样均为本地存储）
      <img src="./assets/image.png" alt="效果0" width="100%">
    </td>
    <td align="center" width="50%">
      后续正常启动
      <img src="./assets/image-1.png" alt="效果01" width="100%">
      统计页面首页
      <img src="./assets/7c79629de6414a5f063462ac62c4c10c.png" alt="效果0" width="100%">
    </td>
  </tr>
</table>
<table>
  <tr>
    <td align="center" width="50%">
      死斗列表页与详情页
      <img src="./assets/308efef3e033775fb6cbcc9d0a07dc5a.png" alt="效果0" width="100%">
      <img src="./assets/0b8e74019db783a2d4be33ea3af9dcc9.png" alt="效果01" width="100%">
    </td>
    <td align="center" width="50%">
      竞技模式（含休闲）详情页，展示得分（及构成）、逐回合等
      <img src="./assets/34ece4cb585acc63a6d1a747d75adeff.png" alt="效果01" width="100%">
    </td>
  </tr>
</table>
比赛列表，v6后版本支持删除比赛数据
<img src="./assets/image_copy.png" alt="效果0" width="100%">
</details>

## 功能

- 对局、回合、玩家 K/D/A、伤害、爆头、经济和存活快照
- KAST：击杀、助攻、存活或死亡后被队友补枪
- 单回合 2K、3K、4K、5K+
- 补枪关系：`traded` 与 `trade_kills`
- 1vN 残局机会、残局规模和成功次数
- 跨换边固定队伍比分
- Offline Rating 2.0、ADR、K/D、KDA、KPR、HS% 等派生指标
- 总览、比赛列表、比赛详情、玩家详情与可视化图表
- 死斗模式独立会话统计：Score、KPM、DPM、生命明细、最长连杀、最长存活和 5s/10s 爆发击杀

当前验证环境的标准 CounterStrikeSharp GameEvent 桥不会回调。插件因此保留标准事件 handler，同时以逐 tick 实体状态和计分板增量作为当前环境的主要采集路径。竞技与死斗采用不同统计语义，数据均来自实时游戏状态，不解析 demo。


## 项目结构

```text
CS2-Self-Stat/
├── plugin/OfflineMatchTelemetry/   # .NET 8 / CounterStrikeSharp 插件
└── CS2SSFrontend/                  # React 19 / TypeScript / Vite 前端
```

两个子项目独立构建，通过以下数据库通信：

```text
%USERPROFILE%\Documents\CS2SS\telemetry.db
```

SQLite 使用 WAL 模式，游戏写入期间前端可以读取已提交数据。

## 前置条件

- Windows 版 CS2，本项目主要验证离线/人机竞技模式
- Metamod:Source 与 CounterStrikeSharp
- CS2 使用 `-insecure` 启动参数
- 插件构建需要 .NET 8 SDK
- 前端开发需要 Node.js 20 或更高版本（`better-sqlite3 12.11.1` 的运行时要求）

当前插件针对测试环境固定使用 `CounterStrikeSharp.API 1.0.367`。API 包版本应与实际安装的 CounterStrikeSharp 和 CS2 版本匹配，不应只升级 NuGet 包而不升级游戏侧运行时。

## 安装插件

下载最新release或自行编译：

```cmd
cd plugin\OfflineMatchTelemetry
make.bat publish
```

发布产物位于：

```text
plugin/OfflineMatchTelemetry/stage/game/csgo/addons/counterstrikesharp/plugins/OfflineMatchTelemetry/
```

将 `stage/` 下的内容复制到 CS2 根目录。不要只复制插件 DLL，SQLite 的托管与原生依赖也必须部署。

最终目录示例：

```text
<CS2>/game/csgo/addons/counterstrikesharp/plugins/OfflineMatchTelemetry/
├── OfflineMatchTelemetry.dll
├── OfflineMatchTelemetry.deps.json
├── Microsoft.Data.Sqlite.dll
├── SQLitePCLRaw.*.dll
└── e_sqlite3.dll
```

插件首次加载时会创建或迁移 `telemetry.db`。在服务端控制台执行以下命令可查看采集状态：

```text
css_omt_status
```

详细 schema、统计定义和验证方式见 [插件 README](plugin/OfflineMatchTelemetry/README.md)。开发环境和部署流程见 [插件开发指南](plugin/OfflineMatchTelemetry/DEVELOPMENT_GUIDE.md)。

## 运行前端

开发模式下可配置 `CS2SSFrontend/public/config.json`：

```json
{
  "steamId": "7xxxxxxxxxxxxxxxx"
}
```

<details>
<summary><b>steamId的获取方式</b></summary>
  打开steam，点击首页蓝色的你的用户名，随后用户名下方链接中最后的一串数字就是你的ID
  <img src="./CS2SSFrontend/public/assets/steam-id-guide.png" alt="SteamID 获取方式" style="max-width: 100%; margin: 8px 0;">
</details>

开发模式：

```bash
cd CS2SSFrontend
npm install
npm run dev
```

访问 Vite 输出的地址，默认是 `http://localhost:5173`。

生产构建：

```bash
npm run build
npm run preview
```

### 对外分发：Windows 启动器

在 Windows 中执行以下命令，脚本会构建插件和前端，并通过 WSL 将 Rust 启动器交叉编译为 Windows GNU 单文件程序：

```cmd
cd plugin\OfflineMatchTelemetry
make.bat package
```

WSL 内需要预先安装 Node.js、Rust 和 MinGW。确认 `node`、`npm`、`cargo` 可在 WSL 中直接运行，然后执行：

```bash
sudo apt install gcc-mingw-w64-x86-64
rustup target add x86_64-pc-windows-gnu
```

生成的分发目录结构：

```text
CS2SS/
├── CS2SS.exe
├── README.txt
└── stage/
```

目标电脑双击 `CS2SS.exe`，在启动器中控制本地服务并打开浏览器。首次运行时启动器会提示填写 SteamID64，并创建 `%USERPROFILE%\Documents\CS2SS\config.json`。程序默认读取同目录下的 `telemetry.db`；关闭启动器窗口会停止服务。

前端资源、SQLite 和 HTTP API 均内嵌在 EXE 中，目标电脑不需要安装 Node.js、Python 或 Flask。

前端详细数据模型、路由与 Rating 公式见 [前端 README](CS2SSFrontend/README.md)。

事件统计展示要求数据库至少经过插件 `v0.5.1` 迁移；固定队伍比分要求 `v0.6.0`。前端只对缺失的固定比分列提供兼容回退，更早且缺少事件统计列的数据库应先加载当前插件完成迁移。

## 数据流

```text
CS2 实体、游戏规则与可用 GameEvent
                  │
                  ▼
OfflineMatchTelemetry
                  │ SQLite WAL
                  ▼
telemetry.db ──只读──> JSON API ──> React 前端
                    开发：server.ts
                    分发：Rust 启动器
```

## 开发命令

插件：

```cmd
make.bat build
make.bat publish
make.bat package
make.bat clean
```

前端：

```bash
npm run dev
npm run build
npm run lint
```

## 当前限制

- 竞技与死斗均可采集；其他自定义重生模式会被归为 `deathmatch/respawn`，准确性需单独验证。
- 实体轮询可以重建死亡、击杀、助攻、KAST、多杀、补枪和残局，但无法提供武器、命中部位、开火数、道具轨迹等只存在于原始事件中的信息。
- 补枪窗口固定为 5 秒；延迟击杀归因窗口为 2 秒。
- 现有比赛在新增字段之前采集时，对应字段保持默认值，无法从快照完整回填。
- Bot 身份依赖 `SteamID`；使用 BotHider 时可能是合成值。
- 死斗不计算竞技 KAST、补枪、残局、回合多杀或 Rating 2.0，避免混用不成立的统计定义。

## 许可

本项目采用 [MIT + No Capture License (MITNC-1.1)](LICENSE) 授权，SPDX 标识为 `LicenseRef-MITNC-1.1`。

`MITNC-1.1` 是 source-available 许可证，不是 OSI 开源许可证；“NC”指 No Capture、其余与 MIT 相同，并不禁止商业使用。具体授权范围、排除对象、安全港和终止条款以 [`LICENSE`](LICENSE) 全文为准。第三方依赖保留各自许可证。

[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-red.svg)](LICENSE)
