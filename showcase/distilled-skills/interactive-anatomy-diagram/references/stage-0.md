# S0 先让环境与官方示例跑起来

> 原文位置：L14-L90（导语、安装 Anatomy Skill、跑通官方 Demo）。
> 行号以 source.txt 为准；原文受版权保护，本文件只保留重写后的动作规则。

## 进入判据（计数或事实）

- 用户尚未在 Codex 会话里用 /skills 看到 Anatomy，或从未运行过官方最小示例。
- `node -v` 输出低于 22.20，或本机没有可用的 Codex 账号与额度，或没有 Chrome。
- 已经执行过安装命令，但 `npx skills ls -g` 列出的全局技能里没有 anatomy。
- 用户想直接生成复杂 3D 机械图，却还说不清官方 Demo 里的交互方式。

## 唯一核心瓶颈

本阶段只解决「工具链到底通没通」：把环境、技能识别、官方示例三件事串成一条可复现的通路，避免在未验证的底座上生成自己的作品。

## 关键动作（不超过 3 条）

1. 核对并补齐前置环境
   - 触发场景：第一次使用 Anatomy，或执行安装命令、启动 Codex 之前。
   - 完成标志：`node -v` 显示 22.20 或更高；`npm -v` 能输出；Codex 账号可登录且有可用额度；Chrome 已安装。四项中任何一项缺失都先补齐。
   - 时间盒：15 分钟。
   - 说明：Anatomy 的绘图库本身不需要额外购买 API，但 Codex 仍要账号与额度；不要把两类依赖混在一起排查。

2. 安装并确认 Codex 识别到技能
   - 触发场景：环境核对通过，开始安装 Anatomy 时。
   - 完成标志：执行 `npx skills add wheresryan22/anatomy -g -a codex` 后，`npx skills ls -g` 的列表中能看到 anatomy；若 Codex 已打开但没识别，重启会话后输入 `/skills` 能看到 Anatomy。
   - 时间盒：10 分钟。
   - 备注：全局安装位置通常在 `~/.agents/skills/anatomy`，后续跑官方示例要进入这个目录。

3. 跑通官方最小示例
   - 触发场景：技能已被识别，且尚未生成任何自己的图解作品。
   - 完成标志：进入 `~/.agents/skills/anatomy` 后执行 `node examples/dial-indicator/build.mjs`，在 `examples/dial-indicator` 目录得到独立 HTML；用浏览器打开后能看到滑动测量机构，拖动后指针读数随之变化。
   - 时间盒：15 分钟。
   - 说明：这个百分表示例用来理解 Anatomy 的交互方式，不是正式作品。

## 完成标志

- 官方 Demo 生成的 HTML 能在本机浏览器独立打开。
- 你能不看提示词，说出 Demo 里至少一个可操作部件和一个随之变化的读数。
- Codex 会话内 `/skills` 能看到 Anatomy，且 `npx skills ls -g` 同样列出 anatomy。

## 现在先别做

- 不要在刚装好后就让 AI 生成复杂的 3D 发动机或大型机械图。
- 不要跳过官方 Demo 直接生成自己的令牌桶或咖啡机图解，否则出问题时分不清是环境、技能还是提示词的问题。
- 不要在没确认 Node.js 版本前反复重装技能；先看 `node -v` 和报错原文。

## 退出信号

- 官方 Demo 能运行，并且你能描述它的交互方式。
- 下一步要换成自己的主题（如 API 令牌桶限流）时，进入 S1。

## 卡住时

- Node.js 版本低于 22.20：先升级 Node.js，再重跑 `node -v` 与安装命令，不要继续装技能。
- 安装后看不到 anatomy：关闭并重启 Codex 会话，再输入 `/skills`；仍看不到就在终端执行 `npx skills ls -g` 核对全局列表。
- `node examples/dial-indicator/build.mjs` 报错：先确认当前目录是 `~/.agents/skills/anatomy`，只跑这一条官方命令，不叠加其他示例。
- 浏览器打不开 HTML：确认要打开的是 `examples/dial-indicator` 目录里的 HTML，并检查 Chrome 是否可用。
- 仍失败：把报错原文与已执行的三条命令（版本、安装、示例）一起记录，缩小到单条命令再排查。
