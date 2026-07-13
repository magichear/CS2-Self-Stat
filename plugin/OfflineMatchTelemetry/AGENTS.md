## Agent Notes

每次首次进入 `plugin/OfflineMatchTelemetry/` 目录开始工作前，先明确当前主机和开发环境，不要直接假设运行位置或工具链状态。

首次检查步骤：

1. 运行 `uname -a`
   目的：确认当前是在 WSL/Linux、原生 Linux 还是其他环境。

2. 运行 `pwd`
   目的：确认当前工作目录确实位于 `plugin/OfflineMatchTelemetry/`。

3. 如果当前在 WSL，优先运行 Windows 主机上的 `.NET` 信息命令：

```bash
"/mnt/c/Program Files/dotnet/dotnet.exe" --info
```

4. 如果当前不是 WSL，而是原生可用的 .NET 环境，则运行：

```bash
dotnet --info
```

5. 在开始编辑或构建前，明确记录以下信息：
   - 当前主机类型
   - 当前工作目录
   - 可用的 .NET SDK 版本
   - 是否可直接调用 Windows `dotnet.exe`

工作约束：

- 将本目录视为独立插件项目，不要默认依赖相邻参考目录中的源码布局。
- 本项目编译后会单独作为插件添加到"{CS2游戏本体}\game\csgo\addons"中
   - 注：绝对禁止你在未询问的情况下操控非本项目目录
- 参考目录仅用于查阅 CounterStrikeSharp 插件写法，不应作为运行时依赖。
- 当前插件应优先保持 `net8.0`、最小依赖、可单独编译。
- 当前目标是：稳定实时采集人机竞技对局并写入 `telemetry.db`。
   - 注：数据来自实时状态监听与实体轮询，非解析 demo。
- 可以参考`plugin\reference\CS2-Bot-Improver`
   - 但两者的目标不同，最终也是打包为不同插件
