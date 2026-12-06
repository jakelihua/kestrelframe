# Local Harness

**让模型接手任务，让你掌握每一次写入。**

[English](README.md) · [MIT 许可证](LICENSE)

把一个项目目录和一项任务交给模型，Local Harness 负责串起模型调用、工具执行、任务计划和会话续跑。Agent 可以阅读项目、拆解工作，再派一个只读子代理去查细节。需要改文件时，它会把写入前后的完整内容放到终端里，等你批准或拒绝后，从原来的会话接着跑。

项目提供本地 CLI 和可嵌入的 JavaScript SDK，适用于 macOS 和 Linux，要求 Node.js 22+，无 npm 依赖。

## 30 秒跑通一次审批

```sh
git clone https://github.com/jakelihua/local-harness.git
cd local-harness
demo_root="$(mktemp -d)"
node src/cli.js --root "$demo_root" --demo run "生成演示文档"
```

演示使用内置模型，无需 API Key。运行会暂停在写入 `harness-demo.md` 之前。把终端中的会话 ID 和审批 ID 填入下方命令，就能完成从预览到写入的整个流程。

```sh
session_id='会话 ID'
approval_id='审批 ID'

node src/cli.js --root "$demo_root" show "$session_id"
node src/cli.js --root "$demo_root" --demo approve "$session_id" "$approval_id"
node src/cli.js --root "$demo_root" trace "$session_id"
cat "$demo_root/harness-demo.md"
```

把 `approve` 换成 `reject`，可以将拒绝结果交回 Agent，让它基于这个结果继续执行。

## 一个 Harness 要管什么

| 能力 | 本项目的实现 |
| --- | --- |
| **任务能续跑** | 工作区持久化消息、工具调用、任务计划和审批状态。模型请求失败或达到步数上限后，可以从当前任务继续。 |
| **写入能审查** | 每次审批对应一个文本文件。批准前展示完整内容，批准时核对目标文件的内容摘要，避免覆盖等待期间发生的改动。 |
| **委派有边界** | 子代理用独立上下文调查局部问题，只能查看目录和读取文件，最后把结论带回主代理。 |
| **过程能追踪** | 用 `trace` 查看模型步骤、工具执行结果和审批决定。 |
| **模型和工具能替换** | 兼容 DeepSeek 和支持工具调用的 Chat Completions 服务，也能通过 SDK 接入自己的适配器和项目工具。 |

模型和工具接口借鉴了 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的扩展设计，任务计划和隔离委派来自 [Deep Agents](https://github.com/langchain-ai/deepagents) 的实践，人工审批参考了 [OpenCode](https://opencode.ai/docs/permissions/)。仓库源码独立实现。

## 接入真实模型

在环境中设置 `DEEPSEEK_API_KEY`，然后运行下面的命令。默认模型为 `deepseek-flash`，可以用 `HARNESS_MODEL` 覆盖。

```sh
project=/path/to/project
node src/cli.js --root "$project" --deepseek run "阅读项目，提出一处具体的 README 改进"
```

接入其他兼容服务时，设置 `HARNESS_BASE_URL`、`HARNESS_MODEL`，并按服务要求设置 `HARNESS_API_KEY`。基础 URL 包含服务所需的前缀，比如 `/v1`。适配器负责拼接 `/chat/completions`。选择支持工具调用的模型。

```sh
node src/cli.js --root "$project" run "找出项目的主入口，并解释启动流程"
```

审批、拒绝或续跑时，沿用同一个工作区和模型配置。执行 `node src/cli.js --help` 查看全部命令。未完成的任务可用 `resume <会话 ID>` 续跑。已完成的会话可用 `resume <会话 ID> "下一项任务"` 开始下一轮。

## 嵌入自己的应用

```js
import { createHarness, demoProvider } from './src/index.js';

const harness = await createHarness({
  root: process.cwd(),
  provider: demoProvider(),
});

const session = await harness.run('生成演示文档');
console.log(session.id, session.status, session.pending?.id);
```

自定义模型适配器实现 `complete({ messages, tools })`，返回 Chat Completions 格式的 assistant 消息。自定义工具通过 `createHarness({ tools })` 注册，提供 `description`、JSON Schema `parameters` 和 `run(input)`。工具使用宿主应用的权限，适合设计成只读、可重试的操作。用 `inspect(id)` 读取会话，用 `decide(id, approvalId, 'approve')` 批准文件变更，第三个参数换成 `'reject'` 即可拒绝。

## 工作区与会话

v0.1 面向单用户和可信的本地工作区。接入远程模型时，模型服务商可能收到 Agent 读到的项目文本。文件工具拒绝路径穿越、符号链接和部分常见凭据路径。每次审批支持在已有目录内创建或替换一个不超过 32 KB 的 UTF-8 文件。

运行时在会话创建时加载工作区根目录的 `AGENTS.md`，保留当前轮和历史预算内最多三轮完整对话，并截断较大的工具结果。会话和待审批文本保存在 `.harness/`，请把它加入工作区的 `.gitignore`。如果进程终止后留下空的 `.json.lock` 目录，确认没有 Harness 进程在运行，再用 `rmdir` 移除该空锁并续跑。

## 开发与贡献

```sh
node --test
```

测试覆盖跨进程审批、文件冲突、工作区边界、只读委派、模型消息格式和会话恢复。欢迎附上可复现任务或演示轨迹提交问题。模型兼容和工具接口的改动也欢迎在 Issue 里讨论。

[MIT 许可证](LICENSE)
