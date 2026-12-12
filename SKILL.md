---
name: longform-to-skill
description: |
  把一篇长文（书、文章、论文、故事、SOP、课程讲稿、报告合集）编译成「分人分阶段给行动指导」的
  Agent Skill：支持 EPUB / DOCX / ODT / PDF / HTML / Markdown / 纯文本与目录批量导入，按内容类型
  （操作方法论 / 技术规范 / 思维洞察 / 单篇文章）自动切换蒸馏策略与产物骨架，全程零第三方依赖
  （只用 Node.js 内建模块，解压即用，不需要任何安装步骤），并带确定性 lint 与防编造闸门。
  当用户说「把这本书变成 skill」「拆书」「把这篇长文编译成 skill」「book to skill」
  「turn this article into a skill」，或直接丢来一份长文件要你做成可复用技能时使用。
  不要用于：总结长文、回答长文里的问题、做一次性清单——那些要的是摘要或清单，不是 skill。
metadata:
  version: v1.4.2
---

# Longform → Skill

长文是线性叙述，行动指导是状态机。这个技能做的是**编译**：把「因为、所以、然后」重构成「你在哪个状态、
这个状态只做哪件事、做到什么算过关」。**三条铁律**：① **零依赖**——只用 Node.js 内建模块，产物技能同样
解压即用；② **先分类再路由**——同一套骨架套到不同类型的原文上，产物会滑向同一个形状；③ **不替原文说话**
——每条断言都要能回到原文的具体位置，受版权保护的原文不得照抄措辞。

## 状态机（按序走，不跳步）

0 范围检查 → 1 类型判定与置信度仲裁 → 2 许可证闸门 → 3 抽取与规范化 → 4 精華包与骨架
→ 5 建阶段状态机 → 6 写产物 SKILL.md 与 references/ → 7 登记 grounding.json
→ 8 三道闸门 → 9 评测与复盘沉淀

每一步的依据与脚本都在下面各节里；跳步的代价是产物形状滑向同一套模板。

## 0. 范围检查

原文有可执行的行动主张、使用者处境差异大、存在阶段性成长路径，三件事同时成立才继续；缺任何一条
就停下来说明原因并给替代方案（摘要 / reference / checklist），不硬做——硬做出来的只会是「正确的废话」。

## 1. 类型判定与置信度仲裁

按 `references/distillation-strategies.md` 判定：

| 类型 | 识别 | 产物骨架 | 阶段切法 | 脚本 |
|---|---|---|---|---|
| A 操作方法论 | 可执行顺序结构 **+** 可判定的完成标志 | 分步工作流 + 决策树 + 检查清单 | 流程顺序 + 依赖 | 一般不配 |
| B 技术规范 | 编号层级 + 规范措辞 | 核心原则主档 + 分模块知识库 | 查询意图 | **必须配检索器** |
| C 思维洞察 | 隐喻 + 第一人称 | 视角审查器 + 提问框架 + 正反案例库 | 用户带来的判断 | 不配 |
| E 人文思想 | 思辨连接词多于规范措辞 | 核心命题库 + 思辨提问清单 + 概念辨析表 | 命题群 | 一般不配 |
| F 创作技法 | 技法术语密集 | 风格规范 + 叙事结构模板 + 润色检查表 | 技法单元 | 不配 |
| D 单篇文章 | 单一线索、无流程、片段合集 | 轻量单技能，不建子目录 | 场景 | **不配** |

阶段切法随类型变（按主题切是万能的错法）；脚本配不配也随类型变（B 必须配、D 不配）。
**脚本给的是证据，不是命令。** `scripts/extract-text.mjs` 给六类各打一个 0~100 特征分，再给一个 `confidence`：

