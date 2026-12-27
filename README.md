# Codex Pulse

在 Windows 版 Codex 的对话右侧，查看**还剩多少额度、任务做到哪一步、哪些模型用了最多 Token**。

Local usage and task dashboard for Codex on Windows. Compare token usage by conversation and project. Chinese interface, optional auto-open, no API key required.

**[下载 Windows 安装包 v1.3.0](https://github.com/LeonMMM/codex-pulse/releases/download/v1.3.0/Codex-Pulse-1.3.0-Windows.zip)**　·　[安装步骤](#安装)　·　[版本发布](https://github.com/LeonMMM/codex-pulse/releases)　·　[反馈与建议](https://github.com/LeonMMM/codex-pulse/issues/new/choose)

**Quick start** — [Download the Windows ZIP](https://github.com/LeonMMM/codex-pulse/releases/download/v1.3.0/Codex-Pulse-1.3.0-Windows.zip), extract it, and run `更多选项\仅安装手动版.cmd` for manual mode. Restart Codex and type `@Codex Pulse Open the dashboard on the right`. The optional auto-open installer edits your personal Codex instructions.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png">
  <img src="docs/images/overview-light.png" alt="用量概览，包含请求热力图、额度、缓存命中率和模型明细" width="100%">
</picture>

所有截图均为模拟数据。可单独查看 [浅色概览](docs/images/overview-light.png) 和 [深色概览](docs/images/overview-dark.png)。

## v1.3.0 新增对话与项目用量

打开 **用量 → Token 分类**，按消耗从高到低查看各对话或项目的 Token 数量和占比。

- **按对话**　点击对话查看输入、输出、缓存和关联子智能体的消耗。子智能体用量计入主对话，找不到父对话时单列。
- **按项目**　点击项目查看其中的对话和项目内占比。优先使用 Codex 项目标识，其次匹配项目根目录，最后按工作目录归类。

<p align="center">
  <img src="docs/images/usage-projects.png" alt="按项目查看 Token 消耗和占比" width="42%">
  <img src="docs/images/usage-chats.png" alt="深色主题下按对话查看 Token 消耗和占比" width="35%">
</p>

对话标题来自本机元数据，缺少标题时显示时间和短编号。分享截图前请遮盖敏感内容。

## 在对话里能看到什么

| 视图 | 可以查看的内容 |
| --- | --- |
| 任务 | 当前项目、Git 分支、步骤清单、工具调用次数和关联子智能体进度 |
| 指标 | 上下文占用、缓存输入、生成速度曲线、5 小时与每周剩余额度 |
| 用量 | 按来源和账号筛选请求与 Token，查看活动热力图、模型占比、参考费用和首字耗时 |

<p align="center">
  <img src="docs/images/tasks.png" alt="右侧任务页，显示步骤和子智能体" width="42%">
  <img src="docs/images/metrics.png" alt="右侧指标页，显示上下文、双环额度和趋势" width="42%">
</p>

这是第三方插件。默认使用 Codex 内置浏览器的右侧面板，无需另开窗口。指标显示在面板内，原生输入框保持不变。需要跨窗口置顶时，可明确要求打开独立悬浮窗。

## 安装

如已安装旧版，解压新包后重新运行对应模式的安装脚本，再重启 Codex。

1. 在 Windows 上安装并登录 Codex 桌面端，先打开一次客户端。
2. [下载 Windows 安装包](https://github.com/LeonMMM/codex-pulse/releases/download/v1.3.0/Codex-Pulse-1.3.0-Windows.zip) 并**完整解压**。保留 `package` 目录及其内部文件。
3. 选择下表中的一个脚本，双击运行。看到安装成功后，完全退出再打开 Codex。

| 想怎样使用 | 双击运行 | 如何打开 |
| --- | --- | --- |
| 按需打开，适合先试用 | `更多选项\仅安装手动版.cmd` | 在新对话中输入 `@Codex Pulse 在右侧打开面板` |
| 每个新对话都尝试打开 | `安装并自动打开.cmd` | 新建普通对话并发送第一条消息 |

> **自动模式会修改 Codex 个人指令。** 它在 `CODEX_HOME` 下的 `AGENTS.md` 或已有非空的 `AGENTS.override.md` 中加入带起止标记的规则。规则要求 Codex 在本机新建的主对话首轮调用插件。恢复旧对话、子智能体、自动化和 CLI 会跳过。切回手动模式会移除这段规则。[查看规则和写入逻辑](package/auto-config.mjs)

安装器通过 Codex CLI 注册本地源 `pulse-local` 和插件 `codex-pulse@pulse-local`。它会查找系统或客户端自带的 Node.js，无需运行 npm。若找不到可用版本，请安装支持 `node:sqlite` 的 [Node.js](https://nodejs.org/) 22.13 或更高版本。

### 常用指令

- `@Codex Pulse 在右侧打开任务面板`
- `@Codex Pulse 显示用量概览`
- `@Codex Pulse 查看会话指标`
- `@Codex Pulse 用模拟数据演示面板`

### 关闭或卸载

运行 `更多选项\关闭自动打开.cmd` 即可保留插件、关闭自动打开。运行 `更多选项\卸载插件.cmd` 会撤销插件和本地源的注册，并移除自动打开规则。卸载后会保留本地源文件、主题偏好和防重复打开记录。建议保留 ZIP，方便以后卸载。

## 数据与隐私

- 面板从本机 Codex 会话与归档记录、SQLite 元数据、配置和 Git 分支信息生成统计。账号标识使用截短的哈希值。面板可能显示项目名、任务步骤、工具名和分支名。
- 面板服务仅监听 `127.0.0.1`，使用随机端口和临时访问链接。插件没有遥测功能。主动要求在聊天中汇报用量时，相应摘要会进入当前对话。
- 本地插件源和主题偏好位于 `%LOCALAPPDATA%\CodexPulse`。自动打开设置与去重标记位于 `CODEX_HOME\codex-pulse`。未设置 `CODEX_HOME` 时默认使用 `%USERPROFILE%\.codex`。
- **请勿公开临时链接、登录凭据、原始会话日志或整个 `.codex` 文件夹。** 在 Issues 发截图前，请先遮盖账号、任务和项目内容。

## 常见问题

**没有自动打开？** 尝试手动指令。自动模式依赖客户端提供的 `open_in_codex`、本机会话元数据和工具权限。客户端版本、项目规则或企业策略可能影响它。若插件列表中没有 Pulse，请检查安装窗口的提示并重启客户端。

**额度为空，或与其他设备不一致？** 额度取自这台电脑最近的有效日志快照。缺失或过期时无法推断实时余额。用量默认按本轮周额度周期汇总，无法确定重置时间时使用最近 7 天。

**数字应该怎样理解？** 面板可见时约每 4 秒刷新。生成速度根据本地事件估算。参考费用仅统计内置价格表能匹配的请求，实际账单以服务方为准。模型状态仅反映本地记录。

## 开发与反馈

安装逻辑在 [package/setup.mjs](package/setup.mjs)，面板源码在 [package/plugins/codex-pulse](package/plugins/codex-pulse)。在仓库根目录运行以下命令即可测试和查看模拟用量摘要。

```powershell
node --test
.\package\plugins\codex-pulse\run.cmd --summary --demo
```

如果你愿意再用一次这个面板，欢迎点 **Star**。也欢迎在 [Issues](https://github.com/LeonMMM/codex-pulse/issues/new/choose) 留下最常看的指标、遇到的问题，或希望支持的平台。

[MIT License](LICENSE) · LeonMMM
