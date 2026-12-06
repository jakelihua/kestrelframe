# KestrelFrame

**把零散的点子、做过的事和真实反馈，变成一条你能走下去的副业路线。**

[English](README.md) · [MIT 许可证](LICENSE)

你可能还没想清楚做什么副业，但手里往往已经有线索。比如别人总来找你解决同一类问题，你随手做的模板被反复转发，或者某次很小的尝试，让你看见了真实需求。KestrelFrame 帮你把这些容易被忽略的线索留住，从中找出可迁移的能力，再把一个方向拆成这周就能做的验证。

KestrelFrame 是一个开源副业助手。它用本地档案积累你的点子、经验、反馈和复盘，从有编号的记录里提炼优势画像，再生成一份可以审批、更新和回看的行动规划。

## 它能帮你做什么

| 你遇到的问题 | KestrelFrame 给出的东西 |
| --- | --- |
| 点子散在好几个地方，一忙就忘 | 一份持续积累、有编号的副业档案 |
| 会做很多事，说不清哪项能力值得拿去做副业 | 一份能追溯到原始记录的优势画像，区分观察、外部反馈和待验证假设 |
| 想法太多，周末只有几个小时 | 少数几个优先方向，写清目标客户、问题、已有证据和缺口 |
| 每次都重新做计划，做完也不知道要不要继续 | 一个 7 天实验、一条 30 天路线，以及下一次复盘的继续、调整或停止条件 |

比如，你记下「同事经常请我把杂乱表格整理成模板」「两个人主动找我拿了副本」「其中一人说每周能少花 30 分钟」。助手可以据此提出一个假设：你擅长把重复流程做成别人能用的产物。接下来可以拿一个模板请三位潜在用户试用，记录谁真的用了、卡在哪里、是否愿意为省下的时间付费。下一版规划就从这些结果出发。

## 用法

1. **记一条。** 在「副业档案」里记录一个点子、一项经历、别人说过的一句反馈，或者一次试验的结果。
2. **生成或更新规划。** 助手结合近期记录和上一版已批准规划，提交 `side-hustle-strategy.md`。也可以勾选「保存后生成规划提案」。
3. **审查再写入。** 审批卡片列出行号、增加和删除的内容。可展开完整文档核对，批准后才写入工作区。
4. **带着结果回来。** 执行一个小实验，把成败记回档案。新记录会提示你更新规划，下一版再判断哪些方向该继续。

## 本地运行

### macOS 客户端

准备 Node.js 22+ 和 macOS Command Line Tools，然后构建并打开客户端。

```sh
git clone https://github.com/jakelihua/local-harness.git kestrelframe
cd kestrelframe
sh desktop/build.sh "$PWD/KestrelFrame.app"
open "$PWD/KestrelFrame.app"
```

点击**打开工作区**，建议为副业选一个独立文件夹。通过**模型连接**接入 DeepSeek，进入**副业档案**保存第一条记录，就可以生成策略。客户端使用 AppKit 和 WebKit，为所选工作区启动仅本机可访问的服务。

### macOS 或 Linux 浏览器

```sh
node src/web.js --root /path/to/your/venture
```

打开 [127.0.0.1:4173](http://127.0.0.1:4173)。在启动前设置 `DEEPSEEK_API_KEY`，默认接入 `deepseek-flash`。兼容服务可用 `HARNESS_BASE_URL`、`HARNESS_MODEL` 和服务所需的 `HARNESS_API_KEY` 配置。没有配置模型时，可以记档案，也可以体验固定流程的演示对话。想在空目录里试，可以用 `node src/web.js --root "$(mktemp -d)" --demo`。

## Harness 怎么支撑这个助手

- **做长任务时，每一步都有存档。** 界面会在运行中更新已保存的任务步骤与工具结果。模型请求失败后，可以从已保存的会话继续。
- **规划改动由用户决定。** 规划任务只允许提议修改自己的策略文件。批准时，运行时会比对现有文件，避免覆盖等待期间发生的改动。
- **同一套运行时可以处理两类任务。** 副业规划读取本次提供的记录和上一版策略。通用工作区对话还可以读本地文本、拆任务、委派只读助手。
- **模型和工具可以替换。** 支持 DeepSeek、兼容 Chat Completions 的模型服务和自定义适配器。JavaScript 项目可通过 `createHarness` 嵌入并注册工具。

模型和工具扩展参考了 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)，任务计划与只读委派参考了 [Deep Agents](https://github.com/langchain-ai/deepagents)，可审批写入参考了 [OpenCode](https://opencode.ai/docs/permissions/)。

## 界面设计参考

工作台的布局参考 [Shadcn Admin](https://shadcn-admin.netlify.app/)，规划标签的键盘交互参考 [Radix Tabs](https://www.radix-ui.com/primitives/docs/components/tabs)，档案统计卡参考 [Tremor](https://www.tremor.so/)。策略默认打开本周实验，可以再切换查看优势、方向、长期路线和完整原稿。

## 数据放在哪里

副业档案和会话保存在工作区的 `.harness/`，获批的规划以 Markdown 保存在当前目录。如果工作区是 Git 仓库，请仅在你打算分享时才提交这些个人内容。生成策略时，近期记录和上一版部分内容会发送给当前模型。更新由你发起，没有后台定时任务。优势和机会需要用真实行为、客户反馈和实验结果验证。

## 参与开发

```sh
node --test
node src/cli.js --help
```

测试覆盖文件审批、工作区边界、会话恢复、逐行差异、档案持久化和实时检查点。欢迎提交能复现的问题，也欢迎分享匿名案例，告诉我们哪类规划看着合理却难以执行。

[MIT 许可证](LICENSE)
