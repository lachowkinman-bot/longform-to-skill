# S1 Batch scheduling

> 原文位置：L168-L326｜覆盖篇目：Batch scheduling（L168-L193）、Steering, follow-up, next turn, abort（L194-L212）、Lifecycle events and subscribers（L213-L233）、A session JSONL example（L234-L252）、One history, several projections（L253-L277）、Branching selects a path（L278-L292）、Compaction changes context, not history（L293-L326）。行号以 source.txt 为准（抽取器清洗过，与原始文件不一定对得上）。

## 进入判据（计数或事实）

- 你已能画出 S0 工具轮，且至少出现以下 1 项：
  - 你说不出并行工具完成事件顺序与结果落盘顺序为什么会不同，或把两者当成同一个序列。
  - 你把 steering、follow-up、next turn、abort 都当成“再追加一条用户消息”。
  - 你能读写 JSONL，却把持久 JSONL、活动分支、agent 上下文、模型上下文与 provider 请求当成同一份列表。
  - 你认为压缩会改写或删除旧 JSONL 条目，或把摘要当成原文。
  - 你说不清 `agent_end` 监听器、`waitForIdle()` 与一次运行何时真正结束。

## 唯一核心瓶颈

把“发生顺序”与“记录顺序/上下文投影”混成一条线。本阶段只解决：同一份追加式历史如何长出不同视图，以及控制信号与生命周期事件在哪个边界改变下一次请求。扩展数据路径留到 S2。

## 关键动作（不超过 3 条）

1. **为同一批工具调用同时画事件轴与记录轴，并核对 terminate 与 hasMoreToolCalls**
   - 触发场景：日志里 `call-2` 的完成事件早于 `call-1`，或你不确定工具要求终止后为什么仍会再请求模型时，立即做。
   - 做法：构造含 `call-1`、`call-2` 的一批调用。先判定整批调度：全局顺序模式或任一被选工具为顺序 → 整批顺序；否则可并行。并行时写两行：完成事件 `call-2, call-1`，存储结果 `call-1, call-2`，注明 Pi 按原调用顺序存结果以保持规范记录确定性。再画续跑标志：`hasMoreToolCalls` 在首次助手请求为 true，每次完整响应后重置，非空工具批后变为 `!executedToolBatch.terminate`。最后核验 `terminate`：工具返回 `AgentToolResult.terminate`，after-tool 钩子可替换它，Pi 等全部调用完成后才聚合；只有所有最终结果都 `terminate: true`，自动工具续跑才停，但排队中的 steering 仍可触发下一次助手请求。
   - 完成标志：一张双轴时间线与一段 `hasMoreToolCalls` 状态变化说明；能指出 terminate 由工具或受信任钩子掌握，模型只选注册工具与参数，不决定终止字段；能解释为何并行结果仍按原顺序写入。
   - 时间盒：45 分钟。

2. **把控制机制与生命周期事件放到内/外循环边界上**
   - 触发场景：你看到一条用户消息后出现额外模型请求、abort 没有立刻停、或 `agent_end` 监听器拖住空闲判断时，立即做。
   - 做法：做四行表：steering 在当前响应与工具批之后改变活动运行的下一请求；follow-up 在内部循环将停时于 `agent_end` 前增加请求；next turn 等后续外部 `prompt()`，等待但不主动触发；abort 立即标记共享信号，靠活动工作观察或转发才停。画内循环：助手 → 工具 → steering → 助手；外循环负责 follow-up 重入；注明 follow-up 被放回 pending-message 变量，重入时发生命周期事件、追加到上下文并再次请求，没有独立入队操作。再按顺序列出 8 个生命周期事件及其边界：`message_start`、`message_update`、`message_end`、`tool_execution_start`、`tool_execution_update`、`tool_execution_end`、`turn_end`、`agent_end`。标出 subscribe 回调加入内存集合并按注册顺序直接调用、返回 Promise 会被等待；`agent_end` 是最终事件，但其监听器结算仍属运行生命周期，因此能延迟 `waitForIdle()`；`prepareNextTurn` 是可选项，若存在可为下一轮替换上下文、模型或思考级别。
   - 完成标志：四机制表、内/外循环图与 8 事件边界表齐全；能解释 `abort()` 为何只是协作式请求，以及 `waitForIdle()` 为何要等最终监听器结算和运行状态清理。
   - 时间盒：45 分钟。

