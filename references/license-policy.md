# 许可政策

## 两条独立的许可线

**代码许可**管的是「能不能复用别人的代码/模板」。
**内容许可**管的是「能不能把原文的内容做进产物」。两者经常被混为一谈，但结论完全不同：
一个 MIT 授权的「拆书」技能，可以合法复用；它从受版权保护的书里抽出来的内容，不因此变成可商用的。

## 代码：可商用白名单

只接受：MIT、Apache-2.0、BSD-2/3-Clause、ISC、Unlicense、CC0-1.0、MPL-2.0（弱著佐权，复用需谨慎）。

一律不用：

- GPL-2.0/3.0、AGPL-3.0、LGPL——著佐权会传染到你的产物。
- 没有任何 LICENSE 文件的仓库——默认「保留所有权利」，等于不可用。
- 标着「非商用」「仅供学习」「禁止商用」的仓库。
- 许可证字段写着 `NOASSERTION` 而没有读原文的——这是 GitHub 没能识别的自定义许可，必须人工读。

## 核对方法（别信 API）

GitHub API 的 `license.spdx_id` 会骗人，已实测两例：

- 许可写在子目录、根目录没有 LICENSE 时，API 返回 `NO-LICENSE`（anthropics/skills 实际是每个 skill 目录里的 Apache-2.0）。
- 许可文件存在但格式没被识别时，API 返回 `NOASSERTION`（refactoring-ui-skill 实际是 MIT）。

所以流程是：`curl` 或网页读 **LICENSE 原文** → 确认 SPDX 类型 → 记录版权人与年份 → 再决定。

## 内容：先问原文是什么

| 原文类型 | 可以做什么 | 不能做什么 |
|---|---|---|
| 公版（古腾堡、作者去世超过保护期） | 可引用原句，标注出处 | — |
| 开放许可（CC BY / CC BY-SA 等） | 按许可要求署名、标注改作 | 不署名、不标改作 |
| 受版权保护 | 抽取结构与判断规则，用自己的话重写 | 大段照抄原文措辞、大量复制原文案例 |

技能产物可能构成原文的衍生作品。这一条拿不准时，停下来问用户，不要默认可以。

## 「能不能把原文打包进产物」分两类，不是一刀切

原文受版权保护，**不等于**不能放进产物。要看它的许可条款给了什么权限：

| 类型 | 判据 | 产物的做法 |
|---|---|---|
| A｜禁止复制 | 条款只说「版权所有 / 保留所有权利」，没有授予复制与分发许可 | 只能放**重写后**的内容：抽结构与判断规则、保留条款号与关键约束值，措辞用自己的话。检索器检索的是产物自己的知识库 |
| B｜允许复制，但须附署名 | 条款里有「may be copied and furnished to others … derivative works … may be prepared, copied, published and distributed … provided that the above copyright notice and this paragraph are included on all such copies and derivative works」这类措辞 | 可以逐字收录，但**版权声明与许可段落必须出现在衍生作品里**（即产物自己的 SKILL.md），不能只埋在抄进来的原文里 |

**类型 B 的坑**：条款常写「须包含在所有副本与衍生作品中」。把声明留在 source.txt 里不算数——
source.txt 就是被复制的那份原文本身；衍生作品是技能。所以署名要写进 SKILL.md。

判定用 `scripts/license-scan.mjs`：

```bash
# 类型 A（默认）：逐字重合不得超过阈值
node scripts/license-scan.mjs --original <原文工作副本> --target <产物目录>

# 类型 B：允许高重合，但强制校验署名是否落在产物里
node scripts/license-scan.mjs --original <原文工作副本> --target <产物目录> \
  --allow-copy --notice "Copyright (C) The Internet Society" \
  --permission "may be copied and furnished to others"
```

**别自己假设许可类型。** 逐源读原文的版权段落，看它到底授予了什么。
RFC 2616 就属于类型 B，而大多数书和文章属于类型 A。

## 多源合集（一次给多份文件）

合集里的每一份文件**逐源单独判**，不要按「合起来算一份」判。

- 同一批文件里出现不同许可状态是常态：一半公版、一半受保护、一半根本没有许可声明。
- 产物的措辞规则按**最严的那一份**执行：只要有一份受版权保护，整体就按「不得照抄」处理。
- 产物技能要在「来源与验证」里逐份写清：文件名、许可状态、是否引用了原句。
- 没有许可声明的文件按「保留所有权利」处理，不能因为「同批其它文件是 MIT」就跟着放宽。
- 逐源判定要在 Extraction Report 里落成一张表，否则后面写来源时一定会漏。

## 本技能的来源清单

| 来源 | 许可证 | 借鉴了什么 | 复用方式 |
|---|---|---|---|
| virgiliojr94/book-to-skill | MIT（© 2025 virgiliojr94） | 范围检查、Extraction Report、成本预估、定向读取、claims ledger 证据标签、防编造闸门的**思路** | 未复制代码；`ground-check.mjs` 为原创重写 |
| apple-ouyang/book-to-skill | MIT（© 2026 book-to-skill contributors） | 上下文容量估算、单/多 agent 决策、逐章提取提示词模板、合格/不合格质量表 | 未复制代码 |
| anthropics/skills | Apache-2.0（每个 skill 目录内 LICENSE.txt） | 仅作为规范与写法的参考 | 未复制文件 |

排除清单（本次调研中确认不可复用）：kitchen-engineer42/pdf2skills（无许可证）、
OpenMontage（AGPL-3.0）、chuspeeism/dashi-ppt-skill（AGPL-3.0）、Chenruishuo/posterly（AGPL-3.0）、
liangdabiao/Seedance2-Storyboard-Generator（无许可证）、op7418/logo-generator-skill（无许可证）、
huangserva/skill-prompt-generator（无许可证）、zubair-trabzada/ai-legal-claude（无许可证）、
cookjohn/cnki-skills（无许可证）。
