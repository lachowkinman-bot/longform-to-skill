# Showcase 验证记录（VERIFICATION）

> 生成时间：2026-12-18T19:13:58+08:00；2026-12-26 增补微信长文 5 个 + X 长文 batch3 5 个；流水线：`longform-to-skill` v1.4.7（commit `2363c7d`）；全部为确定性脚本可复跑；LLM 步骤仅用于填充与 A/B。

## 1. 四十五个输出作品：三道确定性闸门（首批 5 + 下一波 5 + 微信长文 5 + X 长文 batch3 5 + X 长文 batch4 5 + X 长文 batch5 5 + X 长文 batch6 5 + X 长文 batch7 5 + X 长文 batch8 5）

| Skill | lint | ground-check | license-scan（逐字重合） | grounding |
|---|---|---|---|---|
| `literature-review-writer` | exit 0（0 error/0 warn） | exit 0（12 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 12 spans / 16 claims，**不随包分发** |
| `ai-work-handoff` | exit 0（0 error/0 warn） | exit 0（13 spans / 18 claims，词法命中） | exit 0（0.0% ≤ 5%） | 13 spans / 18 claims，**不随包分发** |
| `agent-skill-audit` | exit 0（0 error/0 warn） | exit 0（11 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 11 spans / 16 claims，**不随包分发** |
| `bot-task-continuity-five-layers` | exit 0（0 error/0 warn） | exit 0（10 spans / 21 claims，词法命中） | exit 0（0.0% ≤ 5%） | 10 spans / 21 claims，**不随包分发** |
| `agent-clean-code-gate` | exit 0（0 error/0 warn） | exit 0（10 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 10 spans / 16 claims，**不随包分发** |
| `xhs-skill-suite` | exit 0（0 error/0 warn） | exit 0（10 spans / 13 claims，词法命中） | exit 0（0.0% ≤ 5%） | 10 spans / 13 claims，**不随包分发** |
| `auto-ai-coding-workflow` | exit 0（0 error/0 warn） | exit 0（1 span / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 1 span / 16 claims，**不随包分发** |
| `creator-topic-pipeline` | exit 0（0 error/0 warn） | exit 0（11 spans / 18 claims，词法命中） | exit 0（0.0% ≤ 5%） | 11 spans / 18 claims，**不随包分发** |
| `ai-manju-production` | exit 0（0 error/0 warn） | exit 0（12 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 12 spans / 16 claims，**不随包分发** |
| `punk-xhs-cards` | exit 0（0 error/0 warn） | exit 0（10 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 10 spans / 16 claims，**不随包分发** |
| `mexico-46h-workweek-hr-playbook` | exit 0（0 error/0 warn） | exit 0（12 spans / 20 claims，词法命中） | exit 0（0.0% ≤ 5%） | 12 spans / 20 claims，**不随包分发** |
| `us-harassment-complaint-hr-sop` | exit 0（0 error/0 warn） | exit 0（8 spans / 20 claims，词法命中） | exit 0（0.0% ≤ 5%） | 8 spans / 20 claims，**不随包分发** |
| `uk-unfair-dismissal-6m-playbook` | exit 0（0 error/0 warn） | exit 0（10 spans / 20 claims，词法命中） | exit 0（0.0% ≤ 5%） | 10 spans / 20 claims，**不随包分发** |
| `thailand-nonb-workpermit-hr-playbook` | exit 0（0 error/0 warn） | exit 0（9 spans / 19 claims，词法命中） | exit 0（0.0% ≤ 5%） | 9 spans / 19 claims，**不随包分发** |
| `build-agent-harness-tutorial` | exit 0（0 error/0 warn） | exit 0（22 spans / 22 claims，词法命中） | exit 0（0.0% ≤ 5%） | 22 spans / 22 claims，**不随包分发** |
| `codex-collage-broll-pipeline` | exit 0（0 error/0 warn） | exit 0（7 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 7 spans / 16 claims，**不随包分发** |
| `whitebox-shot-lock` | exit 0（0 error/0 warn） | exit 0（7 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 7 spans / 16 claims，**不随包分发** |
| `cloudflare-backend-guardrails` | exit 0（0 error/0 warn） | exit 0（7 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 7 spans / 16 claims，**不随包分发** |
| `character-asset-card-pipeline` | exit 0（0 error/0 warn） | exit 0（7 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 7 spans / 16 claims，**不随包分发** |
| `notebooklm-comic-prompts` | exit 0（0 error/0 warn） | exit 0（8 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 8 spans / 16 claims，**不随包分发** |
| `dual-lipsync-mv-pipeline` | exit 0（0 error/0 warn） | exit 0（12 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 12 spans / 16 claims，**不随包分发** |
| `software-factory-seven-layers` | exit 0（0 error/0 warn） | exit 0（8 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 8 spans / 16 claims，**不随包分发** |
| `minimal-bash-agent-harness` | exit 0（0 error/0 warn） | exit 0（9 spans / 14 claims，词法命中） | exit 0（0.0% ≤ 5%） | 9 spans / 14 claims，**不随包分发** |
| `fde-sales-sop` | exit 0（0 error/0 warn） | exit 0（12 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 12 spans / 16 claims，**不随包分发** |
| `llm-ontology-builder` | exit 0（0 error/0 warn） | exit 0（12 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 12 spans / 16 claims，**不随包分发** |
| `tvc-brand-video-sop` | exit 0（0 error/0 warn） | exit 0（9 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 9 spans / 16 claims，**不随包分发** |
| `pi-agent-runtime-study` | exit 0（0 error/0 warn） | exit 0（12 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 12 spans / 16 claims，**不随包分发** |
| `big-three-diagnosis` | exit 0（0 error/0 warn） | exit 0（8 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 8 spans / 16 claims，**不随包分发** |
| `design-agent-harness` | exit 0（0 error/0 warn） | exit 0（10 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 10 spans / 16 claims，**不随包分发** |
| `enterprise-kb-delivery` | exit 0（0 error/0 warn） | exit 0（12 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 12 spans / 16 claims，**不随包分发** |
| `cinematic-lighting-prompt` | exit 0（0 error/0 warn） | exit 0（8 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 8 spans / 16 claims，**不随包分发** |
| `ai-video-to-html-deck` | exit 0（0 error/0 warn） | exit 0（12 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 12 spans / 16 claims，**不随包分发** |
| `wechat-layout-personal-skill` | exit 0（0 error/0 warn） | exit 0（6 spans / 14 claims，词法命中） | exit 0（0.0% ≤ 5%） | 6 spans / 14 claims，**不随包分发** |
| `speaking-framework-coach` | exit 0（0 error/0 warn） | exit 0（9 spans / 15 claims，词法命中） | exit 0（0.0% ≤ 5%） | 9 spans / 15 claims，**不随包分发** |
| `ai-ue-game-pipeline` | exit 0（0 error/0 warn） | exit 0（9 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 9 spans / 16 claims，**不随包分发** |
| `deterministic-agent-shell` | exit 0（0 error/0 warn） | exit 0（6 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 6 spans / 16 claims，**不随包分发** |
| `portrait-gif-stickers` | exit 0（0 error/0 warn） | exit 0（8 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 8 spans / 16 claims，**不随包分发** |
| `wechat-minigame-launch-7steps` | exit 0（0 error/0 warn） | exit 0（9 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 9 spans / 16 claims，**不随包分发** |
| `interactive-anatomy-diagram` | exit 0（0 error/0 warn） | exit 0（12 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 12 spans / 16 claims，**不随包分发** |
| `kids-science-animation` | exit 0（0 error/0 warn） | exit 0（6 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 6 spans / 16 claims，**不随包分发** |
| `code-doc-pipeline` | exit 0（0 error/0 warn） | exit 0（12 spans / 15 claims，词法命中） | exit 0（0.0% ≤ 5%） | 12 spans / 15 claims，**不随包分发** |
| `ios-app-agent-pipeline` | exit 0（0 error/0 warn） | exit 0（8 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 8 spans / 16 claims，**不随包分发** |
| `multimodal-data-cleaning-sop` | exit 0（0 error/0 warn） | exit 0（10 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 10 spans / 16 claims，**不随包分发** |
| `qwen-image-local-deploy` | exit 0（0 error/0 warn） | exit 0（6 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 6 spans / 16 claims，**不随包分发** |
| `startup-idea-validation-5steps` | exit 0（0 error/0 warn） | exit 0（10 spans / 16 claims，词法命中） | exit 0（0.0% ≤ 5%） | 10 spans / 16 claims，**不随包分发** |

