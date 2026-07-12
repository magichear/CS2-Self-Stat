## OfflineMatchTelemetry 开发与运行指南

注：非最新技术文档

---

### 1. 先说结论

`OfflineMatchTelemetry` 应按**单个 C# 插件工程**独立开发、独立编译、独立部署。

它不是一个需要和其他参考插件共同构建的仓库内模块，而是一个最终要被部署到 CS2 插件目录中的独立 CounterStrikeSharp 插件。

最现实的工作路径是：

1. 只维护当前插件自己的 `.csproj`
2. 只编译当前插件
3. 把编译结果复制到 CS2 的 `game/csgo/addons/counterstrikesharp/plugins/OfflineMatchTelemetry/` 下测试

### 2. 当前项目结构建议

建议保持最小结构：

```text
plugin/
  OfflineMatchTelemetry/
    OfflineMatchTelemetry.csproj
    OfflineMatchTelemetry.cs
    TECHNICAL_DESIGN.md
    DEVELOPMENT_GUIDE.md
    AGENTS.md
```

第一版不要过度拆分。

如果后续事件模型和输出层变复杂，再逐步拆分为：

```text
OfflineMatchTelemetry/
  OfflineMatchTelemetry.csproj
  Plugin/
  Events/
  Output/
  Config/
```

### 3. 开发环境要求

当前最小开发环境：

1. Windows 主机可用的 `.NET SDK 8`
2. 一份可运行 CounterStrikeSharp 的 CS2 本地环境
3. 任意顺手的编辑器或 IDE

你不需要额外准备大型 C# 生态，只需要能完成：

- `dotnet build`
- `dotnet publish`
- 复制产物到 CS2 目录
- 启动游戏测试

### 4. 当前主机的已确认环境

已确认 Windows 主机上可用：

- `.NET SDK 8.0.422`
- `MSBuild 17.11`
- `win-x64`

因此当前插件应默认使用：

- `TargetFramework: net8.0`

### 5. 插件工程建议

推荐使用最小 `.csproj` 形态：

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <AssemblyName>OfflineMatchTelemetry</AssemblyName>
    <RootNamespace>OfflineMatchTelemetry</RootNamespace>
  </PropertyGroup>

  <ItemGroup>
    <PackageReference Include="CounterStrikeSharp.API" Version="1.0.367" />
  </ItemGroup>
</Project>
```

第一版不要引入额外库，除非确实必要。

### 6. 推荐的第一版实现范围

第一版只实现以下事件即可：

- `ROUND_START`
- `PLAYER_HURT`
- `PLAYER_DEATH`
- `ROUND_END`

并写入单个 `telemetry.db` 中的 `matches`、`rounds`、`round_players` 与 `match_players` 表。

这是最小可闭环版本：

- 能验证事件能否稳定拿到
- 能验证 `match_id / round` 外键关联
- 能验证前端是否能按预期读取 SQLite 原始表

### 7. 编译方式

在当前插件目录下，按单个项目编译：

```bash
dotnet build OfflineMatchTelemetry.csproj
```

如果要指定输出目录：

```bash
dotnet build OfflineMatchTelemetry.csproj -o ./build-out
```

如果要生成更适合分发的产物：

```bash
dotnet publish OfflineMatchTelemetry.csproj -c Release -o ./publish
```

### 8. 开发形态与最终形态

#### 8.1 开发形态

开发时，它是一个普通 C# 项目，例如：

```text
OfflineMatchTelemetry/
  OfflineMatchTelemetry.csproj
  OfflineMatchTelemetry.cs
  EventModels.cs
  JsonLineFileSink.cs
```

或者更小：

```text
OfflineMatchTelemetry/
  OfflineMatchTelemetry.csproj
  OfflineMatchTelemetry.cs
```

#### 8.2 最终运行形态

最终给游戏使用的是编译产物，而不是源码：

```text
OfflineMatchTelemetry/
  OfflineMatchTelemetry.dll
  OfflineMatchTelemetry.deps.json
  OfflineMatchTelemetry.pdb
  其他依赖.dll
```

然后把整个目录放到：

```text
CS2/game/csgo/addons/counterstrikesharp/plugins/OfflineMatchTelemetry/
```

### 9. 调试方式

对当前插件，最实际的调试方式不是复杂调试器，而是：

1. 编译插件
2. 复制到 CS2 的插件目录
3. 启动 CS2
4. 进入 bot 对局
5. 查看控制台输出、插件日志和 `telemetry.db`

第一阶段主调试手段：

- `Console.WriteLine`
- CounterStrikeSharp 控制台日志
- SQLite 表与外键检查

### 10. 部署位置

最终部署目录：

```text
CS2/game/csgo/addons/counterstrikesharp/plugins/OfflineMatchTelemetry/
```

例如：

```text
CS2/game/csgo/addons/counterstrikesharp/plugins/OfflineMatchTelemetry/
  OfflineMatchTelemetry.dll
  OfflineMatchTelemetry.deps.json
  OfflineMatchTelemetry.pdb
```

### 11. 运行要求

默认仍以离线本地测试环境为主。

通常应准备：

- CounterStrikeSharp 可运行环境
- CS2 本地测试环境
- `-insecure` 启动参数

### 12. 打包方式

#### 12.1 自己调试

通常不需要额外打包。

流程：

- 编译插件
- 复制 DLL 和依赖到游戏目录
- 直接测试

#### 12.2 发给别人使用

建议把最终产物目录打包成 zip，例如：

```text
OfflineMatchTelemetry/
  OfflineMatchTelemetry.dll
  依赖项...
  README 或 config
```

然后让使用者把这个目录复制到：

```text
game/csgo/addons/counterstrikesharp/plugins/
```

### 13. 推荐的实际开发路线

推荐路线如下：

1. 先新建最小 `OfflineMatchTelemetry.csproj`
2. 第一版只接 `ROUND_START / PLAYER_HURT / PLAYER_DEATH / ROUND_END`
3. 写入 SQLite 原始数据表
4. 每次改动后只重新编译当前插件
5. 将产物复制到 CS2 插件目录测试
6. 拿真实 bot 对局验证输出字段是否足够支撑后续个人表现计算

### 14. 与后续分析程序的关系

后续 `Go / Python` 消费程序不应依赖插件源码结构，只依赖插件输出的数据格式。

理想边界是：

- 插件负责稳定写入 SQLite 原始数据表
- CS2SSFrontend 负责维护派生统计并计算 rating / ADR / KAST / 个人表现

这样后续分析逻辑迭代时，不需要频繁改动 C# 插件。

### 15. 最重要的工程结论

1. `OfflineMatchTelemetry` 是一个独立 CounterStrikeSharp 插件
2. 它必须先编译，再部署到游戏目录
3. 它的开发形态是一个普通 C# 项目
4. 它的最终形态是一组编译产物文件
5. 外部统计程序应当保持独立，用 Go / Python 等熟悉语言开发
