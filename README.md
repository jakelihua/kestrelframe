# Local Harness

**A local agent runtime for work you can inspect, approve, and resume.**

[简体中文](README.zh-CN.md) · [MIT License](LICENSE)

Give a model a project directory and a task. Local Harness handles the loop around it: tool calls, working context, task plans, and checkpoints. Agents can read project files and delegate focused investigation. When they propose a file change, you see the before and after in your terminal. The run pauses until you decide, then continues from the same session.

Local Harness ships as a CLI and an embeddable JavaScript SDK. It runs on Node.js 22+ on macOS and Linux with zero npm dependencies.

## Try it in 30 seconds

```sh
git clone https://github.com/jakelihua/local-harness.git
cd local-harness
demo_root="$(mktemp -d)"
node src/cli.js --root "$demo_root" --demo run "Create a demo document"
```

The bundled demo uses a deterministic provider and needs no API key. The first command prints a **session ID**, an **approval ID**, and the proposed contents of `harness-demo.md`. Replace the example IDs below with the ones in your terminal.

```sh
session_id='SESSION_ID'
approval_id='APPROVAL_ID'

node src/cli.js --root "$demo_root" show "$session_id"
node src/cli.js --root "$demo_root" --demo approve "$session_id" "$approval_id"
node src/cli.js --root "$demo_root" trace "$session_id"
cat "$demo_root/harness-demo.md"
```

Use `reject` in place of `approve` to return the decision to the agent without writing the proposed file.

## What the runtime handles

| Capability | Behavior |
| --- | --- |
| **Durable sessions** | Checkpoint messages, tool calls, plans, and approval state in the workspace. Resume a failed model call or continue after a step limit. |
| **Reviewed edits** | Stage the full contents of one text file at a time. Review the before and after, then approve or reject. A content hash protects against overwriting changes made while approval was pending. |
| **Isolated delegation** | A helper investigates a focused task in its own conversation. Its tool access is limited to listing and reading workspace files. The parent receives its findings. |
| **Inspectable runs** | Follow model steps, tool outcomes, and approval decisions with `trace`. |
| **Extensible providers and tools** | Use DeepSeek, a tool-capable Chat Completions endpoint, or your own JavaScript adapter. Register project-specific tools through the SDK. |

```mermaid
flowchart LR
    Task[Task] --> Runtime[Local Harness]
    Runtime <-->|Messages and tool calls| Model[Model provider]
    Runtime --> Reads[Workspace reads and planning]
    Runtime --> Helper[Read-only helper]
    Runtime --> Proposal[File proposal]
    Proposal --> Review{Human decision}
    Review -->|Approve| Write[Verify and write file]
    Review -->|Reject| Resume[Resume session]
    Write --> Resume
    Resume --> Runtime
    Runtime --> Store[Local checkpoints and events]
```

The extension interfaces draw on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). The task plan and isolated delegation draw on [Deep Agents](https://github.com/langchain-ai/deepagents), and interactive approvals draw on [OpenCode](https://opencode.ai/docs/permissions/). This repository contains an independent implementation.

## Connect a model

For the DeepSeek API, set `DEEPSEEK_API_KEY` in your environment. The default model is `deepseek-flash`. Override it with `HARNESS_MODEL`.

```sh
project=/path/to/project
node src/cli.js --root "$project" --deepseek run "Read the project and propose a focused README improvement"
```

For a compatible service, set `HARNESS_BASE_URL`, `HARNESS_MODEL`, and `HARNESS_API_KEY` if the service requires authentication. Include any URL prefix such as `/v1`. The adapter appends `/chat/completions`. The model should support tool calling.

```sh
node src/cli.js --root "$project" run "Find the main entry point and explain how it works"
```

Use the same workspace and provider settings when approving, rejecting, or resuming. Run `node src/cli.js --help` for the full command list. Use `resume <session-id>` to retry an unfinished turn or `resume <session-id> "Next task"` to continue a completed session.

## Embed with JavaScript

```js
import { createHarness, demoProvider } from './src/index.js';

const harness = await createHarness({
  root: process.cwd(),
  provider: demoProvider(),
});

const session = await harness.run('Create a demo document');
console.log(session.id, session.status, session.pending?.id);
```

A custom provider implements `complete({ messages, tools })` and returns a Chat Completions assistant message. Register tools in `createHarness({ tools })` as entries with a `description`, JSON Schema `parameters`, and a `run(input)` function. Custom tools run with the host application's privileges and should be read-only and safe to retry. Use `inspect(id)` to load state and `decide(id, approvalId, 'approve')` or `'reject'` to resolve a file proposal.

## Workspace behavior

Local Harness v0.1 is designed for a single user running it against a trusted local workspace. A remote model provider can receive the project text that the agent reads. The workspace tools reject traversal, symbolic links, and some common credential paths. File proposals create or replace one UTF-8 file of up to 32 KB in an existing directory.

The runtime loads the workspace's `AGENTS.md` at session creation. It retains the current turn and up to three prior complete turns within a historical character budget, and truncates oversized tool results. Sessions and proposed text are stored under `.harness/`. Add that directory to the workspace's `.gitignore`. If a terminated process leaves an empty `.json.lock` directory behind, confirm no Harness process is running, remove that empty lock with `rmdir`, and resume the session.

## Development

```sh
node --test
```

The test suite exercises cross-process approval, edit conflicts, workspace boundaries, delegation, provider message formatting, and session recovery. Bug reports with a reproducible task or demo trace are welcome. Open an issue to discuss changes to provider compatibility or the tool API.

[MIT License](LICENSE)