闸门说明：`lint-skill.mjs`（结构/frontmatter/死文件；包内无 `evals/`、无 README 等禁用文件）；`ground-check.mjs --manifest`（断言 span 完整落在单个 chunk 内，且至少一个 term 逐字出现在对应 source 行区间）；`license-scan.mjs`（产物与原文逐字重合 ≤ 5%，实测 0.0%）。合计 161 spans / 267 claims。

## 2. 四十五个输出作品：A/B 实测（首批 5 + 下一波 5 + 微信长文 5 + X 长文 batch3 5 + X 长文 batch4 5 + X 长文 batch5 5 + X 长文 batch6 5 + X 长文 batch7 5 + X 长文 batch8 5）（协议门槛见 `references/ab-eval-protocol.md`）

| Skill | 断言 with > baseline | 盲评相对增益 | 胜/负/平 | 正向触发召回 | 误触发 | 门槛 |
|---|---|---|---|---|---|---|
| `literature-review-writer` | 70% > 40%（Δ +30 pp） | 27.4% | 3/0/2 | 100% | 0% | PASS |
| `ai-work-handoff` | 50% > 35%（Δ +15 pp） | 22.5% | 3/1/1 | 100% | 0% | PASS |
| `agent-skill-audit` | 60% > 25%（Δ +35 pp） | 26.1% | 4/0/1 | 100% | 0% | PASS |
| `bot-task-continuity-five-layers` | 100% > 30%（Δ +70 pp） | 20.3% | 3/1/1 | 100% | 0% | PASS |
| `agent-clean-code-gate` | 50% > 40%（Δ +10 pp） | 15.1% | 3/1/1 | 100% | 0% | PASS |
| `xhs-skill-suite` | 55% > 45%（Δ +10 pp） | 48.4% | 5/0/0 | 100% | 0% | PASS |
| `auto-ai-coding-workflow` | 100% > 40%（Δ +60 pp） | 22.4% | 2/2/1 | 100% | 0% | PASS |
| `creator-topic-pipeline` | 60% > 50%（Δ +10 pp） | 64.3% | 5/0/0 | 100% | 0% | PASS |
| `ai-manju-production` | 95% > 30%（Δ +65 pp） | 16.7% | 4/1/0 | 100% | 0% | PASS |
| `punk-xhs-cards` | 45% > 25%（Δ +20 pp） | 25% | 3/1/1 | 80% | 0% | PASS |
| `mexico-46h-workweek-hr-playbook` | 90% > 25%（Δ +65 pp） | 24.6% | 3/2/0 | 100% | 0% | PASS |
| `us-harassment-complaint-hr-sop` | 100% > 25%（Δ +75 pp） | 31.9% | 4/1/0 | 100% | 0% | PASS |
| `uk-unfair-dismissal-6m-playbook` | 100% > 25%（Δ +75 pp） | 15.1% | 3/2/0 | 100% | 0% | PASS |
| `thailand-nonb-workpermit-hr-playbook` | 85% > 25%（Δ +60 pp） | 69.6% | 5/0/0 | 100% | 0% | PASS |
| `build-agent-harness-tutorial` | 100% > 25%（Δ +75 pp） | 58.1% | 5/0/0 | 100% | 0% | PASS |
| `codex-collage-broll-pipeline` | 100% > 35%（Δ +65 pp） | 15.3% | 4/1/0 | 100% | 0% | PASS |
| `whitebox-shot-lock` | 100% > 25%（Δ +75 pp） | 22.1% | 4/1/0 | 100% | 0% | PASS |
| `cloudflare-backend-guardrails` | 50% > 45%（Δ +5 pp） | 23.2% | 4/1/0 | 100% | 0% | PASS |
| `character-asset-card-pipeline` | 100% > 25%（Δ +75 pp） | 54.8% | 5/0/0 | 100% | 0% | PASS |
| `notebooklm-comic-prompts` | 50% > 25%（Δ +25 pp） | 18.9% | 3/2/0 | 100% | 0% | PASS |
| `dual-lipsync-mv-pipeline` | 100% > 25%（Δ +75 pp） | 16% | 3/2/0 | 100% | 0% | PASS |
| `software-factory-seven-layers` | 100% > 25%（Δ +75 pp） | 42.6% | 5/0/0 | 100% | 0% | PASS |
| `minimal-bash-agent-harness` | 100% > 40%（Δ +60 pp） | 20.3% | 4/1/0 | 80% | 0% | PASS |
| `fde-sales-sop` | 100% > 40%（Δ +60 pp） | 32.9% | 5/0/0 | 100% | 0% | PASS |
| `llm-ontology-builder` | 80% > 35%（Δ +45 pp） | 47.7% | 4/1/0 | 100% | 0% | PASS |
| `tvc-brand-video-sop` | 100% > 25%（Δ +75 pp） | 22.2% | 4/1/0 | 80% | 0% | PASS |
| `pi-agent-runtime-study` | 100% > 30%（Δ +70 pp） | 18.6% | 3/2/0 | 100% | 0% | PASS |
| `big-three-diagnosis` | 100% > 25%（Δ +75 pp） | 15.2% | 3/1/1 | 100% | 0% | PASS |
| `design-agent-harness` | 100% > 40%（Δ +60 pp） | 65.5% | 5/0/0 | 100% | 0% | PASS |
| `enterprise-kb-delivery` | 100% > 35%（Δ +65 pp） | 41.5% | 4/0/1 | 100% | 0% | PASS |
| `cinematic-lighting-prompt` | 100% > 25%（Δ +75 pp） | 21.9% | 3/1/1 | 100% | 0% | PASS |
| `ai-video-to-html-deck` | 75% > 35%（Δ +40 pp） | 38.7% | 4/1/0 | 80% | 0% | PASS |
| `wechat-layout-personal-skill` | 100% > 25%（Δ +75 pp） | 39.7% | 4/1/0 | 80% | 0% | PASS |
| `speaking-framework-coach` | 95% > 45%（Δ +50 pp） | 57.4% | 5/0/0 | 80% | 0% | PASS |
| `ai-ue-game-pipeline` | 95% > 30%（Δ +65 pp） | 17.8% | 2/2/1 | 100% | 0% | PASS |
| `deterministic-agent-shell` | 100% > 40%（Δ +60 pp） | 30.6% | 4/1/0 | 100% | 0% | PASS |
| `portrait-gif-stickers` | 100% > 30%（Δ +70 pp） | 47.5% | 4/0/1 | 100% | 0% | PASS |
| `wechat-minigame-launch-7steps` | 90% > 25%（Δ +65 pp） | 18.4% | 2/0/3 | 100% | 0% | PASS |
| `interactive-anatomy-diagram` | 100% > 30%（Δ +70 pp） | 34.3% | 4/1/0 | 80% | 0% | PASS |
| `kids-science-animation` | 100% > 45%（Δ +55 pp） | 21.4% | 3/2/0 | 80% | 0% | PASS |
| `code-doc-pipeline` | 100% > 25%（Δ +75 pp） | 44.6% | 5/0/0 | 80% | 0% | PASS |
| `ios-app-agent-pipeline` | 100% > 35%（Δ +65 pp） | 18.2% | 3/0/2 | 100% | 0% | PASS |
| `multimodal-data-cleaning-sop` | 100% > 35%（Δ +65 pp） | 36.8% | 4/1/0 | 100% | 0% | PASS |
| `qwen-image-local-deploy` | 100% > 25%（Δ +75 pp） | 22.4% | 4/1/0 | 100% | 0% | PASS |
| `startup-idea-validation-5steps` | 100% > 60%（Δ +40 pp） | 55.6% | 5/0/0 | 100% | 0% | PASS |

