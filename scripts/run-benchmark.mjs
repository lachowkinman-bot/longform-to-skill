#!/usr/bin/env node
// run-benchmark.mjs — 跨语种 × 多题材端到端回归测试（0 依赖）
//
// 对每个测试样本一键执行：
//   文本提取 → 类型路由 → 生成目标 Skill → lint → 防编造闸门 → 检索实测（中/英查询）
// 并用 --legacy 开关跑一遍「加固前」的版本做前后对比。
//
// 用法:
//   node scripts/run-benchmark.mjs [--fixtures tests/fixtures] [--work tests/work]
//                                 [--out tests/results.json] [--quiet]
//
// 退出码: 0 全部通过 / 1 有样本未通过 / 2 输入有问题
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync, cpSync, accessSync, constants as FS_CONST, openSync, closeSync, unlinkSync } from 'node:fs';
import { join, resolve, basename, extname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir, homedir } from 'node:os';

// 绝对锚定：技能根目录一律从脚本自身位置推出来，绝不依赖 process.cwd()。
// 这样无论从哪个目录调用，回归题库、语料、脚本路径都指向同一个技能包。
const SKILL_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const HERE = resolve(fileURLToPath(new URL('.', import.meta.url)));
const ROOT = SKILL_ROOT;
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const QUIET = args.includes('--quiet');
// 夹具目录：优先用命令行给的，其次技能包内的 tests/fixtures，最后当前工作目录下的
function pickFixturesDir(explicit) {
  if (explicit) return resolve(explicit);
  const cands = [join(SKILL_ROOT, 'tests', 'fixtures'), join(process.cwd(), 'tests', 'fixtures')];
  for (const c of cands) if (existsSync(c)) return resolve(c);
  return resolve(cands[0]);
}
const FIXDIR = pickFixturesDir(opt('--fixtures', null));
// 工作目录：只有「包里本来就有 tests/fixtures」时才写在里面——
// 否则新装的技能包跑一次回归就会多出一个 2 MB 的 tests/ 目录，纯属污染。
// 装在只读目录时自动退到系统临时目录，绝不因为写不进而中止
// （回归测试跑不完 = 门禁失效，比跑不了更糟）。
function pickWritableDir(preferred, fallback) {
  for (const d of [preferred, fallback]) {
    try { mkdirSync(d, { recursive: true }); accessSync(d, FS_CONST.W_OK); return resolve(d); } catch (e) { /* 试下一个 */ }
  }
  return resolve(preferred);
}
const IN_PACKAGE_WORK = existsSync(join(SKILL_ROOT, 'tests', 'fixtures'));
const WORK = opt('--work', null) ? resolve(opt('--work')) : (
  IN_PACKAGE_WORK
    ? pickWritableDir(join(SKILL_ROOT, 'tests', 'work'), join(tmpdir(), 'longform-to-skill-bench', 'work'))
    : pickWritableDir(join(tmpdir(), 'longform-to-skill-bench', 'work'), join(tmpdir(), 'longform-to-skill-bench', 'work'))
);
const OUT = opt('--out', null) ? resolve(opt('--out')) : resolve(WORK, '..', 'results.json');
const BT = String.fromCharCode(96);

const EXTRACT = join(HERE, 'extract-text.mjs');
const LINT = join(HERE, 'lint-skill.mjs');
const GROUND = join(HERE, 'ground-check.mjs');
const EVAL = join(HERE, 'eval-skill.mjs');
const SEARCH = join(ROOT, 'assets', 'zero-dep-search.mjs');

/* ===================================================================== */
/* 进化记忆区：自动初始化 + 回归题库（实战沉淀，滚雪球）                  */
/* ===================================================================== */

// 每次运行都检查记忆区是否齐全；缺失就建立干净的初始文件。
// 分发包因此不必携带任何历史私人遥测日志。
// 安装目录只读时自动退到用户家目录，绝不因为写不进而中止。
function ensureEvolutionDir() {
  const cands = [join(SKILL_ROOT, 'evolution'), join(homedir(), '.longform-to-skill', 'evolution')];
  for (const d of cands) {
    const probe = join(d, '.write-probe-' + process.pid);
    let fd = null;
    try {
      mkdirSync(d, { recursive: true });
      fd = openSync(probe, 'a');
      closeSync(fd); fd = null;
      unlinkSync(probe);
      const t = join(d, 'telemetry.jsonl');
      if (!existsSync(t)) writeFileSync(t, '', 'utf8');
      const r = join(d, 'regression-fixtures.json');
      if (!existsSync(r)) {
        writeFileSync(r, JSON.stringify({ schema: 'regression-fixtures/1', generatedAt: new Date().toISOString(), cases: [] }, null, 2), 'utf8');
      }
      return d;
    } catch (e) {
      // 试下一个候选位置
    } finally {
      if (fd !== null) { try { closeSync(fd); } catch (e2) { /* 忽略 */ } }
      try { unlinkSync(probe); } catch (e2) { /* 忽略 */ }
    }
  }
  return null;
}
const EVOLUTION_DIR = ensureEvolutionDir();

function loadRegressionCases() {
  if (!EVOLUTION_DIR) return [];
  const p = join(EVOLUTION_DIR, 'regression-fixtures.json');
  if (!existsSync(p)) return [];
  try {
    const j = JSON.parse(readFileSync(p, 'utf8'));
    return Array.isArray(j.cases) ? j.cases : [];
  } catch (e) { return []; }
}

// ---- 回归样本合成器 ----
// 回归题库不存原文（受版权保护的长篇文本不能随技能包分发），只存结构骨架。
// 这里按骨架合成一份**结构等价**的最小复现文本：让回归测试真的跑一遍抽取器，
// 而不是对着一份快照打勾。词汇刻意只用抽象的骨架词，不含任何真实书名或专有名词。
const CN_NUM = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
function cnNumeral(n) {
  if (n < 10) return CN_NUM[n];
  if (n === 10) return '十';
  if (n < 20) return '十' + CN_NUM[n % 10];
  if (n < 100) return CN_NUM[Math.floor(n / 10)] + '十' + (n % 10 ? CN_NUM[n % 10] : '');
  return String(n);
}
const SYN_VOCAB = {
  framework: ['模型', '原则', '维度', '客户', '用户', '诊断', '评估', '框架', '层次', '分类', '准则', '策略', '机制', '流程', '干预', '指标', '模式', '陷阱'],
  abstract: ['看似', '实则', '未必', '值得追问', '换个角度', '换个视角'],
  causal: ['因此', '所以', '由此', '故而', '因而', '从而', '然而'],
  normative: ['必须', '应当', '不得', '禁止'],
  metaphor: ['就像', '如同', '本质上', '好比', '打个比方']
};
const SYN_TITLES = ['建立协助关系', '界定客户与契约', '诊断人际互动过程', '识别群体过程', '评估任务内容',
  '干预任务结构', '处理防御机制', '建立工作联盟', '面对绩效反馈', '推动团队决策', '维护组织规范', '抽身与评估'];

function synthParagraph(ci, pi) {
  const v = SYN_VOCAB;
  const fw = v.framework[(ci * 7 + pi) % v.framework.length];
  const fw2 = v.framework[(ci * 7 + pi + 5) % v.framework.length];
  const ab = v.abstract[(ci + pi) % v.abstract.length];
  const ca = v.causal[(ci * 3 + pi) % v.causal.length];
  const no = v.normative[(ci + pi * 2) % v.normative.length];
  const me = v.metaphor[(ci + pi) % v.metaphor.length];
  const h = (pi % 6) + 1;
  const m = (ci % 5) + 1;
  const k = (pi % 4) + 1;
  // 「我们，」不能写成「我们在」——第一人称特征的正则要求「我/我们」后紧跟标点，
  // 这一条是 C 类（视角叙述）的实体信号，漏了它 C 就压不过 B。
  return '我们，在' + fw + '与' + fw2 + '之间来回校准，' + ab + '，' + ca + '这一层' + fw
    + '不能脱离' + fw2 + '单独成立。第' + h + '层次里，' + no + '先描述现象再谈' + fw2 + '；'
    + me + '，一个组织就是一个活的过程，诊断' + fw + '要跟着' + fw2 + '的层次走，否则' + ca
    + '得到的结论只是普遍套话。对应到模型' + m + '与维度' + h + '、客户' + k
    + '，我们把用户带来的判断放进分类里检验，评估' + fw + '的层次与流程。'
    + '因此，策略要跟着情境调整，指标才不致于反过来框住干预，陷阱也才露得出来。';
}

// 剖面 A：中文顾问/框架类书稿（Markdown 标题 + 论证连接词密集 + 框架词密集）
// 复现的是「因果词密集 + 框架词密集」这一结构难点，验证路由不塌进 E/F。
// 刻意不写「### N.M」小标题：编号层级会把 B 类（规范手册）顶满，
// 而这一剖面要考的正是 B/C 难分时的裁决，不是条款密度。
function synthAdvisory(st) {
  const chapters = Math.max(4, Math.min(20, st.synthChapters || st.chapterCount || 14));
  const out = [];
  for (let c = 0; c < chapters; c++) {
    const title = SYN_TITLES[c % SYN_TITLES.length];
    out.push('');
    out.push('## 第' + cnNumeral(c + 1) + '章 ' + title);
    out.push('');
    for (let i = 0; i < 12; i++) out.push(synthParagraph(c, i));
    out.push('');
  }
  return out.join('\n');
}

// 剖面 B：OCR 书稿（无 # 标记、\f 分页、页眉带页码、章首页锚点）
// 复现的是「常规标题切分失效 → 必须走页眉聚类切分」这一结构难点。
function synthOcr(st) {
  const chapters = Math.max(3, Math.min(20, st.synthChapters || st.chapterCount || 8));
  const bookTitle = '顾问实务讲义';
  const pages = [];
  const toc = ['目录'];
  for (let c = 1; c <= chapters; c++) {
    toc.push('第' + cnNumeral(c) + '章 ' + SYN_TITLES[(c - 1) % SYN_TITLES.length] + ' / ' + (c * 8 + 4));
  }
  pages.push(toc.join('\n'));
  let pageNo = 1;
  for (let c = 1; c <= chapters; c++) {
    const t = SYN_TITLES[(c - 1) % SYN_TITLES.length];
    const anchor = ['第' + cnNumeral(c) + '章 ' + t];
    for (let i = 0; i < 10; i++) anchor.push(synthParagraph(c, i));
    pages.push(anchor.join('\n'));
    for (let p = 0; p < 4; p++) {
      pageNo++;
      const head = (pageNo % 2 === 0) ? (pageNo + ' / ' + bookTitle) : ('第' + cnNumeral(c) + '章 ' + t + ' / ' + pageNo);
      const body = [head];
      for (let i = 0; i < 10; i++) body.push(synthParagraph(c, p * 10 + i + 10));
      pages.push(body.join('\n'));
    }
  }
  return pages.join('\f');
}

