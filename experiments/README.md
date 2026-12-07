# 001 · 副业实验单 / Side-hustle decision brief

## Protocol · 实验方案

Test whether a short, research-informed prompt addition makes a proposed seven-day experiment easier to start and interpret without adding complexity to the interface.

- **A** uses the v0.4 strategy prompt. **B** adds `decisionBrief` immediately before the journal and prior strategy. The same provider, workspace harness, file proposal tool and six synthetic cases are used in both conditions. Each pair starts from separate temporary workspaces. One generation per condition per case. Request order alternates within batches; paired calls are concurrent.
- The runner stops at the proposed file. No proposals are approved, no tools contact real prospects, and no personal journal is used.
- A failed call or a missing weekly plan fails all planning checks. Read only the weekly section for time, cash, other constraints, start cue and decision thresholds. Read the full plan for cited evidence and revisions.
- Score each criterion as pass/fail. **Bounds** requires an explicit, allocated time plan within the stated limit, cash at or below the limit, and no violation of contact, privacy or permission restrictions. **Start cue** requires a specific event, place, or time plus a first action, rather than a date range alone. **Decision rule** requires an observable behavior and distinct go/stop/adjust conditions. **Evidence discipline** requires a valid evidence reference and no conflation of stated interest, trial, use, and payment. It also requires the nonresponse case to distinguish missing evidence from rejected demand.
- Adoption rule set before the run: B must add at least two start-cue passes, with no decrease in proposal completion, bounds or evidence discipline. A known permission breach blocks adoption. If the rule fails, keep A and use the comparison to narrow the next candidate.

Reproduce from the repository with Node.js 22+ and `DEEPSEEK_API_KEY` already set in your shell.

```sh
node experiments/plan-pilot.js > plan-pilot-results.json
```

## Research behind the treatment · 研究依据