| confidence | 脚本口径 | 你的动作 |
|---|---|---|
| high | 最高分 − 次高分 ≥ 25，且最高分 ≥ 35 | 可采用脚本路由，但仍要检查 scopeWarning |
| medium | 差距 ≥ 15 但 < 25，或最高分 < 35 | 可采用，报告里记一句判据 |
| low | 差距 < 15，或最高分 < 25，或六类都没过 45 分线 | **不要盲从**，按下面仲裁 |

**scopeWarning 非空时，即使 confidence=high 也必须人工仲裁。** 脚本路由只是对结构的估算，而
scopeWarning 恰恰说明「这本书可能没有可执行动作」——两者同时出现时，`high` 只代表「特征分差距大」，
不代表路由对；硬判的代价是给一本小说编出一套工序。处理方式（强制，不是建议）：读**前 2 个章节切片**
（`chunks/` 前两个 chunk，或 `source.txt` 开头两章）→ 按 `references/distillation-strategies.md` 的六类
识别特征逐条比对，自己定路由 → 报告里写三行：脚本给的路由 / 你的裁决 / 裁决依据。

## 2. 许可证闸门

细则见 `references/license-policy.md`。三件事分开判：**原文内容**——受版权保护的长文，产物不得大段照抄
措辞，只能抽结构与判断规则并用自己的话重写；公版或开放许可的原文可引用原句但要标注出处，技能产物可能
是原文的衍生作品。**借用的代码**——只接受 MIT / Apache-2.0 / BSD / ISC / Unlicense / CC0，GPL / AGPL /
LGPL 一律不用，没有 LICENSE 文件的一律不用；GitHub API 的 license 字段会骗人，必须读 LICENSE 原文确认。
**多份文件一起给时逐源判**——按最严的那一份执行，产物里逐份写清来源与许可。

## 3. 抽取与规范化

```bash
node scripts/extract-text.mjs <文件或目录> --out-dir _extracted
```

纯 Node.js 内建模块，零外部依赖；支持 EPUB / DOCX / ODT / PDF / HTML / Markdown / TXT 与目录批量导入，
解析路径见 `references/pipeline.md`。输出 `_extracted/`：`manifest.json`（统计、章节大纲、噪音移除记录、
六类特征分 + confidence + 推荐路由及判据）、`source.txt`（清洗后正文，闸门按行区间取证）、`chunks/<id>.md`。
三条实测出来的硬规则：

- **目录移除只删目录，不许连坐正文。** 目录块有硬上限（连续清单行 ≤ 120 行；遇超过 40 字的叙事段或
  `Letter 1`／`序言`／`引子` 等正文锚点即停），单次移除超过全文 3% 会触发 `toc-oversize-warning`
  并拒绝继续删。**看到这个警告就停下来查**——它意味着目录判定可能误伤正文。
- **版权页只清「声明行」。** 只有版权词本身、或 `©` 与版权词在 80 字内共现的那一行才算声明，
  且只在前 5% / 后 5% 的版面范围内动手。**行区间以 source.txt 为准**，要回原文核对用 chunk 标题定位。
- **扫描版 PDF** 由抽取器探测 `tesseract`／`pdftoppm`／`python3` 并在 manifest 的 `ocrAssist`
  里给结论；**没找到 OCR 工具时不要拿空文件往下走。**

## 4. 精華包、骨架与结构分析

```bash
node scripts/pipeline.mjs prepare <原文> --out-dir <工作目录>
```

一次完成抽取 + 生成高信息密度精華包 `distill-pack.md`（每章要點带 source.txt 行号，可直接回查）+
初始化产物骨架（`scripts/scaffold-skill.mjs` 依 manifest 路由复制 `assets/` 模板、预填大纲与
`<!-- TODO: LLM_FILL -->` 佔位符；正文超过 3 万字自动掛載 `assets/zero-dep-search.mjs`）。
stdout 只輸出 ≤30 行摘要，**全文不进上下文**——这就是这套流水线的意义；骨架里的文字判断仍由你写。
骨架之外补一份**结构分析报告**：只读目录、前言和每章开头，输出核心框架、关键原则、关键技法、反模式、
建议的 skill 名、检测到的章节与行区间。这是「人在生成前可以否决」的关卡。

