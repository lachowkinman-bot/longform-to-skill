# 输出作品展示（Showcase）· longform-to-skill

> 本目录收录由 **longform-to-skill v1.4.7** 端到端产出的 **5 个可复用 Agent Skill**（蒸馏自 X 长篇推文），全部通过 `lint-skill` / `ground-check` / `license-scan` 三道确定性闸门与 A/B 双盲实测。

## 这是什么 / 能做什么

- **根技能 `longform-to-skill` 是蒸馏器**：把用户的任意长文资料——**书籍、文章、论文、SOP、课程讲稿、报告合集、故事等**（支持 `EPUB / DOCX / ODT / PDF / HTML / XHTML / Markdown / TXT`，单文件或目录批量）——编译成「分阶段行动指导」的 **可复用工作流技能**（路由 + 阶段手册/检查清单 + 输出契约 + 可核对完成标志 + 反模式禁忌），不是摘要。
- **本目录的 5 个作品是端到端样例与作品集**：展示同一流水线从不同题材长文得到的可复用工作流长什么样，每个都带可复核的 provenance、闸门日志与 A/B 证据（见 [`CATALOG.json`](CATALOG.json) 与 [`VERIFICATION.md`](VERIFICATION.md)）。

### 把「你的资料」蒸馏为可复用工作流

```bash
# 0) 预处理（0 LLM 成本）：抽取章节/路由/精华包/骨架
node scripts/pipeline.mjs prepare <你的书籍/文章/论文/SOP/课程讲稿/报告合集 路径> --out-dir _work --name my-workflow-skill
#    目录批量导入：直接传资料目录路径即可（extract-text.mjs 支持目录）
# 1) 低 token 填充：模型只读 _work/distill-pack.md 与骨架，填 TODO 并登记 grounding
#    （受版权保护原文：grounding.json 放技能包外，不随技能分发；措辞须重写）
# 2) 三道确定性闸门（全部 exit 0）
node scripts/pipeline.mjs verify _work/skill/my-workflow-skill --manifest _work/_extracted/manifest.json --source _work/_extracted/source.txt --grounding <grounding.json> --original <原文>
```

支持的输入类型与确定性冒烟验证结果见 [`VERIFICATION.md`](VERIFICATION.md)；任何一类资料（书 / 文章 / 论文 / SOP / 课程讲稿 / 报告合集）走上述 0→2 步即可得到可复用工作流技能。

## 作品一览

| # | Skill | 来源（X 长文） | 路由 | 可复用工作流 | 三闸门 | A/B 盲评增益 |
|---|---|---|---|---|---|---|
| 1 | [`literature-review-writer`](distilled-skills/literature-review-writer/SKILL.md) | 新手如何写好一篇文献综述？ — [[@DrRabbitAI]]（https://x.com/DrRabbitAI/status/2122176777670021571） | A | 把文献综述拆成收集、整理证据表、批判性评价、发现研究机会、观点链写作五步，并附检查表。 | lint/ground/license=0/0/0 exit 0 | 27.4%（70>40%，Δ+30pp，触发 100%/误触发 0%） |
| 2 | [`ai-work-handoff`](distilled-skills/ai-work-handoff/SKILL.md) | 怎样把一项工作真正交给AI — [[@Chchenhao0129]]（https://x.com/Chchenhao0129/status/2123217337285505216） | A | 把一项工作真正交给 AI 的交接方法论：目标、记录、续做、复盘、权限渐进 | lint/ground/license=0/0/0 exit 0 | 22.5%（50>35%，Δ+15pp，触发 100%/误触发 0%） |
| 3 | [`agent-skill-audit`](distilled-skills/agent-skill-audit/SKILL.md) | 实测 30+ 开源 Agent Skills，从夯到拉给你排个明明白白（附 4 维打分公式与排坑指南） — [[@Tynric_carter]]（https://x.com/Tynric_carter/status/2130506998601097596） | D | 实测30+开源Agent Skills，给出四维打分公式、五档战力榜与体检排坑清单 | lint/ground/license=0/0/0 exit 0 | 26.1%（60>25%，Δ+35pp，触发 100%/误触发 0%） |
| 4 | [`bot-task-continuity-five-layers`](distilled-skills/bot-task-continuity-five-layers/SKILL.md) | 跨对话总断片、长任务总断线？我用五层文件兜住 Grok Bot 的任务衔接 — [[@tanglele0318]]（https://x.com/tanglele0318/status/2118594074651324510） | D | 用五层文件把规矩分工进度交接从对话剥离，加wake-on-done解决长任务断点接力 | lint/ground/license=0/0/0 exit 0 | 20.3%（100>30%，Δ+70pp，触发 100%/误触发 0%） |
| 5 | [`agent-clean-code-gate`](distilled-skills/agent-clean-code-gate/SKILL.md) | 人人都能写出好代码：拆解并实测 Uncle Bob 为 AI Agent 写的《代码整洁之道》ub-mode — [[@longhaiqwe123]]（https://x.com/longhaiqwe123/status/2115286893663498696） | A | 拆解 Uncle Bob 的 ub-mode：先可用、再好、再实践三阶段，配 CRAP、重复度、变异测试三道量化门禁。 | lint/ground/license=0/0/0 exit 0 | 15.1%（50>40%，Δ+10pp，触发 100%/误触发 0%） |

