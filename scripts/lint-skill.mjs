#!/usr/bin/env node
// lint-skill.mjs — 确定性检查一个 skill 目录是否合规。
// 只用 Node 内置模块。用法: node lint-skill.mjs <skill-dir> [--json]
// 退出码: 0 通过(可含 WARN) / 1 有 ERROR / 2 输入有问题
import { readFileSync, existsSync, readdirSync, lstatSync } from 'node:fs';
import { join, basename, resolve, extname } from 'node:path';

const SPEC = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);
const CC_EXT = new Set(['disable-model-invocation', 'user-invocable', 'disallowed-tools', 'model', 'effort',
  'context', 'agent', 'background', 'shell', 'paths', 'hooks', 'when_to_use', 'argument-hint']);
const FORBIDDEN_FILES = ['README.md', 'CHANGELOG.md', 'INSTALLATION.md', 'install.sh', '.env', '.env.example', '.gitignore'];
const FORBIDDEN_DIRS = ['evals'];
const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const KEY_RE = /^([A-Za-z_][A-Za-z0-9_-]*):(.*)$/;

const findings = [];
const add = (level, where, msg) => findings.push({ level, where, msg });

// frontmatter 是 YAML 的一个很小子集：key: value、块标量、缩进续行。
// 这里不追求通用解析，而是精确区分「合法续行（缩进）」与「语法错（顶格且不是 key）」。
function parseFrontmatter(lines) {
  if (lines[0].trim() !== '---') return { err: '第 1 行不是 ---，frontmatter 必须从文件第一行开始（否则整份文件被当成正文，字段全空）' };
  let end = -1;
  for (let i = 1; i < lines.length; i++) if (lines[i].trim() === '---') { end = i; break; }
  if (end === -1) return { err: 'frontmatter 没有闭合的 ---' };
  const body = lines.slice(1, end);
  const fields = {};
  let currentKey = null;
  for (let i = 0; i < body.length; i++) {
    const line = body[i];
    if (line.trim() === '') continue;
    if (/^[ \t]/.test(line)) {
      if (currentKey === null) { add('ERROR', 'frontmatter:' + (i + 2), '缩进行前面没有对应的 key: ' + line.trim().slice(0, 40)); continue; }
      fields[currentKey] = (fields[currentKey] + ' ' + line.trim()).trim();
      continue;
    }
    const m = KEY_RE.exec(line);
    if (!m) {
      add('ERROR', 'frontmatter:' + (i + 2), '顶格行既不是 key 也没有缩进，YAML 会解析失败 -> 技能会加载但所有字段为空（静默失效）: ' + line.slice(0, 50));
      continue;
    }
    const key = m[1];
    const rest = m[2].trim();
    currentKey = key;
    if (rest === '|' || rest === '>' || rest === '|-' || rest === '>-') {
      const block = [];
      let j = i + 1;
      while (j < body.length && (body[j].startsWith('  ') || body[j].trim() === '')) { block.push(body[j].replace(/^ {2}/, '')); j++; }
      fields[key] = block.join('\n').trim();
      i = j - 1;
      continue;
    }
    let value = rest;
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    fields[key] = value;
  }
  return { fields, endLine: end + 1 };
}

const dir = process.argv[2];
const asJson = process.argv.includes('--json');
if (!dir) { console.error('用法: node lint-skill.mjs <skill-dir> [--json]'); process.exit(2); }
const root = resolve(dir);
if (!existsSync(root) || !lstatSync(root).isDirectory()) { console.error('不是目录: ' + root); process.exit(2); }
const skillFile = join(root, 'SKILL.md');
if (!existsSync(skillFile)) { console.error('缺少 SKILL.md: ' + skillFile); process.exit(2); }

const raw = readFileSync(skillFile, 'utf8');
const lines = raw.split('\n');
const fm = parseFrontmatter(lines);
if (fm.err) add('ERROR', 'SKILL.md:1', fm.err);
const f = fm.fields || {};