## 5. 阶段状态机

3–5 个阶段，每个阶段写全：**进入判据**（计数或事实，「认知提升了」不可判定）、**唯一核心瓶颈**
（只能一个）、**关键动作**（≤3 条，动词开头，带频次或时长）、**完成标志**（可被第三方观察）、
**退出信号**（什么现象出现算毕业）、**现在先别做**（至少 3 条，用户感知价值最高）。判据留缝是常见
事故：横向（「已有 1 个案例」与「已有 3 个以上案例」之间）与纵向（S(n+1) 的进入判据可以在 S(n) 的
完成标志还没被观察到时就成立）。**多个阶段的进入判据同时成立时，取最早的、其完成标志尚未被观察到
的阶段，并在回复里说明依据。** 触发条件是「同时成立」，不是「回答含糊」。

## 6. 写产物 SKILL.md 与 references/

- SKILL.md 只放路由与协议；每个阶段的细则拆到产物的 references 目录（模板见 `references/pipeline.md`）。
- **按类型选模板**：`assets/template-sop-skill.md`（A）、`assets/template-reference-skill.md`（B）、
  `assets/template-reviewer-skill.md`（C）、`assets/template-craft-skill.md`（F）、
  `assets/template-lite-skill.md`（D）。类型 B 还要带 `assets/zero-dep-search.mjs` 改成的条文检索器
  （纯 BM25 + 中英双轨 N-gram，只用 Node 内建模块）；其余类型原文超过 3 万词时同样挂载。
- **产物技能也要零依赖**：脚本只能 import `node:` 内建模块。目标平台的硬约束见
  `references/platform-constraints.md`，动手前先看。目标 300 行、硬上限 500 行；frontmatter 只用规范
  字段，description 写「做什么 + 何时触发 + 不该触发的相邻情况」，不用尖括号做占位符。
- 输出契约要能被第三方**按顺序核对**：先问什么、再做什么、什么不能做。只写「涵盖哪些要点」的契约，
  模型会写满要点但顺序照旧。

## 7. 登记 grounding.json

写技能的同时登记每条具体断言的出处（没登记的断言永远不会被检查，所以要覆盖所有**具体**断言：
数字、专名、术语、因果）：

```json
{"spans": {"S1": {"start": 120, "end": 260, "title": "…"}},
 "claims": [{"id": "c1", "span": "S1", "claim": "…", "terms": ["…"]}]}
```

**放哪里取决于类型与许可状态**：**D 类（单檔輕量技能）→ `grounding.json` 直接放产物技能根目錄**——
D 类只有一层 references，塞进 `references/` 只是多一层目录，没有额外收益；**A / B / C / E / F 且原文
公版或开放许可 → 放产物技能的 `references/` 下**；**原文受版权保护 → 放技能包外**，与 source.txt
一起作为验证产物、不随技能分发——因为 terms 字段是原文里的短词，技能包里留着它们，会让
「产物不含原文措辞」这句话不成立。受版权保护的原文还有一层限制：闸门只能证明「我查的是这一段」，
不能证明「我改写对了」，保真度只能靠人读一遍。

## 8. 三道确定性闸门（都要 exit 0）

```bash
node scripts/pipeline.mjs verify <产物技能目录> --manifest _extracted/manifest.json --source _extracted/source.txt --grounding grounding.json --original <原文>
```

上式一次跑完 lint / ground-check / license-scan / eval-skill init / retrospect record；单独跑用
`scripts/lint-skill.mjs <skill-dir>`、`scripts/license-scan.mjs --original <原文工作副本> --target <产物技能目录>`、
`scripts/ground-check.mjs --source source.txt --grounding grounding.json --manifest _extracted/manifest.json`。
- **lint** 查不会自己报错的东西：frontmatter 能否解析、name 是否等于目录名、引用路径是否真实存在（含中文
  文件名）、行数是否超限、有没有死文件、有没有引入第三方包或安装指令、**references 里的权重与阈值是否
  仍与 scripts 的常量一致**（漂移了，Agent 会拿过期权重去仲裁路由）。
