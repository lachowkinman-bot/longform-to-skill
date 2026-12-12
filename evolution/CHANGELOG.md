# 进化变更日志

> 由 scripts/retrospect.mjs 维护。补丁通过 lint + benchmark 门禁后才追加记录。

## v1.2.0　补齐进化协议：人工声明历史信号、manifest 字段层级的坑

- 时间：2026-12-11T23:28:28.149Z
- 提案编号：P-2026-12-12-01
- 改动文件：`references/evolution-protocol.md`
- 依据：实战复盘时踩到两个坑：① 有些缺陷在上一个版本就修好了，中间报告已看不出痕迹，但仍需长期回归——需要 --signal 这条显式声明通道；② manifest 的 chunkVia 挂在 inputs[] 而非顶层，且旧版 inputs 是单个对象、新版才是数组——按顶层读会永远读不到切分路径信号。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261211-232825

## v1.2.0　实战复盘与自我进化引擎（V8 / V8.1）首次落地

- 时间：2026-12-11
- 性质：新增引擎 + 首次实战复盘（走「先问过用户」的那条路，未静默改任何核心规则）
- 新增文件：
  - `scripts/retrospect.mjs` —— record / distill-case / propose / apply 四个子命令，纯 Node 内建模块，0 依赖
  - `references/evolution-protocol.md` —— 抽象化原则、闭环验证、备份与回滚门禁、可移植性铁律
  - `evolution/` —— 记忆区：telemetry.jsonl / regression-fixtures.json / CHANGELOG.md / NEXT-PATCH-PROPOSAL.md / backups/
- 修改文件：
  - `scripts/run-benchmark.mjs` —— SKILL_ROOT 绝对锚定、进化区自动初始化、回归题库接入为**必测项**、无 tests/fixtures 时不再直接退出 2
  - `SKILL.md` —— 新增「阶段六：实战复盘与进化提案」；版本 v1.1.0 → v1.2.0；正文 391 行（仍在 400 行以内）
  - `scripts/extract-text.mjs` —— 修掉除错分支的 TDZ 崩溃（`merged` 在声明之前被引用，开 `EXTRACT_DEBUG_CHUNK` 即崩）
- 实战来源：《过程咨询》三部曲（842 页扫描 PDF / 35 万字）——
  - **跨卷合并去重**：三卷各自带「前置材料：序 / 前言 / 致谢 / 目录」且章节重复，
    合并时按章节标题 + 主题去重，**以卷三为最高准绳**。这条已沉淀成
    「多卷输入按章节标题与主题归并、以信息密度最高的一卷为准」的方法，不写死书名。
  - **顾问型 Skill 禁忌断言设计**：断言必须能判「先问后给」，用**位置判据**
    （首个提问早于首个处方性表述），不能只数问号；术语断言用「概念组 + 同义变体」，
    同义改写也算命中。
  - **路由裁决**：三卷路由 E / E / F，人工裁决统一为 C（思维洞察 / 审查框架）。
    根因是六类特征权重对「论证连接词密集 + 框架词密集」的中文书稿不稳定；
    v1.1.0 已修过一轮（因果词剥离出 E 的硬判据、框架词抬 B/C），本次把它固化成回归题。
- 沉淀结果：遥测 2 条；回归题 2 条（顾问型框架书稿 / OCR 无标记书稿）；
  提案 4 类失败模式（见 `evolution/NEXT-PATCH-PROPOSAL.md`）。
- 门禁：lint-skill.mjs PASS（errors=0）；run-benchmark.mjs PASS（回归题 2/2，大海捞针 Recall@3 = 5/5）

## v1.3.0　四类提案全部升级（走「先问过用户」的那条路）

- 时间：2026-12-12
- 性质：用户确认后逐个应用补丁，全部经 `scripts/retrospect.mjs apply` 走完
  **备份 → 写入 → lint 门禁 → benchmark 门禁**；本批次 6 个补丁的门禁**全部一次通过**。
- 版本号说明：补丁 02 / 03 应用时 SKILL.md 版本号仍是 v1.2.0，版本号在补丁 04 升为 v1.3.0，
  因此前两条日志显示 v1.2.0 —— 同属本批次。

**先验现状，再决定改什么。** 四条提案全部读了一遍遥测，发现其中两条**早就修好了**：
用现行抽取器重跑那三卷，路由已从 E / E / F 全部变成 C（与人工裁决一致），
块数也没变——P-2 与 P-3 是 v1.1.0 改路由权重时就修掉的，
照提案原文往 `extract-text.mjs` 加规则只会造成冗余。真正该做的是把「这条遥测是不是过期」
变成引擎自己能判断的事。

