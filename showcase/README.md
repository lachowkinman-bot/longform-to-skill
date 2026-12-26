# 输出作品展示（Showcase）· longform-to-skill

> 本目录收录由 **longform-to-skill v1.4.7** 端到端产出的 **45 个可复用 Agent Skill**（首批 5 + 下一波 5 + 微信长文 5 + X 长文 batch3 5 + X 长文 batch4 5 + X 长文 batch5 5 + X 长文 batch6 5 + X 长文 batch7 5 + X 长文 batch8 5）（蒸馏自 X 长篇推文与微信公众号长文），全部通过 `lint-skill` / `ground-check` / `license-scan` 三道确定性闸门与 A/B 双盲实测。

## 这是什么 / 能做什么

- **根技能 `longform-to-skill` 是蒸馏器**：把用户的任意长文资料——**书籍、文章、论文、SOP、课程讲稿、报告合集、故事等**（支持 `EPUB / DOCX / ODT / PDF / HTML / XHTML / Markdown / TXT`，单文件或目录批量）——编译成「分阶段行动指导」的 **可复用工作流技能**（路由 + 阶段手册/检查清单 + 输出契约 + 可核对完成标志 + 反模式禁忌），不是摘要。
- **本目录的 45 个作品（首批 5 + 下一波 5 + 微信长文 5 + X 长文 batch3 5 + X 长文 batch4 5 + X 长文 batch5 5 + X 长文 batch6 5 + X 长文 batch7 5 + X 长文 batch8 5）是端到端样例与作品集**：展示同一流水线从不同题材长文得到的可复用工作流长什么样，每个都带可复核的 provenance、闸门日志与 A/B 证据（见 [`CATALOG.json`](CATALOG.json) 与 [`VERIFICATION.md`](VERIFICATION.md)）。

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