### 每个作品的复用方式

- 复制 `showcase/distilled-skills/<slug>/` 到你的 Agent 技能目录（如 `~/.agents/skills/` 或项目 `.agents/skills/`）；`SKILL.md` 的 `description` 写了触发场景与「不要用于」边界。
- 四个 A 类技能（`literature-review-writer`、`ai-work-handoff`、`agent-clean-code-gate`；以及带 `references/stage-*.md` 的分阶段工作流）先分诊再只给当前阶段动作；D 类（`agent-skill-audit`、`bot-task-continuity-five-layers`）以检查清单 + 固定输出契约交付。
- 受版权保护的原文：`grounding.json` **不在**本仓库/技能包内分发（只在来源工作目录用于 `ground-check`）；所有技能内容为原文结构与规则的重写，不含原帖全文。

## 目录结构

```
showcase/
  README.md                  # 本文件：作品说明 + 如何用根流水线蒸馏用户资料
  CATALOG.json               # 机器可读目录：来源/路由/闸门/A-B/许可/provenance
  VERIFICATION.md            # 三道闸门、A/B 与 6 类输入冒烟验证明细
  distilled-skills/
    literature-review-writer/          # A 类（4 阶段）SKILL.md + references/stage-0..3.md + NOTICE.md
    ai-work-handoff/                   # A 类（3 阶段）
    agent-clean-code-gate/             # A 类（3 阶段）
    agent-skill-audit/                 # D 类（单篇轻量技能）
    bot-task-continuity-five-layers/   # D 类（单篇轻量技能）
```

## 来源、版权与署名要求

- **来源文章**：5 个作品均蒸馏自 X 长篇推文，版权归原作者所有，保留所有权利；来源标题/作者/链接见上表与 `CATALOG.json`。原帖不随本仓库分发，作品按 `reference_only` 处理，不构成对原帖的复制或商用许可。
- **本流水线与上游**：`longform-to-skill` v1.4.7 依 **Apache License 2.0** 授权（仓库 `LICENSE` 与 `NOTICE`）。依据 NOTICE，**非作者本人（含公司/组织/个人）将本作品、其修改或衍生作品用于商业用途，或分发这些蒸馏作品时，必须明显注明作者出处于产品界面/服务说明/随附文档（`Based on longform-to-skill by lachowkinman-bot (https://github.com/lachowkinman-bot/longform-to-skill)`）并保留 NOTICE 全文。**
- 每个作品包内 `NOTICE.md` 均包含：来源文章署名/版权声明 + 上游 `longform-to-skill` 完整 NOTICE；分发时请保留。
- 受版权原文的 `grounding.json` / `source.txt` / `distill-pack.md` 不随作品分发（避免把原文词条打包进技能）；复核时在本地工作目录用 `ground-check` 对照即可。

## 验证与证据

- 三道闸门：5/5 全部 `lint exit 0`（0 error / 0 warning）、`ground-check exit 0`（56 spans / 87 claims 词法命中）、`license-scan exit 0`（逐字重合 **0.0%** ≤ 5% 阈值）。
- A/B 实测（协议门槛：断言 Δpass>0、盲评相对增益 ≥15%、触发召回 ≥80%、误触发 =0）：5/5 达标；A/B 为 `deepseek/deepseek-flash` 双组隔离作答 + 独立上下文盲评比较器（非人工），其中 108 经 4 轮迭代后达标。
- 输入类型冒烟（确定性 `pipeline.mjs prepare`，LLM 0 调用）：**书籍 / 文章 / 论文 / SOP / 课程讲稿 / 报告合集** 6 类全部 exit 0，均产出 `distill-pack.md` 与骨架 `SKILL.md`。
- 明细与复跑命令：[`VERIFICATION.md`](VERIFICATION.md)、[`CATALOG.json`](CATALOG.json)。