const dirName = basename(root);
if (!f.name) add('ERROR', 'frontmatter', '缺少 name');
else {
  if (!NAME_RE.test(f.name)) add('ERROR', 'frontmatter', 'name 不合规（只能小写字母/数字/单个连字符，不能以 - 开头结尾）: ' + f.name);
  if (f.name.length > 64) add('ERROR', 'frontmatter', 'name 超过 64 字符: ' + f.name.length);
  if (f.name !== dirName) add('ERROR', 'frontmatter', 'name (' + f.name + ') 与目录名 (' + dirName + ') 不一致，Agent Skills 规范要求两者相同');
}
if (!f.description) add('ERROR', 'frontmatter', '缺少 description（没有它模型不会自动发现这个技能）');
else {
  if (f.description.length > 1024) add('ERROR', 'frontmatter', 'description 超过 1024 字符: ' + f.description.length);
  if (f.description.length < 20) add('WARN', 'frontmatter', 'description 过短，触发面可能不稳: ' + f.description.length + ' 字符');
  if (/[<>]/.test(f.description)) add('WARN', 'frontmatter', 'description 里有尖括号，Claude Code 会显示成 &lt; &gt;，改用方括号');
}
for (const k of Object.keys(f)) {
  if (!SPEC.has(k) && !CC_EXT.has(k)) add('WARN', 'frontmatter', '规范外字段 ' + k + '：Claude Code 静默忽略，上传 claude.ai/Skills API 可能硬失败');
}
const bodyLines = lines.length;
if (bodyLines > 500) add('ERROR', 'SKILL.md', '正文 ' + bodyLines + ' 行，超过 500 行上限，拆到 references/');
else if (bodyLines > 300) add('WARN', 'SKILL.md', '正文 ' + bodyLines + ' 行，超过 ~300 行目标值');

