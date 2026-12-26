# S0 Package boundaries

> 原文位置：L19-L167｜覆盖篇目：Package boundaries（L19-L39）、A complete tool trace（L40-L58）、Provider-neutral core（L59-L69）、Streaming has two outputs（L70-L90）、How EventStream wakes a consumer（L91-L123）、Turn and tool continuation（L124-L141）、Tool calls cross a trust boundary（L142-L167）。行号以 source.txt 为准（抽取器清洗过，与原始文件不一定对得上）。

## 进入判据（计数或事实）

- 至少出现以下 1 项，即可从本阶段开始：
  - 你说不出四个包名，或能说出名字但无法为其中至少 2 个包各说出 1 项职责。
  - 你画过工具轮，但四类记录缺至少 2 类，或说不出调用与结果靠什么配对。
  - 你会把流式 `delta`/`partial` 直接当作最终助手消息，或认为 `tool_execution_start` 等于 `execute()` 已运行。
  - 你还没画过 EventStream 的等待与唤醒，或把等待解释成轮询。
  - 你分不清 `tool_execution_update` 的进度与工具返回的规范结果。

## 唯一核心瓶颈

把“模型说了什么”与“运行时实际确认了什么”混在一起。本阶段不解决批调度、压缩或扩展，只把包责任边界、规范消息和工具结果配对跑通。

## 关键动作（不超过 3 条）

1. **画出四包边界与职责表**
   - 触发场景：开始读 Pi 源码，或读了一轮仍说不清会话、压缩、扩展、终端输入布局归谁时，立即做。
   - 做法：画四包依赖：`pi-coding-agent` 依赖 `pi-agent-core`，后者依赖 `pi-ai`；`pi-tui` 单列。给每包写 1 句职责，并加两条方向箭头：依赖向下指向通用循环与模型层，运行时事件向上进入编码产品与 TUI。核对归属：`pi-ai` 管通用模型类型、provider 适配与归一化流式；`pi-agent-core` 管通用循环、抽象工具、事件、steering 与取消；`pi-coding-agent` 管编码产品、会话、压缩、扩展与提示；`pi-tui` 管终端输入、布局、组件与差分渲染。
   - 完成标志：图上 4 个包名齐全，4 条职责各不超过 1 句，2 个方向箭头正确；合上资料后能在 2 分钟内复述。
   - 时间盒：30 分钟。

2. **用确定性 fixture 固定一条工具轮，并标出流式到规范消息的替换**
   - 触发场景：你分不清工具结果何时算事实、或把每个流式片段追加成新消息时，立即做。
   - 做法：禁用真实 provider 与环境，写固定响应：用户消息 → 助手发出带 `call-1` 与参数的调用 → 工具结果用同一 id 配对 → 终态助手消息。依次核验三条不变量：每个完成的调用恰有一个配对结果；调用消息先于结果；工具轮后有终态助手消息。再画流式三阶段：`message_start` 放首个 partial，`message_update` 用最新累积 partial 替换，`message_end` 用规范最终消息替换；单独标出公开状态的 `streamingMessage` 在 `message_end` 才进入 `messages`。补一条护栏：响应因长度上限停止时，该响应的每个工具调用都判失败且不执行，因为截断参数可能仍通过 schema 校验。
   - 完成标志：产出 4 行记录表、3 行流式替换表和 1 条长度护栏说明；能解释缺失工具结果只证明没有记录到结果，不能单独证明某次文件读取失败；能说明为何只拼接文本 delta 不可靠。
   - 时间盒：60 分钟。

3. **画出 EventStream 的挂起/唤醒与工具信任门，并走一遍无效参数分支**
   - 触发场景：你认为 EventStream 在轮询、或把工具执行开始事件当作工具已执行时，立即做。
   - 做法：左栏写 `EventStream` 的三个持有物：`queue` 存先到事件，`waiting` 存消费者 resolver，`finalResultPromise` 存最终结果；标出队列空时 `next()` 创建 Promise 并保存 resolver，后续 `push(event)` 调用它，使挂起的等待以 `{value, done}` 恢复；补 `end()` 以 `done: true` 收尾、`result()` 返回单独的结果 Promise、`for await` 使用异步迭代协议。右栏画信任门：查工具 → 准备参数 → clone、coerce、validate → before-tool 策略钩子 → 检查 AbortSignal → execute → after-tool 钩子 → 配对结果。再画无效参数分支：`tool_execution_start` → validation failure → `tool_execution_end` 带 `isError: true` → 结果消息的开始与结束。
   - 完成标志：两张图各能按箭头复述；能指出校验在策略钩子之前，钩子拿到可变对象且其后不重校验；能说出 `onUpdate()` 只发进度、返回值才是规范结果、结算后的迟到更新被忽略。
   - 时间盒：45 分钟。

## 完成标志

- 你能不看材料指出四包归属与两条方向，并说出四个包各至少 1 项职责。
- 你能在白纸上排出工具轮 4 条记录与 call id 配对，并给出一个“缺失结果不能证明具体失败”的反例。
- 你能把 `message_start`、`message_update`、`message_end` 与 partial、规范消息对应，知道一次响应只有一个在途助手槽。
- 你能复述 EventStream 的无轮询唤醒，并解释无效参数调用为何不经过 `execute()`。
- 你能说出适配器由 `model.api` 选择、调用 id 是稳定配对事实，provider 字段名变化不改存储对话。
- 你能说出长度上限截断的响应为何要整批工具调用失败，而不是挑 schema 通过的去执行。

## 现在先别做

- 不要在本阶段讨论并行调度、steering、follow-up 或压缩；这些属于 S1，先把一条调用的因果链跑通。
- 不要把缺失工具结果写成“文件读取失败”，也不要把 provider 流错误或中止与普通工具错误混为一类。
- 不要靠拼接文本 delta 还原规范助手消息，或把 `message_update` 当成新的 transcript 条目。

## 退出信号

- 你看到一批工具调用时，先问“整批顺序还是并行、结果按什么顺序写入”，而不是继续争论单个调用；说明已可进入 S1。
- 你能把一条工具轮与一份 JSONL 的 `id`、`parentId` 对上，且不会把流式增量当新消息；可直接做 S1 的投影练习。

## 卡住时

- 包边界太抽象：只保留一条纵向链——用户消息 → 适配器归一化事件 → 通用循环 → 编码产品工具 → TUI 事件，把四个包各贴到链上 1 个位置，不扩展阅读。
- 流式看不懂：先删掉所有事件，只写两个格子——“当前 partial 被替换”与“最终消息写入 messages”，再把 `message_start`、`message_update`、`message_end` 填回去。
- EventStream 绕：只演一遍“队列为空 → `next()` 存 resolver → `push(event)` 唤醒 → `end()`”，不讨论并发。
- 信任门记不住：只沿“未知工具”或“参数无效”一条失败路径走，不尝试真实执行；回退时确认工具管线归 `pi-agent-core`。
- 长度护栏背不下：只记一句“截断参数可能仍通过 schema 校验，所以全失败、不执行”，再回到 fixture 的四行记录。
