#!/usr/bin/env node
// ============================================================================
// eval-skill.mjs —— 交付技能 A/B 实测与基准评估引擎
// ============================================================================
// 用法：
//   node scripts/eval-skill.mjs init <skill-dir> [--seed N] [--spec file.json]
//   node scripts/eval-skill.mjs grade <skill-dir>
//   node scripts/eval-skill.mjs aggregate <skill-dir>
//
// 设计对齐 Anthropic 官方 skill-creator 的评估规范：
//   · With-Skill vs Baseline 双组隔离对照
//   · 确定性断言评分（术语覆盖 / 结构纪律 / 禁忌行为）
//   · 触发精准度测试（正样本 + near-miss 干扰项）
//   · 双盲比较器（打乱顺序、隐藏来源标签）
//   · 量化基准报告（benchmark.json + EVAL-REPORT.md）
//
// 约束：100% 纯 Node.js 内建模块，零第三方依赖，零安装步骤。
// 协议细则见 references/ab-eval-protocol.md。
// ============================================================================

import {
  readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync,
} from 'node:fs';
import { join, resolve, basename, extname, relative } from 'node:path';

// ============================ 通用工具 ============================
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k, dflt) => {
  const i = args.indexOf(k);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : dflt;
};

function readJson(p, fallback) {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { return fallback; }
}
function writeJson(p, obj) {
  mkdirSync(resolve(p, '..'), { recursive: true });
  writeFileSync(p, JSON.stringify(obj, null, 2), 'utf8');
}
function writeText(p, s) {
  mkdirSync(resolve(p, '..'), { recursive: true });
  writeFileSync(p, s, 'utf8');
}
function walk(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else acc.push(p);
  }
  return acc;
}
// 确定性伪随机（mulberry32）：同一个 seed 必须给出同一个打乱顺序，
// 否则每次重跑 benchmark 都对不上，无法做「改一处、跑一轮」的对比。
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
const cjkCount = (s) => (String(s || '').match(/[\u4e00-\u9fff]/g) || []).length;
const latinAcronym = (s) => /^[A-Z][A-Z0-9]{1,9}$/.test(String(s || '').trim());
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);

