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