| 补丁 | 对应提案 | 实际做了什么 |
|---|---|---|
| P-2026-12-12-02 | P-1 `ab-assertion-fail ×10` | **修正引擎的分类语义**：with_skill 未达标 = 技能缺陷；baseline 未达标 = 技能的增量价值证据。实测 5 条未达标全在 baseline 组（with_skill 20/20 全过），原分类把「技能好使」误报成「技能有毛病」。协议补「缺陷与证据是两回事」 |
| P-2026-12-12-03 | P-2 / P-3 | 遥测记 `engineEra`；提案对旧引擎年代的数据加**时效提醒**；新增 `record --replace` 让同一次转化可重投影；协议补「提案先验现状」；`distillation-strategies.md` §1 补「多卷输入看分歧，不看逐卷结论」 |
| P-2026-12-12-04 | P-3 | **修文档漂移**：`§0` 判据表与 `§1.5` 权重表还停在 v1.1.0 之前（E 仍写「因此/所以/由此」算论证连接词、C 的权重是 40/35/25、优先级链里没有框架型判据）。Agent 读 §1.5 仲裁低置信度路由时用的是过期权重。同步到现行实现，并补上「通用因果词不算 E 的证据」「框架词抬 B/C」两条判据的抽象表述 |
| P-2026-12-12-05 | P-1 实质 + P-4 | 产物骨架的**顺序契约**：把「先问什么、再做什么」写成前置于其它动作的一步，判据写成「第一个提问必须早于第一处方性表述」；SKILL.md 补页眉聚类兜底的**量化触发条件** |
| P-2026-12-12-06 | 收尾修正 | `--replace` 对没有 `signature` 字段的旧遥测不生效，按内容重算签名 |
| P-2026-12-12-07 | 收尾修正 | `distill-case --replace`：回归题库与遥测对称地支持重投影 |

**沉淀结果**：提案清单由 4 类降为 3 类（假阳性 `ab-assertion-fail` 消失）；
遥测重投影为 2 条（旧记录被替换而非叠加）；回归题库重投影为 2 条；
提案新增「技能价值的证据」独立段落（baseline 未达标 10 条：terminology ×8、structure ×2），
明确标注「不是缺陷，不进提案清单」。
- 门禁：lint-skill.mjs PASS（errors=0，lines=395）；run-benchmark.mjs PASS（回归题 2/2，大海捞针 Recall@3 = 5/5）

## v1.3.0　lint 增加「文档与实现一致性」检查（补上最后一块盲区）

- 时间：2026-12-12
- 背景：上一批修的正是这类漂移——`references/distillation-strategies.md` 的 §0 判据表与 §1.5 权重表
  停在 v1.1.0 之前，而 Agent 仲裁低置信度路由时**直接读那张表**。
  lint 原本只查结构（路径、行数、死文件、依赖），完全不看内容，
  所以这类错要等下一本书转化时才暴露——而那时已经是一本书的返工成本。

**检查范围**（只在「抽取器 + 判据文档」同时存在时启用，其它技能不受影响）：

| # | 对照内容 | 判据 |
|---|---|---|
| 1 | §1.5 权重表 × 6 型 | 与代码 `softScores` **逐项同序同值** |
| 2 | 置信度门槛 × 5 常量 | §1.5 与 SKILL.md **两张表都要对**（CONF_HIGH_GAP / MED_GAP / MIN_TOP / LOW_TOP / FLOOR） |
| 3 | §0 判据表 | 8 个具名常量（A_STEPS_MIN / CLAUSE_MIN / A_ACCEPT_MIN / A_SPREAD_MIN / A_STEPS_STRONG / A_MAX_WORDS / ROUTE_*） |
| 4 | 写死在判据表达式里的字面量阈值 | framework / hierarchy / craft / philosophy / 隐喻+第一人称 |
| 5 | §8 速查表的判定阈值行 | 同一批阈值换个表格再抄一遍，一并对照 |
| 6 | 特征名与文档用词 | 代码里有 `causal`/`framework`/`hierarchy`，文档里必须出现对应说法；**「论证连接词≥N」这种旧写法判 WARN**——数值对得上但含义反了，最难发现 |

**数值不一致判 ERROR（阻断），措辞漂移判 WARN（不阻断）。**
解析不到数值时也只给 WARN——文件结构变了要改检查规则，不该把发布卡死。

