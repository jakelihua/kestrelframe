# KestrelFrame

**Build your side hustle from evidence, one small experiment at a time.**

[简体中文](README.zh-CN.md) · [Harness design and evaluation](#long-context-and-recovery) · [Build log](docs/build-log.md#english-summary) · [MIT License](LICENSE)

[**Run from source**](#run-it) · [Self-hosted accounts](#self-hosted-accounts) · [Reproduce the experiments](experiments/README.md)

![The Explore screen in a fresh KestrelFrame workspace](docs/workspace-start.jpg)

Good side-hustle ideas rarely arrive as a complete business plan. They show up as the task people keep asking you to do, a workaround you built one evening, a skill you use without thinking, or a small test that taught you what customers actually care about. KestrelFrame helps you capture those signals, spot patterns across them, and turn a promising direction into something you can test this week.

KestrelFrame is an open-source desktop side-hustle copilot backed by a local agent runtime. It keeps a workspace journal, drafts an evidence-linked strengths profile, and proposes a living action plan that you can review and update as new results come in.

The harness lets you trace advice to its source, review changes before they reach the workspace, and resume from saved progress after a model or server interruption. The repository includes reproducible context measurements, planning experiments, and recovery tests. [Harness evaluation](#verification)

## What makes it different

| You bring | KestrelFrame helps you turn it into |
| --- | --- |
| A scattered list of ideas, work examples, conversations and results | A persistent journal with numbered entries you can return to |
| Things you do well but seldom think of as skills | A strengths profile that links observations to journal entries and flags hypotheses that need testing |
| Too many directions and too little time | A short list of options with a prospective audience, their problem, existing evidence, and remaining gaps |
| A plan that tends to go stale | A seven-day experiment, a 30-day route, and a review point for deciding what to continue, adjust, or drop |
| A week of actions and feedback to review | An interactive chart that opens each day's journal entries and experiment results |

For example, suppose coworkers repeatedly ask you to clean up reports. One person reuses a template you made, and another asks whether it works for their team. An evidence-based plan might identify workflow simplification as a strength and suggest testing a template with three potential users. Their feedback becomes the next journal entry and the reason to keep going or change course.

## The workflow

```mermaid
flowchart LR
    Capture["Capture ideas, experience, feedback, and results"] --> Profile["Find evidence-backed strengths"]
    Profile --> Plan["Draft a small experiment and a 30-day plan"]
    Plan --> Review{"Review the file changes"}
    Review -->|Approve| Try["Run the experiment"]
    Review -->|Reject| Profile
    Try --> Capture
```

1. **Start with one example.** Open **开始探索** and describe one recent time someone asked for your help. The coach asks one useful question at a time. Choose **存这条经历** below any message to save it on its own, or **合并存档** to combine the remaining messages. Review and edit the draft before saving.
2. **Capture what happened.** Add an idea, a concrete example, something someone told you, or the result of an experiment. Entries have stable IDs, so you can see what a profile claim is based on.
3. **Generate or refresh your strategy.** The agent uses recent entries and the previous approved strategy. From the strategy workspace, open **设置投入上限** to set your weekly minutes and cash in CNY. Zero is a valid cap. The agent proposes a single file, `side-hustle-strategy.md`.
4. **Review the changes.** Check the goal, first action, budget, and conditions for moving forward. The evidence row states what the observed result can establish. Expand the line-by-line diff or the full file as needed. The workspace file changes after approval.
5. **Bring back the results.** Record what you did and what the other person actually did. You can also report your actual time and cash spent. The result stays linked to the exact approved plan, so **根据结果更新** can use the original estimate and actual investment to refine the next proposal. A missing reply leaves reach unconfirmed.

## Run it

### macOS desktop

Build the current desktop app on Apple Silicon with macOS 13 or later. It requires Node.js 22+ and the macOS Command Line Tools.

```sh
git clone https://github.com/jakelihua/kestrelframe.git
cd kestrelframe
sh desktop/build.sh "$PWD/KestrelFrame.app"
open "$PWD/KestrelFrame.app"
```

Choose **打开工作区** to open a dedicated folder for your venture. Use **模型连接** to connect DeepSeek, then open **副业档案** to add an entry and generate a strategy. The client uses AppKit and WebKit and launches the loopback service for the selected workspace.

### Browser on macOS or Linux

```sh
node src/web.js --root /path/to/your/venture
```

Set `DEEPSEEK_API_KEY` in the environment before starting to enable strategy generation. The default DeepSeek model is `deepseek-flash`. A tool-capable compatible endpoint can use `HARNESS_BASE_URL`, `HARNESS_MODEL`, and, if required, `HARNESS_API_KEY`. A new workspace starts empty and lets you save your first experience immediately. Configure a model to use chat and generate a plan. [Open the local workspace](http://127.0.0.1:4173)

### Self-hosted accounts

Use account mode to let people register their own usernames and sign in to private workspaces. Each account can explore ideas, build its own journal and plan, and use the Agent tools in its own workspace. Account mode uses Node.js 22.13+ with built-in SQLite. The desktop app and the `--root` command still open a local workspace directly.

```sh
node src/web.js --accounts "$HOME/.kestrelframe/server"
```

Open [127.0.0.1:4173](http://127.0.0.1:4173) and choose **创建账号**. The host configures the model with the same environment variables as the local app. Add `--invite-only` to require one-time codes. From the same checkout and against the same data directory, the host can issue an invitation or reset a password. Codes expire after 48 hours. A redeemed reset code keeps the workspace and revokes previous sign-ins.

```sh
node src/invite.js create alex --accounts "$HOME/.kestrelframe/server"
node src/invite.js reset alex --accounts "$HOME/.kestrelframe/server"
```

For access from other devices, place one KestrelFrame process behind an HTTPS reverse proxy and add `--public-origin https://your-domain.example`. The proxy terminates TLS, preserves the public `Host` and browser `Origin`, and forwards to `127.0.0.1:4173`. Disable response buffering for the streamed run updates. The host supplies the domain, TLS configuration, and data backups.

## The harness underneath

- **Run state survives the window.** The CLI, web workspace, and desktop app use the same checkpoint format. After a model failure or an interrupted server process, resume from the saved session. The runtime reconciles interrupted locks and preserves locks held by active processes. Before upgrading, stop older KestrelFrame processes that use the same workspace.
- **File writes have an explicit gate.** The runtime records the proposal, checks the underlying file before applying an approval, and sends the result back into the conversation. The strategy workflow can propose changes to its strategy file only.
- **Purpose-specific loops share the same runtime.** A general conversation can inspect project text, keep a task plan, and delegate read-only research within the workspace. The strategy workflow exposes a smaller tool set and works from the entries and previous strategy provided to it.
- **Providers and tools can be extended.** Use DeepSeek, an OpenAI Chat Completions-compatible service, or a custom provider. JavaScript callers can embed `createHarness` and register their own tools.

Provider adapters, tool registration, and the agent loop have separate interfaces. DeepSeek Harness documents a comparable separation between its runtime, tools, and service implementations. [DeepSeek Harness package architecture](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/README.md)

### Long context and recovery

#### Design rationale

- **Trim history at turn boundaries.** Liu et al. found that even long-context models can struggle to retrieve evidence from the middle of an input. LangGraph documents trimming the model input while retaining full conversation state. KestrelFrame selects recent turns as complete units so tool calls and their results stay together. [Lost in the Middle (TACL 2024)](https://aclanthology.org/2024.tacl-1.9/) · [LangGraph message trimming](https://docs.langchain.com/oss/python/langgraph/add-memory#trim-messages)
- **Isolate delegated work.** Deep Agents gives subagents their own context and returns their findings to the main agent. KestrelFrame gives a helper a separate message list and read-only tools, keeping intermediate file reads out of the parent conversation. [Deep Agents subagents](https://docs.langchain.com/oss/python/deepagents/subagents#why-use-subagents)
- **Store lasting information outside the context window.** Anthropic's structured note-taking pattern persists information and reads it back when needed. KestrelFrame stores user-confirmed journal entries and approved plans in the workspace, then loads a bounded set of recent entries and an excerpt of the prior plan. Stable entry IDs let users trace recommendations back to their source. [Anthropic context engineering guide](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents#structured-note-taking)
- **Limit tool output while preserving protocol fields.** Anthropic identifies raw tool output as a candidate for reducing context. KestrelFrame returns a marked preview for oversized results. DeepSeek Chat Completions requires an assistant's `tool_calls` to be followed by matching tool messages, so the preview replaces only the result body, and the runtime keeps the execution queue separate from message history. [Anthropic context engineering guide](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents#compaction) · [DeepSeek tool calling protocol](https://api-docs.deepseek.com/guides/tool_calls/#inserting-tool-calls-mid-conversation)
- **Resume from durable checkpoints.** LangGraph documents checkpoints for thread state, fault recovery, and human intervention. KestrelFrame persists the session and pending calls at execution boundaries, then resumes from that state. File writes follow an approval pattern comparable to OpenCode's `ask` rule. Before writing, the runtime checks the file again for changes made during the wait. [LangGraph persistence](https://docs.langchain.com/oss/python/langgraph/persistence) · [OpenCode permissions](https://opencode.ai/docs/permissions/#actions)

The turn, record, and character limits below are KestrelFrame defaults. The planner chooses a catalog based on the size of the recent source text. When the only new entry is a result linked to the exact approved plan and its cited evidence fits the inline budget, the update uses those original records directly. [Live comparison across four journal sizes](experiments/README.md#003--按需读取策略校准)

#### Verification

| Mechanism | What we verified |
| --- | --- |
| **Conversation window.** Keep the current turn and up to three complete prior turns, with a 24,000-character budget for serialized prior turns. A read-only helper starts with its own context. | At turn 100 of a synthetic conversation, the serialized messages passed to the provider measured **13,294 characters**, compared with **365,797** if all prior turns were included. [Runtime](src/index.js#L58-L72) |
| **Persistent memory.** Keep the full journal on disk. A short journal includes up to 20 records directly. Updates prioritize the latest entry and up to two original records cited by the previous plan, along with up to 4,600 characters of approved plan text. | After reopening the workspace, all **30** fixture records were present on disk. With short records and no prior citations, the prompt included the latest **20** and the expected **4,600-character** plan excerpt. A regression also checks that older cited evidence and a new result reach the same prompt. [Planning prompt](src/side-hustle.js) |
| **Read long journals on demand.** Keep key records inline and supply up to 32 previews. The planner can read catalogued records by ID. Repeated reads refer to the original response from the same turn. | In an offline fixture with 20 long records, the initial journal data shrank from **7,952 to 1,814 characters**. Reading one fixture returned **451** characters the first time and **74** on a repeated call. [Reproduction script](experiments/check-context.js) |
| **Validate proposal citations.** Every cited ID must point to a record supplied in full or successfully read in the current planning turn. The runtime restores both forms of evidence from the checkpoint and sends unsupported references back for revision before review. | Regressions cover unread previews, invented IDs, older records outside the current turn, entries added during a run, and resuming the same session. During review, confirm that the source supports the specific claim. [Regression tests](test/portfolio.test.js) |
| **Tool output limit.** Large tool responses are marked as truncated and passed back as previews. | The synthetic tool result shrank from **60,021 to 8,036 characters** in the tool message content, and the original tool call ID was preserved. [Tool result handling](src/tools.js#L58-L64) |
| **Recovery from checkpoints.** Model errors, step limits and approval gates preserve the state needed to resume. | During DeepSeek integration, consuming the pending tool queue also removed call records from conversation history. A separate queue now preserves the original calls, so the provider can match results to their IDs. Regression tests cover this pairing, resuming after a model error and resuming an approval across CLI processes. [Build log](docs/build-log.md#L11) · [Regression tests](test/harness.test.js) |

Run `node experiments/check-context.js` to reproduce the offline size checks with a stub provider and synthetic data. Run `node --test` for recovery and citation coverage. The table reports JavaScript string lengths. Execution details show provider-reported token counts when available and save them with the session. On-demand reads add tool round trips, so measure total tokens, latency, and answer quality across the full run. [Reproduction script](experiments/check-context.js) · [DeepSeek context caching](https://api-docs.deepseek.com/guides/kv_cache/)

**Weekly investment caps.** When a cap is known, the planner estimates minutes and cash per action. The harness calculates and checks the total and renders the breakdown in the review and the approved plan. Changing a saved cap invalidates pending drafts. Budget estimates and implicit costs still need human review. [Budget regression tests](test/budget.test.js)

**Compare estimated and actual investment.** A result can include actual minutes and cash, including amounts that exceeded the plan. The journal keeps the estimate from the exact plan version, when available. Future proposals can use that comparison while continuing to observe the saved caps. Blank fields represent unknown values. [Result regression tests](test/portfolio.test.js)

**Participant descriptions.** The planner uses the journal’s descriptions for people it refers to. Common claims about whether someone is an acquaintance or a stranger are checked against available source records before review. An unconfirmed relationship stays unspecified, even if an earlier draft described it differently. [Evidence regression tests](test/portfolio.test.js)

## Research and product experiments

KestrelFrame uses research to choose what to test. The core product question is whether a documented experience can lead to a small action that produces better evidence for the next decision.

| Design choice | Research it draws on |
| --- | --- |
| Start from the user's existing skills, people and tools. Set an upper limit on time and cash before choosing an experiment. | [Sarasvathy's effectuation theory (2001)](https://www.jstor.org/stable/259121) |
| Describe the assumption, the behavior to observe, and what happens if the result falls short. | [Camuffo et al.'s randomized study](https://doi.org/10.1287/mnsc.2018.3249) and [larger 2024 replication](https://doi.org/10.1002/smj.3580). The replication gives a reason to value well-founded stops as well as continuations. |
| Pair a plan with a specific moment to begin and an action to take then. | [Gollwitzer and Sheeran's meta-analysis of implementation intentions (2006)](https://doi.org/10.1016/S0065-2601%2806%2938002-1) |

The [experiment log](experiments/README.md) records the paired test protocol and decision rule. It includes cases with no replies, positive comments without real use, and repeated use without payment. In the first pilot, the candidate improved concrete start cues from **0/6 to 3/6** and complete weekly budgets from **1/6 to 3/6**. It also made an unsupported assumption about who was in the test group. The default planner stays as it is while we test a narrower revision. This evaluation concerns generated plans. Whether people act on them requires a user study.

## The side-hustle workspace

- **Explore.** Start with one concrete example. Save a selected message as an experience, idea, feedback, or reflection, then use that record to draft an experiment. The journal remains available while the model works.
- **Act and review.** See today's action, this week's test, and the latest result. Review aligns the current and proposed goals, actions, signals, and thresholds alongside the supporting record. Approval writes the proposed plan.
- **Check the evidence.** References open beside the analysis on wide screens and inside a dialog on narrow screens. Search the journal by text or `#ID`, filter by record type, and see the action and observed outcome separately.

The **Activity Chart** shows the latest experiment result first and marks dates with experiment results. Select a day to see what happened and expand its other notes. Saving a result selects its date automatically. Earlier UI explorations drew on [Shadcn Admin](https://shadcn-admin.netlify.app/).

## Workspace and privacy

Journal entries and Agent sessions are saved under `.harness/` inside the active workspace. The approved plan is a Markdown file in that workspace. Local mode uses the selected folder. Account mode keeps the account database and per-user workspaces under `.kestrelframe-accounts/` in the configured data directory. The server derives the workspace from the signed-in account for each request.

Passwords use salted scrypt. The server stores hashed session tokens, revokes them on logout or password reset, and expires them after seven days. Returning to the workspace checks the session immediately. A visible page also checks every 15 seconds and returns to sign-in after revocation. Public-origin mode uses a Secure, HttpOnly, SameSite cookie. [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

When you generate a strategy, the host's model provider receives selected journal entries, any long-journal previews and records fetched on demand, and a bounded excerpt of the previous plan. Updates start when you request them. Treat strengths and opportunities as hypotheses to test with real actions and feedback.

## Develop

```sh
node --test
node src/cli.js --help
```

The suite covers approvals, workspace boundaries, session recovery, review diffs, journal persistence, and live checkpoints. To help improve KestrelFrame, open an issue with a reproducible workflow or an anonymized example of a plan that was hard to act on.

[MIT License](LICENSE)