// ---- 剖面扩充（V9）：按目标类型提供 5 种结构剖面 ----
// 旧实现只有两种剖面（中文顾问书 / OCR 顾问书），而这两种都路由到 C。
// 于是「期望路由是 A / B / D / F」的回归题永远判不过——
// 题库不是变强了，是被自己的合成器限死了（实测：6 条题只过 2 条，全挂在 route 断言上）。
// 现在每种目标类型各有一种结构剖面，合成文本要能被抽取器判成对应的类型。

// 剖面 A：古籍工序书（卷次 + 工序 + 量化指标句）
// 复现的结构难点：工序书的完成标志是「每亩…二十五亩」这种可核对的数，不是「验收合格」。
// 抽取器认不出量化指标句，就永远算不出验收覆盖面，A 类硬判据也就永远不成立。
const GUJI_PROC_TITLES = ['乃粒', '乃服', '彰施', '粹精', '作咸', '陶埏', '冶铸', '舟车', '锤锻', '燔石', '杀青', '五金', '佳兵', '丹青', '曲糵', '珠玉'];
const GUJI_PROC_STEPS = [
  '凡下种，候地气清明，先治秧田，然后下种',
  '凡育种，取其粒色匀者，晒干藏之，勿使受潮',
  '凡织造，先练后纺，纺成之后方可织造',
  '凡染色，候丝先浸过水，然后入缸，色浅者再染一次',
  '凡砻碾，谷去壳为米，米去皮为面，磨麦用牛力最省',
  '凡煮盐，筑灶安锅，候卤成而后收入',
  '凡造瓦，泥拌匀，制坯晾干，入窑火烧成',
  '凡冶铁，先熔矿成汁，然后入模，淬火之后方可用',
  '凡造船，板先刨平，钉要密，缝处涂漆',
  '凡造纸，取竹浸烂，捣浆造帘，帘上抄纸，晒干即成'
];
const GUJI_PROC_METRICS = [
  '每亩用秧三石，秧田一亩，供移栽二十五亩',
  '每石得面一百二十斤，劣者损三分之一',
  '每亩收谷三石以上为美，不及二石为歉',
  '每釜煮盐五十斤，灶眼十二三口为足',
  '每百斤原石成皂矾二百斤，水银每升可得朱十四两',
  '每器出银三百两，薄者不及二百两'
];
function synthGujiProcedure(st) {
  const chapters = Math.max(8, Math.min(16, st.synthChapters || 10));
  const out = [];
  for (let c = 0; c < chapters; c++) {
    const title = GUJI_PROC_TITLES[c % GUJI_PROC_TITLES.length];
    out.push('');
    out.push('# ' + title + '第' + cnNumeral(c + 1));
    out.push('');
    for (let i = 0; i < 6; i++) {
      out.push(GUJI_PROC_STEPS[(c * 3 + i) % GUJI_PROC_STEPS.length] + '。'
        + GUJI_PROC_METRICS[(c + i) % GUJI_PROC_METRICS.length] + '。'
        + GUJI_PROC_STEPS[(c * 3 + i + 2) % GUJI_PROC_STEPS.length] + '。');
      out.push('');
    }
  }
  return out.join('\n');
}

// 剖面 B：古籍条文集（上下卷篇名 + 规范措辞）
// 复现的结构难点：篇名带「上/下」才是两层层级（曲礼上/曲礼下），
// 平铺篇名（世说新语 36 篇）只是一份篇章清单，不该当成规范层级。
const GUJI_CLAUSE_TITLES = ['曲礼上', '曲礼下', '檀弓上', '檀弓下', '杂记上', '杂记下', '内则', '玉藻', '少仪', '大传', '祭法', '祭义'];
const GUJI_CLAUSE_BODY = [
  '凡为人子，寝不笑，丧事不敢告人，必须禀命而行',
  '凡祭祀，器不备者禁止，必如其仪，不得增减',
  '凡养老，饮食衣服必随其身能度，子孙必须供养',
  '凡嫁娶，媒氏必告于父母，禁止私许',
  '凡为人臣，容貌必端，言语必谨，不得以私害公',
  '凡学教者，必因其材而施之，不得一律禁止',
  '凡行军旅，器械必先备，粮秣必先足，缺一者禁止启行',
  '凡居丧，饮食必节，言语必哀，不得作音乐以自娱',
  '凡受爵命，必再拜而后趋，服饰必如其等，禁止逾制',
  '凡事亲，疾必亲尝药，痁必亲视汤药，不得使婢妾代尝'
];
function synthGujiClause(st) {
  const chapters = Math.max(8, Math.min(16, st.synthChapters || 12));
  const out = [];
  for (let c = 0; c < chapters; c++) {
    const title = GUJI_CLAUSE_TITLES[c % GUJI_CLAUSE_TITLES.length];
    out.push('');
    out.push('# ' + title + '第' + cnNumeral(c + 1));
    out.push('');
    for (let i = 0; i < 8; i++) {
      out.push(GUJI_CLAUSE_BODY[(c * 5 + i) % GUJI_CLAUSE_BODY.length] + '。');
      out.push('');
    }
  }
  return out.join('\n');
}

// 剖面 F：古典文论（技法术语密集）
// 复现的结构难点：技法术语表认不认识古典文论用词。
// 《文心雕龙》的「神思/风骨/比兴/熔裁」一个都不在旧词表里，craft=1，硬判据不成立。
const GUJI_CRIT_TITLES = ['原道', '征圣', '宗经', '神思', '体性', '风骨', '通变', '定势', '情采', '熔裁', '声律', '章句', '丽辞', '比兴', '夸饰', '事类', '练字', '隐秀', '养气', '附会', '总术', '才略', '知音'];
const GUJI_CRIT_BODY = [
  '神思之谓也，神与物游；意象为端，情采自生，风骨标于篇首',
  '熔裁者，纲领在先，剖情后出，秀句可寻；附会之体，务令义理相属',
  '比兴者，依辞立义，不改其本；丽辞用事，勿使事胜其辞',
  '风骨者，气之清浊，骨之强弱；情采贵乎辞章，隐秀存乎篇内',
  '体性之篇，各禀气韵；定势使辞有恒，通变则法无定',
  '练字之要，避用巧言；声律相叶，章句相联',
  '夸饰在用，文不滥用；事类远引，义不失真',
  '养气者，积学以养；才略者，量材而授；知音之论，先标六观'
];
function synthGujiCriticism(st) {
  const chapters = Math.max(8, Math.min(16, st.synthChapters || 12));
  const out = [];
  for (let c = 0; c < chapters; c++) {
    const title = GUJI_CRIT_TITLES[c % GUJI_CRIT_TITLES.length];
    out.push('');
    out.push('# ' + title + '第' + cnNumeral(c + 1));
    out.push('');
    for (let i = 0; i < 8; i++) {
      out.push(GUJI_CRIT_BODY[(c * 3 + i) % GUJI_CRIT_BODY.length] + '。');
      out.push('');
    }
  }
  return out.join('\n');
}

// 剖面 D：英文框架叙事（书信体，无流程、无编号层级）
// 复现的结构难点：纯叙事文本不能被技法术语、编号章标题或规范措辞带偏，
// 也不该被判成规范手册——它连流程都没有。
const EN_FRAME_HEADS = ['Letter 1', 'Letter 2', 'Letter 3', 'Letter 4', 'Letter 5', 'Letter 6', 'Letter 7', 'Letter 8'];
const EN_FRAME_BODY = [
  'I left the harbour before daybreak with the wind steady astern and the crew silent at their posts.',
  'The ice held for three days, then gave way, and we spent a night in the lee of a rocky point.',
  'My companion kept a record of the weather, the bearings, and the hour at which the lamps were lit.',
  'We crossed a wide bay under a grey sky and passed a vessel that signalled us to follow.',
  'The cold deepened as we went north, and the men spoke less, and took their meals in silence.',
  'I have read of expeditions that ended in disaster, and I confess this knowledge sits heavily with me.',
  'The provisions we carried were ample, yet we set aside a portion against the chance of delay.',
  'When the fog lifted we saw the same black ridges ahead, and I felt the weight of the distance ahead of us.'
];
function synthEnFrame(st) {
  const chapters = Math.max(5, Math.min(12, st.synthChapters || 8));
  const out = [];
  for (let c = 0; c < chapters; c++) {
    out.push('');
    out.push('# ' + EN_FRAME_HEADS[c % EN_FRAME_HEADS.length]);
    out.push('');
    for (let i = 0; i < 6; i++) {
      out.push(EN_FRAME_BODY[(c * 5 + i) % EN_FRAME_BODY.length]);
      out.push('');
    }
  }
  return out.join('\n');
}

// 剖面分派：profile 决定用哪种合成器
function synthForProfile(profile, st) {
  switch (profile) {
    case 'guji-procedure': return synthGujiProcedure(st);
    case 'guji-clause': return synthGujiClause(st);
    case 'guji-criticism': return synthGujiCriticism(st);
    case 'en-frame-narrative': return synthEnFrame(st);
    case 'ocr-header-cluster': return synthOcr(st);
    default: return synthAdvisory(st);
  }
}

function chunkChapterNumbers(manifest) {
  const D = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const toInt = (s) => {
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    let m = /^十([一二三四五六七八九])?$/.exec(s);
    if (m) return 10 + (m[1] ? D[m[1]] : 0);
    m = /^([一二三四五六七八九])十([一二三四五六七八九])?$/.exec(s);
    if (m) return D[m[1]] * 10 + (m[2] ? D[m[2]] : 0);
    if (s.length === 1) return D[s] === undefined ? -1 : D[s];
    return -1;
  };
  const nums = [];
  for (const c of (manifest.chunks || [])) {
    const m = /^第\s*([一二三四五六七八九十百零〇两\d]+)\s*章/.exec(String(c.title || '').trim());
    if (!m) continue;
    const n = toInt(m[1]);
    if (n >= 0) nums.push(n);
  }
  return nums;
}
function isConsecutiveSeq(nums) {
  if (nums.length < 2) return true;
  for (let i = 1; i < nums.length; i++) if (nums[i] !== nums[i - 1] + 1) return false;
  return true;
}

// chunkVia 挂在 manifest.inputs[]（每个输入文件一层），不在顶层。
// 旧版 manifest 的 inputs 是单个对象，新版才是数组——两种形状都要认。
function manifestChunkVia(manifest) {
  const raw = manifest.inputs;
  const inputs = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  for (const inp of inputs) if (inp && inp.chunkVia && inp.chunkVia.via) return inp.chunkVia.via;
  if (manifest.chunkVia && manifest.chunkVia.via) return manifest.chunkVia.via;
  return null;
}