| # | Skill | 来源（X 长文 / 微信公众号长文） | 路由 | 可复用工作流 | 三闸门 | A/B 盲评增益 |
|---|---|---|---|---|---|---|
| 1 | [`literature-review-writer`](distilled-skills/literature-review-writer/SKILL.md) | 新手如何写好一篇文献综述？ — [[@DrRabbitAI]]（https://x.com/DrRabbitAI/status/2122176777670021571） | A | 把文献综述拆成收集、整理证据表、批判性评价、发现研究机会、观点链写作五步，并附检查表。 | lint/ground/license=0/0/0 exit 0 | 27.4%（70>40%，Δ+30pp，触发 100%/误触发 0%） |
| 2 | [`ai-work-handoff`](distilled-skills/ai-work-handoff/SKILL.md) | 怎样把一项工作真正交给AI — [[@Chchenhao0129]]（https://x.com/Chchenhao0129/status/2123217337285505216） | A | 把一项工作真正交给 AI 的交接方法论：目标、记录、续做、复盘、权限渐进 | lint/ground/license=0/0/0 exit 0 | 22.5%（50>35%，Δ+15pp，触发 100%/误触发 0%） |
| 3 | [`agent-skill-audit`](distilled-skills/agent-skill-audit/SKILL.md) | 实测 30+ 开源 Agent Skills，从夯到拉给你排个明明白白（附 4 维打分公式与排坑指南） — [[@Tynric_carter]]（https://x.com/Tynric_carter/status/2130506998601097596） | D | 实测30+开源Agent Skills，给出四维打分公式、五档战力榜与体检排坑清单 | lint/ground/license=0/0/0 exit 0 | 26.1%（60>25%，Δ+35pp，触发 100%/误触发 0%） |
| 4 | [`bot-task-continuity-five-layers`](distilled-skills/bot-task-continuity-five-layers/SKILL.md) | 跨对话总断片、长任务总断线？我用五层文件兜住 Grok Bot 的任务衔接 — [[@tanglele0318]]（https://x.com/tanglele0318/status/2118594074651324510） | D | 用五层文件把规矩分工进度交接从对话剥离，加wake-on-done解决长任务断点接力 | lint/ground/license=0/0/0 exit 0 | 20.3%（100>30%，Δ+70pp，触发 100%/误触发 0%） |
| 5 | [`agent-clean-code-gate`](distilled-skills/agent-clean-code-gate/SKILL.md) | 人人都能写出好代码：拆解并实测 Uncle Bob 为 AI Agent 写的《代码整洁之道》ub-mode — [[@longhaiqwe123]]（https://x.com/longhaiqwe123/status/2115286893663498696） | A | 拆解 Uncle Bob 的 ub-mode：先可用、再好、再实践三阶段，配 CRAP、重复度、变异测试三道量化门禁。 | lint/ground/license=0/0/0 exit 0 | 15.1%（50>40%，Δ+10pp，触发 100%/误触发 0%） |
| 6 | [`xhs-skill-suite`](distilled-skills/xhs-skill-suite/SKILL.md) | 10 个 Skill 跑完小红书起号全流程【附完整用法】 — [[@0xluffy_eth]]（https://x.com/0xluffy_eth/status/2103117138240450569） | A | 10个小红书skill跑完起号全流程，含安装方法与可复制prompt用法。 | lint/ground/license=0/0/0 exit 0 | 48.4%（55>45%，Δ+10pp，触发 100%/误触发 0%） |
| 7 | [`auto-ai-coding-workflow`](distilled-skills/auto-ai-coding-workflow/SKILL.md) | 雷电芽衣 on X: "我的全自动 AI 编程工作流：配置步骤与完整 Prompt（Cindy — [[@ZacharyZhang]]（https://x.com/ZacharyZhang/status/2125064752262955388） | A | 三步全自动AI编程工作流：定稿PRD、配置环境CI、自动开发，含Cindy与T3 Code两版Prompt。 | lint/ground/license=0/0/0 exit 0 | 22.4%（100>40%，Δ+60pp，触发 100%/误触发 0%） |
| 8 | [`creator-topic-pipeline`](distilled-skills/creator-topic-pipeline/SKILL.md) | 让 Muse 每天给 X 创作者选题：手把手教程 — [[@7998l201]]（https://x.com/7998l201/status/2113910591379124721） | A | 每日一圈的创作者选题流水线：哨兵盯热帖、三表打分选、深度研究、真跑一遍再交付。 | lint/ground/license=0/0/0 exit 0 | 64.3%（60>50%，Δ+10pp，触发 100%/误触发 0%） |
| 9 | [`ai-manju-production`](distilled-skills/ai-manju-production/SKILL.md) | 史上最全，全套AI漫剧提示词，包含企划案，分集剧本，导演手册，视频提示词，发布包 — [[@jackzhang123vip]]（https://x.com/jackzhang123vip/status/2116494665147130256） | A | 用Claude一站式产出AI漫剧企划案、剧本、导演手册、分镜与发布包，并固化为SKILL | lint/ground/license=0/0/0 exit 0 | 16.7%（95>30%，Δ+65pp，触发 100%/误触发 0%） |
| 10 | [`punk-xhs-cards`](distilled-skills/punk-xhs-cards/SKILL.md) | 不想重新排版，我把长文转小红书做成了 Skill — [[@AdrianPunk115]]（https://x.com/AdrianPunk115/status/2087494970341257385） | A | Punk XHS Cards：把长文转成小红书竖版知识卡片的开源skill，含安装与运行边界。 | lint/ground/license=0/0/0 exit 0 | 25%（45>25%，Δ+20pp，触发 80%/误触发 0%） |
| 11 | [`mexico-46h-workweek-hr-playbook`](distilled-skills/mexico-46h-workweek-hr-playbook/SKILL.md) | 墨西哥每周工时降到 46 小时：怎么保住交付，又不让工人收入掉太多 — 微信公众号（剪藏未记录作者，2026-12-24） | A（人工裁定） | 墨西哥 2027 每周工时降至 46 小时的 HR 落地手册：核对规则与影响盘点、比较 A/B/C 补产能与收入、按沟通签署与 EOR 异常落地。 | lint/ground/license=0/0/0 exit 0 | 24.6%（90>25%，Δ+65pp，触发 100%/误触发 0%） |
| 12 | [`us-harassment-complaint-hr-sop`](distilled-skills/us-harassment-complaint-hr-sop/SKILL.md) | 美国员工投诉性骚扰，能把投诉的人调走吗？ — 微信公众号（剪藏未记录作者，2026-12-24） | A（人工裁定） | 美国（得州）员工投诉性骚扰后的 HR 应对 SOP：当天止损与禁止报复、调查留痕与加班费豁免复核、按证据处置与 EOR 责任升级。 | lint/ground/license=0/0/0 exit 0 | 31.9%（100>25%，Δ+75pp，触发 100%/误触发 0%） |
| 13 | [`uk-unfair-dismissal-6m-playbook`](distilled-skills/uk-unfair-dismissal-6m-playbook/SKILL.md) | 英国不公平解雇门槛从2年降到6个月，建议试用期第3个月就谈表现 — 微信公众号（剪藏未记录作者，2026-12-24） | A（人工裁定） | 英国 2027 不公平解雇门槛降至 6 个月的 HR 应对手册：盘点暴露、试用期第 3 个月谈表现、固定期限/和解协议/EOR 风险与律师复核。 | lint/ground/license=0/0/0 exit 0 | 15.1%（100>25%，Δ+75pp，触发 100%/误触发 0%） |
| 14 | [`thailand-nonb-workpermit-hr-playbook`](distilled-skills/thailand-nonb-workpermit-hr-playbook/SKILL.md) | 泰国取消60天免签后，商务签和工作签到底边界在哪？ — 微信公众号（剪藏未记录作者，2026-12-25） | A（人工裁定） | 泰国取消 60 天免签后的派工合规手册：按实际工作区分 Non-B 商务/就业与 Work Permit、出发前核验文件、变更与违规异常升级。 | lint/ground/license=0/0/0 exit 0 | 69.6%（85>25%，Δ+60pp，触发 100%/误触发 0%） |
| 15 | [`build-agent-harness-tutorial`](distilled-skills/build-agent-harness-tutorial/SKILL.md) | 从0到1手搓一个 Agent Harness — xiangxxia，微信公众号（2026-12-24） | A（人工裁定） | 从 0 到 1 手搓 Agent Harness 的 3 阶段指导：最小对话与流式中断、工具调用闭环与 JSONL 会话恢复、工具注册/审批/上下文压缩/MCP/子代理扩展。 | lint/ground/license=0/0/0 exit 0 | 58.1%（100>25%，Δ+75pp，触发 100%/误触发 0%） |
| 16 | [`codex-collage-broll-pipeline`](distilled-skills/codex-collage-broll-pipeline/SKILL.md) | 巧用 Codex image2.6，0 成本 AI 视频生成：从隐喻到成片的全流程 — [[@gbroai]]（https://x.com/gbroai/status/2118589683819262346） | A | 用 Codex+image2.6 做半调纸拼贴 B-roll：定隐喻、出静帧自检、生成循环 GIF、ffmpeg 转 MP4，全程不接视频模型。 | lint/ground/license=0/0/0 exit 0 | 15.3%（100%>35%，Δ+65pp，触发 100%/误触发 0%） |
| 17 | [`whitebox-shot-lock`](distilled-skills/whitebox-shot-lock/SKILL.md) | AI 视频零基础教程：告别抽盲盒，用白模把镜头锁死再复刻大片 — [[@xiaomovps]]（https://x.com/xiaomovps/status/2130473203365757112） | A | 用 Blender 白模锁死运镜再复刻大片：拆镜头、搭白模、定长相、低清试错、四模型出片 | lint/ground/license=0/0/0 exit 0 | 22.1%（100%>25%，Δ+75pp，触发 100%/误触发 0%） |
| 18 | [`cloudflare-backend-guardrails`](distilled-skills/cloudflare-backend-guardrails/SKILL.md) | 出单数据库一天连崩两次：Cloudflare 全家桶排坑实录（50 万行压到 11 行 + 10 条 Agent 防崩铁律） — [[@qianshuixia2026]]（https://x.com/qianshuixia2026/status/2130313260029423617） | A | Cloudflare全家桶生产排坑：D1连崩、10ms/128MB硬限、重活下沉与10条Agent防崩铁律。 | lint/ground/license=0/0/0 exit 0 | 23.2%（50%>45%，Δ+5pp，触发 100%/误触发 0%） |
| 19 | [`character-asset-card-pipeline`](distilled-skills/character-asset-card-pipeline/SKILL.md) | 给 AI 生图加上确定性：4 张资产卡锁死人脸、穿搭、身高体型与动作 — [[@vastxie]]（https://x.com/vastxie/status/2130306833642557548） | A | 用四张资产卡（人脸/服装/身材白模/姿态白模）锁定 AI 生图角色一致性，含提示词与合图实测。 | lint/ground/license=0/0/0 exit 0 | 54.8%（100%>25%，Δ+75pp，触发 100%/误触发 0%） |
| 20 | [`notebooklm-comic-prompts`](distilled-skills/notebooklm-comic-prompts/SKILL.md) | 诺诺 on X: \"NotebookLM 新版漫画：核心操作、可控提示词与知识库实战手册\" — X 作者（https://x.com/shenghouxuyao/status/2130994844554416376） | A | NotebookLM新版漫画操作与4套可控提示词模板，含3篇实测15张成品 | lint/ground/license=0/0/0 exit 0 | 18.9%（50%>25%，Δ+25pp，触发 100%/误触发 0%） |
| 21 | [`dual-lipsync-mv-pipeline`](distilled-skills/dual-lipsync-mv-pipeline/SKILL.md) | 一张图 + 一首歌，双人对口型 H3模型的 MV 创作方法论 — [[@LoveUolanda]]（https://x.com/LoveUolanda/status/2120076944025030684） | A | 一张定妆图加一首歌生成双人对口型 MV 的完整方法论，含仓库、字段规范与验收清单。 | lint/ground/license=0/0/0 exit 0 | 16%（100%>25%，Δ+75pp，触发 100%/误触发 0%） |
| 22 | [`software-factory-seven-layers`](distilled-skills/software-factory-seven-layers/SKILL.md) | 3D战斗沙盘复盘，Agent 不听话，软件工厂怎么优化？ — [[@CopperForgeAI]]（https://x.com/CopperForgeAI/status/2130515974742999446） | A | 软件工厂七层模型：代码库形态、静态分析、测试与运行时验证、反馈闭环，附多团队实践对照 | lint/ground/license=0/0/0 exit 0 | 42.6%（100%>25%，Δ+75pp，触发 100%/误触发 0%） |
| 23 | [`minimal-bash-agent-harness`](distilled-skills/minimal-bash-agent-harness/SKILL.md) | 2026硅谷AIE大会：DeepMind 工程师把 agent 删到只剩 Bash，350 多个任务分数差不到 6 分、成本近乎减半 — [[@FinanceYF5]]（https://x.com/FinanceYF5/status/2121777669721543038） | A | DeepMind工程师把agent删到只剩Bash，350+任务分数差不到6分、成本近乎减半 | lint/ground/license=0/0/0 exit 0 | 20.3%（100%>40%，Δ+60pp，触发 80%/误触发 0%） |
| 24 | [`fde-sales-sop`](distilled-skills/fde-sales-sop/SKILL.md) | 这套成交SOP，帮我签单了7位数：FDE成交复盘（含商单拆解） — [[@krikwangcy]]（https://x.com/krikwangcy/status/2113453614148514275） | A | 五次沟通从需求判断、方案验证、预算摸底到合同条款的FDE成交SOP。 | lint/ground/license=0/0/0 exit 0 | 32.9%（100%>40%，Δ+60pp，触发 100%/误触发 0%） |
| 25 | [`llm-ontology-builder`](distilled-skills/llm-ontology-builder/SKILL.md) | 用 LLM 构建Ontology：当前五种方法流派全解析 — [[@jingwangtalk]]（https://x.com/jingwangtalk/status/2057839177216201182） | A | 全解析用 LLM 构建 Ontology 的五种方法流派，含横向对比、选型决策框架与五条工程教训。 | lint/ground/license=0/0/0 exit 0 | 47.7%（80%>35%，Δ+45pp，触发 100%/误触发 0%） |
| 26 | [`tvc-brand-video-sop`](distilled-skills/tvc-brand-video-sop/SKILL.md) | 真干货 / Gemini 4 Neon + Google Flow，一键搞定 TVC 品牌大片 — [[@369Serena]]（https://x.com/369Serena/status/2129845197198827522） | A | Gemini 4 Neon+Google Flow做TVC品牌片SOP：逐帧拆解、Flow出片、验片配乐、三道防翻车闸门。 | lint/ground/license=0/0/0 exit 0 | 22.2%（100%>25%，Δ+75pp，触发 80%/误触发 0%） |
| 27 | [`pi-agent-runtime-study`](distilled-skills/pi-agent-runtime-study/SKILL.md) | Pi Agent Harness: Source Study Notes — [[Max Khor]]（https://maxkskhor.github.io/pi-source-study-notes.html） | A | Pi 源码研究笔记：包边界、流式 I/O、agent loop、会话分支与压缩、扩展边界，附仓库链接。 | lint/ground/license=0/0/0 exit 0 | 18.6%（100%>30%，Δ+70pp，触发 100%/误触发 0%） |
| 28 | [`big-three-diagnosis`](distilled-skills/big-three-diagnosis/SKILL.md) | 密歇根大学最新 AI 编程课把方法论做成了五个 Skill：「Applied Agentic Software Engineering」深度解读 — [[@shao__meng]]（https://x.com/shao__meng/status/2108384062796873888） | A | 密歇根 AASE 课程把 AI 编程方法论做成五个 Skill，含 Big Three 诊断与护栏设计。 | lint/ground/license=0/0/0 exit 0 | 15.2%（100%>25%，Δ+75pp，触发 100%/误触发 0%） |
| 29 | [`design-agent-harness`](distilled-skills/design-agent-harness/SKILL.md) | How We Built Our Design Agent — [[A. Irgashev]] [[S. Talegaonkar]]（https://www.langchain.com/blog/design-agent） | A | LangChain设计agent架构：harness、Skills/Wiki知识组织、spec-driven设计、chief-of-staff与自改进harness，附开源仓库。 | lint/ground/license=0/0/0 exit 0 | 65.5%（100%>40%，Δ+60pp，触发 100%/误触发 0%） |
| 30 | [`enterprise-kb-delivery`](distilled-skills/enterprise-kb-delivery/SKILL.md) | 一线 FDE 深度复盘：企业 AI 知识库，从 demo 到真正用起来 — [[@xiaomanhedy]]（https://x.com/xiaomanhedy/status/2113174733344673956） | A | 企业AI知识库从卖点到验收的十一段落地复盘，附七节检查清单。 | lint/ground/license=0/0/0 exit 0 | 41.5%（100%>35%，Δ+65pp，触发 100%/误触发 0%） |
| 31 | [`cinematic-lighting-prompt`](distilled-skills/cinematic-lighting-prompt/SKILL.md) | 15分钟AIGC短片《NEXUS》，电影感的光影是怎么做出来的？（完整提示词+Skill梳理） — [[@caravfxaigc]]（https://x.com/caravfxaigc/status/2124851593812304183） | A | 拆解AIGC短片电影感光影：三类参考图+视频生成光影控制+效果修正的完整提示词工作流。 | lint/ground/license=0/0/0 exit 0 | 21.9%（100%>25%，Δ+75pp，触发 100%/误触发 0%） |
| 32 | [`ai-video-to-html-deck`](distilled-skills/ai-video-to-html-deck/SKILL.md) | 教学图解版｜AI视频：从一个想法到成片的全流程（附赠完整 PPT 原件） — [[@leo_xiaolei]]（https://x.com/leo_xiaolei/status/2118626856199192636） | A | 用 APS 把文章/视频转成 74 页 HTML 教学演示稿并发布到 GitHub Pages 的全流程 | lint/ground/license=0/0/0 exit 0 | 38.7%（75%>35%，Δ+40pp，触发 80%/误触发 0%） |
| 33 | [`wechat-layout-personal-skill`](distilled-skills/wechat-layout-personal-skill/SKILL.md) | 全部公开！Codex＋Ego lite 精美公众号自动化排版全流程教程 — [[@Frederickkk07]]（https://x.com/Frederickkk07/status/2121569549271412956） | A | Codex+Ego lite+秀米：用上手 Skill 配置环境，生成个人风格 Skill，再用 30 个组件完成公众号排版与微调。 | lint/ground/license=0/0/0 exit 0 | 39.7%（100%>25%，Δ+75pp，触发 80%/误触发 0%） |
| 34 | [`speaking-framework-coach`](distilled-skills/speaking-framework-coach/SKILL.md) | 如何练就一副令人艳羡的口才（运用这5个策略） — [[@HussainIbarra]]（https://x.com/HussainIbarra/status/2122359603384238090） | A | 五条提升口才的策略：清晰、静坐、沉默、停顿、框架化表达 | lint/ground/license=0/0/0 exit 0 | 57.4%（95%>45%，Δ+50pp，触发 80%/误触发 0%） |
| 35 | [`ai-ue-game-pipeline`](distilled-skills/ai-ue-game-pipeline/SKILL.md) | 如何用 AI + Unreal（虚幻引擎） 制作游戏 — [[@xingbugengming]]（https://x.com/xingbugengming/status/2121944621488205970） | A | 用Codex/Claude/Tripo分工完成UE场景、角色、战斗的AI游戏制作工作流 | lint/ground/license=0/0/0 exit 0 | 17.8%（95%>30%，Δ+65pp，触发 100%/误触发 0%） |
| 36 | [`deterministic-agent-shell`](distilled-skills/deterministic-agent-shell/SKILL.md) | 老Z · 后端与AI工程 on X: \"从“30 步只有 3 步需要推理”说起：拆透企业级 Agent 如何用确定性外围软件接住概率模型\" — X 作者（https://x.com/zcswl7961/status/2134076882748371359） | A | 用确定性外围软件接住概率模型：30步仅3步需推理，把27步收归代码将成功率从21.5%拉回85.7%。 | lint/ground/license=0/0/0 exit 0 | 30.6%（100%>40%，Δ+60pp，触发 100%/误触发 0%） |
| 37 | [`portrait-gif-stickers`](distilled-skills/portrait-gif-stickers/SKILL.md) | 手把手教你用 ChatGPT 制作专属动态表情包！12 种画风任选，Skill 免费开源！已升级到V3！ — [[@VaneAILab]]（https://x.com/VaneAILab/status/2119777686591795439） | A | 基于开源 Skill 上传照片/角色，选 12 种画风与主题生成专属动态表情包 | lint/ground/license=0/0/0 exit 0 | 47.5%（100%>30%，Δ+70pp，触发 100%/误触发 0%） |
| 38 | [`wechat-minigame-launch-7steps`](distilled-skills/wechat-minigame-launch-7steps/SKILL.md) | 我用 Claude Code 做微信小游戏，从注册到开广告赚钱：要不要公司、备案、版号、花多少钱，七步讲清楚 — [[@benshandebiao]]（https://x.com/benshandebiao/status/2121442979999297863） | A | 用 Claude Code 做微信小游戏七步流程：确认资格、注册、开发、审核、开流量主、放广告、引流。 | lint/ground/license=0/0/0 exit 0 | 18.4%（90%>25%，Δ+65pp，触发 100%/误触发 0%） |
| 39 | [`interactive-anatomy-diagram`](distilled-skills/interactive-anatomy-diagram/SKILL.md) | 写出这个 Skill 的人简直神了！ — [[@yunxi0623]]（https://x.com/yunxi0623/status/2117933097320890541） | A | 介绍开源 Anatomy Skill，用 Codex 生成可点击拖动的交互式技术原理图，并给出安装、提示词与验收流程。 | lint/ground/license=0/0/0 exit 0 | 34.3%（100%>30%，Δ+70pp，触发 80%/误触发 0%） |
| 40 | [`kids-science-animation`](distilled-skills/kids-science-animation/SKILL.md) | 怎么用 AI 给自己的孩子做一集动画？从一张纸开始 — [[@kayshen_xu]]（https://x.com/kayshen_xu/status/2121899799670636661） | A | 用 AI 给孩子做一集科普动画的五步流程，附开源 Skill 仓库 | lint/ground/license=0/0/0 exit 0 | 21.4%（100%>45%，Δ+55pp，触发 80%/误触发 0%） |
| 41 | [`code-doc-pipeline`](distilled-skills/code-doc-pipeline/SKILL.md) | 不用一个 3D 模型，用 AI 写代码\"拍\"出 3 分钟亚马逊雨林纪录片 — [[@leo_xiaolei]]（https://x.com/leo_xiaolei/status/2113548281804739047） | A | 不用 3D 模型，用 three.js 程序化生成 + 多智能体并行施工 + 截图对比迭代，代码拍出 3 分钟雨林纪录片。 | lint/ground/license=0/0/0 exit 0 | 44.6%（100%>25%，Δ+75pp，触发 80%/误触发 0%） |
| 42 | [`ios-app-agent-pipeline`](distilled-skills/ios-app-agent-pipeline/SKILL.md) | GREG ISENBERG on X: \"How to build a 1 person $80M iOS app company with AI agents (Claude, Gemini, ChatGPT etc)\" — X 作者（https://x.com/gregisenberg/status/2134031580272238781） | A | 一人用 AI agents 做 iOS 应用的完整流程：skills 安装、评论挖掘、定价、本地化与批量迭代。 | lint/ground/license=0/0/0 exit 0 | 18.2%（100%>35%，Δ+65pp，触发 100%/误触发 0%） |
| 43 | [`multimodal-data-cleaning-sop`](distilled-skills/multimodal-data-cleaning-sop/SKILL.md) | FDE 实战案例｜数据清洗（海量多模态数据，怎么洗成一套可信数据） — [[@miles_mazy]]（https://x.com/miles_mazy/status/2115006510979801566） | A | 八步把海量多模态数据洗成可信数据：定规范、留原文、连关系、分模态处理、证据分级、去重、可查询、版本入库。 | lint/ground/license=0/0/0 exit 0 | 36.8%（100%>35%，Δ+65pp，触发 100%/误触发 0%） |
| 44 | [`qwen-image-local-deploy`](distilled-skills/qwen-image-local-deploy/SKILL.md) | Qwen-Image 2.1 本地部署实战：从此生图自由 — [[@FiniYang]]（https://x.com/FiniYang/status/2103847036147916947） | A | Qwen-Image 2.1本地部署实战：ComfyUI/Unsloth/Diffusers三路线与排障。 | lint/ground/license=0/0/0 exit 0 | 22.4%（100%>25%，Δ+75pp，触发 100%/误触发 0%） |
| 45 | [`startup-idea-validation-5steps`](distilled-skills/startup-idea-validation-5steps/SKILL.md) | 我研究了 AI 推荐的 294 个创业点子，发现大多数人第一步就做错了 — [[@FinnTsai88]]（https://x.com/FinnTsai88/status/2113963779558117539） | A | 五步创业验证法：从真实抱怨找问题、AI 做调查、找已收钱的人、先做能收钱的版本、争取首笔收入。 | lint/ground/license=0/0/0 exit 0 | 55.6%（100%>60%，Δ+40pp，触发 100%/误触发 0%） |

