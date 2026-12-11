# 平台硬约束

按最严公约数做，可以同时在 MCode / Claude Code / OpenCode 上跑。核对日期 2026-12-11。

## Agent Skills 规范（agentskills.io/specification）

- 目录 `skill-name/`，至少含 `SKILL.md`；可选 `scripts/`、`references/`、`assets/`，允许任意附加目录。
- `name` 必填：不超过 64 字符，仅小写字母/数字/连字符，不以连字符开头结尾，不含连续连字符，
  **必须等于父目录名**。
- `description` 必填：1–1024 字符，非空，说明做什么 + 何时用。
- 可选字段只有六个：`license`、`compatibility`（不超过 500 字符）、`metadata`（字符串到字符串）、
  `allowed-tools`（空格分隔，实验性）。

## Claude Code（code.claude.com/docs/en/skills）

- frontmatter 必须从文件第一行的 `---` 开始；**YAML 解析失败时技能仍会加载，但所有字段为空**——
  不报错、不触发。这是最危险的一类事故，只能靠 lint 拦。
- 规范外的字段在 Claude Code 里被静默忽略；上传 claude.ai / Skills API 时**可能直接打包失败**。
- `description` 里的尖括号会显示成 `&lt;` `&gt;`，用方括号代替。
- 技能列表预算 = 模型上下文窗口的 1%，超预算时从最少调用的技能开始丢 description。
- 技能内容进入对话后跨轮保留，**不会重新读文件**；自动压缩后每个技能只保留前 5000 token，
  多个技能共享 25000 token 预算——所以不要把全部阶段塞进主文件。
- 支撑文件要在 SKILL.md 里显式引用，并说明每个文件装什么、何时加载。
- 官方要求分开测「是否触发」与「触发后输出是否符合预期」，并用全新会话做 baseline 对比
  （编写时的残留上下文会掩盖缺口）。

## OpenCode（opencode.ai/docs/skills）

- 路径 `.opencode/skills/<id>/SKILL.md`，兼容读取 `.claude/skills/` 与 `.agents/skills/`。
- 技能 ID 由路径决定，frontmatter 的 `name` 只是显示标签。
- **没有 description 的技能不会被广告给模型**，等于不会自动触发。
- 技能内路径相对 SKILL.md 所在目录。
- 注意：OpenCode 中文页写 name 必须满足正则且与目录同名、description 必须 1–1024 字符；
  英文页写 V2 不强制这些。两者矛盾，按最严的做。

## MCode / Mavis（本机规范）

- 路径 `.skills/<skill-name>/SKILL.md`，会话结束时同步器自动上传。
- 默认不建：README.md、CHANGELOG.md、install.sh、.env、.env.example、.gitignore、`assets/`、`evals/`。
- 正文目标约 300 行、硬上限 500 行；触发条件只放 frontmatter，不在正文重复写「When to use」。
- description 四要素：What / When（至少 2 个具体触发短语）/ Near misses / 适度 pushy。
- 反模式：用 ALWAYS / NEVER / MUST 把模型限死（要写为什么 + 后果）；脚本用 Python 工具链
  （应 Node.js + 内置 fs，不依赖第三方 npm 包）；直接抄外部 skill 的脚本或 schema。
- 何时写脚本：确定性本地计算（校验、解析、统计、格式化）→ `scripts/*.mjs`；
  多 agent 协作/评审/对比 → Team Engine plan；跨 session 状态 → scratchpad；判断性工作 → 交给模型。

## 跨平台最容易踩的四个坑

1. **frontmatter 续行顶格** → YAML 解析失败 → 技能静默失效。
2. **name 与目录名不一致** → 违反规范，OpenCode 下 ID 与标签对不上。
3. **description 用尖括号占位符** → 显示成实体，触发匹配变差。
4. **把全部阶段写进 SKILL.md** → 压缩后被截断，只剩前 5000 token。
