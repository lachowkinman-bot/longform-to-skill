# S1 路线二：Unsloth Desktop / GGUF

> 原文位置：L63-L82｜覆盖篇目：路线二：Unsloth Desktop / GGUF（L63-L67）、路线三：官方 Diffusers（L68-L82）。行号以 source.txt 为准（抽取器清洗过，与原始文件不一定对得上）。

## 进入判据（计数或事实）
- 你已决定不走 ComfyUI 主路线，或想在保留 ComfyUI 的同时评估 Unsloth Desktop 与官方 Diffusers。
- 你的目标是点选式文生图（Unsloth），或把生成流程接入 Python 项目（Diffusers）。
- 你手上有 12–16GB 显存级别的机器，想按 Unsloth 的省显存建议起步；或需要确认 Diffusers 的依赖与显存不足时的退路。
- 你正在把不同后端的步数、CFG、采样器互相照抄，例如把 stable-diffusion.cpp 的 20 步、CFG 6、Euler 搬进 ComfyUI。

## 唯一核心瓶颈
替代路线的入口、组件边界与参数基线各不相同。S1 只解决“从哪条入口启动、用哪套属于它的基线”，不解决跨路线速度排名；原文作者没有在本机重装 Unsloth，因此没有给出路线速度排名。

## 关键动作（不超过 3 条）
1. **走 Unsloth Desktop 的点选入口并锁组件边界**：进入 Images → Create，在模型选择器搜 Qwen-Image-2.1，选 GGUF 或 INT8/FP8。若机器只有 12–16GB 显存，Unsloth 给的是估算性起步档：Q4_K_M 量化、1024×1024、一次一张；这属于官方估算，不是本机实测。还要记住，GGUF 文件通常只覆盖去噪器，若手工部署，文字编码器与 VAE 得另配。
   - 触发场景：你想先用图形界面完成本版文生图，不想碰 ComfyUI 节点或 Python 代码。
   - 完成标志：记录入口、量化档（例如 Q4_K_M）、分辨率、batch，以及后续要补的编码器与 VAE；明确本版桌面步骤是文生图，不把它当改图工作台。
   - 时间盒：20 分钟；只做选择与记录，不在同一时段下载多套权重。
2. **建参数基线表，禁止跨后端照抄**：ComfyUI 模板默认 25 步、CFG 1、Euler / simple；官方 Diffusers 示例用 BF16、40 步、seed42；Unsloth GPU/Diffusers 建议起点约 40 步、CFG 1；Unsloth 的 stable-diffusion.cpp 示例是 20 步、CFG 6、Euler。按后端分别登记步数、CFG、采样器、分辨率、seed 与入口。
   - 触发场景：你准备改默认值、复现别人的截图，或在两种封装之间切换时。
   - 完成标志：表中每一行都标了所属后端；没有把 20 步、CFG 6、Euler 搬进 ComfyUI，也没有把 ComfyUI 的 25 步当 Diffusers 默认。
   - 时间盒：15 分钟。
3. **要走官方 Diffusers 时，先搭独立 Python 环境并做显存判断**：Windows 侧先打开 PowerShell 建 venv；先从 PyTorch 官网选择器取得适配显卡的 torch 并优先安装，再补 transformers>=5.17、accelerate、pillow，以及指向官方仓库的 git 版 diffusers；最后用 torch 的 CUDA 检测确认环境可用。QwenImage21Pipeline 的官方样例把精度设为 BF16、步数设为 40、seed 设为 42，宽高要由调用方明确给出。16GB 显卡不一定能把整套常驻显存；装不下时，官方给了 enable_model_cpu_offload 的示例可照着改。
   - 触发场景：目标是把生成流程接入 Python 项目，或需要自定义推理；只想点选生图时不要先走这一步。
   - 完成标志：独立环境建好、依赖安装完毕，CUDA 可用性检查返回真；记录里写明 BF16、40 步、seed42、显式宽高，以及显存不足时的 offload 退路。
   - 时间盒：60 分钟；依赖下载超时则保留环境记录，下次继续，不把半装环境当可用。

## 完成标志
- 你能说明这次选 Unsloth 还是 Diffusers，以及为什么没有走 ComfyUI 主路线。
- 参数基线表已填完并逐行标注后端；Unsloth GPU/Diffusers 约 40 步、CFG 1 与 stable-diffusion.cpp 的 20 步、CFG 6、Euler 没有混用。
- 若走 Diffusers：venv 可用、CUDA 检查通过，已知 QwenImage21Pipeline 的 BF16、40 步、seed42、显式宽高与 offload 退路。
- 若走 Unsloth：已记录入口与 Q4_K_M 起步建议，知道它不是完整三件套，也没有编造本机速度排名。

## 现在先别做
- 不要把 Unsloth 的 stable-diffusion.cpp 参数（20 步、CFG 6、Euler）照抄到 ComfyUI 或其他封装。
- 不要把 GGUF 当成单文件全包；手工部署少了文字编码器或 VAE 就会缺组件。
- 不要声称已经比较过 Unsloth Desktop 的速度——原文没有重装它；12–16GB 的显存建议也只是估算，不是保证。

## 退出信号
- 已选定替代路线或明确留在 ComfyUI；各候选后端的基线参数都有归一化记录。
- Diffusers 侧环境检查通过，并知道 16GB 显存不保证常驻时可用官方 offload 示例；Unsloth 侧清楚组件边界。
- 可以进入“按固定配置产出并验收第一张图”的阶段。

## 卡住时
- 只是缺一个点选式文生图入口：先用 Unsloth Desktop 的 Q4_K_M、1024×1024、batch 1 起步；若还要改图、节点或尺寸控制，回 S0 的 ComfyUI 路线。
- Diffusers 环境报错：从 venv 和匹配 GPU 的 torch 重新核对，再装其它依赖；不要在一个全局 Python 里反复覆盖。
- 显存不足：Unsloth 按 GGUF Q4_K_M、1024×1024、batch 1 的估算起点降载；Diffusers 查 enable_model_cpu_offload 示例；不要混用 ComfyUI 权重硬顶。
- 想比较谁更快：先停下排名；原文没有重装 Unsloth，粉丝数据又缺机器、尺寸、步数、编码器与 swap 口径，无法直接对照。
- 不确定是否值得换路线：先用现有路线做一次基线，再拿本机实测决定；不要在路线选择上无限比较。
