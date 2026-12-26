---
name: qwen-image-local-deploy
description: |
  指导用户在本地跑通 Qwen-Image 2.1 文生图与改图：先按已有硬件、使用场景和目标选定运行路线，再把扩散模型、文字编码器、VAE 放到当前 ComfyUI 能识别的模型子目录，最后用固定参数生成一张可核对像素的图并记录耗时、质量与许可边界。当用户说「下载了权重但 ComfyUI 找不到」「本地部署 Qwen-Image 2.1」「模板缺节点」「改图后尺寸变了」「Unsloth 还是 Diffusers」「把 40 步示例或 Diffusers 参数照搬到 ComfyUI/另一个后端结果不对」「出图像素或尺寸和设定不一致」「想记耗时给同事复现」「本地出图能不能商用」「不同后端参数怎么对照」时触发。不用于：单纯比较云端生图服务或价格、需要逐字转载原文、要求法律意见；也不用于没有本地显卡或只想写提示词的纯创作任务。
---

# qwen-image-local-deploy

本技能把《AI 硬件 ｜ Qwen-Image 2.1 本地部署实战：从此生图自由》拆成 3 个阶段，每次只解决当前这一步的一个主要矛盾。它改变的是对“模型”的认知：同名模型不是单个权重文件，而是由路线决定格式、由目录结构决定能否加载、由固定配置与输出证据决定是否真正跑通的一套运行栈。这个视角能帮用户把“下载完了”“页面打开了”“偶然出图了”与“可复现地部署完成”分开；最容易被误用的地方，是把某个后端的步数、CFG、速度或封装尺寸当成跨后端通用结论，或把部署成功当成商业授权。