const body = lines.slice(fm.endLine || 0).join('\n');
const refs = new Set();
// 路径正则要认 CJK 文件名：中文模板（如 assets/模板-craft-skill.md）也是技能包的一部分。
// 正则只认 ASCII 时，lint 会把它们当成「引用的路径不存在」，还会连带漏掉死文件检测。
const PATH_REF_RE = /\b((?:references|scripts|plans|templates|assets)\/[A-Za-z0-9._\-\u4e00-\u9fff\u3040-\u30ff\u3000-\u303f\uff00-\uffef\/\*]+)/g;
// 路径尾巴要连中文标点一起清掉。原来的清理表只收了半角与一个全角右括号，
// 于是「做法见 references/stage-0.md）。」这种中文句子里的路径，尾部的中文句号
// 留在串里，existsSync 判成不存在——文件明明在，却报「引用的路径不存在」。
const PATH_TAIL_RE = /[.,;:!?)\]}\u3001\u3002\u300B\u3009\uFF09\uFF0C\uFF1B\uFF1A\uFF01\uFF1F"'\u2018\u2019\u201C\u201D]+$/;
// 路径尾巴也可能不是标点，而是「路径 + 中文散文」。
// 「references/grounding.json（案例編號【cNN】對應 claim id）」这种写法里，
// 正则贪心地把整句中文都吃进路径，文件明明在却报「引用的路径不存在」，
// 还反过来把真实存在的 references/grounding.json 判成死文件。
// 判据：路径必然以扩展名收尾，扩展名之后的东西一定不属于路径。
// 所以在「扩展名 token 结束」处截断；token 后不能再接 . _ - 或字母数字，
// 否则 notes.md.old / v1.2/notes.md 会被切坏。
const PATH_EXT_RE = /\.[A-Za-z0-9]{2,10}(?![A-Za-z0-9._\-])/;
function normalizeRefPath(raw) {
  const m = PATH_EXT_RE.exec(raw);
  if (m) return raw.slice(0, m.index + m[0].length);
  return raw.replace(PATH_TAIL_RE, '');
}
for (const m of body.matchAll(PATH_REF_RE)) refs.add(normalizeRefPath(m[1]));
function walk(d, prefix = '') {
  const out = [];
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const rel = prefix ? prefix + '/' + e.name : e.name;
    if (e.isDirectory()) out.push(...walk(join(d, e.name), rel));
    else out.push(rel);
  }
  return out;
}
const allFiles = walk(root);
for (const r of refs) {
  if (r.includes('*')) {
    const re = new RegExp('^' + r.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '$');
    if (!allFiles.some(p => re.test(p))) add('ERROR', 'SKILL.md', '通配路径没有匹配到任何文件: ' + r);
  } else if (!existsSync(join(root, r))) {
    add('ERROR', 'SKILL.md', '引用的路径不存在: ' + r);
  }
}
for (const m of body.matchAll(/(^|[\s(])(\/[A-Za-z0-9._-]+\/[A-Za-z0-9._\/-]+)/gm)) {
  if (!/^\/(usr|etc|tmp|var|bin)\b/.test(m[2])) add('WARN', 'SKILL.md', '正文出现绝对路径，技能内应使用相对路径（Windows 上绝对路径格式还不同）: ' + m[2].slice(0, 40));
}
// 死文件检测：scripts/ 与 references/ 里的文件如果 SKILL.md 从没引用过，
// 它就是纯死重——模型永远读不到，却一直占着分发体积。
const refSet = new Set(refs);
const isReferenced = (rel) => [...refSet].some((r) => !r.includes('*') && (r === rel || r.startsWith(rel + '/')));
for (const dir of ['scripts', 'references', 'assets']) {
  const d = join(root, dir);
  if (!existsSync(d)) continue;
  for (const f of walk(d)) {
    const rel = dir + '/' + f;
    if (!isReferenced(rel)) add('WARN', rel, 'SKILL.md 没有引用这个文件，它不会被用到（死文件）');
  }
}

// 按原文体量校验脚本配置：短文不该带检索脚本，长度声明写不出来就不查。
const sizeM = /(?:原文体量|原文规模|source size)[^0-9]{0,12}([0-9][0-9,]*)\s*(?:字|词|words?)/i.exec(body);
if (sizeM) {
  const n = parseInt(sizeM[1].replace(/,/g, ''), 10);
  const hasScripts = existsSync(join(root, 'scripts'));
  if (hasScripts && n > 0 && n < 30000) add('WARN', 'scripts', '原文体量 ' + n + ' 字却带了 scripts/：短原文不该配检索脚本（类型 D 不配脚本）');
}

// ============================ 文档与实现一致性 ============================
// references/distillation-strategies.md 里的权重与阈值，是 Agent 仲裁路由时**直接读**的依据。
// 它一旦和 scripts/extract-text.mjs 的常量漂移，Agent 就会拿着过期权重做裁决——
// 这类错 lint 原本查不出来（它不看内容），只能在这里钉住。
// 只在「抽取器 + 判据文档」同时存在时启用，其它技能不受影响。
function checkDocCodeConsistency(root) {
  const codePath = join(root, 'scripts', 'extract-text.mjs');
  const docPath = join(root, 'references', 'distillation-strategies.md');
  if (!existsSync(codePath) || !existsSync(docPath)) return;
  const code = readFileSync(codePath, 'utf8');
  const doc = readFileSync(docPath, 'utf8');
  const skillMdPath = join(root, 'SKILL.md');
  const skillMd = existsSync(skillMdPath) ? readFileSync(skillMdPath, 'utf8') : '';
  const WHERE = 'references/distillation-strategives.md';
  const numOf = (src, re) => { const m = re.exec(src); return m ? Number(m[1]) : null; };
  const constOf = (name) => numOf(code, new RegExp('const\\s+' + name + '\\s*=\\s*(\\d+)'));
  const rowOf = (src, re) => src.split('\n').find((l) => re.test(l)) || '';
  const cell = (row) => { const c = row.split('|'); return c.length > 2 ? c[2] : ''; };
  const mismatch = (what, docV, codeV, where) => {
    if (docV === null || codeV === null) {
      add('WARN', where, what + '：没能从文档或代码里解析出数值，检查规则需与文件结构同步更新');
      return;
    }
    if (docV !== codeV) {
      add('ERROR', where, what + ' 与实现不一致：文档写 ' + docV + '，代码是 ' + codeV + '。' +
        'Agent 仲裁路由时直接读这些数字，漂移了就会拿着过期权重做裁决');
    }
  };

  // ---- 1) 权重表：文档 §1.5 的每一行必须与代码里的 softScores 逐项同序同值 ----
  const softBlock = /const softScores = \{([\s\S]*?)\n  \};/.exec(code);
  if (!softBlock) {
    add('ERROR', WHERE, 'extract-text.mjs 里找不到 softScores——判据文档的权重表已无处对照，检查规则需同步更新');
    return;
  }
  for (const t of ['A', 'B', 'C', 'D', 'E', 'F']) {
    const seg = new RegExp('\\b' + t + ':\\s*([^\\n]*)').exec(softBlock[1]);
    if (!seg) { add('WARN', WHERE, '代码里找不到类型 ' + t + ' 的权重定义，权重表检查跳过'); continue; }
    const codeWeights = (seg[1].match(/(\d+)\s*\*\s*feat\.\w+/g) || []).map((s) => Number(/(\d+)/.exec(s)[1]));
    const row = doc.split('\n').find((l) => l.trim().startsWith('| ' + t + ' '));
    if (!row) { add('WARN', WHERE, '判据文档里找不到类型 ' + t + ' 的权重行（| ' + t + ' ...），权重检查跳过'); continue; }
    const docWeights = (cell(row).match(/\d+/g) || []).map(Number);
    if (docWeights.join(',') !== codeWeights.join(',')) {
      add('ERROR', WHERE, '类型 ' + t + ' 的权重与实现不一致：文档 [' + docWeights.join(' / ') + ']，代码 [' + codeWeights.join(' / ') + ']。' +
        'Agent 仲裁低置信度路由时直接读这张表——漂移了就会拿着过期权重做裁决');
    }
  }

  // ---- 2) 置信度门槛：§1.5 与 SKILL.md 各有一张表，两处都要与 CONF_* 常量一致 ----
  const confRules = [
    { name: 'CONF_HIGH_GAP', row: 'high', from: (r) => numOf(r, /最高分\s*−\s*次高分\s*≥\s*(\d+)/) },
    { name: 'CONF_MIN_TOP', row: 'high', from: (r) => numOf(r, /最高分\s*≥\s*(\d+)/) },
    { name: 'CONF_MED_GAP', row: 'medium', from: (r) => numOf(r, /差距\s*≥\s*(\d+)\s*但/) },
    { name: 'CONF_LOW_TOP', row: 'low', from: (r) => numOf(r, /最高分\s*<\s*(\d+)/) },
    { name: 'CONF_FLOOR', row: 'low', from: (r) => numOf(r, /六类都没过\s*(\d+)\s*分线/) }
  ];
  const confRows = (src) => ({
    high: rowOf(src, /^\|\s*high\s*\|/),
    medium: rowOf(src, /^\|\s*medium\s*\|/),
    low: rowOf(src, /^\|\s*low\s*\|/)
  });
  for (const rule of confRules) {
    const v = constOf(rule.name);
    if (v === null) { add('WARN', WHERE, '代码里找不到常量 ' + rule.name + '，置信度检查跳过'); continue; }
    const dr = confRows(doc);
    mismatch('判据文档 §1.5 的 ' + rule.name, rule.from(dr[rule.row] || ''), v, WHERE);
    if (skillMd) {
      const sr = confRows(skillMd);
      mismatch('SKILL.md 置信度表的 ' + rule.name, rule.from(sr[rule.row] || ''), v, 'SKILL.md');
    }
  }

  // ---- 3) §0 判据表里的具名常量 ----
  const named = [
    { name: 'A_STEPS_MIN', row: /\*\*A：可执行顺序结构\*\*/, re: /步骤标记\s*≥\s*(\d+)/ },
    { name: 'CLAUSE_MIN', row: /\*\*A：可执行顺序结构\*\*/, re: /编号层级\s*≥\s*(\d+)/ },
    { name: 'A_ACCEPT_MIN', row: /\*\*A：可判定的完成标志\*\*/, re: /验收条件\s*≥\s*(\d+)/ },
    { name: 'A_SPREAD_MIN', row: /\*\*A：可判定的完成标志\*\*/, re: /覆盖\s*≥\s*(\d+)\s*个章节/ },
    { name: 'A_STEPS_STRONG', row: /\*\*A：可判定的完成标志\*\*/, re: /步骤标记\s*≥\s*(\d+)/ },
    { name: 'A_MAX_WORDS', row: /\*\*A：体量上限\*\*/, re: /≤\s*(\d+)\s*词/ },
    { name: 'CLAUSE_MIN', row: /\*\*B：编号层级/, re: /编号层级\s*≥\s*(\d+)/ },
    { name: 'GUJI_CHAPTER_MIN', row: /\*\*A：可执行顺序结构\*\*/, re: /古籍篇名\s*≥\s*(\d+)/ },
    { name: 'ROUTE_B_MIN_WORDS', row: /\*\*体量兜底\*\*/, re: />\s*(\d+)\s*词/ },
    { name: 'ROUTE_D_MAX_WORDS', row: /\*\*体量兜底\*\*/, re: /<\s*(\d+)\s*词/ }
  ];
  for (const n of named) {
    const v = constOf(n.name);
    if (v === null) { add('WARN', WHERE, '代码里找不到常量 ' + n.name + '，判据表检查跳过'); continue; }
    mismatch('§0 判据表的 ' + n.name, numOf(rowOf(doc, n.row), n.re), v, WHERE);
  }

  // ---- 4) 写死在判据表达式里的字面量阈值（代码里没有具名常量，但文档里写死了数）----
  const literals = [
    { label: '框架词下限（framework）', codeRe: /signals\.framework\s*>=\s*(\d+)/, docRe: /框架词\s*≥\s*(\d+)/ },
    { label: '多层级结构下限（hierarchy）', codeRe: /signals\.hierarchy\s*>=\s*(\d+)/, docRe: /多层级结构\s*≥\s*(\d+)/ },
    { label: '技法术语下限（craft）', codeRe: /signals\.craft\s*>=\s*(\d+)/, docRe: /技法术语密度\*\*\s*\|\s*≥\s*(\d+)/ },
    { label: '思辨连接词下限（philosophy）', codeRe: /signals\.philosophy\s*>=\s*(\d+)/, docRe: /思辨连接词\*\*\s*\|\s*≥\s*(\d+)/ }
  ];
  for (const l of literals) {
    mismatch('§0 判据表的 ' + l.label, numOf(doc, l.docRe), numOf(code, l.codeRe), WHERE);
  }

  // ---- 4b) C 类硬判据的两个下限 ----
  // V9 把它从「隐喻 + 第一人称 ≥ 3」拆成两个独立门槛：加法口径会把引语里的第一人称
  // 算进去（禮記的 4 次「我」全在引书语录里），于是制度条文集被判成 C 且 confidence=high。
  // 文档若还写加法口径，Agent 仲裁时就会照旧口径把引语当叙述者自述。
  const cNamed = [
    { name: 'C_METAPHOR_MIN', docRe: /隐喻\s*≥\s*(\d+)/ },
    { name: 'C_FIRSTPERSON_MIN', docRe: /第一人称\s*≥\s*(\d+)/ }
  ];
  for (const n of cNamed) {
    const v = constOf(n.name);
    if (v === null) { add('WARN', WHERE, '代码里找不到常量 ' + n.name + '，C 类判据检查跳过'); continue; }
    mismatch('§0 判据表的 ' + n.name, numOf(doc, n.docRe), v, WHERE);
  }

  // ---- 5) §8 速查表的判定阈值行：同一批阈值，换个表格再抄一遍 ----
  const quick = rowOf(doc, /^\|\s*判定阈值\s*\|/);
  if (quick) {
    mismatch('§8 速查表的编号层级下限', numOf(quick, /编号≥(\d+)/), constOf('CLAUSE_MIN'), WHERE);
    mismatch('§8 速查表的隐喻下限', numOf(quick, /隐喻≥(\d+)/), constOf('C_METAPHOR_MIN'), WHERE);
    mismatch('§8 速查表的第一人称下限', numOf(quick, /第一人称≥(\d+)/), constOf('C_FIRSTPERSON_MIN'), WHERE);
    mismatch('§8 速查表的技法术语下限', numOf(quick, /技法术语≥(\d+)/), numOf(code, /signals\.craft\s*>=\s*(\d+)/), WHERE);
  } else {
    add('WARN', WHERE, '找不到 §8 速查表的判定阈值行，速查表检查跳过');
  }

  // ---- 6) 特征名与文档用词要同步（措辞漂移，判 WARN）----
  // 代码把「通用因果词」从 E 的硬判据里剥离之后，文档若还写「论证连接词≥N」，
  // 就等于把因果词重新算进 E——数值对得上、含义却反了，最难发现。
  if (/feat\.philosophy\b/.test(code) && /论证连接词\s*≥/.test(doc)) {
    add('WARN', WHERE, '判据文档里还有「论证连接词≥N」的旧写法：代码里 E 的硬判据只认思辨连接词（philosophy），' +
      '通用因果词已剥离成独立特征（causal）——数值对得上但含义反了，Agent 会把因果词重新算进 E');
  }
  for (const pair of [['causal', '通用因果词'], ['framework', '框架词'], ['hierarchy', '多层级结构']]) {
    if (new RegExp('feat\\.' + pair[0] + '\\b').test(code) && doc.indexOf(pair[1]) < 0) {
      add('WARN', WHERE, '代码里有特征 ' + pair[0] + '，但判据文档里找不到「' + pair[1] + '」——Agent 看不到这个特征的存在');
    }
  }
}

// ============================ 0 依赖合规 ============================
// 这套技能承诺「解压即可运行」。任何第三方包、锁文件或安装指令都会破坏这个承诺，
// 所以在这里硬拦，而不是靠约定。
const TEXT_EXT = new Set(['.md', '.mjs', '.js', '.json', '.txt']);
const MANIFESTS = ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock',
  'pnpm-lock.yaml', 'requirements.txt', 'Pipfile', 'poetry.lock', 'go.mod', 'Cargo.toml'];