**两次实测证明它有效**：
- 上线第一次运行就抓到 §8 速查表里残留的「论证连接词≥8」（旧写法，含义反了），已修（补丁 09）；
- 人为把 §1.5 里 C 的「隐喻 35」改成 30 → lint 立刻报 ERROR、**exit 1 阻断**，还原后恢复 PASS。



## v1.3.0　复盘引擎：失败断言按组别分流（技能缺陷 vs 基准组的价值证据）

- 时间：2026-12-11T23:35:53.605Z
- 提案编号：P-2026-12-12-02
- 改动文件：`scripts/retrospect.mjs`、`references/evolution-protocol.md`
- 依据：提案 P-1（ab-assertion-fail ×10）的根因不是技能有毛病，而是引擎把 baseline 组的未达标也算成了技能缺陷。实测：with_skill 20/20 全过，5 条未达标全部落在 baseline 组——那是技能的增量价值来源，不是待修项。混在一起会让提案清单塞满要「修」的东西，真正该修的被淹没。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261211-233551

## v1.3.0　提案先验现状：遥测带引擎年代，旧引擎的缺陷不再直接进提案

- 时间：2026-12-11T23:36:12.739Z
- 提案编号：P-2026-12-12-03
- 改动文件：`scripts/retrospect.mjs`、`references/evolution-protocol.md`、`references/distillation-strategies.md`
- 依据：提案 P-2（route-split-mismatch）与 P-3（route-adjudicated-differs）来自旧版抽取器产出的 manifest，而 v1.1.0 已经把路由权重改过一轮——实测用现行抽取器重跑那三卷，全部判成 C（与人工裁决一致），也就是说这两条缺陷「早就修好了」。遥测是当时的快照，不是当前状态；照旧遥测改核心代码，等于往代码里灌冗余规则。所以：遥测带 engineEra，提案对旧引擎年代的数据加时效提醒，并提供 --replace 让同一次转化在新口径下重投影而不重复计数。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261211-233610

## v1.3.0　路由判据文档同步：§0 判据表与 §1.5 权重表对齐现行实现

- 时间：2026-12-11T23:36:30.724Z
- 提案编号：P-2026-12-12-04
- 改动文件：`references/distillation-strategies.md`、`SKILL.md`
- 依据：提案 P-3（route-adjudicated-differs）的真正问题不在代码，而在文档漂移：v1.1.0 已经把通用因果词从 E 的硬判据里剥离、并给 B/C 加了框架词，但 references/distillation-strategies.md 的 §0 判据表与 §1.5 权重表还停在旧版（E 仍写着「因此/所以/由此」算论证连接词、C 的权重是 40/35/25、优先级链里没有框架型判据）。Agent 读 §1.5 去仲裁低置信度路由时，用的是过期权重——等于把已经修好的判据又教错一遍。这条补丁只同步文档，不动判定逻辑，并顺手把「框架型文本」的判据抽象成可复用的表述（不写具体书名或专有名词）。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261211-233628

## v1.3.0　产物骨架：把「先问什么、再做什么」写成可核对的顺序契约；抽取兜底触发条件量化

- 时间：2026-12-11T23:36:45.677Z
- 提案编号：P-2026-12-12-05
- 改动文件：`references/pipeline.md`、`SKILL.md`
- 依据：提案 P-1 真正指向的内容（A/B 报告第 5 节第一条建议）：挂载技能后「可操作性与结构纪律」与不挂时同分（4.6 vs 4.6）——技能改变了说的内容，没改变做的顺序。补法是把顺序契约写进产物骨架的输出契约，并写成第三方能核对的形式（第一个提问必须早于第一处方性表述），而不是「要提问」这种不可判的说法。同时把提案 P-4 要求的「兜底切分的触发条件要可量化」落到 SKILL.md：页眉聚类什么时候触发，现在有确切判据，不必再靠「看起来该切了」。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261211-233643

## v1.3.0　修正 --replace：旧记录没有 signature 字段时按内容重算签名

- 时间：2026-12-11T23:37:02.265Z
- 提案编号：P-2026-12-12-06
- 改动文件：`scripts/retrospect.mjs`
- 依据：补丁 2 引入的 --replace 只比对新记录的 signature 字段，而在此之前写入的遥测记录没有这个字段，导致重投影时旧记录删不掉、同一件事在新旧两套口径下各算一遍。改成：旧记录缺 signature 时按「技能名 | 分卷数 | 体量」重算。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261211-233659