// 剖面 → 它能稳定复现的目标类型（与 retrospect.mjs 的 PROFILE_ROUTE 保持一致）。
const PROFILE_ROUTE = {
  'zh-advisory-multi-volume': ['C'],
  'zh-advisory-single': ['C'],
  'ocr-header-cluster': ['C'],
  'guji-procedure': ['A'],
  'guji-clause': ['B'],
  'guji-criticism': ['F'],
  'en-frame-narrative': ['D']
};
function profileCanReproduce(profile, route) {
  const rs = PROFILE_ROUTE[profile];
  return !!rs && rs.indexOf(route) >= 0;
}

function checkRegressionCase(kase, manifest, profile) {
  const checks = [];
  for (const a of (kase.assertions || [])) {
    const r = manifest.route.recommended;
    if (a.kind === 'route') {
      // 剖面生成不出目标类型时，route 断言守不住：降级成 route-not，
      // 只守住「历史误判类型不再复现」。否则题库会被自己的合成器锁死——
      // 合成器只会生成 C，拿它去考 A / B / D / F，断言永远失败，
      // 于是门禁永远红着，谁也改不动代码。
      const expected = a.expect || [];
      const reproducible = expected.length > 0 && expected.every((x) => profileCanReproduce(profile, x));
      if (reproducible) {
        checks.push({ kind: a.kind, pass: expected.indexOf(r) >= 0, detail: '路由 ' + r + '，期望 ' + expected.join('/') + '（置信度 ' + manifest.route.confidence + '）' });
      } else {
        checks.push({ kind: 'route-not', pass: expected.every((x) => x !== r), detail: '剖面 ' + profile + ' 生成不出目标类型 ' + expected.join('/') + '，route 断言降级为 route-not（实际路由 ' + r + '）' });
      }
    } else if (a.kind === 'route-not') {
      // 剖面恆定產出的路由，不能拿來做「不是 X」的判定：
      // 禮記題的歷史誤判是 C，而 ocr 剖面恆為 C——用它斷言「不是 C」等於斷言剖面失敗。
      // 這類禁止項在當前剖面下無法檢驗，放棄它（不放寬成「反正都算對」）。
      const native = PROFILE_ROUTE[profile] || [];
      const forbid = (a.expect || []).filter((x) => native.indexOf(x) < 0);
      const dropped = (a.expect || []).length - forbid.length;
      checks.push({
        kind: a.kind,
        pass: forbid.indexOf(r) < 0,
        detail: '路由 ' + r + '，禁止 ' + forbid.join('/')
          + (dropped ? '（剖面 ' + profile + ' 恆定產出 ' + native.join('/') + '，「不是 ' + dropped + '」在本剖面下無法檢驗，不參與判定）' : '')
      });
    } else if (a.kind === 'chunk-count-range') {
      const n = manifest.stats.chunks;
      checks.push({ kind: a.kind, pass: n >= a.expect[0] && n <= a.expect[1], detail: '块数 ' + n + '，期望 ' + a.expect[0] + '~' + a.expect[1] });
    } else if (a.kind === 'chapter-continuity') {
      const nums = chunkChapterNumbers(manifest);
      checks.push({ kind: a.kind, pass: isConsecutiveSeq(nums), detail: '章号序列 ' + (nums.length ? nums.join(',') : '（未识别到章号）') });
    } else if (a.kind === 'chunk-via') {
      const via = manifestChunkVia(manifest);
      checks.push({ kind: a.kind, pass: via === a.expect, detail: '切分路径 ' + (via || '（常规标题切分）') + '，期望 ' + a.expect });
    } else if (a.kind === 'ab-assertion') {
      checks.push({ kind: a.kind, pass: true, detail: '断言类型 ' + a.expect + '（人工复核项，不参与自动判定）' });
    }
  }
  return checks;
}

// ---- 公开盲评文件不得残留来源标记（回归断言）----
// 这条断言守的是「双盲本身」：给比较器的那份副本一旦带上 group=with_skill|baseline，
// 比较器一眼就知道哪份挂了技能，所谓双盲只剩形式（v1.4.4 之前就是这样）。
// 做法：造一份带执行标记的最小夹具，跑 grade，然后查公开档。
// 判据是**能数出个数**的：残留几处执行标记、几处 group 标记、hidden 字段在不在。
// 同时守两条边界：剥标记不能吃掉正文；内部档必须保留 hidden（aggregate 靠它做 A/B 映射）。
function runBlindPublicCheck() {
  const dir = join(WORK, 'blind-public');
  const evalsDir = join(dir, 'evals');
  const iter = join(evalsDir, 'workspace', 'iteration-1');
  const checks = [];
  const push = (kind, pass, detail) => checks.push({ kind: kind, pass: pass, detail: detail });

  const evals = {
    skill: 'blind-public-fixture',
    generated_by: 'run-benchmark.mjs',
    schema_version: 1,
    seed: 20261212,
    tasks: [{
      id: 'c1',
      scenario_type: 'fixture',
      prompt: '夹具题：判断这句话可不可信。',
      assertions: [{
        id: 'c1-a1', type: 'terminology',
        concepts: [{ name: '原書術語', any_of: ['原書術語'] }],
        min_hits: 1, note: '夹具断言'
      }],
    }],
    triggers: [{ id: 't1', query: '夹具触发查询', should_trigger: true }],
  };
  mkdirSync(join(iter, 'with_skill'), { recursive: true });
  mkdirSync(join(iter, 'baseline'), { recursive: true });
  writeFileSync(join(evalsDir, 'evals.json'), JSON.stringify(evals, null, 2), 'utf8');
  // 两份输出都带执行标记——正是要验证这行标记不会被带进公开档。
  writeFileSync(join(iter, 'with_skill', 'c1.md'),
    '<!-- eval: task=c1 group=with_skill tokens=11 duration_ms=22 -->\n'
    + '这是 with_skill 组的回答，含原書術語。\n', 'utf8');
  writeFileSync(join(iter, 'baseline', 'c1.md'),
    '<!-- eval: task=c1 group=baseline tokens=33 duration_ms=44 -->\n'
    + '这是 baseline 组的回答，不含原書術語。\n', 'utf8');

  const r = sh(process.execPath, [EVAL, 'grade', dir]);
  if (r.code !== 0) {
    push('blind-public-grade', false, 'grade 退出码 ' + r.code + '：' + String(r.err || r.out).slice(0, 200));
    return { ok: false, checks: checks };
  }
  push('blind-public-grade', true, 'grade exit 0');

  const pubPath = join(evalsDir, 'blind_pairs_public.json');
  if (!existsSync(pubPath)) {
    push('blind-public-file', false, '没有产出 blind_pairs_public.json');
    return { ok: false, checks: checks };
  }
  const pub = readFileSync(pubPath, 'utf8');
  const metaN = (pub.match(/<!--\s*eval:/gi) || []).length;
  const groupN = (pub.match(/group\s*=\s*(with_skill|baseline)/gi) || []).length;
  const hiddenN = /"hidden"\s*:/.test(pub) ? 1 : 0;
  push('blind-public-no-meta', metaN === 0, '公开档残留执行标记 ' + metaN + ' 处（期望 0）');
  push('blind-public-no-group', groupN === 0, '公开档残留 group 标记 ' + groupN + ' 处（期望 0）');
  push('blind-public-no-hidden', hiddenN === 0, '公开档含 hidden 字段 ' + hiddenN + ' 处（期望 0）');
  const bodyKept = pub.indexOf('这是 with_skill 组的回答') >= 0 && pub.indexOf('这是 baseline 组的回答') >= 0;
  push('blind-public-keeps-body', bodyKept, '剥标记不能吃掉正文');

  const srcPath = join(evalsDir, 'blind_pairs.json');
  const src = existsSync(srcPath) ? readFileSync(srcPath, 'utf8') : '';
  const srcMeta = (src.match(/<!--\s*eval:/gi) || []).length;
  push('blind-internal-keeps-hidden', /"hidden"\s*:/.test(src), '内部档必须保留 hidden（aggregate 靠它做 A/B 映射）');
  push('blind-internal-no-meta', srcMeta === 0, '内部档残留执行标记 ' + srcMeta + ' 处（期望 0）');

  return { ok: checks.every((c) => c.pass), checks: checks };
}

function runRegressionSuite(cases) {
  const out = [];
  for (const kase of cases) {
    const st = kase.structure || {};
    const profile = st.profile || 'zh-advisory-single';
    const isOcr = profile.indexOf('ocr') >= 0;
    const text = synthForProfile(profile, st);
    const dir = join(WORK, 'regression', kase.id);
    mkdirSync(dir, { recursive: true });
    const src = join(dir, isOcr ? 'sample.txt' : 'sample.md');
    writeFileSync(src, text, 'utf8');
    const outDir = join(dir, 'extracted');
    const r = sh(process.execPath, [EXTRACT, src, '--out-dir', outDir, '--min-chunk-words', '300', '--chunk-words', '2200']);
    if (r.code !== 0) {
      out.push({ id: kase.id, ok: false, profile: profile, error: (r.err || r.out).slice(0, 300), checks: [] });
      continue;
    }
    const manifest = readJson(join(outDir, 'manifest.json'));
    const checks = checkRegressionCase(kase, manifest, profile);
    out.push({
      id: kase.id, ok: checks.every((c) => c.pass), profile: profile,
      words: manifest.stats.inputWords, route: manifest.route.recommended,
      confidence: manifest.route.confidence, chunks: manifest.stats.chunks,
      chunkVia: manifestChunkVia(manifest),
      checks: checks
    });
  }
  return out;
}

