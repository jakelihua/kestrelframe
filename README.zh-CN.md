# KestrelFrame

**把零散的点子、做过的事和真实反馈，变成一条你能走下去的副业路线。**

[English](README.md) · [制作日志](docs/build-log.md) · [MIT 许可证](LICENSE)

[**下载 macOS 客户端（v0.8.0）**](https://github.com/jakelihua/local-harness/releases/download/v0.8.0/KestrelFrame-v0.8.0-macOS-arm64.zip) · [体验离线 HTML 演示](https://github.com/jakelihua/local-harness/releases/download/v0.8.0/KestrelFrame-Activity-Mock.html) · [版本说明](https://github.com/jakelihua/local-harness/releases/tag/v0.8.0)

![KestrelFrame 副业路线与动态记录图，使用虚构数据](docs/activity-preview.jpg)

你可能还没想清楚做什么副业，但手里往往已经有线索。比如别人总来找你解决同一类问题，你随手做的模板被反复转发，或者某次很小的尝试，让你看见了真实需求。KestrelFrame 帮你把这些容易被忽略的线索留住，从中找出可迁移的能力，再把一个方向拆成这周就能做的验证。

KestrelFrame 是一个开源副业助手。它用本地档案积累你的点子、经验、反馈和复盘，从有编号的记录里提炼优势画像，再生成一份可以审批、更新和回看的行动规划。

## 它能帮你做什么

| 你遇到的问题 | KestrelFrame 给出的东西 |
| --- | --- |
| 点子散在好几个地方，一忙就忘 | 一份持续积累、有编号的副业档案 |
| 会做很多事，说不清哪项能力值得拿去做副业 | 一份能追溯到原始记录的优势画像，区分观察、外部反馈和待验证假设 |
| 想法太多，周末只有几个小时 | 少数几个优先方向，写清目标客户、问题、已有证据和缺口 |
| 每次都重新做计划，做完也不知道要不要继续 | 一个 7 天实验、一条 30 天路线，以及下一次复盘的继续、调整或停止条件 |
| 想回看哪天试了什么、收到了什么反馈 | 一张按天更新的记录图，点柱子可以查看当天的经历、反馈和实验结果 |

比如，你记下「同事经常请我把杂乱表格整理成模板」「两个人主动找我拿了副本」「其中一人说每周能少花 30 分钟」。助手可以据此提出一个假设：你擅长把重复流程做成别人能用的产物。接下来可以拿一个模板请三位潜在用户试用，记录谁真的用了、卡在哪里、是否愿意为省下的时间付费。下一版规划就从这些结果出发。

## 用法

1. **从一个例子开始。** 点击「开始探索」，讲一次别人找你帮忙的真实经历。助手优先一次追问一个问题。对话中有值得留下的内容，可以点「存为一条经历」，确认文字后再存档。
2. **记一条。** 在「副业档案」里记录一个点子、一项经历、别人说过的一句反馈，或者一次试验的结果。
3. **生成或更新规划。** 助手结合近期记录和上一版已批准规划，提交 `side-hustle-strategy.md`。也可以勾选「保存后生成规划提案」。
4. **审查再写入。** 审批卡片列出行号、增加和删除的内容。可展开完整文档核对，批准后才写入工作区。
5. **带着结果回来。** 在「本周实验」点「记结果」，分别记你实际做了什么、对方实际做了什么。结果和当时获批的规划关联。点击「根据结果更新」，就能审阅下一版因此改了哪一步。没有回复先视为触达证据不足。

## 本地运行

### macOS 客户端

Apple Silicon Mac（macOS 13+）可直接下载 ZIP，解压后打开 KestrelFrame。客户端需要 Node.js 22+。离线 HTML 演示可直接用浏览器打开，使用虚构数据，刷新后重置。[下载 macOS ZIP](https://github.com/jakelihua/local-harness/releases/download/v0.8.0/KestrelFrame-v0.8.0-macOS-arm64.zip) · [下载离线演示](https://github.com/jakelihua/local-harness/releases/download/v0.8.0/KestrelFrame-Activity-Mock.html)

如果要从源码构建，另需 macOS Command Line Tools。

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

## 研究依据与产品实验

KestrelFrame 用研究决定该验证什么。产品要验证的问题是，一条有记录的真实经历，能不能变成一个用户做得完、做完后知道该继续还是调整的小实验。

| 产品设计 | 研究来源 |
| --- | --- |
| 从手里的技能、材料和能联系到的人出发，先设可承受的时间和现金上限。 | [Sarasvathy 的效果推理理论（2001）](https://www.jstor.org/stable/259121) |
| 在开做之前写出要验证的假设、要观察的行为，以及什么结果意味着该停下来。 | [Camuffo 等人的随机试验](https://doi.org/10.1287/mnsc.2018.3249)及[更大规模的 2024 年复现](https://doi.org/10.1002/smj.3580)。复现研究也提示了合理停止错误方向的价值。 |
| 给第一步设一个具体触发点，到了那个时刻就知道做什么。 | [Gollwitzer 与 Sheeran 的执行意图元分析（2006）](https://doi.org/10.1016/S0065-2601%2806%2938002-1) |

[实验日志](experiments/README.md)记录了对照方案和采纳门槛。案例覆盖无人回复、说喜欢却没实际使用、反复使用却没付费等情形。首轮中，改进版给出具体启动条件的案例从 **0/6 升至 3/6**，把时间分配和现金上限都写进本周实验的案例从 **1/6 升至 3/6**。它也曾擅自推定两组联系人重合，因此暂不替换默认版本。本轮检查的是生成结果，实际用户会不会去做，要用后续试用另外验证。

## 界面设计参考

桌面工作台有三个主入口：「开始探索」「副业路线」「副业档案」。路线页把当前建议放在顶部，一张卡片交代本周先做什么、投入多少、观察什么。下方按周展示接下来 30 天的建议和推进条件。切换「方向分析」，可以看优势依据、备选方向和调整理由，并点开具体档案记录。点「记结果」分别记下实际动作和观察结果，之后可对照新旧动作再决定是否更新。早期工作台设计参考了 [Shadcn Admin](https://shadcn-admin.netlify.app/)。

「记录图」按天显示记录条数。选一天就能查看当天的内容并跳回档案。保存新实验结果后，图会自动选中新记录所在的日期，继续保留你做过的动作和观察结果。

## 数据放在哪里

副业档案和会话保存在工作区的 `.harness/`，获批的规划以 Markdown 保存在当前目录。如果工作区是 Git 仓库，请仅在你打算分享时才提交这些个人内容。生成策略时，近期记录和上一版部分内容会发送给当前模型。更新由你发起，没有后台定时任务。优势和机会需要用真实行为、客户反馈和实验结果验证。

## 参与开发

```sh
node --test
node src/cli.js --help
```

测试覆盖文件审批、工作区边界、会话恢复、逐行差异、档案持久化和实时检查点。欢迎提交能复现的问题，也欢迎分享匿名案例，告诉我们哪类规划看着合理却难以执行。

[MIT 许可证](LICENSE)