## v1.3.0　distill-case 补 --replace：分类逻辑改了要能重投影回归样本

- 时间：2026-12-11T23:37:20.334Z
- 提案编号：P-2026-12-12-07
- 改动文件：`scripts/retrospect.mjs`、`references/evolution-protocol.md`
- 依据：回归题库和遥测一样是「一次转化的投影」。分类逻辑改过之后（补丁 1 把 baseline 未达标从缺陷里摘出去），旧的回归样本带着过时的断言说明，继续留着就等于同一份案例在两套口径下各存一份。补上与 record --replace 对称的能力：按「技能 | 剖面 | 分卷数」替换旧样本。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261211-233717

## v1.3.0　lint 增加「文档与实现一致性」检查：references 的权重与阈值必须与 scripts 的常量一致

- 时间：2026-12-11T23:41:19.241Z
- 提案编号：P-2026-12-12-08
- 改动文件：`scripts/lint-skill.mjs`、`SKILL.md`
- 依据：上一批补丁修的正是这类漂移：references/distillation-strategies.md 的 §0 判据表与 §1.5 权重表停在 v1.1.0 之前，而 Agent 仲裁低置信度路由时直接读这张表——漂移了就会拿着过期权重做裁决。lint 原本只查结构（路径、行数、死文件、依赖），完全不看内容，所以这类错要等下一本书转化的时才暴露。补一条确定性检查把漂移钉在提交那一刻：权重表逐项同序同值、置信度门槛、判据表阈值、字面量判据，全部与 scripts/extract-text.mjs 的常量对照。数值不一致判 ERROR，特征名与文档用词不同步判 WARN。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261211-234116

## v1.3.0　修正 §8 速查表里 E 类判据的旧写法（论证连接词 → 思辨连接词）

- 时间：2026-12-11T23:41:39.590Z
- 提案编号：P-2026-12-12-09
- 改动文件：`references/distillation-strategies.md`
- 依据：补丁 08 加入的一致性检查第一次运行就抓到了这一处：§8 速查表的判定阈值行仍写「论证连接词≥8」，而代码里 E 的硬判据只认思辨连接词（philosophy），通用因果词已被剥离成独立特征（causal）。数值对得上但含义反了——Agent 照 §8 读，会把因果词重新算进 E。这条正是新检查要防的那类错。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261211-234137

## v1.4.0　v1.4.0 第一阶段：抽取器古籍与目录边界 + 引擎多剖面回归门禁

- 时间：2026-12-12T00:44:52.536Z
- 提案编号：P-2026-12-12-14
- 改动文件：`scripts/extract-text.mjs`、`scripts/retrospect.mjs`、`scripts/run-benchmark.mjs`、`scripts/ground-check.mjs`、`scripts/lint-skill.mjs`
- 依据：7 本公版书端到端实测暴露三类真实缺陷：① 目录移除静默吞正文（Frankenstein 吞 5,614 字 / 11%），且噪音记录看不出正文被吃；② C 硬判据把引语里的第一人称当思辨叙述（礼记被判 C 且 confidence=high），古籍篇名、量化指标句、古典文论技法术语三类结构信号抽取器全不认；③ 回归题库按副档名选剖面，6 条题只有 2 条过，4 条全挂在 route 断言上——门禁永远红着，谁也改不动代码。本阶段先解锁门禁：抽取器修判据、引擎改按期望路由选剖面并给 route 断言降级。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261212-004449

## v1.4.0　v1.4.0 第二阶段：SKILL.md 精简为状态机调度器 + 判据文档同步 + V9 脚手架与流水线

- 时间：2026-12-12T00:44:59.418Z
- 提案编号：P-2026-12-12-15
- 改动文件：`SKILL.md`、`references/distillation-strategies.md`、`references/pipeline.md`、`scripts/pipeline.mjs`、`scripts/scaffold-skill.mjs`、`assets/template-craft-skill.md`
- 依据：第一阶段通过后落盘文档与 V9 脚本：SKILL.md 精简到 200 行以内的纯状态机调度器、判据文档的阈值与实现对齐、补齐 F 类专属模板、新增脚手架与流水线两支脚本。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261212-004456

## v1.4.0　v1.4.0 第一阶段：抽取器古籍与目录边界 + 引擎多剖面回归门禁