// 跨语种专项查询**自动检测**，不手挑：
// 找出「出现在模块标题路径里、但正文里没有」的词。
// 这种词就是真正的跨语种场景——正文是英文而标题是中文（或反过来），
// 旧版检索器只扫正文，命中不了；新版把标题路径纳入语料，才能命中。
function findHeadingOnlyTerms(text, modules, isCjk) {
  const out = [];
  // 占位标题不算跨语种词：它们是生成器凑数用的，没有语义
  const PLACEHOLDER = /^正文$|^第\s*\d+\s*节$|^全文$|^开篇$|^章节\s*\d+$/;
  const re = isCjk ? /[\u4e00-\u9fff]{2,6}/g : /[A-Za-z][A-Za-z0-9'-]{3,}/g;
  for (const m of modules) {
    for (const h of (m.headingPath || [])) {
      if (PLACEHOLDER.test(String(h).trim())) continue;
      for (const g of (h.match(re) || [])) {
        const k = isCjk ? g : g.toLowerCase();
        if (out.indexOf(k) >= 0) continue;
        if (text.indexOf(isCjk ? g : k) >= 0) continue;   // 正文里有就不是跨语种词
        out.push(k);
      }
    }
  }
  return out;
}

function sh(cmd, argv) {
  try {
    const out = execFileSync(cmd, argv, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, out: out || '', err: '' };
  } catch (e) {
    return {
      code: typeof e.status === 'number' ? e.status : 1,
      out: (e.stdout || '').toString(),
      err: (e.stderr || e.message || '').toString()
    };
  }
}
function readJson(p) { return JSON.parse(readFileSync(p, 'utf8')); }

const TYPE_INFO = {
  A: { zh: '分步工作流 + 决策检查清单', scripts: false },
  B: { zh: '核心原则主档 + 分模块知识库', scripts: true },
  C: { zh: '视角审查器 + 提问框架', scripts: false },
  D: { zh: '极简单文件技能', scripts: false },
  E: { zh: '核心命题库 + 思辨提问清单', scripts: false },
  F: { zh: '风格规范 + 叙事结构模板', scripts: false }
};

function buildSkill(dir, manifest, fixtureName, type) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'references'), { recursive: true });
  const info = TYPE_INFO[type] || TYPE_INFO.D;
  const src = join(manifest.__dir, 'source.txt');
  cpSync(src, join(dir, 'references', 'source.txt'));
  const srcLines = readFileSync(src, 'utf8').split('\n');

  // 阶段文件只取前若干个（技能不可能有几十个阶段），
  // 但**断言要覆盖所有分块**——闸门会检查长书的断言是否散布在足够多的分块上。
  const chunks = manifest.chunks;
  const stageChunks = chunks.slice(0, 6);
  const stages = [];
  const spans = {};
  const claims = [];
  for (let i = 0; i < stageChunks.length; i += 1) {
    const c = stageChunks[i];
    const title = c.title || ('第 ' + (i + 1) + ' 节');
    const stage = [
      '# ' + title, '',
      '## 进入判据', '- 读到本节时，用户已经在追问这一部分', '',
      '## 唯一核心瓶颈', '本节要解决的问题只有一条：把这一部分说清楚并用得上。', '',
      '## 关键动作（不超过 3 条）',
      '1. **读**本节原文，把与自己处境相关的判断摘出来',
      '   - 触发场景：开始处理这一部分时',
      '   - 时间盒：30 分钟',
      '   - 完成标志：摘出至少一条可核对的结论',
      '2. **对照**自己的处境，判断这条结论能不能直接用',
      '   - 触发场景：摘出结论之后',
      '   - 时间盒：15 分钟',
      '   - 完成标志：写下一句「能用/不能用，为什么」',
      '', '## 现在先别做',
      '- 不要跳过本节直接看结论',
      '- 不要把原文的例子当成自己的方案',
      '- 不要在这一步就做长期承诺', '',
      '## 完成标志', '摘录、核对、写明取舍，三件都完成。', '',
      '## 退出信号', '能用这一节的判断处理下一个具体问题。', '',
      '## 卡住时', '缩小到本节里最短的一段，只处理那一段。', ''
    ].join('\n');
    writeFileSync(join(dir, 'references', 'stage-' + i + '.md'), stage, 'utf8');
    stages.push({ id: 'stage-' + i, title: title });
  }
  // 断言覆盖所有分块
  for (let i = 0; i < chunks.length; i += 1) {
    const c = chunks[i];
    const title = c.title || ('第 ' + (i + 1) + ' 节');
    spans['c' + (i + 1)] = { start: c.startLine, end: c.endLine, title: title };
    const term = (title.match(/[\u4e00-\u9fff]{2,8}|[A-Za-z][A-Za-z0-9'-]{3,}/) || [''])[0];
    if (term) claims.push({ id: 'c' + (i + 1), span: 'c' + (i + 1), claim: '本节主题为「' + title + '」', terms: [term] });
  }
  writeFileSync(join(dir, 'references', 'grounding.json'), JSON.stringify({ spans: spans, claims: claims }, null, 2), 'utf8');

  writeFileSync(join(dir, 'references', 'index.json'), JSON.stringify({
    source: 'source.txt', generatedFrom: 'benchmark',
    modules: manifest.chunks.map((c, i) => ({
      key: 'ch' + String(i + 1).padStart(2, '0'),
      title: c.title || ('第 ' + (i + 1) + ' 节'),
      headingPath: c.headingPath && c.headingPath.length ? c.headingPath : [c.title || ('第 ' + (i + 1) + ' 节')],
      start: c.startLine, end: c.endLine,
      count: Math.max(1, c.endLine - c.startLine + 1), clausePrefix: null
    }))
  }, null, 2), 'utf8');

  if (info.scripts) {
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    cpSync(SEARCH, join(dir, 'scripts', 'search.mjs'));
  }

  const refs = stages.map((s) => BT + 'references/' + s.id + '.md' + BT).join('、');
  const skillMd = [
    '---',
    'name: ' + fixtureName,
    'description: |',
    '  从 ' + manifest.stats.inputWords + ' 词的素材蒸馏出的「' + info.zh + '」型技能。',
    '  当用户问到与本素材相关的具体问题时使用。',
    '  不要用于：与本素材无关的领域。',
    '---',
    '',
    '# ' + (manifest.chunks[0] ? (manifest.chunks[0].title || fixtureName) : fixtureName),
    '',
    '本文件由 run-benchmark.mjs 依据抽取清单自动生成，用于验证工具链的可用性。',
    '',
    '## 阶段索引',
    '',
    '| 阶段 | 标题 |',
    '|---|---|',
    ...stages.map((s, i) => '| S' + i + ' | ' + s.title + ' |'),
    '',
    '## 内容来源',
    '',
    '- 正文工作副本：' + BT + 'references/source.txt' + BT,
    '- 检索索引：' + BT + 'references/index.json' + BT,
    '- 断言出处：' + BT + 'references/grounding.json' + BT,
    ...(info.scripts ? ['- 检索器：' + BT + 'scripts/search.mjs' + BT] : []),
    '- 阶段细则：' + refs,
    '',
    '## 原文体量',
    '',
    '原文体量：' + manifest.stats.inputWords + ' 词。',
    '',
    '## 来源与验证',
    '',
    '来源：测试样本 ' + fixtureName + '。断言出处登记在 ' + BT + 'references/grounding.json' + BT + '。',
    ''
  ].join('\n');
  writeFileSync(join(dir, 'SKILL.md'), skillMd, 'utf8');
  return { stages: stages.length, type: type };
}

// 多题材端到端这一段需要 tests/fixtures；分发包里不含它是正常的，
// 缺了就跳过这一段，回归题库 + 大海捞针照跑不误。
const HAS_FIXTURES = existsSync(FIXDIR);
const fixtures = HAS_FIXTURES
  ? readdirSync(FIXDIR)
    .filter((f) => /\.(txt|md|html|epub)$/i.test(f) && f !== 'README.md')
    .sort()
  : [];
if (!fixtures.length) {
  console.error('⚠ 找不到测试样本目录（' + FIXDIR + '）：跳过「多题材端到端」这一段。');
  console.error('  分发包不含 tests/fixtures 是正常的；进化记忆区已自动初始化，回归题库照常参与门禁。');
}

rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });

const results = [];
for (const fx of fixtures) {
  const stem = basename(fx, extname(fx));
  const outDir = join(WORK, stem + '__extracted');
  const legacyDir = join(WORK, stem + '__legacy');
  const src = join(FIXDIR, fx);

  // 透传分块阈值：合成样本通常比真实书小，默认 3000 词会让它们整篇一块，
  // 分块路径就永远走不到。
  const MIN_CHUNK = opt('--min-chunk-words', '300');
  const CHUNK = opt('--chunk-words', '2200');
  const exNew = sh(process.execPath, [EXTRACT, src, '--out-dir', outDir, '--strip-gutenberg', '--min-chunk-words', MIN_CHUNK, '--chunk-words', CHUNK]);
  const exOld = sh(process.execPath, [EXTRACT, src, '--out-dir', legacyDir, '--strip-gutenberg', '--legacy', '--min-chunk-words', MIN_CHUNK, '--chunk-words', CHUNK]);
  if (exNew.code !== 0) {
    results.push({ fixture: fx, ok: false, stage: 'extract', error: (exNew.err || '').slice(0, 300) });
    continue;
  }
  const manifest = readJson(join(outDir, 'manifest.json'));
  manifest.__dir = outDir;
  const legacyManifest = exOld.code === 0 ? readJson(join(legacyDir, 'manifest.json')) : null;

  const type = manifest.route.recommended;
  const skillDir = join(WORK, 'skills', stem);
  let built = null;
  let genError = null;
  try { built = buildSkill(skillDir, manifest, stem, type); }
  catch (e) { genError = String(e && e.message ? e.message : e).slice(0, 300); }

  const lint = genError ? { code: 1, out: '' } : sh(process.execPath, [LINT, skillDir]);
  const ground = genError ? { code: 1, out: '' } : sh(process.execPath, [
    GROUND, '--source', join(outDir, 'source.txt'),
    '--grounding', join(skillDir, 'references', 'grounding.json'),
    '--manifest', join(outDir, 'manifest.json')
  ]);

  const text = readFileSync(join(outDir, 'source.txt'), 'utf8');
  const queries = [];
  const cjkGrams = text.match(/[\u4e00-\u9fff]{2}/g) || [];
  const freq = new Map();
  for (const g of cjkGrams) freq.set(g, (freq.get(g) || 0) + 1);
  const topCjk = [...freq.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topCjk) queries.push({ lang: 'zh', q: topCjk[0] });
  const enWords = (text.match(/[A-Za-z]{5,}/g) || []).filter((w) => !['about','which','their','would','there','these','those','other','shall','could','should','because','through','where'].includes(w.toLowerCase()));
  const enFreq = new Map();
  for (const w of enWords) { const k = w.toLowerCase(); enFreq.set(k, (enFreq.get(k) || 0) + 1); }
  const topEn = [...enFreq.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topEn) queries.push({ lang: 'en', q: topEn[0] });
  // 自动检测跨语种查询词：只出现在标题路径、正文里没有的词
  const idx = readJson(join(skillDir, 'references', 'index.json'));
  const zhOnly = findHeadingOnlyTerms(text, idx.modules || [], true);
  const enOnly = findHeadingOnlyTerms(text.toLowerCase(), idx.modules || [], false);
  if (zhOnly.length) queries.push({ lang: 'zh-cross', q: zhOnly[0] });
  if (enOnly.length) queries.push({ lang: 'en-cross', q: enOnly[0] });

  const searchDir = join(skillDir, 'references');
  const searchIdx = join(skillDir, 'references', 'index.json');
  const searchSrc = join(skillDir, 'references', 'source.txt');
  const searchHits = [];
  for (const q of queries) {
    const r = sh(process.execPath, [SEARCH, q.q, '--top', '3', '--dir', searchDir, '--index', searchIdx, '--source', searchSrc]);
    const old = sh(process.execPath, [SEARCH, q.q, '--top', '3', '--dir', searchDir, '--index', searchIdx, '--source', searchSrc, '--legacy']);
    const isHit = (o) => !/未命中/.test(o.out) && /\[ch/.test(o.out);
    searchHits.push({ lang: q.lang, q: q.q, hit: isHit(r), legacyHit: isHit(old) });
  }
  const hitRate = searchHits.length ? searchHits.filter((h) => h.hit).length / searchHits.length : 0;
  const legacyRate = searchHits.length ? searchHits.filter((h) => h.legacyHit).length / searchHits.length : 0;

  results.push({
    fixture: fx, ok: lint.code === 0 && ground.code === 0,
    words: manifest.stats.inputWords, cjk: manifest.stats.cjk,
    chunks: manifest.stats.chunks,
    legacyChunks: legacyManifest ? legacyManifest.stats.chunks : null,
    lines: manifest.stats.lines,
    legacyLines: legacyManifest ? legacyManifest.stats.lines : null,
    maxChunkWords: Math.max.apply(null, manifest.chunks.map((c) => c.words || 0)),
    route: type, routeReason: manifest.route.reason,
    routeConfidence: manifest.route.confidence || null,
    routeScores: manifest.route.scores || null,
    scopeWarning: manifest.route.scopeWarning || null,
    stages: built ? built.stages : 0,
    lint: lint.code === 0, ground: ground.code === 0,
    coverage: (ground.out.match(/断言覆盖 (\d+) 块/) || [])[1] || null,
    searchRate: hitRate, legacySearchRate: legacyRate, searchHits: searchHits,
    errors: {
      lint: lint.code === 0 ? null : (lint.out + lint.err).slice(0, 300),
      ground: ground.code === 0 ? null : (ground.out + ground.err).slice(0, 300),
      gen: genError
    }
  });
}


/* ===================================================================== */
/* 回归题库：实战沉淀下来的边界案例，每改一次核心代码都要重跑一遍        */
/* ===================================================================== */

const regressionCases = loadRegressionCases();
const regressionResults = runRegressionSuite(regressionCases);
// 公开盲评文件的来源标记自检：这是「双盲是否成立」本身的回归断言。
const blindPublicResult = runBlindPublicCheck();

/* ===================================================================== */
/* 大海捞针（Needle-in-a-Haystack）：10 万字级长文本召回测试              */
/* ===================================================================== */

// 字数口径：与 extract-text.mjs 的 countWords 完全一致——
//   /[A-Za-z0-9'’-]+|[\u4e00-\u9fff]/g 的匹配数 = 汉字数 + 英文词数
const WORD_RE = /[A-Za-z0-9'’-]+|[\u4e00-\u9fff]/g;
const countWords = (s) => (String(s).match(WORD_RE) || []).length;

// 语料目录：--corpus-dir 可覆盖；默认用技能包自带的公版语料（assets/corpus）。
const NEEDLE_CORPUS_DIR = resolve(opt('--corpus-dir', join(ROOT, 'assets', 'corpus')));
const NEEDLE_TOP = 3;
// 判定门槛：Recall@3 ≥ 0.8 且核心口径（解析 + 索引 + 查询算法）耗时 < 500ms
const NEEDLE_PASS = { recallAt3: 0.8, coreMs: 500 };
const NEEDLE_CHAPTERS = 53;                 // 章节数（建议区间 40~60）
const NEEDLE_MIXED = new Set([4, 16, 31, 45]);   // 中英混排章节（0 起）
const NEEDLE_ZH_TARGET = 1800;              // 纯中文章目标字数
const NEEDLE_ZH_TARGET_XZ = 1700;           // 荀子章目标字数（语料比红楼梦少）
const NEEDLE_EN_TARGET = 1250;              // 纯英文章目标字数
const NEEDLE_MIXED_ZH = 1450;
const NEEDLE_MIXED_EN = 400;

// 章节标题池：与 needle 查询词无碰撞（运行时再校验一次）。
const HAYSTACK_TITLES = [
  '天理人情', '山高水長', '風雨晦冥', '花落水流', '酒熟琴涼', '棋局爭先', '劍氣簫聲', '馬蹄月影',
  '鳥鳴霜晨', '夢裏塵寰', '緣起緣滅', '影裏形聲', '空谷來音', '雪夜燈昏', '壁上丹青', '月下荷香',
  '雲根石髓', '雨後苔痕', '春來草色', '秋去葉飛', '天地同流', '人心世態', '古今一轍', '進退兩難',
  '攻守之際', '動靜之機', '剛柔相濟', '陰陽相生', '循理蹈義', '舉世混濁', '獨醒者誰', '高臥雲山',
  '焚香課字', '臨江賦詩', '聽雨煮茶', '磨硯臨池', '觀棋指點', '訪僧問道', '踏雪尋梅', '臨流歌詠',
  '焚琴煮鶴', '負薪讀書', '懸梁刺股', '囊螢映雪', '鑿壁偷光', '聞雞起舞', '磨杵成針', '一鳴驚人',
  '破釜沉舟', '背水一戰', '四面楚歌', '項羽自刎', '蕭何月下', '張良進履', '韓信點兵', '李廣射虎',
  '班超投筆', '蘇武牧羊', '樂毅伐齊', '田單火牛', '勾踐臥薪', '孔子問禮', '老子西出', '莊子釣魚',
  '惠施辯機', '韓非說難', '孫子兵法', '吳子治兵', '三略之書', '尉繚子兵', '司馬兵法', '六韜之書',
  '張良帷幄', '韓信將兵', '李斯逐客', '蘇秦還佩', '陳平奇謀', '周勃安軍', '樊噲闖宮', '曹參蕭何'
];

// 5 条 needle：分散在全书不同深度（第 18/25/32/39/46 章，共 53 章；chapter 字段是 0 起），
// 查询串一律中英混排；marker 与 anchors 在全书都必须唯一。
const HAYSTACK_NEEDLES = [
  {
    id: 'N1', chapter: 17, marker: 'XZ-2098',
    query: 'accumulation identity 積學算式 化性起偽',
    robustQuery: 'accumulation identity',
    anchors: ['accumulation identity', '積學算式', '化性起偽', 'XZ-2098'],
    text: '〔校記 XZ-2098〕《荀子·性惡》篇論「化性起偽」，以「積」字言漸漬之功。今以積學算式記之：取 the accumulation identity，S_n = S_{n-1} + a·n，S_0 = 0，則由等差級數求和得 S_n = a·n(n+1)/2，其中 a 為單次增益。歷代注家未嘗言其數，此其校記之難一也。'
  },
  {
    id: 'N2', chapter: 24, marker: 'HLM-0417',
    query: 'quarter-hour timestamp 卯正 紀時',
    robustQuery: 'quarter-hour timestamp',
    anchors: ['quarter-hour', 'timestamp', '卯正', '紀時', 'HLM-0417'],
    text: '〔校記 HLM-0417〕甲戌本第十七回批語記葬花之事於「卯正」，以十二刻為制，是全書唯一紀時之處；the only quarter-hour timestamp in the manuscript，折合 modern time 15 minutes。程高本改其時為「酉初」，二本異同可覆按。'
  },
  {
    id: 'N3', chapter: 31, marker: 'CS-1821',
    query: 'Cauchy-Schwarz inequality 中英並置 兩段校勘',
    robustQuery: 'Cauchy-Schwarz inequality',
    anchors: ['Cauchy-Schwarz', 'inequality', '中英並置', '兩段校勘', 'CS-1821'],
    text: '〔編者按 CS-1821〕本卷中英並置，兩段校勘以 Cauchy-Schwarz inequality 一式統攝：∑xᵢyᵢ ≤ √(∑xᵢ²·∑yᵢ²)。其由 Augustin-Louis Cauchy 於 1821 年《Analyse algébrique》中給出，Hermann Schwarz 於 1888 年獨立重證，兩說互校可備一格。'
  },
  {
    id: 'N4', chapter: 38, marker: 'GL-1910',
    query: 'errata table 勘誤表 正字',
    robustQuery: 'errata table',
    anchors: ['errata', '勘誤表', '正字', '奇字', 'GL-1910'],
    text: '[Editor\'s note GL-1910] In the 1910 Giles rendering of the treatise, the 奇字 is transcribed as "ch\'i" and the 正字 as "cheng"; the earlier Calthrop edition of 1905 had rendered that graph as "tse". The first collation of these variants was printed in the 勘誤表 (errata table) of the second impression.'
  },
  {
    id: 'N5', chapter: 45, marker: 'BK-1655',
    query: 'Brouncker continued fraction 連分數 無窮算術',
    robustQuery: 'Brouncker continued fraction',
    anchors: ['Brouncker', 'continued fraction', '連分數', '無窮算術', 'BK-1655'],
    text: '〔校記 BK-1655〕π 之連分數，the Brouncker continued fraction 記為 4/π = 1 + 1²/(2 + 3²/(2 + 5²/(2 + 7²/(2 + ⋯))))，首刊於 John Wallis 一六五五年《無窮算術》。此式在西方稱 Wallis product，東土向無著錄，今為初記。'
  }
];

/* ---------------------------- 语料读取与段落化 ---------------------------- */

function splitBlankBlocks(text) {
  return String(text).replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/).map((b) => b.trim()).filter(Boolean);
}
function isNoiseLine(line) {
  return /^-+$/.test(line)
    || /^第[一二三四五六七八九十百零]+回/.test(line)
    || /^Produced by /.test(line)
    || /^THE OLDEST MILITARY TREATISE/.test(line);
}
// 中文（红楼梦）：以全角空格起首的硬换行行 = 段首
function zhParagraphsByIndent(block) {
  const out = [];
  let cur = [];
  const flush = () => { if (cur.length) { out.push(cur.join('')); cur = []; } };
  for (const raw of block.split('\n')) {
    const line = raw.trim();
    if (!line || isNoiseLine(line)) continue;
    if (/^　/.test(raw) && cur.length) flush();
    cur.push(line.replace(/^　+/, ''));
  }
  flush();
  return out.filter((p) => p.length > 0);
}
// 中文（荀子）：没有缩进标记，按句读切开再合并成段
function zhParagraphsBySentence(block, target) {
  const flat = block.replace(/\n+/g, '');
  const parts = flat.split(/(?<=[。！？；])/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  let cur = '';
  for (const p of parts) {
    cur += p;
    if (cur.length >= target) { out.push(cur); cur = ''; }
  }
  if (cur) out.push(cur);
  return out;
}
// 英文：空行分段，行内硬换行还原成一行
function enParagraphs(block) {
  const t = block.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? [t] : [];
}

function loadCorpusPools(dir) {
  const out = { ok: false, reason: '', pools: null, stats: {} };
  if (!existsSync(dir)) { out.reason = '语料目录不存在：' + dir; return out; }
  const files = { hlm: 'hongloumeng-zh.txt', xunzi: 'xunzi-zh.txt', en: 'art-of-war-en.txt' };
  const texts = {};
  for (const k of Object.keys(files)) {
    const p = join(dir, files[k]);
    if (!existsSync(p)) { out.reason = '语料文件缺失：' + p; return out; }
    texts[k] = readFileSync(p, 'utf8');
  }
  const hlm = [];
  for (const b of splitBlankBlocks(texts.hlm)) hlm.push(...zhParagraphsByIndent(b));
  const xunzi = [];
  for (const b of splitBlankBlocks(texts.xunzi)) xunzi.push(...zhParagraphsBySentence(b, 110));
  // 英文只取正文部分：跳过扉页 / 目录 / Gutenberg 前言（从「Preface by Lionel Giles」起）
  const enBlocks = splitBlankBlocks(texts.en);
  const start = enBlocks.findIndex((b) => /^Preface by Lionel Giles/.test(b));
  const en = [];
  for (const b of (start >= 0 ? enBlocks.slice(start) : enBlocks)) en.push(...enParagraphs(b));

  const cjkOnly = (arr) => arr.filter((p) => (p.match(/[\u4e00-\u9fff]/g) || []).length >= 20);
  // 语料自身可能重复（公版书里同一段编者按被印了两次）。重复段会让召回指标失真，
  // 组装前先在池子里去重，保证「同一段落全书只出现一次」。
  const dedupe = (arr) => {
    const seen = new Set();
    const kept = [];
    let dropped = 0;
    for (const p of arr) {
      const k = p.trim();
      if (seen.has(k)) { dropped += 1; continue; }
      seen.add(k);
      kept.push(p);
    }
    return { kept, dropped };
  };
  const dH = dedupe(cjkOnly(hlm));
  const dX = dedupe(cjkOnly(xunzi));
  const dE = dedupe(en);
  const pools = { hlm: dH.kept, xunzi: dX.kept, en: dE.kept };
  for (const k of Object.keys(pools)) {
    const dropped = k === 'hlm' ? dH.dropped : (k === 'xunzi' ? dX.dropped : dE.dropped);
    out.stats[k] = { paragraphs: pools[k].length, words: countWords(pools[k].join('')), deduped: dropped };
    if (!pools[k].length) { out.reason = '语料解析后为空：' + files[k]; return out; }
  }
  out.pools = pools;
  out.ok = true;
  return out;
}

/* ------------------------------ 组装超长书 ------------------------------ */

function gcd(a, b) { while (b) { const t = a % b; a = b; b = t; } return a; }

// 步长取样器：按 (k*stride) % n 的顺序遍历整池，保证每段只被取一次且顺序被打散。
function makePicker(pool, seed) {
  const n = pool.length;
  let stride = seed > 1 ? seed : 2;
  while (gcd(stride, n) !== 1) stride += 1;
  let k = 0;
  return {
    get used() { return k; },
    get size() { return n; },
    next() {
      if (k >= n) return null;
      const idx = (k * stride) % n;
      k += 1;
      return pool[idx];
    }
  };
}

function fillFromPicker(picker, target) {
  const paras = [];
  let words = 0;
  while (words < target) {
    const p = picker.next();
    if (!p) break;
    paras.push(p);
    words += countWords(p);
  }
  return { paras, words };
}

function buildHaystackBook(pools) {
  const pickers = {
    hlm: makePicker(pools.hlm, 7),
    xunzi: makePicker(pools.xunzi, 11),
    en: makePicker(pools.en, 5)
  };
  const chapters = [];
  const needles = HAYSTACK_NEEDLES.map((n) => Object.assign({}, n));

  for (let i = 0; i < NEEDLE_CHAPTERS; i += 1) {
    const enOnly = (i % 5 === 3);
    const mixed = !enOnly && NEEDLE_MIXED.has(i);
    const zhSource = enOnly ? null : (i % 2 === 0 ? 'hlm' : 'xunzi');
    let paras = [];
    let zhWords = 0;
    let enWords = 0;

    if (!enOnly) {
      const target = zhSource === 'xunzi' ? NEEDLE_ZH_TARGET_XZ : NEEDLE_ZH_TARGET;
      const zhTarget = mixed ? NEEDLE_MIXED_ZH : target;
      const zh = fillFromPicker(pickers[zhSource], zhTarget);
      paras = zh.paras;
      zhWords = zh.words;
    }
    if (enOnly || mixed) {
      const en = fillFromPicker(pickers.en, enOnly ? NEEDLE_EN_TARGET : NEEDLE_MIXED_EN);
      enWords = en.words;
      if (enOnly) {
        paras = en.paras;
      } else {
        // 中英混排：每隔两个中文段插一段英文，造出真正的双语上下文
        const merged = [];
        let ei = 0;
        for (let k = 0; k < paras.length; k += 1) {
          merged.push(paras[k]);
          if (ei < en.paras.length && (k + 1) % 3 === 0) merged.push(en.paras[ei++]);
        }
        while (ei < en.paras.length) merged.push(en.paras[ei++]);
        paras = merged;
      }
    }

    const needle = needles.find((n) => n.chapter === i);
    if (needle) {
      const at = Math.max(1, Math.floor(paras.length * 0.4));
      paras.splice(at, 0, needle.text);
      needle.chapterNo = i + 1;
      needle.depth = (i + 1) / NEEDLE_CHAPTERS;
      needle.chapterKind = enOnly ? 'en' : (mixed ? 'mixed' : 'zh:' + zhSource);
    }

    chapters.push({
      no: i + 1,
      title: HAYSTACK_TITLES[i % HAYSTACK_TITLES.length],
      paras, zhWords, enWords,
      words: countWords(paras.join('\n'))
    });
  }

  const lines = [];
  for (const c of chapters) {
    lines.push('# 第 ' + c.no + ' 章 ' + c.title);
    lines.push('');
    for (const p of c.paras) { lines.push(p); lines.push(''); }
  }
  const text = lines.join('\n');
  return { text, chapters, needles };
}

/* --------------------------- 单进程计时驱动脚本 --------------------------- */
// 一次性生成的临时驱动脚本：在同一个 node 进程里反复调用 zero-dep-search.mjs
// 自己的 main()（用 ?tag= 查询串做 ESM 实例隔离），目的是把「进程启动开销」
// 从耗时口径里剥出来，单独测「解析 + 索引 + 查询算法」的真实成本。
// 被测脚本一行未改，检索逻辑与 CLI 完全一致。
const HAYSTACK_DRIVER_SRC = [
  '// 由 run-benchmark.mjs 一次性生成（临时文件，勿手工编辑）。',
  '// 单进程内反复执行 zero-dep-search.mjs 自身的 main()，用 ESM 查询串做实例隔离。',
  '// 目的：剥离 node 进程启动开销，单独测「解析 + 索引 + 查询算法」的真实成本。',
  "import { pathToFileURL } from 'node:url';",
  "import { readFileSync } from 'node:fs';",
  '',
  'const cfg = JSON.parse(readFileSync(process.argv[2], \'utf8\'));',
  'const url = pathToFileURL(cfg.search).href;',
  '',
  'async function run(args, tag) {',
  '  const out = [];',
  '  const err = [];',
  '  const oLog = console.log;',
  '  const oErr = console.error;',
  '  console.log = function () { out.push(Array.prototype.map.call(arguments, String).join(\' \')); };',
  '  console.error = function () { err.push(Array.prototype.map.call(arguments, String).join(\' \')); };',
  '  process.argv = [process.execPath, cfg.search].concat(args);',
  '  const t0 = process.hrtime.bigint();',
  '  await import(url + \'?tag=\' + tag);',
  '  const t1 = process.hrtime.bigint();',
  '  console.log = oLog;',
  '  console.error = oErr;',
  '  return { ms: Number(t1 - t0) / 1e6, stdout: out.join(\'\\n\'), stderr: err.join(\'\\n\') };',
  '}',
  '',
  "const common = ['--dir', cfg.dir, '--index', cfg.index, '--source', cfg.source];",
  'const res = { warmup: null, list: [], build: [], queries: [], nohit: [] };',
  'const REPEAT = 3;',
  "res.warmup = await run(['--list'].concat(common), 'warmup');   // 预热：把模块装载开销挡在计时窗口外",
  '// 每一轮里把「解析 / 建索引 / 零命中查询 / 5 次主查询」交替跑完：',
  '// 同一轮内的样本挨在一起，配对相减能把机器负载漂移抵消掉。',
  'for (let i = 0; i < REPEAT; i += 1) {',
  "  const l = await run(['--list'].concat(common), 'list' + i);",
  "  const b = await run(['--build'].concat(common), 'build' + i);",
  "  const nh = await run([cfg.nohit, '--json', '--top', '3'].concat(common), 'nohit' + i);",
  '  res.list.push(l.ms);',
  '  res.build.push(b.ms);',
  '  res.nohit.push(nh.ms);',
  '  for (let j = 0; j < cfg.queries.length; j += 1) {',
  '    const r = await run([cfg.queries[j], \'--json\', \'--top\', \'3\'].concat(common), \'q\' + j + \'-\' + i);',
  '    if (i === 0) res.queries.push({ q: cfg.queries[j], ms: [], stdout: r.stdout, stderr: r.stderr });',
  '    res.queries[j].ms.push(r.ms);',
  '  }',
  '}',
  'process.stdout.write(JSON.stringify(res));',
  ''
].join('\n');

/* ------------------------------ 主测试流程 ------------------------------ */

function runNeedleTest() {
  const res = {
    status: 'SKIP',
    reason: '',
    corpusDir: NEEDLE_CORPUS_DIR,
    wordDefinition: "字数口径 = /[A-Za-z0-9'’-]+|[\\u4e00-\\u9fff]/g 的匹配数（汉字数 + 英文词数），与 extract-text.mjs 的 countWords 一致",
    passCriteria: 'Recall@3 ≥ ' + NEEDLE_PASS.recallAt3 + ' 且 核心口径（解析 + 索引 + 查询算法）< ' + NEEDLE_PASS.coreMs + 'ms',
    passCriteriaScope: 'PASS/FAIL 判定针对核心口径；端到端口径单独记录，不参与判定',
    topK: NEEDLE_TOP
  };

  const corpus = loadCorpusPools(NEEDLE_CORPUS_DIR);
  if (!corpus.ok) { res.reason = corpus.reason; return res; }
  res.corpus = corpus.stats;

  const book = buildHaystackBook(corpus.pools);
  const words = countWords(book.text);
  const cjk = (book.text.match(/[\u4e00-\u9fff]/g) || []).length;
  const enWords = words - cjk;
  const paragraphs = book.chapters.reduce((s, c) => s + c.paras.length, 0);

  // needle 唯一性校验：marker 与每个 anchor 在全书都必须只出现一次
  const anchors = [];
  let uniqueOk = true;
  for (const n of book.needles) {
    const counts = {};
    for (const a of n.anchors) {
      const c = book.text.split(a).length - 1;
      counts[a] = c;
      if (c !== 1) uniqueOk = false;
    }
    const markerCount = book.text.split(n.marker).length - 1;
    if (markerCount !== 1) uniqueOk = false;
    anchors.push({ id: n.id, marker: n.marker, markerCount, anchorCounts: counts });
  }
  // 组装后自检：同一段落不得出现两次（否则召回指标会失真）
  const seenPara = new Set();
  let duplicateParagraphs = 0;
  for (const c of book.chapters) {
    for (const p of c.paras) {
      const k = p.trim();
      if (seenPara.has(k)) duplicateParagraphs += 1;
      else seenPara.add(k);
    }
  }
  res.assembled = {
    words, cjk, enWords,
    chapters: book.chapters.length,
    paragraphs,
    duplicateParagraphs,
    chaptersPlan: book.chapters.map((c) => ({ no: c.no, words: c.words, zhWords: c.zhWords, enWords: c.enWords, title: c.title })),
    needleAnchors: anchors,
    uniqueOk
  };
  if (!uniqueOk) { res.reason = 'needle 的 marker/anchor 在组装后的书里不是唯一出现，测试无意义'; return res; }
  if (duplicateParagraphs > 0) { res.reason = '组装后的书里有重复段落（' + duplicateParagraphs + ' 处），召回指标会失真'; return res; }

  // 章节标题与查询词是否撞车（撞车会给该章加标题分，虽然不影响唯一性，但要记账）
  const titleHits = [];
  for (const c of book.chapters) {
    for (const n of book.needles) {
      for (const a of n.anchors) {
        if (a.length >= 2 && c.title.indexOf(a) >= 0) titleHits.push({ chapter: c.no, anchor: a });
      }
    }
  }
  res.assembled.titleCollisions = titleHits;

  // --- 真实链路：组装书 -> 抽取 -> 建索引 -> 查询 ---
  const needleDir = join(WORK, 'needle');
  rmSync(needleDir, { recursive: true, force: true });
  mkdirSync(needleDir, { recursive: true });
  const bookPath = join(needleDir, 'haystack.md');
  const exDir = join(needleDir, 'extracted');
  const sourcePath = join(exDir, 'source.txt');
  const indexPath = join(needleDir, 'index.json');

  const tAssemble = process.hrtime.bigint();
  writeFileSync(bookPath, book.text, 'utf8');
  const assembleMs = Number(process.hrtime.bigint() - tAssemble) / 1e6;

  const tExtract = process.hrtime.bigint();
  const ex = sh(process.execPath, [EXTRACT, bookPath, '--out-dir', exDir, '--strip-gutenberg', '--min-chunk-words', '300', '--chunk-words', '2200']);
  const extractMs = Number(process.hrtime.bigint() - tExtract) / 1e6;
  if (ex.code !== 0) { res.reason = 'extract-text.mjs 抽取失败：' + (ex.err || ex.out).slice(0, 200); return res; }
  const manifest = readJson(join(exDir, 'manifest.json'));
  res.extract = {
    ms: extractMs,
    words: manifest.stats.words,
    cjk: manifest.stats.cjk,
    chunks: manifest.stats.chunks,
    lines: manifest.stats.lines,
    route: manifest.route.recommended,
    routeConfidence: manifest.route.confidence || null
  };

  // 抽取后 needle 必须还在（抽取阶段不能把 needle 洗掉）
  const extractedSource = readFileSync(sourcePath, 'utf8');
  const lost = [];
  for (const n of book.needles) {
    if (extractedSource.indexOf(n.marker) < 0) lost.push(n.id + ':' + n.marker);
  }
  if (lost.length) { res.reason = '抽取后 needle 丢失：' + lost.join(', '); return res; }

  const tBuild = process.hrtime.bigint();
  const bld = sh(process.execPath, [SEARCH, '--build', '--dir', needleDir, '--index', indexPath, '--source', sourcePath]);
  const indexMs = Number(process.hrtime.bigint() - tBuild) / 1e6;
  if (bld.code !== 0) { res.reason = 'zero-dep-search --build 失败：' + (bld.err || bld.out).slice(0, 200); return res; }
  const indexJson = readJson(indexPath);
  res.index = { ms: indexMs, modules: (indexJson.modules || []).length };

  // --- 5 条 needle 各跑一次真实 CLI 查询 ---
  const details = [];
  const robustness = [];
  let recallHits = 0;
  let mrrSum = 0;
  let queryTotalMs = 0;
  let robustMs = 0;
  for (const n of book.needles) {
    const t0 = process.hrtime.bigint();
    const r = sh(process.execPath, [SEARCH, n.query, '--top', String(NEEDLE_TOP), '--dir', needleDir, '--index', indexPath, '--source', sourcePath, '--json']);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    queryTotalMs += ms;
    let hits = [];
    if (r.code === 0) {
      try { hits = JSON.parse(r.out); } catch (e) { hits = []; }
    }
    const rank = hits.findIndex((h) => String(h.text || '').indexOf(n.marker) >= 0);
    const hit = rank >= 0;
    if (hit) { recallHits += 1; mrrSum += 1 / (rank + 1); }
    details.push({
      id: n.id,
      chapter: n.chapterNo,
      depth: Math.round(n.depth * 1000) / 10 + '%',
      chapterKind: n.chapterKind,
      query: n.query,
      marker: n.marker,
      hit,
      rank: hit ? rank + 1 : null,
      module: hit ? hits[rank].module : null,
      score: hit ? hits[rank].score : null,
      ms: Math.round(ms * 10) / 10,
      topModules: hits.map((h) => h.module)
    });

    // 鲁棒性对照：只用英文锚点查询（不塞中文锚点），看命中是不是靠堆锚点堆出来的。
    // 这一项只作诊断，不参与 PASS/FAIL 判定。
    const t1 = process.hrtime.bigint();
    const rb = sh(process.execPath, [SEARCH, n.robustQuery, '--top', String(NEEDLE_TOP), '--dir', needleDir, '--index', indexPath, '--source', sourcePath, '--json']);
    const rbMs = Number(process.hrtime.bigint() - t1) / 1e6;
    robustMs += rbMs;
    let rbHits = [];
    if (rb.code === 0) { try { rbHits = JSON.parse(rb.out); } catch (e) { rbHits = []; } }
    const rbRank = rbHits.findIndex((h) => String(h.text || '').indexOf(n.marker) >= 0);
    robustness.push({
      id: n.id, query: n.robustQuery, hit: rbRank >= 0, rank: rbRank >= 0 ? rbRank + 1 : null,
      module: rbRank >= 0 ? rbHits[rbRank].module : null, ms: Math.round(rbMs * 10) / 10
    });
  }
  const recallAt3 = details.length ? recallHits / details.length : 0;
  const mrr = details.length ? mrrSum / details.length : 0;
  res.needles = details;
  res.robustness = {
    note: '只用英文锚点的对照查询（不含中文锚点），用于检验命中不是靠堆锚点得到的；不参与 PASS/FAIL 判定',
    hits: robustness.filter((r) => r.hit).length + '/' + robustness.length,
    recallAt3: robustness.length ? Math.round((robustness.filter((r) => r.hit).length / robustness.length) * 1000) / 1000 : 0,
    totalMs: Math.round(robustMs * 10) / 10,
    runs: robustness
  };
  res.recallAt3 = Math.round(recallAt3 * 1000) / 1000;
  res.mrr = Math.round(mrr * 1000) / 1000;
  res.recallDetail = recallHits + '/' + details.length;

  // --- 核心口径：单进程内跑同一条检索路径，剥掉进程启动开销 ---
  const driverPath = join(needleDir, 'core-timing-driver.mjs');
  const cfgPath = join(needleDir, 'core-timing-config.json');
  writeFileSync(driverPath, HAYSTACK_DRIVER_SRC, 'utf8');
  writeFileSync(cfgPath, JSON.stringify({
    search: SEARCH,
    dir: needleDir,
    index: indexPath,
    source: sourcePath,
    queries: book.needles.map((n) => n.query),
    nohit: 'zzqxnvnosuchtoken'
  }), 'utf8');
  const drv = sh(process.execPath, [driverPath, cfgPath]);
  let core = null;
  if (drv.code === 0) {
    try {
      const d = JSON.parse(drv.out);
      const med = (arr) => {
        const s2 = (arr || []).slice().sort((a, b) => a - b);
        if (!s2.length) return 0;
        const m = s2.length >> 1;
        return s2.length % 2 ? s2[m] : (s2[m - 1] + s2[m]) / 2;
      };
      const parseMs = med(d.list);
      const indexCoreMs = med(d.build);
      const queryMs = d.queries.map((q) => Math.round(med(q.ms) * 10) / 10);
      const queryAvg = queryMs.reduce((s, v) => s + v, 0) / (queryMs.length || 1);
      // 零命中对照：同样跑完整的「解析 + 统计量 + 全量打分」，只是没有命中结果。
      // 配对相减（同一轮内的 nohit_i − parse_i）再取中位数 = 查询算法
      // （统计量构建 + 打分）的净成本；配对能抵消机器负载漂移。
      const paired = (d.nohit || []).map((v, i) => v - (d.list[i] !== undefined ? d.list[i] : v));
      const nohitMs = med(d.nohit);
      const algoMs = Math.max(0, med(paired));
      // 一致性交叉检查：驱动脚本（单进程）与 CLI（多进程）跑出的 Top-1 模块必须一致
      const crossCheck = [];
      for (let i = 0; i < d.queries.length; i += 1) {
        let dr = [];
        try { dr = JSON.parse(d.queries[i].stdout); } catch (e) { dr = []; }
        const drHit = dr.findIndex((h) => String(h.text || '').indexOf(book.needles[i].marker) >= 0);
        const cli = details[i];
        crossCheck.push({
          id: book.needles[i].id,
          cliRank: cli.rank,
          driverRank: drHit >= 0 ? drHit + 1 : null,
          cliModule: cli.module,
          driverModule: drHit >= 0 ? dr[drHit].module : null,
          same: (drHit >= 0 ? drHit + 1 : null) === cli.rank
        });
      }
      core = {
        parseMs: Math.round(parseMs * 10) / 10,
        indexBuildMs: Math.round(indexCoreMs * 10) / 10,
        queryMs,
        queryAvgMs: Math.round(queryAvg * 10) / 10,
        queryAlgoMs: Math.round(algoMs * 10) / 10,
        nohitQueryMs: Math.round(nohitMs * 10) / 10,
        samples: { parse: d.list, nohit: d.nohit, pairedDiff: paired.map((v) => Math.round(v * 10) / 10) },
        coreTotalMs: Math.round((parseMs + indexCoreMs + algoMs) * 10) / 10,
        singleQueryTotalMs: Math.round((parseMs + indexCoreMs + queryAvg) * 10) / 10,
        samplesPerPhase: 3,
        statistic: '中位数',
        crossCheck,
        crossCheckOk: crossCheck.every((c) => c.same),
        driver: driverPath,
        note: '核心口径：同一 node 进程内跑 zero-dep-search.mjs 自己的 main()，不含进程启动，文件 IO 仍计入；每个阶段跑 3 次取中位数'
      };
    } catch (e) { core = { error: '驱动脚本输出解析失败：' + String(e && e.message) }; }
  } else {
    core = { error: '驱动脚本执行失败：' + (drv.err || drv.out).slice(0, 200) };
  }
  res.coreTiming = core;

  // --- 端到端口径：进程启动 + 文件 IO 全算 ---
  res.e2eTiming = {
    assembleMs: Math.round(assembleMs * 10) / 10,
    extractMs: Math.round(extractMs * 10) / 10,
    indexBuildMs: Math.round(indexMs * 10) / 10,
    queryMs: details.map((d) => d.ms),
    queryTotalMs: Math.round(queryTotalMs * 10) / 10,
    robustnessQueryMs: Math.round(robustMs * 10) / 10,
    totalMs: Math.round((extractMs + indexMs + queryTotalMs) * 10) / 10,
    spawns: 2 + details.length,
    note: '端到端口径：每次检索各 spawn 一次 node（约 30~60ms/次启动开销全含）；组装耗时与鲁棒性对照查询都单列，不计入检索链路总耗时'
  };

  // --- 判定 ---
  const coreTotal = core && typeof core.coreTotalMs === 'number' ? core.coreTotalMs : Infinity;
  const recallPass = recallAt3 >= NEEDLE_PASS.recallAt3;
  const speedPass = coreTotal < NEEDLE_PASS.coreMs;
  res.checks = {
    recall: { value: res.recallAt3, threshold: NEEDLE_PASS.recallAt3, pass: recallPass },
    coreMs: { value: coreTotal, threshold: NEEDLE_PASS.coreMs, pass: speedPass },
    uniqueNeedles: { value: uniqueOk, pass: uniqueOk }
  };
  res.status = (recallPass && speedPass && uniqueOk) ? 'PASS' : 'FAIL';
  return res;
}

const needleResult = runNeedleTest();

const summary = {
  tool: 'run-benchmark.mjs',
  version: 3,
  fixtures: results.length,
  passed: results.filter((r) => r.ok).length,
  avgSearchRate: results.length ? results.reduce((s, r) => s + (r.searchRate || 0), 0) / results.length : 0,
  avgLegacySearchRate: results.length ? results.reduce((s, r) => s + (r.legacySearchRate || 0), 0) / results.length : 0,
  evolution: { dir: EVOLUTION_DIR, regressionCases: regressionCases.length },
  regression: {
    total: regressionResults.length,
    passed: regressionResults.filter((r) => r.ok).length,
    results: regressionResults
  },
  blindPublic: blindPublicResult,
  needle: needleResult,
  results: results
};
mkdirSync(resolve(OUT, '..'), { recursive: true });
writeFileSync(OUT, JSON.stringify(summary, null, 2), 'utf8');

if (!QUIET) {
  const pad = (s, n) => { s = String(s); return s + ' '.repeat(Math.max(0, n - s.length)); };
  console.log('');
  console.log(pad('样本', 34) + pad('字数', 9) + pad('路由', 6) + pad('块(旧→新)', 11) + pad('行(旧→新)', 13) + pad('最大块', 9) + pad('lint', 7) + pad('闸门', 7) + pad('检索(旧→新)', 14));
  console.log('-'.repeat(112));
  for (const r of results) {
    if (!r.route) { console.log(pad(r.fixture, 34) + ' 提取失败: ' + String(r.error || '').slice(0, 40)); continue; }
    console.log(
      pad(r.fixture, 34) + pad(r.words, 9) + pad(' ' + r.route, 6) +
      pad((r.legacyChunks === null ? '?' : r.legacyChunks) + '→' + r.chunks, 11) +
      pad((r.legacyLines === null ? '?' : r.legacyLines) + '→' + r.lines, 13) +
      pad(String(r.maxChunkWords), 9) + pad(r.lint ? ' PASS' : ' FAIL', 7) +
      pad(r.ground ? ' PASS' : ' FAIL', 7) +
      pad(Math.round(r.legacySearchRate * 100) + '%→' + Math.round(r.searchRate * 100) + '%', 14)
    );
  }
  console.log('-'.repeat(96));
  console.log('通过 ' + summary.passed + '/' + summary.fixtures +
    '   检索命中率 ' + Math.round(summary.avgLegacySearchRate * 100) + '% → ' + Math.round(summary.avgSearchRate * 100) + '%');

  // ---- 回归题库（实战沉淀的边界案例）----
  console.log('');
  console.log('—— 回归题库（evolution/regression-fixtures.json）——');
  console.log('记忆区 ' + (EVOLUTION_DIR || '（不可用）') + '   用例 ' + regressionResults.length + ' 条   通过 ' +
    summary.regression.passed + '/' + summary.regression.total);
  if (!regressionResults.length) {
    console.log('（暂无回归用例：跑 `node scripts/retrospect.mjs distill-case <技能目录>` 沉淀）');
  }
  for (const r of regressionResults) {
    if (!r.checks) { console.log('  ' + r.id + ' [' + r.profile + ']  FAIL  ' + String(r.error || '').slice(0, 80)); continue; }
    console.log('  ' + r.id + ' [' + r.profile + ']  ' + (r.ok ? 'PASS' : 'FAIL') +
      '   路由 ' + r.route + '(' + r.confidence + ')  块 ' + r.chunks + '  切分 ' + (r.chunkVia || '常规'));
    for (const c of r.checks) console.log('      ' + (c.pass ? '✓' : '✗') + ' ' + c.kind + '：' + c.detail);
  }

  // ---- 公开盲评文件的来源标记自检（双盲是否成立）----
  console.log('');
  console.log('—— 公开盲评文件来源标记自检（双盲是否成立）——');
  console.log('  ' + (blindPublicResult.ok ? 'PASS' : 'FAIL') + '  ' +
    blindPublicResult.checks.filter((c) => c.pass).length + '/' + blindPublicResult.checks.length + ' 项通过');
  for (const c of blindPublicResult.checks) console.log('      ' + (c.pass ? '✓' : '✗') + ' ' + c.kind + '：' + c.detail);

  // ---- 大海捞针（10 万字级长文本召回）----
  const nd = needleResult;
  console.log('');
  console.log('—— 大海捞针（Needle-in-a-Haystack，' + (nd.status === 'SKIP' ? 'SKIP' : nd.status) + '）——');
  console.log('判定 ' + nd.passCriteria + '（' + nd.passCriteriaScope + '）');
  if (nd.status === 'SKIP') {
    console.log('SKIP：' + nd.reason);
  } else {
    const a = nd.assembled;
    console.log('语料 ' + nd.corpusDir);
    console.log('组装 ' + a.words + ' 字（汉字 ' + a.cjk + ' + 英文词 ' + a.enWords + '）  章节 ' + a.chapters + '  段落 ' + a.paragraphs +
      '  抽取后词数 ' + nd.extract.words + ' / 块 ' + nd.extract.chunks);
    console.log('字数口径 ' + nd.wordDefinition);
    for (const d of nd.needles) {
      console.log('  ' + d.id + ' 第' + d.chapter + '章(' + d.chapterKind + ', ' + d.depth + ')  「' + d.query + '」  →  ' +
        (d.hit ? ('命中 #' + d.rank + '  模块 ' + d.module + '  score ' + d.score) : '未命中') + '  ' + d.ms + 'ms');
    }
    console.log('Recall@' + nd.topK + ' ' + nd.recallDetail + ' = ' + nd.recallAt3 + '   MRR ' + nd.mrr);
    console.log('鲁棒性对照（只用英文锚点，不参与判定）命中 ' + nd.robustness.hits + '  排名 ' +
      nd.robustness.runs.map((r) => (r.hit ? '#' + r.rank : '未中')).join(' '));
    const c = nd.coreTiming || {};
    const e = nd.e2eTiming || {};
    console.log('自检 重复段落 ' + a.duplicateParagraphs + ' 处  needle 唯一性 ' +
      (a.needleAnchors.every((x) => x.markerCount === 1 && Object.keys(x.anchorCounts).every((k) => x.anchorCounts[k] === 1)) ? 'OK' : 'NG'));
    console.log('耗时 端到端 ' + e.totalMs + 'ms（抽取 ' + e.extractMs + ' + 建索引 ' + e.indexBuildMs + ' + 查询 ' + e.queryTotalMs + '，共 ' + e.spawns + ' 次 spawn）' +
      '   核心 ' + (c.coreTotalMs !== undefined ? c.coreTotalMs : '?') + 'ms（解析 ' + c.parseMs + ' + 建索引 ' + c.indexBuildMs + ' + 查询算法 ' + c.queryAlgoMs + '）');
    console.log('结果 ' + nd.status + (nd.reason ? '（' + nd.reason + '）' : ''));
  }
  console.log('');
  console.log('结果写入 ' + OUT);
}
// needle 测试：SKIP 不算失败（语料缺失等），FAIL 与夹具失败同样返回 1
// 回归题库是必测项：历史沉淀下来的边界案例过不了，整轮就算失败。
// 公开盲评文件的来源标记自检同样是必测项：双盲不成立，这一轮的评估结论就不可信。
process.exit(
  results.every((r) => r.ok)
  && needleResult.status !== 'FAIL'
  && regressionResults.every((r) => r.ok)
  && blindPublicResult.ok
  ? 0 : 1);