### 每个作品的复用方式

- 复制 `showcase/distilled-skills/<slug>/` 到你的 Agent 技能目录（如 `~/.agents/skills/` 或项目 `.agents/skills/`）；`SKILL.md` 的 `description` 写了触发场景与「不要用于」边界。
- 四个 A 类技能（`literature-review-writer`、`ai-work-handoff`、`agent-clean-code-gate`；以及带 `references/stage-*.md` 的分阶段工作流）先分诊再只给当前阶段动作；D 类（`agent-skill-audit`、`bot-task-continuity-five-layers`）以检查清单 + 固定输出契约交付。
- 下一波 5 个（`xhs-skill-suite`、`auto-ai-coding-workflow`、`creator-topic-pipeline`、`ai-manju-production`、`punk-xhs-cards`）均为 A 类分阶段技能（`references/stage-0..2.md`）：每次回复先问 3 个诊断问题，再只给当前阶段动作与可观察的完成标志。
- 微信长文 5 个（`mexico-46h-workweek-hr-playbook`、`us-harassment-complaint-hr-sop`、`uk-unfair-dismissal-6m-playbook`、`thailand-nonb-workpermit-hr-playbook`、`build-agent-harness-tutorial`）同样为 A 类分阶段技能（`references/stage-0..2.md`）：先问 3 个诊断问题，再只给当前阶段动作、可观察完成标志与卡住时的退路。其中四个 HR/用工合规手册属单源公开解读，行动前须向当地律师复核；Agent Harness 教程的代码需自行实测并补权限、安全与生产治理。
- X 长文 batch3 5 个（`codex-collage-broll-pipeline`、`whitebox-shot-lock`、`cloudflare-backend-guardrails`、`character-asset-card-pipeline`、`notebooklm-comic-prompts`）同样为 A 类分阶段技能（`references/stage-0..3.md`）：先问 3 个诊断问题，再只给当前阶段动作、可观察完成标志与卡住时退路；与已发布 10 个及本机 625 个已安装 Skill 经去重门槛复核后选入（见 CATALOG 批注）。
- X 长文 batch8 5 个（`code-doc-pipeline`、`ios-app-agent-pipeline`、`multimodal-data-cleaning-sop`、`qwen-image-local-deploy`、`startup-idea-validation-5steps`）同样为 A 类分阶段技能（`references/stage-*.md`）：先问 3 个诊断问题，再只给当前阶段动作、可观察完成标志与卡住时退路；已对照已发布与已安装 Skill 通过去重门槛。
- X 长文 batch7 5 个（`deterministic-agent-shell`、`portrait-gif-stickers`、`wechat-minigame-launch-7steps`、`interactive-anatomy-diagram`、`kids-science-animation`）同样为 A 类分阶段技能（`references/stage-*.md`）：先问 3 个诊断问题，再只给当前阶段动作、可观察完成标志与卡住时退路；已对照已发布与已安装 Skill 通过去重门槛。
- X 长文 batch6 5 个（`cinematic-lighting-prompt`、`ai-video-to-html-deck`、`wechat-layout-personal-skill`、`speaking-framework-coach`、`ai-ue-game-pipeline`）同样为 A 类分阶段技能（`references/stage-*.md`）：先问 3 个诊断问题，再只给当前阶段动作、可观察完成标志与卡住时退路；已对照已发布与已安装 Skill 通过去重门槛。
- X 长文 batch5 5 个（`tvc-brand-video-sop`、`pi-agent-runtime-study`、`big-three-diagnosis`、`design-agent-harness`、`enterprise-kb-delivery`）同样为 A 类分阶段技能（`references/stage-*.md`）：先问 3 个诊断问题，再只给当前阶段动作、可观察完成标志与卡住时退路；已对照已发布与已安装 Skill 通过去重门槛。
- X 长文 batch4 5 个（`dual-lipsync-mv-pipeline`、`software-factory-seven-layers`、`minimal-bash-agent-harness`、`fde-sales-sop`、`llm-ontology-builder`）同样为 A 类分阶段技能（`references/stage-*.md`）：先问 3 个诊断问题，再只给当前阶段动作、可观察完成标志与卡住时退路；已对照已发布与已安装 Skill 通过去重门槛。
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
    xhs-skill-suite/                   # A 类（3 阶段）下一波（batch2）
    auto-ai-coding-workflow/           # A 类（3 阶段）下一波（batch2）
    creator-topic-pipeline/            # A 类（3 阶段）下一波（batch2）
    ai-manju-production/               # A 类（3 阶段）下一波（batch2）
    punk-xhs-cards/                    # A 类（3 阶段）下一波（batch2）
    mexico-46h-workweek-hr-playbook/         # A 类（3 阶段）微信长文（batch3）
    code-doc-pipeline/                 # A 类（3 阶段）X 长文（batch8）
    ios-app-agent-pipeline/            # A 类（3 阶段）X 长文（batch8）
    multimodal-data-cleaning-sop/      # A 类（5 阶段）X 长文（batch8）
    qwen-image-local-deploy/           # A 类（3 阶段）X 长文（batch8）
    startup-idea-validation-5steps/    # A 类（5 阶段）X 长文（batch8）
    deterministic-agent-shell/         # A 类（3 阶段）X 长文（batch7）
    portrait-gif-stickers/             # A 类（3 阶段）X 长文（batch7）
    wechat-minigame-launch-7steps/     # A 类（5 阶段）X 长文（batch7）
    interactive-anatomy-diagram/       # A 类（5 阶段）X 长文（batch7）
    kids-science-animation/            # A 类（3 阶段）X 长文（batch7）
    cinematic-lighting-prompt/         # A 类（3 阶段）X 长文（batch6）
    ai-video-to-html-deck/             # A 类（4 阶段）X 长文（batch6）
    wechat-layout-personal-skill/      # A 类（3 阶段）X 长文（batch6）
    speaking-framework-coach/          # A 类（3 阶段）X 长文（batch6）
    ai-ue-game-pipeline/               # A 类（3 阶段）X 长文（batch6）
    tvc-brand-video-sop/               # A 类（3 阶段）X 长文（batch5）
    pi-agent-runtime-study/            # A 类（3 阶段）X 长文（batch5）
    big-three-diagnosis/               # A 类（3 阶段）X 长文（batch5）
    design-agent-harness/              # A 类（3 阶段）X 长文（batch5）
    enterprise-kb-delivery/            # A 类（3 阶段）X 长文（batch5）
    dual-lipsync-mv-pipeline/          # A 类（5 阶段）X 长文（batch4）
    software-factory-seven-layers/     # A 类（3 阶段）X 长文（batch4）
    minimal-bash-agent-harness/        # A 类（3 阶段）X 长文（batch4）
    fde-sales-sop/                     # A 类（3 阶段）X 长文（batch4）
    llm-ontology-builder/              # A 类（4 阶段）X 长文（batch4）
    us-harassment-complaint-hr-sop/          # A 类（3 阶段）微信长文（batch3）
    uk-unfair-dismissal-6m-playbook/         # A 类（3 阶段）微信长文（batch3）
    thailand-nonb-workpermit-hr-playbook/    # A 类（3 阶段）微信长文（batch3）
    build-agent-harness-tutorial/            # A 类（3 阶段）微信长文（batch3）
    codex-collage-broll-pipeline/      # A 类（4 阶段）X 长文（batch3）
    whitebox-shot-lock/                # A 类（3 阶段）X 长文（batch3）
    cloudflare-backend-guardrails/     # A 类（3 阶段）X 长文（batch3）
    character-asset-card-pipeline/     # A 类（3 阶段）X 长文（batch3）
    notebooklm-comic-prompts/          # A 类（4 阶段）X 长文（batch3）