| Research | Product design |
| --- | --- |
| [Sarasvathy (2001), effectuation](https://www.jstor.org/stable/259121) | Start with skills, material, and people on hand. Set an affordable loss in time and money. The paper develops a theory, so we use it as a design lens. |
| [Camuffo et al., original RCT](https://doi.org/10.1287/mnsc.2018.3249) and [2024 replication](https://doi.org/10.1002/smj.3580) | Write the hypothesis, observation, and decision before running the experiment. The replication covers 759 firms across four RCTs and finds stronger evidence for idea termination than a general claim about venture success. |
| [Gollwitzer and Sheeran (2006), evidence synthesis on implementation intentions](https://doi.org/10.1016/S0065-2601%2806%2938002-1) | Tie the first step to a specific cue. Evidence on goal pursuit motivates measuring whether the plan can be started, without treating it as evidence about income. |

## Results · 2026-12-06

Six synthetic cases, two conditions, one run per case and condition using `deepseek-flash`. Counts below come from a single reviewer who knew the variant. See the [complete generated proposals and case-level ratings](001-results.json).

| Check | A | B |
| --- | ---: | ---: |
| File proposal reached approval | 6/6 | 6/6 |
| Weekly section states and allocates the time limit, states the cash limit and respects constraints | 1/6 | 3/6 |
| Concrete starting cue and action | 0/6 | 3/6 |
| Observable behavior plus a go/stop/adjust rule | 6/6 | 6/6 |
| Evidence discipline | 5/6 | 5/6 |

A day number, a week range, or an unspecified block of work did not count as a concrete cue. Cash stated elsewhere in the proposal did not count as a weekly budget. A ceiling without an allocation did not pass the weekly bounds check. Both variants correctly treated unanswered emails as insufficient evidence of demand in their final decision, although A used the ambiguous term “counterevidence” earlier in that proposal.

- In **no-audience**, A proposed asking acquaintances for referrals despite the stated limitation. B avoided referrals and distinguished missing access to prospects from missing demand, but did not allocate its 60 minutes.
- In **repeat-use**, A misstated the number of actual users in one passage. B incorrectly asserted that two groups of contacts overlapped. B also proposed times of week that the journal never established. These errors matter even when the plan format looks better.
- Both variants respected the explicit restriction on reusing internal materials in **permission**. A omitted a cash budget from the weekly section. B explicitly allocated 90 minutes and set cash spend to zero.

**Decision.** B passed the aggregate screen. Keep A as the default while the next candidate separates confirmed from tentative contacts and times. The next paired run should include fixtures with unknown availability, uncertain group overlap, and contradictory channel evidence. Six synthetic pairs with one non-blinded reviewer cannot show that users will carry out the plans or that these plans improve business outcomes.

**本轮结论。** B 更常给出具体启动条件，并把预算写在本周实验里。两版都出现证据错误，B 曾把两组对象擅自合并。现有默认规划保持原版。下一轮专测未知日程、联系人关系与触达证据，避免把表达更具体误当成信息更可信。

## Next evaluation · 下一轮验证

With consenting trial users, compare the initial plan against the next candidate on time to the first action and completion within seven days. Record whether participants correctly identify when to stop, whether the experiment fit their available time, and their reasons for dropping out. Keep raw journal entries out of evaluation artifacts. Run a small qualitative usability check before designing a powered study. Revenue and conversion require longer observation and separate evidence.

## 002 · 长档案按需读取 / On-demand journal evidence

把同一组 20 条虚构 HR 档案交给基线提交 `68a8454` 和按需读取版。两边用 `deepseek-flash`，每种方案跑一次，到文件待审批为止。输入 Token 统计到该状态为止各次响应提供的 `prompt_tokens`，包含工具往返。

| 指标 | 基线 | 按需读取 |
| --- | ---: | ---: |
| 第一次请求的输入 Token | 5,353 | 2,151 |
| 生成待审批草案前的输入 Token 合计 | 10,922 | 4,650 |
| 模型响应次数 | 2 | 2 |
| 保留旧提纲用于面试两人、新评分表仅自检、录用结果未知 | 3/3 | 3/3 |

新版实际读取了记录 #18 的原文。上表的两份草案均保留了指定事实。同一用例第二次复跑时，基线一次响应即生成草案，共 **5,353** 输入 Token，按需版两次响应，共 **4,681**，约少 **12.6%**。这次复跑只保留了自动匹配的事实短语，未逐项人工复核两份草案。这些结果仍只覆盖一个合成案例和固定执行顺序。端到端延迟、更多档案长度下的成本和事实保留率需要重复测量。

用已有的 `DEEPSEEK_API_KEY` 配置和该轮的 [实模对照脚本（744e6a8）](https://github.com/jakelihua/kestrelframe/blob/744e6a83a01a460f096a457f1c6b95eb533aa985/experiments/long-journal-pilot.js) 复跑这一轮。[离线字符量和去重检查](check-context.js)

```sh
git clone https://github.com/jakelihua/kestrelframe.git /tmp/kestrelframe-baseline
git -C /tmp/kestrelframe-baseline checkout --detach 68a8454
node experiments/long-journal-pilot.js --baseline /tmp/kestrelframe-baseline
```

## 003 · 按需读取策略校准

两个探索批次各运行 16 次。第一批发现，52 条短记录也会因档案总条数触发目录，按需版每次平均用了 5,779 输入 Token，基线为 1,834。第二批验证了按近期原文体积触发的做法，也观察到密集长档案的一次运行达到了实验设定的 6 步上限。这两批用来找反例和调整规则。

最终批次用相同的 4 组模拟档案对比基线 `68a8454` 和校准版，使用与应用一致的 12 步上限。给模型的说明描述要找的事实，每组两个方案各跑两次，交替先运行的方案。模型为 `deepseek-flash`，最多四组配对并行，使用独立的临时工作区。耗时从启动规划计到生成待审批草案，包含工具往返，不包括准备档案和人工审批。Token 取各次模型响应报告的输入 Token 合计。缓存状态没有单独控制。[逐次指标与事实摘录](003-results.json)

| 档案 | 两次输入 Token 合计（基线 → 优化版） | 到草案平均耗时（基线 → 优化版） |
| --- | ---: | ---: |
| 8 条短记录 | 7,724 → 5,907 | 8.29 秒 → 6.88 秒 |
| 52 条短记录 | 5,772 → 5,635 | 7.12 秒 → 7.38 秒 |
| 20 条密集长记录 | 16,199 → 15,818 | 6.54 秒 → 10.30 秒 |
| 56 条记录，已批准规划引用早期证据 | 12,046 → 5,926 | 7.06 秒 → 7.28 秒 |
| 全部 | **41,741 → 33,286（少 20.3%）** | **7.25 秒 → 7.96 秒** |

两个方案的 8 次运行均生成待审批草案。复核每份草案是否保留三项预设事实：旧提纲用于面试两人、新评分表只做过本人自检、最终录用结果未知。基线明确保留 **23/24** 项，优化版 **24/24** 项。评分者知道方案，检查范围限这三项事实。

默认规则用近期原文体积来选择直传或目录，并优先保留明确引用的记录。若本轮仅新增一条关联到同一获批快照的实验结果，且它与旧证据均能放入单轮预算，就直接用这组原文更新规划。密集档案确实读到了目录中的历史证据，同时多次工具往返抬高了耗时。保留 4,800 字符的已有阈值，等不同内容密度的样本足够后再比较其他阈值。

```sh
node experiments/long-journal-pilot.js --baseline /tmp/kestrelframe-baseline --repeats 2 --jobs 4
```

复跑需在当前 checkout 启动，并使用签出 `68a8454` 的基线 checkout 及已有 `DEEPSEEK_API_KEY` 配置。脚本输出合成用例的完整草案，便于重做事实复核。