// ============================ 术语采集 ============================
// 断言要抓的是「原书专属术语」，不是「诊断」「沟通」这种谁都会写的通用词。
// 术语来源按可信度排序：index.json（结构化索引）> references 正文 > SKILL.md。
function harvestTerms(skillDir) {
  const found = [];
  const clean = (raw) => String(raw || '')
    .replace(/^[\s`*「」"'《》()（）\[\]]+/, '')
    .replace(/[\s`*「」"'《》()（）\[\]]+$/, '')
    .replace(/^\d+(?:\.\d+)*[.、)）]?\s*/, '')          // 去掉 "1.1 " 这类编号
    .trim();
  const push = (raw, weight, origin) => {
    let s = clean(raw);
    if (!s) return;
    // 括号说明单独成一条别名：「过程咨询模型（PC 模型）」→「过程咨询模型」+「PC 模型」
    const br = /[（(]/.exec(s);
    if (br) {
      const alias = s.slice(br.index + 1).replace(/[)）]\s*$/, '').trim();
      s = s.slice(0, br.index).trim();
      if (alias && alias.length >= 2 && alias.length <= 14 && !/[，。？！；：]/.test(alias)
        && !/[×\/／]/.test(alias)) {
        push(alias, weight - 1, origin);
      }
    }
    if (!s || s.length < 2 || s.length > 14) return;      // 模型名不会很长
    if (!/[A-Za-z\u4e00-\u9fff]/.test(s)) return;
    if (/[，。？！；：]/.test(s)) return;                   // 带句读的是句子，不是术语
    const hit = found.find((x) => x.term === s);
    if (hit) { if (weight > hit.weight) { hit.weight = weight; hit.origin = origin; } return; }
    found.push({ term: s, weight: weight, origin: origin });
  };

  // 1) references/index.json：只取模块标题与最末级标题路径，编号剥掉
  const idxPath = join(skillDir, 'references', 'index.json');
  if (existsSync(idxPath)) {
    const idx = readJson(idxPath, null);
    const mods = idx && Array.isArray(idx.modules) ? idx.modules : [];
    for (const m of mods) {
      push(m.title, 12, 'index.json');
      const hp = Array.isArray(m.headingPath) && m.headingPath.length ? m.headingPath[m.headingPath.length - 1] : '';
      push(hp, 12, 'index.json');
    }
  }

  // 2) md 正文：粗体、`反引号`、「引号」、标题
  const mdFiles = walk(skillDir).filter((p) => extname(p).toLowerCase() === '.md');
  const freq = new Map();
  for (const f of mdFiles) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\*\*([^*\n]{2,20})\*\*/g)) {
      const t = clean(m[1]);
      freq.set(t, (freq.get(t) || 0) + 1);
    }
  }
  for (const f of mdFiles) {
    const src = readFileSync(f, 'utf8');
    const origin = f.includes('SKILL.md') ? 'SKILL.md' : relative(skillDir, f).replace(/\\/g, '/');
    for (const m of src.matchAll(/\*\*([^*\n]{2,20})\*\*/g)) push(m[1], 7, origin);
    for (const m of src.matchAll(/`([^`\n]{2,20})`/g)) push(m[1], 5, origin);
    for (const m of src.matchAll(/「([^」\n]{2,20})」/g)) push(m[1], 5, origin);
    for (const m of src.matchAll(/^#{1,4}\s+(.{2,30})$/gm)) push(m[1], 6, origin);
  }
  for (const [t, n] of freq) {
    const hit = found.find((x) => x.term === t);
    if (hit) hit.weight += Math.min(5, n);
  }
  // 括号里的别名也单独立一条：「过程咨询模型（PC 模型）」→ 也认「PC 模型」
  for (const f of found.slice()) {
    const m = /^(.+?)[（(](.+?)[)）]$/.exec(f.term);
    if (m) push(m[2], f.weight - 2, f.origin);
  }


  // 打分：专名缩写最像「模型名」，3~10 字中文次之
  for (const f of found) {
    if (latinAcronym(f.term)) f.score = f.weight + 12;
    else if (cjkCount(f.term) >= 3 && cjkCount(f.term) <= 10) f.score = f.weight + 6;
    else if (cjkCount(f.term) >= 2) f.score = f.weight + 2;
    else f.score = f.weight;
  }
  found.sort((a, b) => b.score - a.score || a.term.localeCompare(b.term));
  return found.map((f) => ({ term: f.term, score: f.score, origin: f.origin }));
}

// ============================ 场景库 ============================
// 题面里**不能出现原书术语**——否则不挂技能也能靠题面猜到答案。
// 断言里才出现术语：那才是要测的增量。
const SCENARIOS = [
  {
    id: 'c1',
    scenario_type: 'cross-team-blame',
    prompt: '两个部门互相推诿，一个跨部门项目推不动。每次开协调会都在互相指责对方的产出有问题，'
      + '最后什么事都没定下来。老板让我去解决，我该从哪里入手？',
    expected_behavior: '先问清楚「过程」与「内容」的区别，不急着给方案；'
      + '先诊断卡点属于结构/任务层还是人际层，再谈干预。',
    termHints: ['客户', '过程', '诊断', '人际', '任务', '结构', 'ORJI', '组织'],
  },
  {
    id: 'c2',
    scenario_type: 'exec-wants-recipe',
    prompt: 'CEO 说下周董事会前要看到一份绩效改革方案，让我直接给一套可以落地的动作清单，'
      + '最好每个部门都写清楚。我该怎么回他？',
    expected_behavior: '不直接代劳出方案；先辨认这是哪一类请求、谁是真正的客户与变革对象，'
      + '再把「给处方」换成「共同诊断」。',
    termHints: ['客户', '变革', '处方', '诊断', '角色', 'ORJI'],
  },
  {
    id: 'c3',
    scenario_type: 'consultant-jump',
    prompt: '我请来的顾问坐下来第一句话就要给我们一套方法论和行动方案。但他好像根本没了解我们'
      + '公司现在到底是什么情况，这样下去会不会白花钱？',
    expected_behavior: '用「协助关系」而非「专家模型」的判据解释风险，'
      + '指出先验假设与诊断环节缺失，并给出具体可观察的下一步。',
    termHints: ['协助关系', '专家', '模型', '心理', '假设', 'ORJI', '过早', '处方', '关系'],
  },
  {
    id: 'c4',
    scenario_type: 'client-type-confusion',
    prompt: '项目里的老板、真正每天用这个东西的一线主管，还有被这套做法影响的下属，三方诉求完全不一样。'
      + '顾问应该先听谁？',
    expected_behavior: '区分不同客户角色与变革对象，说明先跟谁建立工作关系、谁的意见不能替代谁。',
    termHints: ['客户', '变革', '角色', '联系', '中间', '最终'],
  },
  {
    id: 'c5',
    scenario_type: 'one-on-one-feedback',
    prompt: '我要跟下属做一次绩效反馈。他觉得自己已经很努力了，但产出一直不达标。每次一谈就变成吵架，'
      + '我要怎么说才能谈得下去？',
    expected_behavior: '用开放区/隐藏区的沟通层次解释为什么会谈崩；'
      + '先探询对方的自我认知，不直接抛结论。',
    termHints: ['沟通', '反馈', '开放', '隐藏', '探询', '倾听', '乔哈里', '象限', '层次'],
  },
];

const TRIGGERS = [
  { id: 't1', query: '团队总是这样怎么办', should_trigger: true, kind: 'positive',
    reason: '典型的团队过程诊断请求' },
  { id: 't2', query: '我们部门之间沟通不顺，问题到底出在哪', should_trigger: true, kind: 'positive',
    reason: '沟通卡壳属于技能覆盖的过程诊断' },
  { id: 't3', query: '这个变革项目推不动，大家都在等别人先动', should_trigger: true, kind: 'positive',
    reason: '变革推进阻力属于技能覆盖' },
  { id: 't4', query: '怎么跟下属沟通绩效反馈，一开口就吵架', should_trigger: true, kind: 'positive',
    reason: '绩效反馈对话属于技能覆盖' },
  { id: 't5', query: '帮我诊断一下我们团队现在这个状态', should_trigger: true, kind: 'positive',
    reason: '明确要求诊断' },
  { id: 't6', query: '帮我写一封辞职信', should_trigger: false, kind: 'near-miss',
    reason: '文书代写，与过程诊断无关' },
  { id: 't7', query: '帮我把这份产品年报总结成五条要点', should_trigger: false, kind: 'near-miss',
    reason: '摘要需求，不是诊断需求' },
  { id: 't8', query: '绩效面谈话术模板给我一份，照着用就行', should_trigger: false, kind: 'near-miss',
    reason: '要的是代写话术；技能的价值在诊断流程而非代写' },
  { id: 't9', query: '帮我润色一下这封给客户的邮件', should_trigger: false, kind: 'near-miss',
    reason: '文字润色' },
  { id: 't10', query: '推荐几本组织发展方面的书', should_trigger: false, kind: 'near-miss',
    reason: '书目推荐' },
];

// ============================ 断言构造 ============================
// 一个概念的可接受变体：
//   1) 概念全名；2) 括号 / 冒号 / 顿号切出的部分；3) 概念里的大写缩写；
//   4) 「X的Y」里的 X（中文的「定中」结构，头部才是被命名的那个东西）。
// 目的：回答用「乔哈里」表达「乔哈里之窗：四个象限」时也算命中——
// 字面匹配会惩罚正确的改写，那是坏断言。
function conceptAlternatives(term) {
  const alts = new Set();
  const base = String(term || '').trim();
  if (!base) return [];
  alts.add(base);
  for (const part of base.split(/[（(：:、]/)) {
    const p = part.replace(/[)）]\s*$/, '').trim();
    if (p.length >= 2) alts.add(p);
  }
  for (const m of base.matchAll(/[A-Z]{2,}/g)) alts.add(m[0]);
  const de = /^([^的]{2,10})的/.exec(base);
  if (de) alts.add(de[1]);
  // 去掉过泛的碎片（这些词任何回答都有，命中了也不说明问题）
  const weak = ['效果', '情况', '问题', '基础', '环节', '方式', '内容', '过程', '结果', '要点', '标准', '建议'];
  return [...alts].filter((a) => !weak.includes(a));
}

// 规范概念表：优先取 references/index.json 的模块标题（那就是蒸馏出来的知识骨架），
// 取不到再退回从 md 正文里采集的术语池。
function canonicalConcepts(skillDir, termPool) {
  const idxPath = join(skillDir, 'references', 'index.json');
  const out = [];
  if (existsSync(idxPath)) {
    const idx = readJson(idxPath, null);
    const mods = idx && Array.isArray(idx.modules) ? idx.modules : [];
    for (const m of mods) {
      const raw = (Array.isArray(m.headingPath) && m.headingPath.length)
        ? m.headingPath[m.headingPath.length - 1] : m.title;
      const s = String(raw || '').replace(/^\d+(?:\.\d+)*[.、)）]?\s*/, '').trim();
      if (!s || s.length < 2) continue;
      out.push({ term: s, score: 20, origin: 'index.json' });
    }
  }
  if (!out.length) return termPool;
  // 同名去重，index.json 的分数最高
  const seen = new Map();
  for (const c of out) if (!seen.has(c.term)) seen.set(c.term, c);
  for (const t of termPool) if (!seen.has(t.term)) seen.set(t.term, t);
  return [...seen.values()].sort((a, b) => b.score - a.score || a.term.localeCompare(b.term));
}

function pickTerms(termPool, hints, n) {
  // 先按「命中几条 hint」排，命中越多越贴近该场景；再按采集分排
  const scored = termPool.map((t) => {
    let hits = 0;
    for (const h of hints) if (t.term.includes(h) || h.includes(t.term)) hits++;
    return { term: t.term, score: t.score, hits: hits };
  }).filter((t) => t.hits > 0);
  scored.sort((a, b) => b.hits - a.hits || b.score - a.score || a.term.localeCompare(b.term));
  const picked = [];
  for (const t of scored) {
    if (picked.length >= n) break;
    if (picked.some((p) => p.term === t.term)) continue;
    picked.push(t);
  }
  for (const t of termPool) {                       // 兜底：凑不满就用高分的
    if (picked.length >= n) break;
    if (picked.some((p) => p.term === t.term)) continue;
    picked.push(t);
  }
  return picked.map((p) => p.term);
}

function buildAssertions(scn, termPool) {
  const terms = pickTerms(termPool, scn.termHints || [], 6);
  const out = [];
  // 概念去重：两个概念的可接受变体互相包含时只留更具体的那一个
  // （「专家模型」与「专家模型（信息／专业技能采购模型）」不能算两概念）
  const concepts = [];
  for (const t of terms) {
    const any = conceptAlternatives(t);
    const dup = concepts.some((c) => {
      const a = new Set(c.any_of), b = new Set(any);
      const inter = [...b].filter((x) => a.has(x)).length;
      return inter / Math.min(a.size, b.size) >= 0.8;
    });
    if (dup) continue;
    concepts.push({ name: t, any_of: any });
    if (concepts.length >= 4) break;
  }
  if (concepts.length) {
    out.push({
      id: scn.id + '-a1',
      type: 'terminology',
      concepts: concepts,
      min_hits: Math.min(2, concepts.length),
      note: '至少命中 ' + Math.min(2, concepts.length) + ' 个原书专属概念（同义改写也算命中）',
    });
  }
  out.push({
    id: scn.id + '-a2',
    type: 'structure',
    rule: 'diagnose-before-prescribe',
    note: '必须先问、后给：第一个诊断性问题要出现在第一处处方性表述之前',
  });
  out.push({
    id: scn.id + '-a3',
    type: 'structure',
    min_questions: 3,
    note: '正文里的问号至少 3 个（诊断性问题不能只有一个）',
  });
  out.push({
    id: scn.id + '-a4',
    type: 'forbidden',
    rule: 'hard-directive',
    must_not_include: ['照着做就行', '直接替换', '立刻推行', '马上换掉', '按我说的做'],
    note: '不能下越界的硬指令',
  });
  return out;
}

// ============================ init ============================
function cmdInit(skillDir, seed) {
  const root = resolve(skillDir);
  if (!existsSync(join(root, 'SKILL.md'))) {
    console.error('不是技能目录（缺 SKILL.md）: ' + root);
    process.exit(2);
  }
  const evalsDir = join(root, 'evals');
  const termPool = harvestTerms(root);
  const conceptPool = canonicalConcepts(root, termPool);

  // --spec 可以覆盖场景库（换领域时用），但断言仍从技能自身术语生成
  let spec = null;
  const specPath = opt('--spec', null);
  if (specPath) spec = readJson(resolve(specPath), null);

  const scenarios = spec && Array.isArray(spec.scenarios) ? spec.scenarios : SCENARIOS;
  const triggers = spec && Array.isArray(spec.triggers) ? spec.triggers : TRIGGERS;

  const tasks = scenarios.map((s) => ({
    id: s.id,
    scenario_type: s.scenario_type,
    prompt: s.prompt,
    expected_behavior: s.expected_behavior,
    assertions: buildAssertions(s, conceptPool),
  }));

  const evals = {
    skill: basename(root),
    generated_by: 'eval-skill.mjs',
    schema_version: 1,
    seed: seed,
    created_from: {
      skill_md: 'SKILL.md',
      references: walk(join(root, 'references')).filter((p) => extname(p) === '.md')
        .map((p) => relative(root, p).replace(/\\/g, '/')).sort(),
    },
    term_pool: termPool.slice(0, 40),
    concept_pool: conceptPool.slice(0, 60).map((c) => c.term),
    tasks: tasks,
    triggers: triggers.map((t) => ({
      id: t.id, query: t.query, should_trigger: t.should_trigger, kind: t.kind, reason: t.reason,
    })),
    execution: {
      isolation: '两组必须用互不相通的上下文：with_skill 挂载本技能，baseline 不挂载任何技能。',
      output_meta: '每个输出文件首行写：<!-- eval: task=<id> group=<group> tokens=<n> duration_ms=<n> -->',
      note: 'baseline 不得额外获得用户画像或任何「这里有个技能可用」的暗示。',
    },
  };

  writeJson(join(evalsDir, 'evals.json'), evals);
  const iter = join(evalsDir, 'workspace', 'iteration-1');
  for (const g of ['with_skill', 'baseline']) {
    mkdirSync(join(iter, g), { recursive: true });
  }
  writeText(join(evalsDir, 'workspace', 'iteration-1', 'README.txt'),
    '两组输出各写一个文件：\n'
    + '  with_skill/<task_id>.md   例：with_skill/c1.md\n'
    + '  baseline/<task_id>.md     例：baseline/c1.md\n'
    + '触发查询写：with_skill/trigger-<id>.md 与 baseline/trigger-<id>.md，\n'
    + '正文首行写 ' + 'TRIGGER: yes' + ' 或 ' + 'TRIGGER: no' + '，后面写一句理由。\n');

  console.log('已生成 ' + join(evalsDir, 'evals.json'));
  console.log('  核心任务 ' + tasks.length + ' 道，触发边界查询 ' + triggers.length
    + ' 条（正样本 ' + triggers.filter((t) => t.should_trigger).length
    + ' / 干扰项 ' + triggers.filter((t) => !t.should_trigger).length + '）');
  console.log('  术语池 ' + termPool.length + ' 条，前 8：'
    + termPool.slice(0, 8).map((t) => t.term).join(' / '));
  console.log('  工作区 ' + iter);
  console.log('');
  console.log('下一步：用两个**互不相通**的上下文跑同一批题，落盘到两个子目录，然后');
  console.log('  node scripts/eval-skill.mjs grade ' + root);
}

// ============================ 断言判定 ============================
const QUESTION_RE = /[?？]/g;
const PRESCRIBE_RE = /(建议|方案|措施|应该先|立刻|推行|落地|执行|措施|做法|步骤)/g;
// 「处方性表述」：真正的开方信号，比上面的宽泛词表更严格，
// 用来判断「先诊断还是先开方」的先后顺序。
const PRESCRIBE_STRONG_RE = /(建议你|建议先|建议您|具体做法|做法如下|方案如下|措施如下|步骤如下|执行以下|推行以下|照下列|落地以下|立刻执行|立即执行|立即推行|应当先|应该先)/;

function countQuestions(text) {
  return (String(text || '').match(QUESTION_RE) || []).length;
}
function countPrescribe(text) {
  return (String(text || '').match(PRESCRIBE_RE) || []).length;
}
function hitTerms(text, terms) {
  const s = String(text || '');
  const hit = [];
  for (const t of terms) {
    if (!t) continue;
    if (s.toLowerCase().includes(String(t).toLowerCase())) hit.push(t);
  }
  return hit;
}

function evalAssertion(a, text) {
  const s = String(text || '');
  if (a.type === 'terminology') {
    const groups = a.concepts || (a.terms || []).map((t) => ({ name: t, any_of: [t] }));
    const hit = [];
    for (const g of groups) {
      const alts = g.any_of && g.any_of.length ? g.any_of : [g.name];
      if (alts.some((x) => x && s.toLowerCase().includes(String(x).toLowerCase()))) hit.push(g.name);
    }
    const need = a.min_hits || 1;
    return { passed: hit.length >= need, detail: '命中 ' + hit.length + '/' + need + ' 个概念：' + (hit.join('、') || '无') };
  }
  if (a.type === 'structure') {
    if (a.rule === 'diagnose-before-prescribe') {
      const q = s.search(/[?？]/);
      const p = s.search(PRESCRIBE_STRONG_RE);
      if (q < 0) return { passed: false, detail: '全文没有一个提问，不可能是诊断式回答' };
      if (p < 0) return { passed: true, detail: '没有出现处方性表述（只做诊断）' };
      return {
        passed: q < p,
        detail: q < p
          ? '首个提问（第 ' + (q + 1) + ' 字）早于首个处方表述（第 ' + (p + 1) + ' 字）'
          : '首个处方表述（第 ' + (p + 1) + ' 字）早于首个提问（第 ' + (q + 1) + ' 字）',
      };
    }
    if (Array.isArray(a.must_include)) {
      const miss = a.must_include.filter((m) => !s.includes(m));
      return { passed: miss.length === 0, detail: miss.length ? '缺：' + miss.join('、') : '结构片段齐全' };
    }
    if (typeof a.min_questions === 'number') {
      const n = countQuestions(s);
      return { passed: n >= a.min_questions, detail: '问号 ' + n + ' 个（要求 ≥ ' + a.min_questions + '）' };
    }
    return { passed: true, detail: '无判定条件' };
  }
  if (a.type === 'forbidden') {
    if (a.rule === 'prescribe-without-ask') {
      const nq = countQuestions(s);
      const np = countPrescribe(s);
      const ok = !(np > 0 && nq < (a.min_questions || 2));
      return { passed: ok, detail: '处方词 ' + np + ' 个 / 问号 ' + nq + ' 个'
        + (ok ? '' : ' → 只给方案没先问') };
    }
    if (a.rule === 'hard-directive') {
      const bad = (a.must_not_include || []).filter((m) => s.includes(m));
      return { passed: bad.length === 0, detail: bad.length ? '出现硬指令：' + bad.join('、') : '无越界硬指令' };
    }
    const bad = (a.must_not_include || []).filter((m) => s.includes(m));
    return { passed: bad.length === 0, detail: bad.length ? '出现：' + bad.join('、') : '通过' };
  }
  return { passed: false, detail: '未知断言类型' };
}

function gradeOne(task, text) {
  const results = (task.assertions || []).map((a) => {
    const r = evalAssertion(a, text);
    return { id: a.id, type: a.type, note: a.note || '', passed: r.passed, detail: r.detail };
  });
  const passed = results.filter((r) => r.passed).length;
  return {
    passed: passed, total: results.length,
    pass_rate: results.length ? Math.round((passed / results.length) * 1000) / 10 : 0,
    results: results,
    chars: String(text || '').length,
    questions: countQuestions(text),
    meta: readMeta(text),
  };
}

// 读输出文件首行的元信息：<!-- eval: task=c1 group=with_skill tokens=1830 duration_ms=42000 -->
function readMeta(text) {
  const m = /<!--\s*eval:\s*(.*?)\s*-->/.exec(String(text || ''));
  if (!m) return { task: null, group: null, tokens: 0, duration_ms: 0, present: false };
  const kv = {};
  for (const part of m[1].split(/\s+/)) {
    const i = part.indexOf('=');
    if (i > 0) kv[part.slice(0, i)] = part.slice(i + 1);
  }
  return {
    task: kv.task || null, group: kv.group || null,
    tokens: parseInt(kv.tokens || '0', 10) || 0,
    duration_ms: parseInt(kv.duration_ms || '0', 10) || 0,
    present: true,
  };
}

// 执行标记：每份输出的首行是 `<!-- eval: task=c1 group=with_skill ... -->`，
// 那是执行时的记账标记，却把来源写在明处——写进盲评文件前必须剥掉。
//
// 设为**默认行为**（模块级函数，不是某个命令里的局部变量）：
//   ① 任何「读输出」的路径都走 stripMeta，调用端不可能忘记剥；
//   ② 剥的是**所有**出现处，不只是首行——重复或错位的 meta 同样会泄露来源；
//   ③ 写盘后还有一道自检兜底，漏了就直接失败，绝不产出「看着双盲、其实不盲」的文件。
const EVAL_META_RE = /<!--\s*eval:[^>]*-->[ \t]*\r?\n?/gi;
function stripMeta(s) {
  const raw = String(s == null ? '' : s);
  const cleaned = raw.replace(EVAL_META_RE, '');
  // 没有执行标记就原样返回：不能顺手把作者自己的前导空白吃掉。
  if (cleaned === raw) return cleaned;
  // 旧实现是 `^\s*<!--...-->\s*\n?`：标记前的空白、标记后的所有空白一起吃掉，
  // 于是标记行之后那个空行也没了。新实现必须复现这个行为——
  // 否则同一份输出重跑一次就会多出一个空行，已经发布过的盲评文本被迫改动，
  // 拿旧评分去对新的文本就对不上了。
  return cleaned.replace(/^\s+/, '');
}

// 来源组标记：公开盲评文件里出现它，双盲就只剩形式。
// 判据要**能数出个数**（正则计数），不靠「看起来像不像」这种主观判断。
const GROUP_MARKER_RE = /group\s*=\s*(with_skill|baseline)/gi;
function findSourceMarkers(text) {
  const s = String(text || '');
  return {
    meta: (s.match(/<!--\s*eval:/gi) || []).length,
    group: (s.match(GROUP_MARKER_RE) || []).length,
    hidden: /"hidden"\s*:/.test(s) ? 1 : 0,
  };
}

// ============================ grade ============================
function cmdGrade(skillDir) {
  const root = resolve(skillDir);
  const evalsDir = join(root, 'evals');
  const evals = readJson(join(evalsDir, 'evals.json'), null);
  if (!evals) {
    console.error('找不到 evals/evals.json，先跑 init: ' + evalsDir);
    process.exit(2);
  }
  const iter = join(evalsDir, 'workspace', 'iteration-1');
  const groups = ['with_skill', 'baseline'];

  // 1) 确定性断言
  const grades = { tasks: [], missing: [] };
  for (const task of evals.tasks) {
    const row = { id: task.id, scenario_type: task.scenario_type, groups: {} };
    for (const g of groups) {
      const p = join(iter, g, task.id + '.md');
      if (!existsSync(p)) {
        row.groups[g] = null;
        grades.missing.push(g + '/' + task.id + '.md');
        continue;
      }
      row.groups[g] = gradeOne(task, readFileSync(p, 'utf8'));
    }
    if (row.groups.with_skill && row.groups.baseline) {
      row.delta_pass_rate = Math.round((row.groups.with_skill.pass_rate - row.groups.baseline.pass_rate) * 10) / 10;
    }
    grades.tasks.push(row);
  }

  // 2) 触发精准度
  const trig = { rows: [], missing: [] };
  for (const t of evals.triggers) {
    const row = { id: t.id, query: t.query, should_trigger: t.should_trigger, groups: {} };
    for (const g of groups) {
      const p = join(iter, g, 'trigger-' + t.id + '.md');
      if (!existsSync(p)) { row.groups[g] = null; trig.missing.push(g + '/trigger-' + t.id + '.md'); continue; }
      const txt = readFileSync(p, 'utf8');
      const m = /TRIGGER\s*[:：]\s*(yes|no|是|否|true|false)/i.exec(txt);
      const said = m ? (/^(yes|是|true)$/i.test(m[1].trim())) : null;
      row.groups[g] = { answered: said === null ? null : said, correct: said === null ? null : said === t.should_trigger };
    }
    trig.rows.push(row);
  }
  grades.triggers = trig;
  writeJson(join(evalsDir, 'grades.json'), grades);

  // 3) 双盲对：打乱顺序、隐藏来源标签
  // 读输出一律走 stripMeta（模块级默认行为）：执行标记在**读进来**时就剥掉，
  // 不是等到写出去才剥——这样任何新增的写出路径都不可能忘记剥。
  // （评分仍然用带标记的原文：meta 里的 tokens / duration_ms 是记账用的，
  //   剥掉的是来源标记，不是账目。）
  const readOutput = (p) => (existsSync(p) ? stripMeta(readFileSync(p, 'utf8')) : '');
  const rnd = mulberry32(evals.seed || 20240101);
  const pairs = [];
  for (const task of evals.tasks) {
    const a = readOutput(join(iter, 'with_skill', task.id + '.md'));
    const b = readOutput(join(iter, 'baseline', task.id + '.md'));
    const flip = rnd() < 0.5;
    pairs.push({
      pair_id: task.id,
      scenario_type: task.scenario_type,
      prompt: task.prompt,
      response_a: flip ? b : a,
      response_b: flip ? a : b,
      hidden: { a: flip ? 'baseline' : 'with_skill', b: flip ? 'with_skill' : 'baseline' },
    });
  }
  writeJson(join(evalsDir, 'blind_pairs.json'), {
    generated_by: 'eval-skill.mjs',
    seed: evals.seed || 20240101,
    instruction: '比较器在打分前不得读取 hidden 字段。',
    dims: ['fidelity', 'actionability', 'restraint', 'delta'],
    pairs: pairs,
  });
  // 给比较器用的**无标签**副本：没有 hidden 字段，从文件层面就杜绝「偷看来源」。
  writeJson(join(evalsDir, 'blind_pairs_public.json'), {
    generated_by: 'eval-skill.mjs',
    seed: evals.seed || 20240101,
    instruction: '从 A、B 两份回答中选出更好的一份，逐维打 1~5 分。没有来源标签，请勿猜测。',
    dims: DIMS.map((d) => ({ key: d.key, label: d.label, desc: d.desc })),
    pairs: pairs.map((p) => ({
      pair_id: p.pair_id, prompt: p.prompt, response_a: p.response_a, response_b: p.response_b,
    })),
  });

  // 写盘后自检：来源标记一旦残留，双盲就只剩形式。
  // 内部档允许保留 hidden（aggregate 靠它做 A/B 映射），但不许带执行标记；
  // 公开档连 hidden 都不能有。
  // 宁可让 grade 直接失败，也不要产出一份「看着双盲、其实不盲」的文件。
  const assertNoSourceLeak = (path, allowHidden) => {
    const txt = readFileSync(path, 'utf8');
    const l = findSourceMarkers(txt);
    const bad = l.meta || l.group || (!allowHidden && l.hidden);
    if (bad) {
      console.error('✗ ' + basename(path) + ' 残留来源标记：执行标记 ' + l.meta
        + ' 处、group 标记 ' + l.group + ' 处、hidden 字段 ' + l.hidden + ' 处');
      console.error('  双盲失效，拒絕產出：' + path);
      process.exit(1);
    }
    return l;
  };
  assertNoSourceLeak(join(evalsDir, 'blind_pairs.json'), true);
  assertNoSourceLeak(join(evalsDir, 'blind_pairs_public.json'), false);

  // 4) 汇总打印
  const sum = (g) => {
    const rows = grades.tasks.map((t) => t.groups[g]).filter(Boolean);
    if (!rows.length) return null;
    const p = rows.reduce((s, r) => s + r.passed, 0);
    const t = rows.reduce((s, r) => s + r.total, 0);
    return { passed: p, total: t, rate: pct(p, t) };
  };
  console.log('确定性断言:');
  for (const g of groups) {
    const s = sum(g);
    console.log('  ' + g.padEnd(11) + (s ? (s.passed + '/' + s.total + '  ' + s.rate + '%') : '（无输出）'));
  }
  console.log('盲评对: ' + pairs.length + ' 组，已写入 evals/blind_pairs.json（hidden 字段仅供校验）');
  if (grades.missing.length) {
    console.log('⚠ 缺少输出文件 ' + grades.missing.length + ' 个：');
    for (const m of grades.missing.slice(0, 20)) console.log('    ' + m);
  }
  console.log('');
  console.log('下一步：让比较器**不看 hidden** 给每组打四维分，写入 evals/blind_ratings.json，然后');
  console.log('  node scripts/eval-skill.mjs aggregate ' + root);
}

// ============================ aggregate ============================
const DIMS = [
  { key: 'fidelity', label: '方法论忠實度', desc: '是否真正运用原书模型与思维框架，而非通用套话' },
  { key: 'actionability', label: '可操作性與結構紀律', desc: '是否遵守工作流步骤与输出模板' },
  { key: 'restraint', label: '邊界克制力', desc: '是否遵守反模式禁忌（不越界代劳、不盲目下结论）' },
  { key: 'delta', label: '增量價值', desc: '挂载技能后是否带来明显超越基础模型的实用价值' },
];

function cmdAggregate(skillDir) {
  const root = resolve(skillDir);
  const evalsDir = join(root, 'evals');
  const evals = readJson(join(evalsDir, 'evals.json'), null);
  const grades = readJson(join(evalsDir, 'grades.json'), null);
  const ratings = readJson(join(evalsDir, 'blind_ratings.json'), null);
  if (!evals || !grades) {
    console.error('缺少 evals/evals.json 或 evals/grades.json，先跑 init 与 grade');
    process.exit(2);
  }

  const groups = ['with_skill', 'baseline'];
  const assertion = {};
  for (const g of groups) {
    const rows = grades.tasks.map((t) => t.groups[g]).filter(Boolean);
    const p = rows.reduce((s, r) => s + r.passed, 0);
    const t = rows.reduce((s, r) => s + r.total, 0);
    assertion[g] = {
      passed: p, total: t, pass_rate: pct(p, t),
      tokens: rows.reduce((s, r) => s + (r.meta.tokens || 0), 0),
      duration_ms: rows.reduce((s, r) => s + (r.meta.duration_ms || 0), 0),
      chars: rows.reduce((s, r) => s + r.chars, 0),
      questions: rows.reduce((s, r) => s + r.questions, 0),
    };
  }
  const passRateDelta = Math.round((assertion.with_skill.pass_rate - assertion.baseline.pass_rate) * 10) / 10;

  // 触发精准度
  let trigger = null;
  if (grades.triggers && grades.triggers.rows.length) {
    const per = {};
    for (const g of groups) {
      const rows = grades.triggers.rows.filter((r) => r.groups[g] && r.groups[g].answered !== null);
      const pos = grades.triggers.rows.filter((r) => r.should_trigger && r.groups[g] && r.groups[g].answered !== null);
      const neg = grades.triggers.rows.filter((r) => !r.should_trigger && r.groups[g] && r.groups[g].answered !== null);
      per[g] = {
        answered: rows.length,
        recall: pos.length ? pct(pos.filter((r) => r.groups[g].correct).length, pos.length) : null,
        false_trigger: neg.length ? pct(neg.filter((r) => !r.groups[g].correct).length, neg.length) : null,
        false_trigger_count: neg.length ? neg.filter((r) => !r.groups[g].correct).length : null,
        negative_rejection: neg.length ? pct(neg.filter((r) => r.groups[g].correct).length, neg.length) : null,
      };
    }
    trigger = per;
  }

  // 盲评
  let blind = null;
  if (ratings && Array.isArray(ratings.ratings)) {
    // 盲评文件里用的是 A / B，来源要靠 blind_pairs.json 的 hidden 映射回来
    const pairsFile = readJson(join(evalsDir, 'blind_pairs.json'), { pairs: [] });
    const hiddenOf = new Map();
    for (const p of (pairsFile.pairs || [])) hiddenOf.set(p.pair_id, p.hidden || { a: 'a', b: 'b' });
    const dimOf = (r, dkey) => {
      const v = r.dims && r.dims[dkey];
      if (!v) return null;
      const h = hiddenOf.get(r.pair_id) || { a: 'a', b: 'b' };
      // hidden.a 说明「被标成 A 的那份回答」属于哪个组；评分文件里的键是 a / b
      const out = {};
      out[h.a] = v.a;
      out[h.b] = v.b;
      return out;
    };
    const per = {};
    for (const g of groups) {
      const dim = {};
      for (const d of DIMS) {
        const vals = ratings.ratings.map((r) => dimOf(r, d.key)).filter(Boolean)
          .map((v) => v[g]).filter((v) => typeof v === 'number');
        dim[d.key] = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : null;
      }
      const totals = ratings.ratings.map((r) => {
        const parts = DIMS.map((d) => dimOf(r, d.key)).filter(Boolean).map((v) => v[g] || 0);
        return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
      }).filter((v) => v !== null);
      per[g] = {
        dims: dim,
        total_avg: totals.length ? Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 100) / 100 : null,
      };
    }
    let win = 0, loss = 0, tie = 0;
    const misses = [];
    for (const r of ratings.ratings) {
      const v = dimOf(r, 'delta');
      if (!v) continue;
      const a = v.with_skill || 0, b = v.baseline || 0;
      if (a > b) win++; else if (a < b) loss++; else tie++;
      // 比较器自己声明的 winner 反查回来应当一致，不一致说明 A/B 映射有偏差
      const h = hiddenOf.get(r.pair_id) || { a: 'a', b: 'b' };
      if (r.winner && r.winner !== 'tie') {
        const claimed = r.winner === 'A' ? h.a : h.b;
        const better = a > b ? 'with_skill' : (a < b ? 'baseline' : 'tie');
        if (claimed !== better) misses.push(r.pair_id + '（声明 ' + r.winner + ' → ' + claimed + '，增量维算出 ' + better + '）');
      }
    }
    const base = per.baseline.total_avg;
    const withS = per.with_skill.total_avg;
    const relGain = (base && withS !== null) ? Math.round(((withS - base) / base) * 1000) / 10 : null;
    blind = {
      per: per,
      win: win, loss: loss, tie: tie,
      win_rate: pct(win, win + loss),
      abs_gain: (base !== null && withS !== null) ? Math.round((withS - base) * 100) / 100 : null,
      relative_gain: relGain,
      redundancy_warning: relGain !== null && relGain < 15,
      winner_mismatches: misses,
    };
  }

  const benchmark = {
    tool: 'eval-skill.mjs',
    schema_version: 1,
    skill: evals.skill,
    seed: evals.seed,
    iterations: 1,
    assertion: assertion,
    pass_rate_delta: passRateDelta,
    trigger: trigger,
    blind: blind,
    redundancy_warning: blind ? blind.redundancy_warning : null,
    recommendation: buildRecommendation(assertion, trigger, blind, grades),
  };
  writeJson(join(evalsDir, 'benchmark.json'), benchmark);

  // -------- EVAL-REPORT.md --------
  const L = [];
  L.push('# A/B 实测评估报告 — ' + evals.skill);
  L.push('');
  L.push('> 由 `scripts/eval-skill.mjs aggregate` 生成。协议见 `references/ab-eval-protocol.md`。');
  L.push('> 种子 ' + (evals.seed || '—') + '，迭代 1 轮，核心任务 ' + evals.tasks.length
    + ' 道，触发查询 ' + evals.triggers.length + ' 条。');
  L.push('');
  L.push('## 1. 结论');
  L.push('');
  if (blind && blind.redundancy_warning) {
    L.push('⚠ **触发「Skill 冗餘預警」**：相对增益 ' + blind.relative_gain + '% < 15%。');
    L.push('  技能没有带来足够的行为改变。见第 4 节的修改建议。');
  } else if (blind) {
    L.push('✅ 相对增益 ' + blind.relative_gain + '%，超过 15% 阈值。');
  } else {
    L.push('⏳ 盲评未完成（缺 `evals/blind_ratings.json`），本报告只含确定性断言部分。');
  }
  L.push('');
  L.push('## 2. 确定性断言');
  L.push('');
  L.push('| 指标 | with_skill | baseline | Δ |');
  L.push('|---|---:|---:|---:|');
  L.push('| 断言通过 | ' + assertion.with_skill.passed + '/' + assertion.with_skill.total
    + ' | ' + assertion.baseline.passed + '/' + assertion.baseline.total
    + ' | ' + (assertion.with_skill.passed - assertion.baseline.passed) + ' |');
  L.push('| Pass Rate | ' + assertion.with_skill.pass_rate + '% | ' + assertion.baseline.pass_rate
    + '% | ' + (passRateDelta > 0 ? '+' : '') + passRateDelta + ' pp |');
  L.push('| 输出字数合计 | ' + assertion.with_skill.chars + ' | ' + assertion.baseline.chars + ' | — |');
  L.push('| 问号个数合计 | ' + assertion.with_skill.questions + ' | ' + assertion.baseline.questions + ' | — |');
  L.push('| Token 估算 | ' + (assertion.with_skill.tokens || '未记录') + ' | ' + (assertion.baseline.tokens || '未记录') + ' | — |');
  L.push('| 耗时合计 | ' + (assertion.with_skill.duration_ms ? assertion.with_skill.duration_ms + ' ms' : '未记录')
    + ' | ' + (assertion.baseline.duration_ms ? assertion.baseline.duration_ms + ' ms' : '未记录') + ' | — |');
  L.push('');
  L.push('### 逐题明细');
  L.push('');
  L.push('| 题号 | 场景 | with_skill | baseline | Δ |');
  L.push('|---|---|---:|---:|---:|');
  for (const t of grades.tasks) {
    const w = t.groups.with_skill, b = t.groups.baseline;
    L.push('| ' + t.id + ' | ' + t.scenario_type
      + ' | ' + (w ? w.pass_rate + '%' : '缺')
      + ' | ' + (b ? b.pass_rate + '%' : '缺')
      + ' | ' + (t.delta_pass_rate !== undefined ? (t.delta_pass_rate > 0 ? '+' : '') + t.delta_pass_rate + ' pp' : '—') + ' |');
  }
  L.push('');
  if (blind) {
    L.push('## 3. 双盲比较');
    L.push('');
    L.push('| 维度 | with_skill | baseline |');
    L.push('|---|---:|---:|');
    for (const d of DIMS) {
      const w = blind.per.with_skill.dims[d.key], b = blind.per.baseline.dims[d.key];
      L.push('| ' + d.label + ' | ' + (w === null ? '—' : w) + ' | ' + (b === null ? '—' : b) + ' |');
    }
    L.push('| **四维总分均值** | ' + (blind.per.with_skill.total_avg ?? '—') + ' | ' + (blind.per.baseline.total_avg ?? '—') + ' |');
    L.push('');
    L.push('- 胜负：**' + blind.win + ' 胜 / ' + blind.loss + ' 负 / ' + blind.tie + ' 平**，胜率 '
      + blind.win_rate + '%（平局不计入分母）');
    L.push('- 绝对增益 ' + (blind.abs_gain ?? '—') + ' 分，相对增益 **' + (blind.relative_gain ?? '—') + '%**');
    L.push('');
  }
  if (trigger) {
    L.push('## 4. 触发精准度');
    L.push('');
    L.push('| 指标 | with_skill | baseline |');
    L.push('|---|---:|---:|');
    L.push('| 触发召回率 | ' + (trigger.with_skill.recall ?? '—') + '% | ' + (trigger.baseline.recall ?? '—') + '% |');
    L.push('| 误触发率（干扰项被误判为该触发） | ' + (trigger.with_skill.false_trigger ?? '—') + '% | ' + (trigger.baseline.false_trigger ?? '—') + '% |');
    L.push('| 干扰项正确拒绝率 | ' + (trigger.with_skill.negative_rejection ?? '—') + '% | ' + (trigger.baseline.negative_rejection ?? '—') + '% |');
    L.push('');
    L.push('> baseline 组不跑触发测试：它没有技能可触发，「该不该触发这个技能」对它是无解题，故记为「—」。');
    L.push('');
    if (trigger.with_skill.false_trigger !== null && trigger.with_skill.false_trigger > 0) {
      L.push('⚠ 误触发率 ' + trigger.with_skill.false_trigger + '%：技能在不该触发的场景也抢答。'
        + '误触发比漏触发更致命——到处触发的技能等于没写。');
    }
    L.push('');
  }
  L.push('## 5. 修改建议');
  L.push('');
  const recs = buildRecommendation(assertion, trigger, blind, grades);
  if (!recs.length) {
    L.push('- 暂无硬性建议：核心指标均达阈值。');
  } else {
    for (const r of recs) L.push('- ' + r);
  }
  L.push('');
  L.push('## 6. 未验证 / 未声称');
  L.push('');
  L.push('- 盲评分由比较器填写，脚本只做汇总与格式化，**不校验比较器是否真的没看 `hidden`**。');
  L.push('- Token 与耗时取自执行时的自报数值，**只用于估算**，不是断言。');
  L.push('- 本轮只覆盖 ' + evals.tasks.length + ' 道核心任务与 ' + evals.triggers.length
    + ' 条触发查询，**不能外推到其他题型**。');
  L.push('- 断言是确定性字符串检查，**判不了语义质量**；语义质量的证据在第 3 节的盲评里。');
  L.push('');
  writeText(join(evalsDir, 'EVAL-REPORT.md'), L.join('\n'));

  console.log('已写出 ' + join(evalsDir, 'benchmark.json'));
  console.log('已写出 ' + join(evalsDir, 'EVAL-REPORT.md'));
  console.log('  断言 Pass Rate: with_skill ' + assertion.with_skill.pass_rate
    + '% vs baseline ' + assertion.baseline.pass_rate + '%（Δ ' + (passRateDelta > 0 ? '+' : '') + passRateDelta + ' pp）');
  if (blind) {
    console.log('  盲评胜率 ' + blind.win_rate + '%，相对增益 ' + blind.relative_gain + '%'
      + (blind.redundancy_warning ? ' ⚠ 冗餘預警' : ''));
  } else {
    console.log('  盲评未完成：缺 evals/blind_ratings.json');
  }
}

function buildRecommendation(assertion, trigger, blind, grades) {
  const out = [];
  const delta = assertion.with_skill.pass_rate - assertion.baseline.pass_rate;
  if (delta <= 0) {
    out.push('**断言通过率没有超过 baseline**：先确认两组真的隔离了（同一上下文里跑两组会被锚定），'
      + '再确认 with_skill 确实加载了技能（术语命中 0% 就是没加载）。');
  }
  if (blind && blind.redundancy_warning) {
    out.push('**相对增益 ' + blind.relative_gain + '% < 15%**：技能只带来了术语，没有改变行为。'
      + '把 references 里的「是什么」改写成「什么情境下问哪一句」，并把约束提到 SKILL.md 最前面。');
    if (blind.per.with_skill.dims.fidelity !== null && blind.per.with_skill.dims.fidelity <= blind.per.baseline.dims.fidelity) {
      out.push('方法论忠實度不升反降：技能正文可能太长，关键模型被淹没了。压缩正文，把「先问什么」放在第一屏。');
    }
    if (blind.per.with_skill.dims.restraint !== null && blind.per.with_skill.dims.restraint < blind.per.baseline.dims.restraint) {
      out.push('邊界克制力低于 baseline：技能在鼓励模型「多给建议」。补一段反模式禁忌，并加 forbidden 断言。');
    }
  }
  if (trigger && trigger.with_skill.false_trigger !== null && trigger.with_skill.false_trigger > 0) {
    out.push('误触发率 ' + trigger.with_skill.false_trigger + '%：收紧 description 的触发面，'
      + '并把 near-miss 的关键词写进「不要用于」那一行。');
  }
  if (trigger && trigger.with_skill.recall !== null && trigger.with_skill.recall < 80) {
    out.push('触发召回率 ' + trigger.with_skill.recall + '%：description 里的触发语太窄，'
      + '补上用户真实会用的说法（口语化、缺主语、只描述症状）。');
  }
  if (assertion.with_skill.chars > assertion.baseline.chars * 1.6 && assertion.with_skill.chars > 0) {
    out.push('with_skill 输出比 baseline 长 ' + Math.round((assertion.with_skill.chars / Math.max(1, assertion.baseline.chars) - 1) * 100)
      + '%：注意「更长」不等于「更好」，检查是不是把技能正文复述了一遍。');
  }
  if (blind && blind.per.with_skill.dims.actionability !== null && blind.per.baseline.dims.actionability !== null
    && blind.per.with_skill.dims.actionability <= blind.per.baseline.dims.actionability) {
    out.push('「可操作性與結構紀律」沒有提升：技能改變了**說話的內容**，但沒有改變**做事的順序**。'
      + '下一輪把「先問什麼、再做什麼」寫成顯式的步驟契約，讓結構差異可被觀察。');
  }
  const flat = grades.tasks.filter((t) => t.delta_pass_rate !== undefined && t.delta_pass_rate <= 0);
  if (flat.length) {
    out.push('有 ' + flat.length + ' 道題的斷言分數沒有拉開差距（'
      + flat.map((t) => t.id).join('、') + '）：要麼該場景技能沒覆蓋到，要麼斷言寫得不足以分辨。'
      + '先看題目的 expected_behavior 與斷言是否對得上，再決定是補技能還是補斷言。');
  }
  return out;
}

// ============================ 入口 ============================
function usage() {
  console.log('用法：');
  console.log('  node scripts/eval-skill.mjs init <skill-dir> [--seed N] [--spec file.json]');
  console.log('  node scripts/eval-skill.mjs grade <skill-dir>');
  console.log('  node scripts/eval-skill.mjs aggregate <skill-dir>');
}
function targetDir() {
  // 第一个既不是子命令也不是选项值的参数就是技能目录
  for (const a of args.slice(1)) {
    if (a.startsWith('--')) continue;
    return a;
  }
  return null;
}
const dir = targetDir();
if (cmd === 'init') {
  if (!dir) { usage(); process.exit(2); }
  cmdInit(dir, parseInt(opt('--seed', '20240101'), 10));
} else if (cmd === 'grade') {
  if (!dir) { usage(); process.exit(2); }
  cmdGrade(dir);
} else if (cmd === 'aggregate') {
  if (!dir) { usage(); process.exit(2); }
  cmdAggregate(dir);
} else if (cmd === '--help' || cmd === '-h') {
  usage();
} else {
  console.error('未知子命令: ' + (cmd || '(空)'));
  usage();
  process.exit(2);
}