```

## 来源、版权与署名要求

- **来源文章**：45 个作品蒸馏自 X 长篇推文与微信公众号长文，版权归原作者所有，保留所有权利；来源标题/作者/链接见上表与 `CATALOG.json`。原文不随本仓库分发，作品按 `reference_only` 处理，不构成对原文的复制或商用许可。
- **本流水线与上游**：`longform-to-skill` v1.4.7 依 **Apache License 2.0** 授权（仓库 `LICENSE` 与 `NOTICE`）。依据 NOTICE，**非作者本人（含公司/组织/个人）将本作品、其修改或衍生作品用于商业用途，或分发这些蒸馏作品时，必须明显注明作者出处于产品界面/服务说明/随附文档（`Based on longform-to-skill by lachowkinman-bot (https://github.com/lachowkinman-bot/longform-to-skill)`）并保留 NOTICE 全文。**
- 每个作品包内 `NOTICE.md` 均包含：来源文章署名/版权声明 + 上游 `longform-to-skill` 完整 NOTICE；分发时请保留。
- 受版权原文的 `grounding.json` / `source.txt` / `distill-pack.md` 不随作品分发（避免把原文词条打包进技能）；复核时在本地工作目录用 `ground-check` 对照即可。

## 验证与证据

- 三道闸门：45/45 全部 `lint exit 0`（0 error / 0 warning）、`ground-check exit 0`（432 spans / 741 claims 词法命中：首批 56/87 + 下一波 44/79 + 微信长文 61/101 + X 长文 batch3 36/80 + X 长文 batch4 53/78 + X 长文 batch5 51/80 + X 长文 batch6 44/77 + X 长文 batch7 41/80 + X 长文 batch8 46/79）、`license-scan exit 0`（逐字重合 **0.0%** ≤ 5% 阈值）。
- A/B 实测（协议门槛：断言 Δpass>0、盲评相对增益 ≥15%、触发召回 ≥80%、误触发 =0）：45/45 达标；A/B 为双组隔离作答 + 独立上下文盲评比较器（非人工）：前两批使用 `deepseek/deepseek-flash`，微信长文四个 HR/合规作品用 `opencode/muse-ember-1.1-free` 盲评，`build-agent-harness-tutorial` 用本地 `ollama/qwen2.5:14b` 作答与盲评。前两批中首批 108 经 4 轮迭代后达标；下一波 282（2 轮）/115（3 轮）/205（2 轮）迭代后达标，155、283 首轮达标；微信长文 4 个首轮达标，`build-agent-harness-tutorial` 在补入流式解析与工具系统实现要点后重跑达标（增益 5% → 58.1%）。
- X 长文 batch3（2026-12-26，去重选入）：`codex-collage-broll-pipeline`（3 轮）/`whitebox-shot-lock`（8 轮）/`character-asset-card-pipeline`（2 轮）迭代达标，`cloudflare-backend-guardrails`、`notebooklm-comic-prompts` 首轮达标；填充与 A/B 用 Rune OpenCode CLI（opencode-go/deepseek-v4.1-flash）独立会话，协议与阈值不变。
- X 长文 batch4（2026-12-26，去重选入）：5 个新作品（`dual-lipsync-mv-pipeline`、`software-factory-seven-layers`、`minimal-bash-agent-harness`、`fde-sales-sop`、`llm-ontology-builder`）三闸门 15/15 exit 0，A/B 5/5 达标；填充与 A/B 用 Rune OpenCode CLI（opencode-go/deepseek-v4.1-flash）独立会话，协议与阈值不变。
- X 长文 batch5（2026-12-26，去重选入）：5 个新作品（`tvc-brand-video-sop`、`pi-agent-runtime-study`、`big-three-diagnosis`、`design-agent-harness`、`enterprise-kb-delivery`）三闸门 15/15 exit 0，A/B 5/5 达标；填充与 A/B 用 Rune OpenCode CLI（opencode-go/deepseek-v4.1-flash）独立会话，协议与阈值不变。
- X 长文 batch6（2026-12-26，去重选入）：5 个新作品（`cinematic-lighting-prompt`、`ai-video-to-html-deck`、`wechat-layout-personal-skill`、`speaking-framework-coach`、`ai-ue-game-pipeline`）三闸门 15/15 exit 0，A/B 5/5 达标；填充与 A/B 用 Rune OpenCode CLI（opencode-go/deepseek-v4.1-flash）独立会话，协议与阈值不变。
- X 长文 batch7（2026-12-26，去重选入）：5 个新作品（`deterministic-agent-shell`、`portrait-gif-stickers`、`wechat-minigame-launch-7steps`、`interactive-anatomy-diagram`、`kids-science-animation`）三闸门 15/15 exit 0，A/B 5/5 达标；填充与 A/B 用 Rune OpenCode CLI（opencode-go/deepseek-v4.1-flash）独立会话，协议与阈值不变。
- X 长文 batch8（2026-12-26，去重选入）：5 个新作品（`code-doc-pipeline`、`ios-app-agent-pipeline`、`multimodal-data-cleaning-sop`、`qwen-image-local-deploy`、`startup-idea-validation-5steps`）三闸门 15/15 exit 0，A/B 5/5 达标；填充与 A/B 用 Rune OpenCode CLI（opencode-go/deepseek-v4.1-flash）独立会话，协议与阈值不变。
- 明细与复跑命令：[`VERIFICATION.md`](VERIFICATION.md)、[`CATALOG.json`](CATALOG.json)。
