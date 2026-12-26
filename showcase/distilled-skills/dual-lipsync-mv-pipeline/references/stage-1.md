# S1 四、整体流程总览

> 原文位置：L39-L117｜覆盖篇目：四、整体流程总览（L39-L41）、五、分步操作（L42-L78）、六、切割产物 cuts_manifest.json 字段详解（L79-L103）、七、人物锚定与 Subject / Speaker 映射（L104-L117）。行号以 source.txt 为准（抽取器清洗过，与原始文件不一定对得上）。

## 进入判据（计数或事实）
- 三项输入已齐，但还没看到一份同时含顶层 meta 与 segments 的 cuts_manifest.json。
- 还没确认选定 BPM、首拍、beat/bar/phrase 秒数，也没验证进入唱词的切点是否为 0。
- 还没有按 SRT 条目顺序给每个 lyric_event 标 Female、Male 或 Duet。
- 还没固定画面主体到 Subject 1、Subject 2 与 Speaker ID S1、S2 的映射。
- 若已有 manifest、切片、ffprobe 通过且 vocal 齐全，可直接进入 S2；不要重复分析。

## 唯一核心瓶颈
把音乐时间轴变成唯一事实源：每段既不切断唱句又落在 10–15 秒，并让每句的人声归属有据可查。切点或声部只要有一个靠猜，后面的提示词和口型就会连锁失稳。

## 关键动作（不超过 3 条）
1. 运行 BPM 与节拍分析，人工锁定速度与首拍。
   - 触发场景：已经拿到整首歌和 SRT，准备确定切点之前。
   - 完成标志：analysis.json 中能看到 BPM 候选、选定 BPM、首拍、beat/bar/phrase 间隔与低能量区间；已核对半速或加倍候选，首拍与节拍网格和听感一致。
   - 时间盒：30 分钟。
   - 补充：命令为 `python scripts/analyze_audio.py song.mp3 --out analysis.json`；慢板或古风曲常把正确速度报成半速，必须结合候选峰人工锁定，不能看到第一个数字就开切。
2. 先跑 --plan 核对零切词，再实切生成 manifest 与切片。
   - 触发场景：BPM 与首拍已确认，准备把整首歌切成多段时。
   - 完成标志：--plan 输出切点、段长、每段歌词与切词检查；确认进入唱词的切点 = 0、全部唱句完整后，才去掉 --plan 实切；实切后脚本自动用 ffprobe 独立自检，实测段长求和与原曲一致，逐句完整，无切词。
   - 时间盒：45 分钟。
   - 补充：命令为 `python scripts/cut_by_lyrics.py --audio song.mp3 --srt song.srt --outdir out --analysis analysis.json --plan`；实切时去掉末尾的 --plan。产物 cuts_manifest.json 分顶层 meta 与 segments，segments 内含 lyric_events、beats、vocals。
3. 按 SRT 顺序注入逐句 vocal，并锁定 Subject 与 Speaker 映射。
   - 触发场景：manifest 与切片已生成，准备挑可见唱口之前。
   - 完成标志：每个 lyric_event 都有 Female、Male 或 Duet；有风格词的另写 vocal_style；meta 写入 vocal_legend、vocal_counts 与 sung_line_count；示例统计为 Female 43、Male 24、Duet 1、真实唱句合计 68，用户自己的歌按实际条目重算。
   - 时间盒：45 分钟。
   - 补充：紫白裙装女性紫兰仙子固定为 Subject 1、S1、Female；棕白服装男性美猴王固定为 Subject 2、S2、Male；真实合唱窗口才是两人同时，S1 永远是女声，S2 永远是男声，不创作额外说话声或替代歌声；beats 只是按 BPM 推算的等间隔理论网格，真实鼓点需另行检测，不能凭网格编造。

## 完成标志
- analysis.json 已生成，BPM、首拍、beat/bar/phrase 间隔有选定值。
- --plan 的切词检查为进入唱词的切点 = 0，且全部唱句完整。
- 每段为 10–15 秒；示例为 17 段、画幅 4:3；ffprobe 实测段长求和与原曲总时长一致。
- cuts_manifest.json 的 meta 与 segments 字段齐全，lyric_events 的 local_start、local_end、global_start、global_end 与 vocal 可逐项查到。
- Subject 1 对应 S1 与女声，Subject 2 对应 S2 与男声；映射不随切镜或左右换位改变。
- 你能指出 beats 是理论网格，不是真实鼓点检测结果。

## 现在先别做
- 不要在没跑 --plan 前直接实切或手动剪音频。
- 不要把分析脚本报出的半速或倍速候选直接当最终 BPM。
- 不要保留 SRT 中 [Duet] 之类非真实唱句标记去参与逐句映射。
- 不要把 beats 的等间隔网格当作真实鼓点，再据此编造卡点细节。
- 不要因为镜头左右换位就交换 S1、S2 的声部映射。
- 不要用剧情推断替代 vocal 标签，也不要改歌词时间码来凑段长。

## 退出信号
- 已有一份经过 --plan 与 ffprobe 双重确认的 cuts_manifest.json 和切片。
- 每个 lyric_event 的人声标签完整，vocal_counts 与 sung_line_count 能对上 SRT 真实唱句。
- 人物到 Subject、Speaker ID 的映射已写死，后续不再讨论换声部。
- 你已能从 manifest 直接查到某句歌词在段内和全曲的起止时间。
- 用户能说出下一步是选可见唱口窗口并写六字段提示词。

## 卡住时
- 若 BPM 疑似半速：回到候选峰人工比较，用短片段对照节拍与唱句落点；仍不确定就先保留候选，不贸然实切。
- 若 --plan 报切词：检查 SRT 是否混入非唱句标记、BPM 与首拍是否锁定错误；先把范围缩到前两句验证，再回到全曲，不要硬切。
- 若段长超出 10–15 秒但没切词：检查 meta 中的 min、max、target 与切点设置；不要用切断歌词来换取长度合格。
- 若某句 vocal 不清：回看 SRT 条目和真实合唱标记，仍不能确定就标为未决并回到用户确认；不要按剧情猜。
- 若 ffprobe 求和不等：重新从原曲实切并保留检查日志，不要手改 manifest，也不要用试听代替校验。