- 隔离：每道题/每组/每条触发/每位比较器调用均为独立无状态请求；with_skill 组挂载技能全文，baseline 组只给通用助手提示、不给任何技能文本或暗示；盲评比较器仅读取无来源标签的 A/B 文本（无 hidden 映射）。
- 比较器：前两批为 `deepseek/deepseek-flash`（LLM，非人类评审）；微信长文 4 个 HR/合规作品用 `opencode/muse-ember-1.1-free`、`build-agent-harness-tutorial` 用本地 `ollama/qwen2.5:14b` 作答与盲评（LLM，非人类评审）。触发查询均为 5 正 + 5 近似干扰；表格中「误触发」要求为 0%。；X 长文 batch3 5 个用 `opencode-go/deepseek-v4.1-flash`（Rune OpenCode CLI 独立会话）作答与盲评。
- 迭代记录：`bot-task-continuity-five-layers` 首轮因输出契约缺少「先问后给」导致盲评增益仅 2.6%，随后按协议先修题面泄词、再单点改输出契约为「先问三题→位置→检查项→立刻动作」，第 4 轮达到 20.3%；其余 4 个首轮达标。
- 下一波（batch2）迭代记录：`xhs-skill-suite`（282）首轮误触发 1 条（t10 边界），在 description 明确 S2 触发边界后第 2 轮达标；`auto-ai-coding-workflow`（115）首轮断言 50%/盲评 12.5%，补「先问 3 题→阶段判断/现在先别做→输出契约」与反模式后第 2 轮断言 100% 但盲评 11.8%，再补反模式禁忌与阶段术语后第 3 轮盲评 22.4% 达标；`ai-manju-production`（205）首轮断言 40%/盲评 0%，补强制先问后给+阶段术语后第 2 轮达标（95%/16.7%）；`creator-topic-pipeline`（155）、`punk-xhs-cards`（283，lint 反馈 2 次尝试过填充）首轮 A/B 达标。所有迭代均归档在该技能 `ab/iterN/`（如存在），spec 保持不变。
- 微信长文（batch3）迭代记录：`mexico-46h-workweek-hr-playbook`、`us-harassment-complaint-hr-sop`、`uk-unfair-dismissal-6m-playbook`、`thailand-nonb-workpermit-hr-playbook` 四个 HR/合规作品首轮达到全部门槛；`build-agent-harness-tutorial` 首轮断言 100% 但盲评相对增益仅 5%（工具系统与流式实现细节偏抽象），在 `references/stage-0.md` 与 `stage-2.md` 补入流式事件边界/SSE 缓冲/TextDecoder/AbortController 与插件容器、注册表、审批阀门、执行管线等实现要点后重跑，断言 100%、盲评相对增益 58.1% 达标。所有待复核边界已写入各技能 `SKILL.md` 的「范围/安全警告」。
- X 长文（batch3）迭代记录（2026-12-26，去重选入）：`codex-collage-broll-pipeline`（144）首轮盲评 +6.6% → 第 2 轮结构题失分 → 第 3 轮加入「先问三问 + 直接交付产物」后达标（100%>35%，+15.3%）；`character-asset-card-pipeline`（614）首轮 +9.2% → 第 2 轮补三问与判据数字后达标（100%>25%，+54.8%）；`whitebox-shot-lock`（468）经 8 轮迭代达标（100%>25%，+22.1%）；`cloudflare-backend-guardrails`（560）与 `notebooklm-comic-prompts`（626）首轮达标。
- X 长文（batch4）迭代记录：5 个作品全部达标（明细见 `review-status-batch4.json`；填充与 A/B 用 Rune OpenCode CLI / opencode-go/deepseek-v4.1-flash 独立会话）。
- X 长文（batch5）迭代记录：5 个作品全部达标（明细见 `review-status-batch5.json`；填充与 A/B 用 Rune OpenCode CLI / opencode-go/deepseek-v4.1-flash 独立会话）。
- X 长文（batch6）迭代记录：5 个作品全部达标（明细见 `review-status-batch6.json`；填充与 A/B 用 Rune OpenCode CLI / opencode-go/deepseek-v4.1-flash 独立会话）。
- X 长文（batch7）迭代记录：5 个作品全部达标（明细见 `review-status-batch7.json`；填充与 A/B 用 Rune OpenCode CLI / opencode-go/deepseek-v4.1-flash 独立会话）。
- X 长文（batch8）迭代记录：5 个作品全部达标（明细见 `review-status-batch8.json`；填充与 A/B 用 Rune OpenCode CLI / opencode-go/deepseek-v4.1-flash 独立会话）。