- **license-scan** 检查产物里有没有把原文**逐字**打包进去；条款允许逐字复制分发时（如 RFC）用
  `--allow-copy --notice "..." --permission "..."` 跑。**检出搬运时**用产物自己重写过的模块文件重建正文。
- **ground-check** 要求断言词真的出现在它声明的行区间里，且**跨度必须完全落在单个 chunk 内**（横切
  两章一律算错）。发现 `UNFOUND` / `WRONG_SPAN` 就回原文改写断言，**不要改 grounding.json 消掉告警**。

## 9. 评测与复盘沉淀

评测细则见 `references/eval-protocol.md`，自动化见 `references/ab-eval-protocol.md`
（`scripts/eval-skill.mjs init / grade / aggregate`）：
- **触发测试**：该触发的 5 条 + 不该触发的 5 条（near misses）。只测输出不测触发，等于没测 description。
- **效果对比**：同一批输入，with_skill 与 baseline 各跑一次。**baseline 不得多拿任何上下文**——不要写
  「禁止使用用户画像」这种补丁式限制，那等于提示模型「有个技能存在」。
- **跨语种 × 多题材回归**：`node scripts/run-benchmark.mjs` 一键跑完整条链路，语料在
  `assets/corpus/hongloumeng-zh.txt`、`assets/corpus/xunzi-zh.txt`、`assets/corpus/art-of-war-en.txt`。
- **A/B 三條不能破的規矩**：① 兩組必須無上下文污染；② baseline 不得多拿任何上下文；③ 盲評打分前不許讀
  `hidden` 字段。相對增益 < 15% 觸發「Skill 冗餘預警」。

复盘沉淀（每次交付后必做，细则见 `references/evolution-protocol.md`）：

```bash
node scripts/retrospect.mjs record <技能目录> && node scripts/retrospect.mjs propose
```

失败特征会沉淀成回归题，进入 `scripts/run-benchmark.mjs` 的必测题库。**改核心文件前必须问过使用者**：
确认后才动 `SKILL.md`、`scripts/*.mjs`、`references/*.md`，改完强制跑 lint 与 benchmark，失败即回滚。

## 输出语言自适应

对用户说话的部分（description 触发语、分诊问题、输出契约措辞）跟随**用户当前对话的语言**并在
description 里并列给出另一种语言的关键词；原书语言的部分（术语、条款号、原文引述、检索库正文）
**保留原书语言**——过度翻译会让原意失真，闸门按原文行号取证，翻译过就断了。

## Output contract

交付一个技能目录（`SKILL.md` + `references/` + 可选 `scripts/`），加上 `_extracted/manifest.json` 与
`source.txt`（闸门输入，可复现）、三道闸门的原始输出、触发测试与对比评测结果、以及一份交付报告。每个
结论都带证据标签：**实测**、**原文**（带行号）、**判断**、**未声称**（没测就不写）。

## Failure handling

- **范围检查不通过 / 类型判不出来** → 说明原因给替代方案；类型实在分不出就按 D 处理（最保守）并写明
  判据不足，不硬做。
- **scopeWarning 非空** → 强制读前 2 章人工仲裁，不盲从 high 置信度。
- **抽取器解析不出文字**（扫描版 PDF）→ 说明只能 OCR，不要拿空文件往下走。
- **lint 报错** → 修到 exit 0；不靠注释掉检查来通过。
- **闸门报 UNFOUND** → 回原文改写断言；连续三条以上说明阶段区间划错了，重新划。
- **评测不如 baseline** → 先查 description 质量、正文是否臃肿、流程是否过严，再决定改还是不做。