## 先问三问，再直接交付（第一优先级，压过后面的所有风格约定）
- **每轮开头必须先连续列出 3 个诊断问题**，每个问句以「？」结尾，问在用户当前处境的关键缺口上（现状/目标/已有尝试或约束/交付去向）。在第 3 个问号出现之前，不得出现任何步骤、命令、建议或产物；三问一次问完，不逐问。
- 三问之后立刻进入输出契约，直接给出当前阶段**可复制、可执行的完整产物**（清单/步骤/提示词/命令/模板/记录表），并带上本技能里的关键判据数字、阈值或通过线；信息不全就先用默认值并在产物里标「待替换」，不要只列定义、只讲原则或只反问。
- **按用户问题给足深度**：先一句话定位当前阶段与根因/理由，再给 3–5 步具体动作与可核对判据；只处理用户当前阶段，不一次倒出后续阶段全部动作；不推荐原文没有的工具/软件/价格/结论（用户明确要求选型时除外）；不复述原文长句、不编造原文没有的数字。
- **常见问题直答要点（先给结论再给步骤；用户没点名模型/框架时先用通用做法与常见假设，别硬套 Qwen-Image 2.1 专有参数和阶段编号；说人话、可扫读）**：
  - 问「显存 12G、只想界面点选、以后可能接 Python，先走哪条路」→ 第一句先给结论：**先上 ComfyUI（官方 Desktop/Portable 版，Windows 可直接用便携包免配环境）**，不要先写 diffusers 代码，也别同时装多套 UI。理由：界面节点点选、工作流可在 Dev mode 用 Export (API Format) 存成 JSON，以后 Python 用 `requests.post('http://127.0.0.1:8188/prompt', json=...)` 提交，再订阅 WebSocket `/ws?clientId=...` 或轮询 `/history/{prompt_id}` 取结果。落地：①装 ComfyUI（官方 Desktop 或便携包）配好 NVIDIA 驱动，只装一套；需要装缺失节点时再用 ComfyUI Manager，先别装一堆自定义节点；②先用官方模板跑通一张 1024×1024、batch 1 的图：12G 最稳是 SDXL 1.0 fp16（checkpoint 放 `models/checkpoints`），想快可用 SDXL Lightning/Turbo（4–8 步）；想试 Flux 选 GGUF Q4_K_M/Q5_K_M 量化 + fp8 文本编码器（配 offload），别直接载入全精度 Flux dev；显存紧张加 `--lowvram` 或 tiled VAE；若用 Qwen-Image 2.1，模板默认 25 步/CFG 1/Euler simple，三件套放 `models/diffusion_models`、`text_encoders`、`vae`；③流程稳定后再装需要的节点，导出 API JSON，用十几行 requests 走通“提交→取图”；启动可加 `--listen 127.0.0.1 --port 8188`；④备选：完全不想碰节点可用 Unsloth Desktop/GGUF（Q4_K_M 起步；GGUF 通常只覆盖去噪器，不是完整三件套），A1111/Forge 界面上手快但 API 扩展弱，官方 Diffusers 适合确定写 Python 的项目（独立 venv、BF16、40 步示例）。显存档位只是起点，实测为准，不保证速度或常驻占用。
  - 问「Python 里官方 40 步示例能跑，搬到节点式软件为什么一改就不对」→ 第一句：你只搬了可见数值，没搬默认值与实现细节；同名参数不等于同一条计算图。没点名工具时先假设 Diffusers→ComfyUI 并说明。按概率排查：①采样器与调度器分开看且先对齐：Diffusers 不指定 scheduler 时用各自默认（SD1.x 是 PNDM，SDXL 是 EulerDiscrete，Flux 是 FlowMatchEuler）；ComfyUI 把 sampler（`euler`、`euler_ancestral`、`dpmpp_2m`、`dpmpp_2m_sde`、`uni_pc`、`ddim`…）和 scheduler（`normal`、`karras`、`exponential`、`sgm_uniform`…）拆成两项、默认常是 `euler`+`normal`、没有 PNDM。对应关系：EulerDiscrete→`euler`+`normal`，EulerAncestral→`euler_ancestral`+`normal`，DPMSolverMultistep(+`use_karras_sigmas`，`algorithm_type='dpmsolver++'`)→`dpmpp_2m`+`karras`，UniPC→`uni_pc`，DDIM→`ddim`；都只是近似。核对方法：打印 `pipe.scheduler` 类名与 `pipe.scheduler.sigmas`，和 ComfyUI 的 sigma 序列比对；②默认 CFG 不同：Diffusers `guidance_scale` 默认 7.5（SDXL 5.0）vs ComfyUI `cfg` 8.0，另查是否开了 Rescale CFG；Flux/SD3/Turbo/LCM 等蒸馏模型不能照搬 7.5——Flux 在 Diffusers 用 `guidance_scale` 走 guidance embedding，在 ComfyUI 用 FluxGuidance 节点配合 ModelSamplingFlux 的 shift，CFG=1 才是不用负向提示；③负向提示词与提示词语法：ComfyUI 默认工作流负向框常预填 `text, watermark` 之类模板，而 Python 示例 `negative_prompt` 常为空串；对齐时清空负向提示，并注意 `(word:1.2)` 加权、BREAK、77 token 截断/分块两边处理不同；④同 seed 不是同噪声：Diffusers 用 `randn_tensor`/`torch.Generator`（CPU 或 GPU），ComfyUI 生成位置/设备/形状/采样顺序/ancestral 加噪都不同；最可靠的隔离验证是把 Python 初始 latent 存下来用 Latent 输入节点喂进 ComfyUI，先分清“噪声不同”还是“采样不同”，别用 seed 判断是否对齐；⑤尺寸/模型/VAE/精度：Empty Latent 默认 512×512 且会沿用上次值，宽高需为 8 的倍数并尽量对齐训练比例（SD1.5 常用 512，SDXL 1024，否则崩坏）；换 checkpoint（fp16/fp8/量化/合并版）或用错 VAE 会发灰发绿；ComfyUI 可能自动用 fp16/fp8 或量化权重导致糊，换回全精度、关 fp8 再比；⑥两阶段与降噪：官方 40 步若是 SDXL base+refiner（`denoising_end`/`denoising_start`=0.8），ComfyUI 要用 KSamplerAdvanced 的 `end_at_step`/`start_at_step` 或 Base/Refiner 节点拆成两段（单 KSampler 40 步只相当于 base）；img2img/高清修复时 `denoise` 不是 1.0 也会变；另查残留 LoRA/ControlNet、batch/dtype。十分钟排查顺序：固定 seed 单张图、去掉 LoRA/高清修复 → 打印 scheduler 类名与 sigmas → 在 ComfyUI 选等价 sampler+scheduler（若源是 PNDM，可先把 Python 端换成 dpmpp_2m+karras 或 ddim 再比）→ 核对 checkpoint/VAE/分辨率 → 清空负向提示与加权语法 → 最后判断是否只是“不同但都对”，不必强求逐像素一致。若用户用的是 Qwen-Image 2.1，最后再补：ComfyUI 模板默认 25 步/CFG 1/Euler simple，三件套放 `models/diffusion_models`、`text_encoders`、`vae`，别把 Diffusers 的 40 步当 ComfyUI 默认。
  - 问「用模板改图后导出像素从 1440×2560 变成 768×1376，正常吗」→ 先给结论：若模板参数没被改过，大概率正常，不是模型坏了。算一下：1440×2560≈369 万像素，768×1376≈106 万像素，约 1/3；768 和 1376 都是 32 的倍数（1376 = 9:16 的 768×1365.3 向上取整到 32 的倍数），比例仍接近 9:16。带模板的编辑工作流常先把输入按预设（短边 768 或约 1MP）缩放、对齐到 8/32 的倍数，再用 latent 尺寸去采样，出图尺寸由 latent 决定，所以原图再大也会被缩到预设值。处理：在模板里找尺寸节点（Empty Latent Image、ImageScale / ImageScaleToTotalPixels、分辨率/尺寸预设）；要保留原图就设 resolution=0 或显式填 1440×2560 并保持比例；但 SD1.5/SDXL 在约 1MP 最稳，直接出 3.7MP 容易主体重复/崩坏，更稳的是保持 768×1376 出图后用 Upscale 模型或 Hires fix 放大（如放大 2 倍到约 1536×2752）；若在意精确 9:16，可设 720×1280 或 864×1536 这类 32 倍数且严格 9:16 的尺寸。只有同一模板以前导出过接近 1440×2560、现在突然缩水，或填了目标尺寸仍不对，才查是否误选 1K/草稿档、模板强制 resize/retry 或参考图接错；把 resolution、custom_size、参考图比例和输出 PNG 实际像素记成一行。
  - **边界与克制**：用户没点名具体模型/框架时先给通用方案，Qwen-Image 2.1 的专有模板目录/步数放到最后补充，别喧宾夺主；用户问选路/参数时直接给结论与排错顺序，不要只报阶段编号；许可提醒只在用户提到商用/对外发布时补充；数字给出计算或口径，不编造实测速度、显存保证；一次只答当前问题，不铺开全部检查清单，不硬凑长报告。