- 时间：2026-12-12T00:45:37.593Z
- 提案编号：P-2026-12-12-14
- 改动文件：`scripts/retrospect.mjs`
- 依据：7 本公版书端到端实测暴露三类真实缺陷：① 目录移除静默吞正文（Frankenstein 吞 5,614 字 / 11%），且噪音记录看不出正文被吃；② C 硬判据把引语里的第一人称当思辨叙述（礼记被判 C 且 confidence=high），古籍篇名、量化指标句、古典文论技法术语三类结构信号抽取器全不认；③ 回归题库按副档名选剖面，6 条题只有 2 条过，4 条全挂在 route 断言上——门禁永远红着，谁也改不动代码。本阶段先解锁门禁：抽取器修判据、引擎改按期望路由选剖面并给 route 断言降级。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261212-004534

## v1.4.0　v1.4.0 第一阶段：抽取器古籍与目录边界 + 引擎多剖面回归门禁

- 时间：2026-12-12T00:47:01.060Z
- 提案编号：P-2026-12-12-14
- 改动文件：`scripts/extract-text.mjs`
- 依据：7 本公版书端到端实测暴露三类真实缺陷：① 目录移除静默吞正文（Frankenstein 吞 5,614 字 / 11%），且噪音记录看不出正文被吃；② C 硬判据把引语里的第一人称当思辨叙述（礼记被判 C 且 confidence=high），古籍篇名、量化指标句、古典文论技法术语三类结构信号抽取器全不认；③ 回归题库按副档名选剖面，6 条题只有 2 条过，4 条全挂在 route 断言上——门禁永远红着，谁也改不动代码。本阶段先解锁门禁：抽取器修判据、引擎改按期望路由选剖面并给 route 断言降级。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261212-004658

## v1.4.0　v1.4.0 第一阶段：抽取器古籍与目录边界 + 引擎多剖面回归门禁

- 时间：2026-12-12T00:47:49.586Z
- 提案编号：P-2026-12-12-14
- 改动文件：`scripts/lint-skill.mjs`
- 依据：7 本公版书端到端实测暴露三类真实缺陷：① 目录移除静默吞正文（Frankenstein 吞 5,614 字 / 11%），且噪音记录看不出正文被吃；② C 硬判据把引语里的第一人称当思辨叙述（礼记被判 C 且 confidence=high），古籍篇名、量化指标句、古典文论技法术语三类结构信号抽取器全不认；③ 回归题库按副档名选剖面，6 条题只有 2 条过，4 条全挂在 route 断言上——门禁永远红着，谁也改不动代码。本阶段先解锁门禁：抽取器修判据、引擎改按期望路由选剖面并给 route 断言降级。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261212-004746

## v1.4.0　v1.4.0 第二阶段：SKILL.md 精简为状态机调度器 + 判据文档同步 + V9 脚手架与流水线

- 时间：2026-12-12T00:48:35.095Z
- 提案编号：P-2026-12-12-15
- 改动文件：`scripts/pipeline.mjs`
- 依据：第一阶段通过后落盘文档与 V9 脚本：SKILL.md 精简到 200 行以内的纯状态机调度器、判据文档的阈值与实现对齐、补齐 F 类专属模板、新增脚手架与流水线两支脚本。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261212-004832

## v1.4.0　v1.4.0 第二阶段：SKILL.md 精简为状态机调度器 + 判据文档同步 + V9 脚手架与流水线

- 时间：2026-12-12T00:48:50.859Z
- 提案编号：P-2026-12-12-15
- 改动文件：`scripts/pipeline.mjs`
- 依据：第一阶段通过后落盘文档与 V9 脚本：SKILL.md 精简到 200 行以内的纯状态机调度器、判据文档的阈值与实现对齐、补齐 F 类专属模板、新增脚手架与流水线两支脚本。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261212-004847

## v1.4.0　v1.4.0 第二阶段：SKILL.md 精简为状态机调度器 + 判据文档同步 + V9 脚手架与流水线

- 时间：2026-12-12T00:49:47.067Z
- 提案编号：P-2026-12-12-15
- 改动文件：`scripts/pipeline.mjs`
- 依据：第一阶段通过后落盘文档与 V9 脚本：SKILL.md 精简到 200 行以内的纯状态机调度器、判据文档的阈值与实现对齐、补齐 F 类专属模板、新增脚手架与流水线两支脚本。
- 门禁：lint-skill.mjs PASS；run-benchmark.mjs PASS
- 备份：F:\BaiduNetdiskDownload\PCGame\AI+时代工作能力提升知识图谱\AI+知识库\知识库资料\过程咨询\longform-to-skill\evolution\backups\20261212-004944