3. **从一份追加式 JSONL 画出五层投影，再做一次分支选择与一次压缩**
   - 触发场景：同一会话在不同视图里内容不同，或想确认摘要与分支是否会改写原始历史时，立即做。
   - 做法：以示例形状写 5 类行：session 头；user 消息；assistant 工具调用（含 call id、name、arguments、api、provider、model、usage、stopReason）；工具结果（`toolCallId` 回指 `call-1`）；最终 assistant 消息。画投影链：持久 JSONL → 选定根到叶分支 → agent 上下文 → 模型兼容消息 → provider 请求；写明“持久会话是事实来源，provider 请求是派生状态”。把 7 类条目的投影填表：普通消息（代理上下文与模型上下文都进）；被排除的命令执行（只进代理，仍可渲染）；分支摘要（两边都进，模型侧翻译）；压缩（代理中为摘要，模型侧翻译，替换旧上下文前缀）；模型或思考切换（两边都不进，只恢复运行配置）；扩展 `custom`（两边都不进，只恢复扩展状态）；`custom_message`（两边都进，模型侧翻译）。分支例：选叶子 F 得活动路径 A-B-E-F，C-D 仍在日志；分支摘要只把结论挂到分叉点，不重新激活废弃原文。压缩例：K 摘要 A-B-C，模型只看 K(summary)、D、E，JSONL 保留所有条目；压缩条目存 `summary`、`firstKeptEntryId`、压缩前 token 数及可选 usage 与扩展细节。再写规则：保留后缀不能以工具结果开头；若边界切开长用户任务，先摘要较早任务文本，让保留的助手与工具消息保有上下文；重复压缩会包含旧摘要与新老化消息，旧原文仍可恢复。最后写自动压缩：在接近“模型上下文窗口 − 预留压缩 token”时考虑；`keepRecentTokens` 针对近期原文，不决定摘要长度；优先用最新有效 provider usage 作计量锚点再估算更新消息，无有效 usage 才按字符估算整个上下文；摘要请求失败不追加压缩条目。
   - 完成标志：五列投影表、分支图、压缩前后对照图与自动压缩规则各一行；能解释摘要是有损的而追加日志保留可检查、可再生成、可从省略前分支的原始证据。
   - 时间盒：90 分钟。

## 完成标志

- 你能给一张并行工具批同时画出两条轴：完成事件 `call-2, call-1` 与存储结果 `call-1, call-2`，并指出结果顺序由原调用顺序而非完成事件决定。
- 你能把 steering、follow-up、next turn、abort 的首次投递点与效果说对，并画出 follow-up 重入不靠独立入队操作。
- 你能按注册顺序与异步等待规则解释 `agent_end` 监听器为何拖住 `waitForIdle()`，并说出 `prepareNextTurn` 可替换的上下文、模型或思考级别。
- 你能用同一份 JSONL 推演五层投影、一次分支选择与一次压缩；能说出 `firstKeptEntryId` 边界、保留后缀禁工具结果开头、旧原文仍可恢复。
- 你能解释自动压缩的触发思路、`keepRecentTokens` 的约束对象与失败摘要的处理。

## 现在先别做

- 不要把并行完成事件顺序当作转写顺序；落盘结果仍按原调用顺序，否则你会误删或重排配对结果。
- 不要把 follow-up 当成 steering 的同义词，也不要以为 `abort()` 会抢占式立即杀停；它只标记共享信号，除非工作观察或转发。
- 不要把压缩摘要替换进 JSONL 原始记录，或把持久会话与 provider 请求当同一层；摘要是有损投影，原文仍在追加日志里。

## 退出信号

- 你能从任何一条 JSONL 记录判断它改变哪几个投影（代理上下文、模型上下文、运行配置或扩展状态），并知道活动分支由叶子和 parentId 链决定；可进入 S2 处理扩展。
- 你能解释一次工具批的事件轴、控制轴与存储轴后，不再把“顺序奇怪”笼统归因于调度器；说明 S1 毕业。

## 卡住时

- 并行顺序绕：先只保留两个调用与两个数组（完成事件、存储结果），把 `call-1`/`call-2` 写进去，再回填调度规则；不加入真实工具。
- 控制机制混：只用一句场景各造一个例子（当前响应中改道、内循环将停、外部再 prompt、按 abort），再把四行表压成内/外循环图。
- 投影太多：先只区分持久 JSONL 与 provider 请求两层，再把 agent 上下文、模型上下文补上；用普通消息、压缩、custom 三类条目各填一行。
- 压缩规则记不住：只画 A-B-C-D-E 与 K 摘要的 6 节点图，先判断 `firstKeptEntryId` 后缀的首条能否是工具结果，再补 token 估算和失败处理。
- 生命周期事件记不全：先只记 4 条消息边界（`message_start`、`message_update`、`message_end`、`agent_end`），再补 4 条工具/回合边界；每次只回看事件边界表，不重读整章。