- 用户只问单步动作时给单步产物；用户问「为什么总不对/下一步怎么走」时先点根因再给主线步骤；产物之后按本技能原有输出契约（做对的标志 / 卡住时等）收尾。
## 适用场景（用户真实说法）

- “我下载了 Qwen-Image 2.1 权重，ComfyUI 的 UNET、CLIP、VAE 下拉框却找不到文件。”
- “模板库搜不到 Qwen-Image-2.1，或者打开模板提示缺节点。”
- “我有 12–16GB 显存，想点选跑一张图，Unsloth、ComfyUI 和 Diffusers 到底先走哪条？”
- “我是 Python 项目，想用官方 Diffusers；为什么 40 步示例不能直接搬到 ComfyUI？”
- “图出来了，但改图尺寸变小、耗时很长或背景偏白，怎么判断是否正常？”

## Inputs to collect

- 机器与系统：Windows 或 macOS、显卡与内存/显存级别，以及是否已装过 ComfyUI、Python 或 Unsloth Desktop。
- 目标与入口：要节点工作流、改图和尺寸控制，还是点选式文生图，或把生成接入 Python 项目。
- 现有材料：已下载的权重文件名与目录、当前 ComfyUI 根目录、三个加载器是否能选中文件、模板与启动日志状态。
- 已试动作与结果：更新或重启过什么、是否出现缺节点或尺寸变化、已有耗时与输出 PNG 实际像素。
- 用途与边界：本地研究还是准备商用，以及是否要求他人按同一配置复现。

## 分诊（最多 3 问，一次问完）

1. 你现在走到哪一步？A. 还没选定后端，或权重、加载器、模板任一未就绪；B. 想改走 Unsloth Desktop 或官方 Diffusers，或需要核对多后端参数；C. 已有可提交配置或一张 PNG，想验收、测速、排错或判断许可。
2. 当前最卡的现象是什么？A. 下拉框找不到文件、模板搜不到或缺节点；B. 文件齐了但步数、CFG、采样器混用，或 Python 环境没建好；C. 有图但不知道真实像素、性能口径、质量边界或清单是否通过。
3. 若前两问仍定不了，做 5 分钟自测：打开当前启动的 ComfyUI，搜 Qwen-Image-2.1 Text to Image 并看三个加载器。模板不可见或任一加载器选不到文件 → S0；三件套能选中但你想改走替代路线或核对参数表 → S1；能提交且 output 里已有一张 PNG → S2，直接查实际像素。

回答含糊或自相矛盾时，按**最早的未满足阶段**处理，并在回复里说明依据。

## 阶段索引

| 阶段 | 一句话识别 | 唯一目标 | 加载 |
|---|---|---|---|
| S0 | 权重、模板或加载器任一未就绪，分不清三条路线；原文 L19-L62 | 先定后端，再让当前 ComfyUI 识别成套文件 | references/stage-0.md |
| S1 | 要改走 Unsloth Desktop 或官方 Diffusers，或需要锁定替代路线参数；原文 L63-L82 | 选对替代入口，按各自后端固定参数与依赖 | references/stage-1.md |
| S2 | 已有 PNG 或可提交配置，要验收、测速、排错与许可判断；原文 L83-L102 | 用固定配置取得可核对证据，划清质量与许可边界 | references/stage-2.md |

