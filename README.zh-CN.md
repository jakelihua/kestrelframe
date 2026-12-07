# KestrelFrame

**把零散的点子、做过的事和真实反馈，变成一条你能走下去的副业路线。**

[English](README.md) · [Harness 设计与验证](#长上下文与任务恢复) · [制作日志](docs/build-log.md) · [MIT 许可证](LICENSE)

[**下载 macOS 客户端（v0.8.1）**](https://github.com/jakelihua/kestrelframe/releases/download/v0.8.1/KestrelFrame-v0.8.1-macOS-arm64.zip) · [体验离线 HTML 演示](https://github.com/jakelihua/kestrelframe/releases/download/v0.8.1/KestrelFrame-v0.8.1-Activity-Mock.html) · [版本说明](https://github.com/jakelihua/kestrelframe/releases/tag/v0.8.1)

![KestrelFrame 新版副业路线，使用虚构数据](docs/route-preview.jpg)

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

1. **从一个例子开始。** 点击「开始探索」，讲一次别人找你帮忙的真实经历。助手优先一次追问一个问题。点某条发言下的「存这条经历」，或用「合并存档」把剩余发言合成一条经历。保存前可以编辑。
2. **记一条。** 在「副业档案」里记录一个点子、一项经历、别人说过的一句反馈，或者一次试验的结果。
3. **生成或更新规划。** 助手结合近期记录和上一版已批准规划，提交 `side-hustle-strategy.md`。也可以勾选「保存后生成规划提案」。
4. **审查再写入。** 先核对实验目标、第一步、预算和继续条件。「能说明什么」写明观察结果可以支持的结论。也可以展开逐行差异和完整文档，批准后才写入工作区。
5. **带着结果回来。** 在「本周实验」点「记结果」，分别记你实际做了什么、对方实际做了什么。结果和当时获批的规划关联。点击「根据结果更新」，就能审阅下一版因此改了哪一步。没有回复先视为触达证据不足。

## 本地运行

### macOS 客户端

Apple Silicon Mac（macOS 13+）可直接下载 ZIP，解压后打开 KestrelFrame。客户端需要 Node.js 22+。离线 HTML 演示可直接用浏览器打开，使用虚构数据，刷新后重置。[下载 macOS ZIP](https://github.com/jakelihua/kestrelframe/releases/download/v0.8.1/KestrelFrame-v0.8.1-macOS-arm64.zip) · [下载离线演示](https://github.com/jakelihua/kestrelframe/releases/download/v0.8.1/KestrelFrame-v0.8.1-Activity-Mock.html)

如果要从源码构建，另需 macOS Command Line Tools。

```sh
git clone https://github.com/jakelihua/kestrelframe.git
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

### 自托管账号模式

账号模式允许用户自行注册、登录，在各自的私人工作区里探索想法、积累档案、生成规划，也可以使用工作区 Agent。账号模式需要支持内置 SQLite 的 Node.js 22.13 或更新版本。桌面端和 `--root` 本地模式依然可以直接打开工作区。

```sh
node src/web.js --accounts "$HOME/.kestrelframe/server"
```

打开 [127.0.0.1:4173](http://127.0.0.1:4173)，点击「创建账号」。模型由自托管者使用与本地模式相同的环境变量配置。启动时加上 `--invite-only` 可改为邀请制。管理员可在同一数据目录里签发邀请码或密码重置码，48 小时有效，各只能使用一次。重置后工作区保留，原登录会话失效。

```sh
node src/invite.js create alex --accounts "$HOME/.kestrelframe/server"
node src/invite.js reset alex --accounts "$HOME/.kestrelframe/server"
```

跨设备访问时，在 HTTPS 反向代理后启动单个 KestrelFrame 实例，并添加 `--public-origin https://your-domain.example`。代理负责 TLS，保留公开的 `Host` 和浏览器 `Origin`，将请求转发至 `127.0.0.1:4173`，并关闭响应缓冲以保留流式更新。域名、证书和数据备份由自托管者管理。

## Harness 怎么支撑这个助手

- **做长任务时，每一步都有存档。** 界面会在运行中更新已保存的任务步骤与工具结果。模型请求失败后，可以从已保存的会话继续。
- **规划改动由用户决定。** 规划任务只允许提议修改自己的策略文件。批准时，运行时会比对现有文件，避免覆盖等待期间发生的改动。
- **同一套运行时可以处理两类任务。** 副业规划读取本次提供的记录和上一版策略。通用工作区对话还可以读本地文本、拆任务、委派只读助手。
- **模型和工具可以替换。** 支持 DeepSeek、兼容 Chat Completions 的模型服务和自定义适配器。JavaScript 项目可通过 `createHarness` 嵌入并注册工具。

模型适配、工具注册和 Agent 执行循环各有独立接口。这一设计可对照 DeepSeek Harness 为运行时、工具和服务实现设置的扩展边界。[DeepSeek Harness 包结构](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/README.md)

### 长上下文与任务恢复

#### 设计依据

- **历史窗口按完整轮次裁剪。** Liu 等人发现，即使模型支持长上下文，关键信息位于输入中段时，检索表现也可能下降。LangGraph 文档给出了保留完整存档、在调用模型前裁剪输入的做法。KestrelFrame 从最近一轮向前选取完整历史，保留同一轮内的工具调用与结果配对。[Lost in the Middle（TACL 2024）](https://aclanthology.org/2024.tacl-1.9/) · [LangGraph 消息裁剪](https://docs.langchain.com/oss/python/langgraph/add-memory#trim-messages)
- **委派任务使用独立上下文。** Deep Agents 用隔离的子 Agent 承担多步探索，主 Agent 只接收结论。KestrelFrame 给子 Agent 单独的消息序列和只读工具，避免把文件读取的中间结果带回主对话。[Deep Agents 子 Agent](https://docs.langchain.com/oss/python/deepagents/subagents#why-use-subagents)
- **长期信息放在对话窗口之外。** Anthropic 的结构化笔记方案把需要延续的信息保存在上下文之外，再在后续任务中读入。KestrelFrame 将用户确认的副业记录和获批规划保存到工作区，每次更新时按预算读取近期记录和上一版规划。规划引用稳定的记录编号，用户可以回查建议的依据。[Anthropic 上下文工程指南](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents#structured-note-taking)
- **限制工具结果正文，保留协议字段。** Anthropic 把原始工具输出列为可精简的上下文来源。KestrelFrame 将超长结果变为带截断标记的预览。DeepSeek Chat Completions 要求助手的 `tool_calls` 后紧跟逐项匹配的工具消息，因此裁剪仅作用于正文，执行队列也独立于消息历史。[Anthropic 上下文工程指南](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents#compaction) · [DeepSeek 工具调用协议](https://api-docs.deepseek.com/guides/tool_calls/#inserting-tool-calls-mid-conversation)
- **任务恢复依靠持久化检查点。** LangGraph 的持久化文档将检查点用于跨轮状态、故障恢复和人工介入。KestrelFrame 在执行边界保存会话和待处理调用，恢复时从存档继续。文件写入借鉴 OpenCode 的 `ask` 审批机制，并在批准时重新校验文件内容，防止覆盖等待期间的改动。[LangGraph 持久化](https://docs.langchain.com/oss/python/langgraph/persistence) · [OpenCode 权限规则](https://opencode.ai/docs/permissions/#actions)

下表中的轮数、条数和字符上限是 KestrelFrame 的工程默认值。规划按近期原文的体积判断是否需要目录。若上次批准后只新增了一条关联该版本的实验结果，并且旧引用与新结果都能直接放入预算，优先用这组原文生成更新。[四种档案规模的实模对照](experiments/README.md#003--按需读取策略校准)

#### 验证结果

| 机制 | 验证结果 |
| --- | --- |
| **对话窗口。** 保留当前轮与最近最多 3 轮完整历史，历史消息序列化后最多 24,000 字符。只读子 Agent 使用独立上下文。 | 在 100 轮模拟对话中，第 100 轮传给模型接口的消息序列化后为 **13,294 字符**，同一轮带上全部历史则是 **365,797 字符**。[运行时](src/index.js#L58-L72) |
| **跨会话记忆。** 磁盘保留完整档案。较短的档案直接带入最多 20 条记录。更新时优先纳入最新记录及上一版引用的至多两条历史原始记录，同时带入获批规划的前 4,600 字符。 | 重新打开工作区后，**30 条**模拟记录全部可读。在无历史引用的短记录用例里，提示词带入最新 **20 条**和原规划的 **4,600 字符**。回归测试也验证了滑出近期窗口的旧证据能和新结果一起进入提示词。[规划提示词](src/side-hustle.js) |
| **长档案按需读取。** 保留关键原文，再给出最多 32 条档案预览。规划助手可按编号读取目录里的原文。同一轮内重复读取会引用已提供的内容。提交规划时，运行时会校验草案引用的目录项是否已读过原文。 | 在 20 条长记录的离线用例里，初始档案数据从 **7,952 降至 1,814 字符**。第一次读取同一条记录返回 **451 字符**，重复读取返回 **74 字符**。回归测试还覆盖了中断恢复、目录外编号和未读引用。[复现脚本](experiments/check-context.js) |
| **工具输出裁剪。** 大结果会标记为已截断，并以预览形式回传。 | 一次模拟工具调用中，工具消息正文从 **60,021 字符降到 8,036 字符**，原调用 ID 随结果一起保留。[工具结果处理](src/tools.js#L58-L64) |
| **检查点与任务恢复。** 模型报错、达到步数上限或等待审批时，运行时保留续跑所需的状态。 | DeepSeek 联调时，消费待执行队列曾误删历史调用，导致工具结果无法和原 ID 配对。修复后，待执行队列独立维护。回归测试覆盖了调用配对、模型报错续跑和 CLI 跨进程审批续跑。[制作日志](docs/build-log.md#L11) · [回归测试](test/harness.test.js) |

运行 `node experiments/check-context.js` 可复现表中的离线体积检查，使用模拟模型接口和数据。运行 `node --test` 可验证恢复和引用约束。上表按 JavaScript 字符串长度计。「执行详情」会显示服务商返回的输入、输出与缓存 Token，并将计数保存在会话里。按需读取会增加工具往返，整条任务的 Token、延迟和回答质量需要按任务一起比较。[复现脚本](experiments/check-context.js) · [DeepSeek 上下文缓存说明](https://api-docs.deepseek.com/guides/kv_cache/)

## 研究依据与产品实验

KestrelFrame 用研究决定该验证什么。产品要验证的问题是，一条有记录的真实经历，能不能变成一个用户做得完、做完后知道该继续还是调整的小实验。

| 产品设计 | 研究来源 |
| --- | --- |
| 从手里的技能、材料和能联系到的人出发，先设可承受的时间和现金上限。 | [Sarasvathy 的效果推理理论（2001）](https://www.jstor.org/stable/259121) |
| 在开做之前写出要验证的假设、要观察的行为，以及什么结果意味着该停下来。 | [Camuffo 等人的随机试验](https://doi.org/10.1287/mnsc.2018.3249)及[更大规模的 2024 年复现](https://doi.org/10.1002/smj.3580)。复现研究也提示了合理停止错误方向的价值。 |
| 给第一步设一个具体触发点，到了那个时刻就知道做什么。 | [Gollwitzer 与 Sheeran 的执行意图元分析（2006）](https://doi.org/10.1016/S0065-2601%2806%2938002-1) |

[实验日志](experiments/README.md)记录了对照方案和采纳门槛。案例覆盖无人回复、说喜欢却没实际使用、反复使用却没付费等情形。首轮中，改进版给出具体启动条件的案例从 **0/6 升至 3/6**，把时间分配和现金上限都写进本周实验的案例从 **1/6 升至 3/6**。它也曾擅自推定两组联系人重合，因此暂不替换默认版本。本轮检查的是生成结果，实际用户会不会去做，要用后续试用另外验证。

## 副业工作台

- **开始探索。** 从一个具体例子聊起。选中发言可保存为经历、点子、反馈或复盘，然后用该记录生成实验。等待模型时仍可翻看档案。
- **执行与审批。** 行动路线突出今天先做、本周要验证的事和最近结果。审批逐项对齐新旧实验的目标、动作、观察信号和继续条件，把复盘原文放在一旁。确认后才写入新版规划。[审批页实拍](docs/review-preview.jpg)
- **核对证据。** 宽屏点编号就能在分析旁核对原文，窄屏关闭弹窗后回到原引用。档案支持按正文或 `#编号` 搜索，按类别筛选，分别回看实际做的事和观察到的结果。[方向分析实拍](docs/analysis-preview.jpg)

「记录图」先显示最近一次实验结果，并标出记录实验结果的日期。选中某天就能看当天发生了什么，其他经历可以按需展开。保存新的实验结果后，记录图会自动选中对应日期。早期工作台设计参考了 [Shadcn Admin](https://shadcn-admin.netlify.app/)。

## 数据放在哪里

副业档案和会话保存在工作区的 `.harness/`，获批的规划以 Markdown 保存。本地模式使用你选中的目录。账号模式把账号库和每个用户的工作区保存在配置目录的 `.kestrelframe-accounts/` 下，服务端按登录身份确定每次请求可以访问的工作区。

密码使用加盐 scrypt 保存。服务端只保存登录令牌的摘要，退出时撤销登录，令牌最长有效 7 天。配置公开 HTTPS 地址后，Cookie 启用 Secure、HttpOnly 和 SameSite。[OWASP 密码存储指南](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [OWASP 会话管理指南](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

密码重置会撤销旧登录。切回工作台时浏览器立即复核登录状态，停留在页面时每 15 秒复核一次。登录失效后，工作台和弹窗会收起并返回登录。

服务在任务执行中中断时，重启后可以从原会话继续。运行时会回收已退出进程留下的锁，并保留活跃进程的锁。升级前请先停止正在使用同一工作区的旧版本进程。

生成策略时，选中的记录、长档案目录与按需读出的原文、上一版规划的部分内容会发送给当前实例配置的模型。更新由你发起。优势和机会需要用真实行为、客户反馈和实验结果验证。

## 参与开发

```sh
node --test
node src/cli.js --help
```

测试覆盖文件审批、工作区边界、会话恢复、逐行差异、档案持久化和实时检查点。欢迎提交能复现的问题，也欢迎分享匿名案例，告诉我们哪类规划看着合理却难以执行。

[MIT 许可证](LICENSE)
