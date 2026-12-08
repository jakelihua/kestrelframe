# KestrelFrame 制作日志

[English summary](#english-summary) · [项目首页](../README.zh-CN.md) · [实验日志](../experiments/README.md)

这份日志记产品怎么从一个 Agent 运行时，变成一个能陪用户发现和验证副业方向的桌面助手。版本说明交付了什么，这里主要记为什么做、试出来什么，以及哪些想法还没有证据。

## 从 Harness 到副业助手

**v0.1 · 先把 Agent 执行跑通。** 最早的 Local Harness 是 Node.js CLI 和 JavaScript SDK，先实现模型适配、工具注册、会话续跑、只读子代理和文件审批。DeepSeek Harness 提供了扩展接口的参考，Deep Agents 提供了任务计划和隔离委派的参考，OpenCode 提供了工具权限与审批的参考。这里最重要的工程决定是把模型的提议、用户的决定和实际写入分别记录。模型可以帮人推进任务，用户可以看到发生了什么。 [初始提交](https://github.com/jakelihua/kestrelframe/commit/9b6bc8765d7fe6e3cbd2adb3bce00cf4b9d3b85f)

**桌面原型 · 让第一次使用发生在窗口里。** CLI 的执行轨迹和批准命令被搬进网页工作台，随后做成 AppKit 和 WebKit 的 macOS 窗口。真实 DeepSeek 联调时，发现待执行工具队列和历史消息共用了同一个数组。消费队列时连历史工具调用也被清掉，服务商无法把工具结果和调用配对。修复后用自动测试固定了调用 ID 的对应关系，再跑通真实文件审批。这个问题影响了后来做功能的顺序：先验证用户看得见的完整流程，再打包。

**v0.3 · 产品中心改为副业。** 通用工作台可以处理项目文件，但缺少一条跨会话的成长线。我们把主流程换成「记录经历 → 找行为证据 → 提议本周实验 → 记录结果」。档案给点子、经验、反馈和复盘编号，使优势画像和规划判断能指回原始记录。规划区把本周实验放在前面，后续方向、长期路线和原稿仍可展开。布局参考 Shadcn Admin、Radix Tabs 和 Tremor，卡片只展示已有记录和当前规划覆盖情况。 [副业档案上线](https://github.com/jakelihua/kestrelframe/commit/97c9369c564cc51e0e68b7f92e58cc005164f8ca) · [仪表盘迭代](https://github.com/jakelihua/kestrelframe/commit/b8d9157784e43a4941e1b64884055ad9b6cc6127)

**v0.4 · 把首次体验改成一个问题。** 用虚构案例试用时，助手能把「我好像擅长讲清复杂的事」拆成待验证的优势和三小时实验。摩擦在第一轮：旧首页像开发工具，助手一次问了五个问题。新版先问最近哪件事别人反复找你帮忙，用户讲完即可预览并自愿存档。批准策略文件后直接回到本周实验，高级工作区工具放进「更多工具」。用真实 DeepSeek 跑过从访谈、存档到审批的完整流程。这验证了产品操作路径，实际用户是否更容易迈出第一步仍待观察。 [首次体验迭代](https://github.com/jakelihua/kestrelframe/commit/9f88a77c15829b5a1f8368f5daa47c10d36ea055)

## 三个决定会继续约束设计

| 决定 | 为什么 |
| --- | --- |
| **优势要有出处** | 别人主动来问、试用、复用和付费属于不同的证据。一次经历可以提示方向，后续记录才能逐步修正判断。 |
| **优先展示一个能做完的小实验** | 用户常常只有几小时。让他先看到这一周要做的事、预计花多久、什么结果值得继续。研究依据、历史判断和技术细节放在对应层级。 |
| **个人资料由用户显式积累** | 聊天内容可以经过确认转成档案。生成规划时会把近期档案和上一版的部分内容交给模型，批准后才写入工作区。公开测试使用虚构数据。 |

## 第 001 轮实验改变了什么

2026 年 12 月 6 日，以效果推理、创业随机试验及其复现、执行意图元分析为依据，给现有规划提示词设计了一个候选补充。用同一 DeepSeek 模型跑了 6 组虚构案例，两版各生成 6 份规划。候选版更常写清如何启动（0/6 → 3/6）和每周投入（1/6 → 3/6），但有一份擅自认定两组联系人重合，也有输出假定了用户未确认的工作时段。

因此保留现有默认规划。下一版先验证能否区分已确认与未确认的联系人、可用时间和触达结果，再考虑加入更多结构。实际用户验证应单独观察：能否在 48 小时内开始，能否一周后带回可复盘的结果，以及哪里放弃了。 [实验方案和计分](../experiments/README.md) · [十二份原始输出](../experiments/001-results.json)

## v0.5 · 让实验带着结果回来

此前能生成本周实验，也能在档案里自由添加复盘，但做完以后需要自己判断该记在哪里、这条反馈属于哪一版。现在本周实验只有一个新增入口「记结果」。它分别记录用户的动作和对方可观察的动作，绑定当时获批的文件快照，再从同一张卡片发起新版提案。结果记录后只提示更新，批准仍由用户决定。

验收用虚构样例记了「发出三份指南试用邀请、无人回复」。真实 DeepSeek 在下一版引用这条记录，保留副业方向，把下一步改成确认邀请是否被看到，并在必要时调整触达方式。自动测试覆盖旧规划冲突、重试去重与结果进入下一版。这个验收验证的是操作和判断链，尚未测量真实使用者能否在 48 小时内开始实验、七天内带回结果。

## v0.6 · 每个页面优先完成一件事

试用反馈指出，仪表盘和常驻执行侧栏让新版仍然像一个需要学习的开发工具。先画了探索首页和本周实验，确认方向后再做进桌面客户端。现在左栏只有三个主要入口，首页只问一个问题，本周实验把时间、行动和观察信号排在同一列，证据和执行详情随时可展开。

用虚构样例走了一轮：存入一条实验结果，收到 DeepSeek 的更新提案，对照前后动作，批准新版，再回档案核对结果与其原规划的关联。旧规划缺少新版摘要所需的标题时，仍展示原稿并允许继续记录实验结果。

## v0.7 · 把一周实验接到 30 天路线

试用时，想知道「后面怎么一点点做」仍要翻完整策略。本周动作移到首张卡，后续按周排列，并标出进入下一阶段需要的证据。方向分析可以下钻到具体档案条目。记录实验时先显示本轮要观察的信号，再分别保存自己的动作和对方的反应。过去的结果保留在它对应的规划下，保存一条结果只表示有记录，下一步仍需看结果并确认更新。

用虚构案例检查了旧规划能生成路线、依据能跳到原始档案，以及新结果保存后未来阶段仍标为「待验证」。后续试用可观察两件事：用户能否在 30 秒内说出首个动作，以及一周后记录的是真实行为还是主观印象。

## v0.7.1 · 给副业路线加上插画

根据试用反馈，用 ImageGen 做了一张原创山路插画。把它放在路线首屏的标题卡里，远景集中在右边，左边给推荐方向和档案来源留出空间。「本周实验」和主操作按钮仍在首屏。插画作为本地资源随客户端一起打包。

<details>
<summary>插画生成提示词</summary>

Use case: illustration-story. Create a premium square landscape illustration asset for the right side of a refined, minimalist side-project planning app. Layered sage and pine-green hills, a small quiet amber sun, and an ivory footpath curving into the distance from foreground to mid-right. Contemporary editorial illustration with subtle paper grain and softly cut layered shapes, with a restrained palette of forest green, eucalyptus, ivory, and muted gold. Strong clear silhouettes and ample space. The right half carries the scenic detail. The far left edge is mostly warm pale ivory sky so the image can blend softly into an adjoining cream interface. Design the composition to retain impact when cropped to a wide 2:1 panel. The subject is a journey with a visible first bend and more hills beyond. No people, text, numbers, UI, logo, border or watermark. Output the illustration only.

</details>

## v0.8 · 把副业记录变成可回看的图

路线增加了「记录图」。按实际日期和类型显示经历、反馈与实验结果，点一天就能看当日内容或跳回档案。保存一个结果后，图会切回最近七天，高亮新增记录所在的日期。柱高显示记录条数，复盘时仍要回看具体行动和观察结果。

用虚构样例核对了两种记录落在同一天、翻看早一周、保存后当天从零变成一条，以及从图跳回新增档案。

## v0.8.1 · 修复首次体验和复盘卡点

跨行业试用发现，多轮探索只预填最后一条消息，时间预算和保密条件容易漏存。现在「存为一条经历」把本轮尚未存档的用户发言带入可编辑草稿，保存后可以直接前往实验页面。超长草稿保留完整内容，提示删减后再保存。

技师样例的新版用「第一步」加编号列表，列表里的引号和冒号使旧界面丢掉了整个动作。新版能显示这些分行内容。首案和更新都有各自的审批标题，摘要展示目标、行动、预算、观察信号与继续或停止条件；已有复盘时，同时展示原始结果和调整理由（草案中有写明时）。规划提示要求区分确认收到、实际试用、询价和付款，避免根据沉默扩大触达。

用原来的技师规划复查了首屏。另起空白工作区，用 DeepSeek V4 Pro 走完两轮对话、保存经历、采纳首案、记录一条仅确认收到的虚构结果、采纳新版并回到记录图核对。该次的新方案只跟进一位已回复的人，继续检查是否实际用过。

## HR 样例 · 更新路线时保留旧证据

用真实 DeepSeek 和虚构 HR 经历走了两版规划。第一轮体验里，保存入口默认合并整段发言，首案出现一次连接失败，新版又把旧提纲已被用于面试写成了未知。现在可单独保存任意一条发言，也可合并尚未存档的发言。生成失败时会说明已保存的进度，并提供续跑入口。新版审批可展开上一版引用的原始记录。提示词优先带入新结果和仍被引用的历史证据，用具体行为区分旧材料的使用、新材料的自查和未知的业务结果。

回归测试覆盖首条模型请求断开后从同一会话继续、重复存档，以及超出近期窗口的证据随复盘进入提示词。实模复跑核对到三项事实都出现在新版草案中。服务商返回的输入、输出和缓存 Token 已随会话保存，用于后续同条件对照。

## HR 验收 · 观察信号和结论对齐

独立用例的新版保留了旧档案，但把一次内部评分分歧写成了整个交付物不成立，又用复述和追问作为实际试用的门槛。现在规划把实验目标、观察信号和继续条件绑定到同一种行为。仅有本人自检时，修订的对象是当前评分口径，下一步是用同一例子复测。触达、理解、意向、已完成的试用和付款分别记录。审批页与本周实验会显示「能说明什么」，方便确认结果支持的范围。

用真实 DeepSeek 复跑同一份模拟 HR 档案的已获批快照。原样重放自检一次，下一步是标出评分分歧后用同一回答复测。用「能复述、愿意尝试、尚未照做」替换复盘结果并跑两次，两份草案都保留了尚未试用。再用「按清单操作并回传表格」做正对照，草案认可模拟情境内完成了操作，现实使用和付费仍待验证。四次均到达待审批状态，未批准或对外发出测试材料。

## 路线工作台改版

独立评审发现首屏的插画和更新按钮遮住了可执行的下一步。新设计把今日动作、记录结果和本周验证放在主列，最新结果、更新入口和预算放在旁边。审批对齐新旧目标、动作、观察信号与继续条件，并将原始反馈放到改动原因旁。编号在原页面打开，记录图优先展示实验结果。

使用同一份模拟 HR 档案检查 1280 与 520 像素宽度。首屏的记录按钮可见，窄屏没有横向滚动。原文弹窗关闭后焦点回到同一条引用。重新打开原来的待审草案，页面提示了「改前改后」与「新版打两次」的冲突。另用空白工作区和真实 DeepSeek 验证了从保存一条经历到采用首个实验，等待模型时仍能浏览档案。

## 全流程界面 · 把判断和原文放在一起

这轮把八张设计稿落到现有工作台。首次探索增加可编辑的示例。存档保留已选发言的出处，保存后显示记录号。分析和档案在宽屏用双栏展示判断与原文，在窄屏用弹窗。新版审批把四项新旧对照放在主列，把复盘依据放在旁边。记录图用单独标记提示哪天有实验结果。

在 1280 和 390 像素宽度用模拟 HR 档案检查原文、搜索、审批与记录图。另用 DeepSeek 跑模拟教师案例，从选中发言存档、等待草案、审批到记录结果，再核对关联规划与原始对话。用模拟服务返回一次 HTTP 503，确认档案可读，同一会话续跑后到达待审批。

## 账号模式 · 让每个人拥有自己的工作区

自托管实例可以启用账号模式，让用户自行注册和登录，也可以选择邀请制。登录身份由服务端校验，副业档案、策略、会话和工作区文件都保存在各自的目录。桌面端继续直接打开本地目录。

用两个模拟账号验证互相看不到档案、不能代批草案、不能恢复对方的任务，生成提示词也只读取本账号的记录。浏览器中实际跑了 DeepSeek 规划、人工审批、退出、换账号和重新登录，还验证了通用 Agent 能读取本账号的文件。另测一次性邀请码的并发使用、密码重置撤销会话，以及配置 HTTPS 时的 Cookie。

## 双账号验收后的恢复与登录复核

两账号验收发现，运行中重启会留下阻塞续跑的锁，跨浏览器重置密码后旧页也会继续显示已加载的档案。运行时现在原子发布带进程信息的锁，确认原进程退出后才能回收。浏览器切回时复核登录，停留在前台时每 15 秒复核一次。登录有效时保留当前表单与草稿，失效时收起工作台和弹窗。[rename 文件系统语义](https://man7.org/linux/man-pages/man2/rename.2.html) · [Page Visibility API](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API)

Chrome 复测中，模型等待期间主动停止服务，重启后点击一次即可续跑原会话，另一个账号仍能独立运行。用另一个浏览器会话重置密码，旧工作台自行返回登录。自动化回归覆盖活跃进程保护、强制终止后的续跑和旧版空锁迁移。

## 新工作区的首次体验

Web 和 macOS 工作台打开空白档案，允许先记自己的经历。配置模型后可以开始访谈或生成实验。中英文 README 改用实际空白工作台的截图，并把 Harness 的原文引用、人工审批和中断恢复放到开头。回归测试验证注册后的档案、对话和路线为空，第一条记录来自用户输入。

## 规划提交前校验档案引用

生成规划时，把直接提供的原文编号和工具读到的原文一起纳入校验范围。模型提交带有未核对编号的草案时，会收到具体的编号并有机会修订，用户批准后才写入文件。续跑使用同一份检查点。缺少编号列表的旧检查点可以从已保存的规划输入恢复直接提供的原文。

回归覆盖虚构编号、档案里确实存在但本轮未读的旧记录、只有预览的记录，以及任务启动后才保存的记录。

在 20 条合成档案上做了一次 DeepSeek V4 Pro 联调。先注入无效引用并模拟中断，随后从同一会话恢复。模型按需读到第 18 条原文，提交的 4 个引用均有本轮原文，审批前文件不存在，确认后落盘正文与草案一致。

## 给本周实验加上可审核的预算

一次试用发现同一草案既承诺零元，又说预算未知。副业路线增加了每周时间和现金上限，已保存的设置优先于档案里的明确表述。模型提交结构化预算，后端检查金额与工时，再生成审批页的数据。草案等待审批期间改了上限，需要重新生成。

独立验收进一步发现，正文可通过拆分工时、分笔支出、费用条目和第 1 周表格写出与摘要冲突的动作。回归测试覆盖这些写法、明确天数的每日投入，以及避免把客户自行支出算到用户头上。隐性成本和未覆盖的表述仍需人工审核。 [预算回归测试](../test/budget.test.js)

## 把预算总数拆到每个动作

用 DeepSeek 试用时，模型把「未参与测试的同行」误称为「陌生同行」，同时只给了一个工时总数。新版在审批前核对常见的关系称呼，并在有上限时按动作提交估算。后端累加数值，审批和路线共用这份明细。已经暂停的旧任务按当时的工具格式继续。 [预算与恢复回归](../test/budget.test.js) · [人物称呼回归](../test/portfolio.test.js)

用同类合成档案重新走了一次浏览器流程。DeepSeek V4 Pro 保留了「未参与过测试的同行」，把联络、跟进和整理反馈各分配 20 分钟、0 元。采用实验后，获批路线显示相同的三项明细。

## 用实际投入校准下一版估算

「记录结果」可以选填实际耗时和现金支出。保存时读取关联规划的原始估算，让旧结果在路线更新后仍能按原版本对照。实际值作为档案证据进入下一次规划，当前投入上限仍按用户设置执行。

在浏览器用合成数据验收，旧规划估算 60 分钟、0 元，复盘记录 75 分钟、0 元。DeepSeek V4 Pro 引用了这条复盘，简化后续动作，提交了 50 分钟、0 元的新草案。审批页和获批路线都保留对旧估算的对照。另测试了超支、空白、零值、旧规划缺少估算和重复提交。 [投入复盘回归](../test/portfolio.test.js)

## English summary

KestrelFrame began as a local agent harness with durable sessions, tool adapters, read-only delegation, and reviewed file edits. A desktop prototype made it possible to test the whole workflow with a real model. The project then centered on side hustles: record experiences, form evidence-backed strength hypotheses, run one small experiment, and bring the result back into the journal.

The first usability trial exposed an onboarding problem. The assistant asked five questions at once and the interface still resembled a general developer tool. The revised flow starts with a single example, lets the user review what to save, and returns to the weekly experiment after plan approval.

The weekly experiment now has a result action. It records what the user did and what the other person did, links those facts to the exact approved plan, and offers a new proposal for review. A live synthetic walkthrough checked that no reply triggered a reachability check rather than a market verdict.

Feedback on the dashboard led to a three-entry desktop workspace and a single-column experiment. Planning evidence and run details open on demand. A live synthetic walkthrough saved a result, compared the proposed next action with the previous one, approved the update, and checked the original result in the journal.

The next iteration made the recommended direction and first action visible together, with a four-week timeline below and journal links in the analysis. Saving a result preserves the action and what was observed. Later milestones still depend on the evidence.

A synthetic HR walkthrough with a live model exposed ambiguous chat capture, a poor recovery message, and an update that lost an observed action. Capture now supports saving a single message or merging unsaved messages. Strategy updates bring forward selected cited records, expose their original text at approval time, and log provider-reported token counts for later comparison.

A separate acceptance run exposed two evidence overclaims. Plans now match the goal, observed behavior, and continuation threshold. The review and weekly experiment show what the result can establish. An inconsistent self-test triggers a rubric check and a retest on the same example.

The first research-informed paired pilot improved concrete start cues and weekly budget coverage, but also invented a relationship between contact groups. The default stayed unchanged. The next experiment will focus on grounding and on whether people actually start and finish their experiments. The public fixtures are synthetic. [Protocol and results](../experiments/README.md)

The eight-screen design brought the analysis and its original evidence into one wide-screen view, added text and ID search to the journal, and placed the latest feedback alongside the approval comparison. A simulated teacher completed the first-plan workflow with DeepSeek. A separate HTTP 503 drill verified that the same run could resume and reach approval.

Self-hosted instances now support self-service accounts with a separate workspace for each user. The two-account regression checks journal, prompt, session, result, and approval isolation. A live browser walkthrough verified signup, DeepSeek planning, approval, account switching, and local-mode access.

The strategy workspace now accepts weekly time and cash caps. The harness checks structured estimates and common explicit costs before review. Independent acceptance tests found discrepancies in split spending, cumulative minutes, and first-week table entries. Those cases are covered by the regression suite. [Budget regression tests](../test/budget.test.js)

The review and approved plan now show per-action estimates and a total calculated by the harness. The planner checks common familiarity claims against the journal before review. The regression covers a colleague who had never joined a test and an unrelated record about a stranger. [Evidence regression tests](../test/portfolio.test.js)

Results can record actual time and cash spent alongside the original estimate. In a synthetic browser walkthrough, DeepSeek cited a result of 75 minutes against a 60-minute estimate and proposed a simpler 50-minute follow-up under the saved cap. The approved route retained the original comparison. [Result regression tests](../test/portfolio.test.js)