for (const name of readdirSync(root)) {
  if (MANIFESTS.includes(name)) add('ERROR', name, '技能包里不能有依赖清单或锁文件：这套技能承诺解压即用，不需要任何安装步骤');
  if (name === 'node_modules' || name === 'vendor') add('ERROR', name, '技能包里不能带依赖目录');
}

// 演进目录（遥测 / 补丁 / 备份快照）不是技能包的可分发内容。
// 备份里存的是旧版脚本，拿它判「零依赖」会平白多出一堆告警——
// 那是历史快照，不是这个技能包要分发的代码。
// evals/ 是评测工作区（题目、两组输出、盲评记录），同样不是技能内容。
const SKIP_SCAN = ['evolution/', 'evals/'];
function walkSkill(d) {
  return walk(d).filter((f) => !SKIP_SCAN.some((s) => f.startsWith(s)));
}

const IMPORT_RE = /^\s*(?:import\s[^'"]*from\s*|import\s*|export\s[^'"]*from\s*)['"]([^'"]+)['"]/gm;
const REQUIRE_RE = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
for (const f of walkSkill(root)) {
  if (!/\.(mjs|js|cjs)$/.test(f)) continue;
  const src = readFileSync(join(root, f), 'utf8');
  const specs = [];
  for (const m of src.matchAll(IMPORT_RE)) specs.push(m[1]);
  for (const m of src.matchAll(REQUIRE_RE)) specs.push(m[1]);
  for (const s of specs) {
    if (s.startsWith('node:')) continue;
    if (s.startsWith('./') || s.startsWith('../')) continue;
    add('ERROR', f, '引入了第三方包 "' + s + '"：只允许 node: 内建模块，技能包必须解压即用');
  }
  for (const m of src.matchAll(/execFileSync\(\s*['"]([a-zA-Z0-9_.-]+)['"]/g)) {
    add('WARN', f, '调用外部命令 "' + m[1] + '"：这是系统工具，不是所有平台都有（Windows 尤其），必须保证缺它时能优雅降级');
  }
}

// 安装指令：全文匹配，但排除否定句（「不需要 npm install」是合规声明，不是安装步骤），
// 并先剥掉代码注释，免得技能自己的说明文字被判违规。
const INSTALL_RE = /\b(npm\s+(?:i|install|ci)\b|pnpm\s+(?:i|install|add)\b|yarn\s+add\b|pip3?\s+install\b|apt-get\s+install\b|brew\s+install\b)/i;
const NEGATED = /(不需要|无需|禁止|不要|不得|never|not required|must not|without installing)/i;
for (const f of walkSkill(root)) {
  if (!TEXT_EXT.has(extname(f))) continue;
  let src = readFileSync(join(root, f), 'utf8');
  if (/\.(mjs|js|cjs)$/.test(f)) src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const line of src.split('\n')) {
    if (NEGATED.test(line)) continue;
    const m = INSTALL_RE.exec(line);
    if (m) add('ERROR', f, '出现了安装指令 "' + m[1].trim() + '"：这套技能承诺解压即用，不能要求使用者先装东西');
  }
}

for (const name of readdirSync(root)) {
  if (FORBIDDEN_FILES.includes(name)) add('WARN', name, 'MCode 规范默认不建这个文件（给人看的文档会挤占模型上下文）');
  if (FORBIDDEN_DIRS.includes(name)) add('WARN', name, 'MCode 规范默认不建这个目录');
}

// ============================ 文档与实现一致性 ============================
checkDocCodeConsistency(root);

const errors = findings.filter(x => x.level === 'ERROR');
const warns = findings.filter(x => x.level === 'WARN');
if (asJson) {
  console.log(JSON.stringify({ dir: root, ok: errors.length === 0, errors: errors.length, warnings: warns.length, findings }, null, 1));
} else {
  for (const x of findings) console.log(x.level + '  ' + x.where + '  ' + x.msg);
  console.log('---');
  console.log((errors.length === 0 ? 'PASS' : 'FAIL') + '  errors=' + errors.length + ' warnings=' + warns.length + '  lines=' + bodyLines + '  name=' + (f.name || '?') + '  desc=' + (f.description ? f.description.length : 0) + ' chars');
}
process.exit(errors.length === 0 ? 0 : 1);