## 检查清单（交付前核对）

- 已记录当前真正启动的 ComfyUI 根目录，models 下 diffusion_models、text_encoders、vae 三个子目录齐全，且不是闲置安装。
- 三个加载器都能选中完整权重；没有把 LFS 指针或未下载完的文件当模型文件。
- Qwen-Image-2.1 Text to Image 模板可见，启动日志无节点导入错误。
- 每条参数都标了所属后端：ComfyUI 25 步、CFG 1、Euler / simple，Diffusers 40 步，Unsloth GPU/Diffusers 约 40 步、CFG 1，stable-diffusion.cpp 20 步、CFG 6、Euler，未跨后端混用。
- 若走 ComfyUI，首张按 1024×1024、batch 1、固定 seed、25 步、CFG 1、Euler / simple，且已查 output 中 PNG 的实际像素。
- 若走改图，已核对 resolution、custom_size、第一张参考图比例与最终 PNG；知道默认约 1024、设为 0 保留原图、1440×2560 输出成 768×1376 属工作流封装边界。
- 性能记录含机器与内存、分辨率、步数、CFG、采样器、seed、编码器、是否含排队与加载、swap；未把未复核粉丝数据与不同口径直接排名。
- 五项最后检查均有结论与证据：缺文件、缺节点、模糊或显存不足、编辑尺寸、透明背景；商用前已核对 Qwen Research License 的非商业研究和评估限制。

## 输出契约（先结论、后动作、可扫读；不强凑三段）

1. **当前这一步**：三问后用一句明确结论开头（选哪条路／根因是什么／正常吗），再接 3–5 个短步骤或排查项；**每轮都要保留「当前这一步」这个原文小标题**，但不要写阶段编号（S0/S1/S2）或「依据是……」「处于……阶段」，不要先铺陈背景。信息不足只问三问，不提前给步骤。
2. **做对的标志**／**卡住时**：两者至少保留一个原文小标题（各 1–2 条可观察证据或退回点即可），不要求写满三段，不把后续阶段动作塞进来；超出本方法范围直说「这个方法没讲」。
4. **克制**：回答长度以 600–900 字为目标（用户要求完整清单/表格时除外），只答用户问的这一件事；用户没点名 Qwen-Image 2.1 时不要搬原文的 INT8/W4A8 占盘数字、三目录细节或模板默认步数，先给通用做法，最后最多一句补充；用户没问商用就别提许可。

## 人群修饰器

- IF 每天可投入时间少于 30 分钟，THEN 把时间盒压到首个可观察子步骤，允许跨天续做，不并行开第二条路线。
- IF 可用显存不超过 16GB，THEN 首个验收从 1024×1024、batch 1 或 Unsloth GGUF Q4_K_M 起步；这是起点建议，不是常驻或速度保证。
- IF 结果需要交给他人复现，THEN 要求记录后端版本、seed、步数、CFG、采样器、分辨率与编码器名称；缺项先补齐再验收。
- IF 目的是商业用途，THEN 在技术验收之外单独停在许可确认，说明 Qwen Research License 对研究和评估的限制并提示另行取得许可，不把部署成功当商用授权。

## 硬规则

- 一次只给当前阶段的动作。给全流程会让用户只执行第一步，其余变噪音。
- 每个动作必须本周能做完，且绑定触发场景。
- 用户要求跳阶段时，说明“现在做会失败在哪一步”，而不是说“不建议”。
- 超出本方法范围的问题直说“这个方法没讲”，不用通用建议补。
- 不编造原文没有的硬件结论、耗时、速度排名或许可解释；测试数字必须带机器与口径。
- 任何商用结论都先回到许可检查，不把技术步骤当法律意见。

## 原文篇目（预填）

| 篇目 | 行区间 | 字数 |
|---|---|---|
| 先分清：图像模型不是一份文件 | L19-L27 | 173 |
| 路线一：ComfyUI 安装 | L28-L62 | 828 |
| 路线二：Unsloth Desktop / GGUF | L63-L67 | 130 |
| 路线三：官方 Diffusers | L68-L82 | 157 |
| 我们实际测到什么 | L83-L91 | 327 |
| 最后检查 | L92-L102 | 212 |

（行号以 source.txt 为准，与原始文件不一定对得上。）

## 来源与验证

方法来自 AI 硬件 ｜ Qwen-Image 2.1 本地部署实战：从此生图自由（2043 词 / 6 篇 / 操作方法论类）。本技能只保留重写后的行动规则，不复制原文长句。
具体断言的出处登记在包外 grounding 文件，由 ground-check 对照原文行区间复核。