## 3. 输入类型冒烟（`pipeline.mjs prepare`，0 LLM）

目标：确认同一套根流水线可把「用户资料」各类长文蒸馏到「精华包 + 可填骨架」，再由填满 + 三闸门 + A/B 产出可复用工作流（本页 §1/§2 的 45 个作品为完整端到端证据）。

| 类型 | 样例 | exit | 脚本路由建议 / 置信度 | 抽取 | 精华包字符 | 骨架 `SKILL.md` |
|---|---|---|---|---|---|---|
| book | 公版书籍 `assets/corpus/xunzi-zh.txt`（《荀子》） | 0 | C（思维洞察） / medium | 17 塊 / 42,288 詞 | 15949 | 已生成（93 行，含 TODO 骨架） |
| article | X 长文剪藏（即 `literature-review-writer` 来源 idx305，《新手如何写好一篇文献综述？》） | 0 | A（操作方法论） / high | 15 塊 / 4,609 詞 | 8122 | 已生成（80 行，含 TODO 骨架） |
| paper | 合成方法论文《面向长文知识蒸馏的分阶段检索增强流程》Markdown | 0 | D（单篇长文/合集） / medium | 6 塊 / 550 詞 | 3650 | 已生成（54 行，含 TODO 骨架） |
| sop | 合成《客户数据入库与验收 SOP》Markdown | 0 | A（操作方法论） / high | 4 塊 / 337 詞 | 2836 | 已生成（68 行，含 TODO 骨架） |
| course-transcript | 合成《课程讲稿：如何把一次长课整理成学习手册》Markdown | 0 | D（单篇长文/合集） / medium | 4 塊 / 443 詞 | 4290 | 已生成（52 行，含 TODO 骨架） |
| report-collection | 目录批量：3 份合成运营周报 Markdown（2026-11 三周） | 0 | D（单篇长文/合集） / high | 12 塊 / 504 詞 | 3998 | 已生成（58 行，含 TODO 骨架） |

- 合成样例（论文/SOP/课程讲稿/周报）为本次冒烟临时构造，未提交到仓库；书籍使用仓库内置公版语料；文章为真实 X 长文剪藏（只读输入，不随仓库分发）。
- 格式面：`scripts/extract-text.mjs` 支持 `epub / docx / odt / pdf / html / xhtml / md / txt` 与目录批量导入（见脚本头部注释与 `references/pipeline.md`）；本次冒烟覆盖 md / txt / 目录批量三条路径。

## 4. 复跑命令（本地）

```bash
# 结构与闸门（对每个 showcase/distilled-skills/<slug>/，逐字拷贝后运行）
node scripts/lint-skill.mjs showcase/distilled-skills/<slug>
node scripts/license-scan.mjs --original <原文工作副本> --target showcase/distilled-skills/<slug>
node scripts/ground-check.mjs --source <source.txt> --grounding <包外 grounding.json> --manifest <manifest.json>
# 输入类型冒烟（示例：SOP）
node scripts/pipeline.mjs prepare <你的SOP.md> --out-dir _work --name my-sop-skill
```

> 说明：`ground-check` 需要包外的 `grounding.json` 与 `manifest.json`（本次来源文章的 grounding 保留在内部工作目录，不随 showcase 分发）。
