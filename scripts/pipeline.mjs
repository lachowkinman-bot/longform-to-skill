#!/usr/bin/env node
// pipeline.mjs — 「长文 → 技能」主流程编排（V9 脚本下沉）
//
// 把「长文 → 技能」的主流程包成两个可重复执行的子命令：
//   prepare  抽取 → 精華包 → 腳手架：Agent 只读精華包，不再通读全文
//   verify   lint → ground-check → license-scan → eval → retrospect 串聯驗收
//
// 用法:
//   node scripts/pipeline.mjs prepare <輸入檔或目錄> --out-dir <工作目錄>
//        [--name <name>] [--route <A|B|C|D|E|F>] [--force]
//   node scripts/pipeline.mjs verify <技能目錄>
//        [--manifest <file>] [--source <file>] [--grounding <file>] [--original <file>]
//        [--skip-eval] [--allow-copy] [--notice <文字>] [--permission <文字>]
//        [--adjudicated-route <A|B|C|D|E|F>]
//
// 退出码：0 成功 / 1 有闸门失败 / 2 输入或依赖有问题
//
// 约束（与技能包其它脚本一致）：
//   · 零第三方依赖，只用 node: 内建模块；
//   · 技能包内路径一律从 import.meta.url 推，不依赖 process.cwd()；工作目录从 --out-dir 传入；
//   · 不删文件：目标已存在且未加 --force 时保留旧文件；
//   · 中文注释与中文输出。
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

// ============================ 常量 ============================
const SKILL_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SCRIPTS_DIR = join(SKILL_ROOT, 'scripts');
const EXTRACT_SCRIPT = join(SCRIPTS_DIR, 'extract-text.mjs');
const SCAFFOLD_SCRIPT = join(SCRIPTS_DIR, 'scaffold-skill.mjs');
const LINT_SCRIPT = join(SCRIPTS_DIR, 'lint-skill.mjs');
const GROUND_SCRIPT = join(SCRIPTS_DIR, 'ground-check.mjs');
const LICENSE_SCRIPT = join(SCRIPTS_DIR, 'license-scan.mjs');
const EVAL_SCRIPT = join(SCRIPTS_DIR, 'eval-skill.mjs');
const RETROSPECT_SCRIPT = join(SCRIPTS_DIR, 'retrospect.mjs');

const MAX_PACK_LINES = 1200;      // 精華包自身行数上限
const MAX_PACK_RATIO = 0.15;       // 精華包体积上限（占全文比例）
const MAX_POINTS_PER_CHUNK = 8;    // 每章要點上限（规格要求）
const MAX_POINT_CHARS = 90;        // 单条要點截取长度
const MAX_METRICS = 40;            // 量化指标条数上限
const MAX_TERMS = 40;              // 关键术语条数上限
const MAX_TERM_CANDIDATES = 200;   // 术候选池上限（防止超大书扫描过慢）

// ============================ CLI ============================
const argv = process.argv.slice(2);

// 需要帶值的選項：解析位置參數時要把它們的值跳過，否則 `prepare --out-dir X 輸入`
// 會把 X 當成輸入。
const VALUE_OPTS = new Set([
  '--out-dir', '--name', '--route', '--title', '--manifest', '--source',
  '--grounding', '--original', '--notice', '--permission', '--adjudicated-route',
]);

function opt(name, dflt) {
  const i = argv.indexOf(name);
  if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(name + '='));
  if (eq) return eq.slice(name.length + 1);
  return dflt;
}
function flag(name) { return argv.includes(name) || argv.some((a) => a.startsWith(name + '=')); }
function positional() {
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      if (VALUE_OPTS.has(a) && !a.includes('=')) i++;   // 跳過選項的值
      continue;
    }
    return a;
  }
  return null;
}
function usage() {
  console.error('用法:');
  console.error('  node scripts/pipeline.mjs prepare <輸入檔或目錄> --out-dir <工作目錄>');
  console.error('       [--name <name>] [--route <A|B|C|D|E|F>] [--force]');
  console.error('  node scripts/pipeline.mjs verify <技能目錄>');
  console.error('       [--manifest <file>] [--source <file>] [--grounding <file>] [--original <file>]');
  console.error('       [--skip-eval] [--allow-copy] [--notice <文字>] [--permission <文字>]');
}

// ============================ 通用工具 ============================
// 跑子脚本：统一用 process.execPath + execFileSync，不拼 shell 字符串。
// 返回 { code, out, err }：退出码 0 通过 / 1 有发现 / 2 输入或依赖有问题。
function runNode(script, args) {
  try {
    const out = execFileSync(process.execPath, [script].concat(args), {
      encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, out: out || '', err: '' };
  } catch (e) {
    return {
      code: typeof e.status === 'number' ? e.status : 1,
      out: (e.stdout || '').toString(),
      err: (e.stderr || e.message || '').toString(),
    };
  }
}

// 子脚本的最后一条结论行：优先找 PASS/FAIL 开头的那行，其次最后一条非空行。
// 返回 { text, status }：status 为空表示子脚本没给 PASS/FAIL 前缀，由本脚本自己判。
function summarize(out, err) {
  const lines = String(out || '').split('\n').map((s) => s.trim()).filter(Boolean);
  const marked = lines.filter((l) => /^(PASS|FAIL|SKIP)/.test(l));
  if (marked.length) {
    const last = marked[marked.length - 1];
    return { text: last.replace(/^(PASS|FAIL|SKIP)\s*/, ''), status: /^(PASS|FAIL|SKIP)/.exec(last)[1] };
  }
  if (lines.length) return { text: lines[lines.length - 1], status: '' };
  const elines = String(err || '').split('\n').map((s) => s.trim()).filter(Boolean);
  return { text: elines.length ? elines[elines.length - 1] : '（無輸出）', status: '' };
}

// 显示宽度：中日韩字符占两列，padEnd 按字符数补位会让表格错位，这里按列宽补。
function dispWidth(s) {
  let w = 0;
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    const wide = (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf)
      || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff)
      || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60)
      || (c >= 0xffe0 && c <= 0xffe6) || (c >= 0x20000 && c <= 0x3fffd);
    w += wide ? 2 : 1;
  }
  return w;
}
function padTo(s, width) {
  const t = String(s);
  return t + ' '.repeat(Math.max(0, width - dispWidth(t)));
}
function clip(s, maxCols) {
  const t = String(s).replace(/\s+/g, ' ').trim();
  if (dispWidth(t) <= maxCols) return t;
  let out = '';
  for (const ch of t) {
    if (dispWidth(out + ch) > maxCols - 1) break;
    out += ch;
  }
  return out + '…';
}
function truncate(s, n) {
  const t = String(s);
  return t.length > n ? t.slice(0, n) + '…' : t;
}
function kebab(s) {
  return String(s || '')
    .replace(/\.[A-Za-z0-9]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'skill';
}
function num(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

// ============================ 文本特征 ============================
const CJK_NUM = '〇零一二三四五六七八九十百千万亿两兩';
const UNIT_CHARS = '個个位名人米尺寸里年歲岁月日時时刻分秒斗石升斤錢钱遍次條条款項项章篇卷頁页種類类級级等倍成天旬世代門门段步層层階阶場场組组部';
// 英文對照：V9 原本只認中文單位與中文信號，英文書的精華包恆為 0 條要點。
// 這裡每一條都補上英文寫法，門檻與中文側保持一致（不是放寬，是補齊另一種語言）。
const EN_UNIT = 'dollars?|cents?|percent|per cent|years?|months?|weeks?|days?|hours?|minutes?|seconds?|pages?|words?|letters?|people|persons?|miles?|acres?|bushels?|pounds?|ounces?|tons?|units?|cases?|steps?|times?|degrees?|questions?|items?|articles?|chapters?|parts?|places?|copies';
const NUM_UNIT_RE = new RegExp('[' + CJK_NUM + '0-9０-９]{1,12}[' + UNIT_CHARS + ']'
  + '|\\b\\d{1,9}(?:,\\d{3})*\\s+(?:' + EN_UNIT + ')\\b', 'i');
const PROHIBITION_RE = /(不得|不可|不[許许可該该當当能]|毋|勿|莫|無|无|禁|必須|必须|須|须|應|应|當|当|宜|凡|一律)|\b(?:Never|Do not|Don't|Must not|Shall not|Should not|Cannot|Avoid|Required|Essential|Necessary)\b/;
const DEF_RE = /(者[，,]|曰|謂之|谓之|名之|稱之|称为)|\b(?:is called|are called|means|refers to|defined as|consists of)\b/i;
const QUOTE_RE = /「([^」]{2,12})」|"([^"]{2,60})"|'([^']{2,60})'/;
const ARTIFACT_RE = /(者|曰|為|为|作|立|稱|称|謂|谓|等|之|禮|礼|制|法|儀|仪|器|服|事|節|节|數|数|官|學|学|門|门|類|类|種|种|期|步|度|行)|\b(?:principle|method|system|process|rule|plan|step|habit|discipline|process|principles|methods|systems)\b/i;
const CLAUSE_END = '。；！？';
// 英文句号切句时要躲开的缩写：Mr. / e.g. / etc. —— 否则一句话被切成碎片，行号回查仍在但语义已碎。
const EN_ABBREV = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'jr', 'sr', 'prof', 'vs', 'etc', 'no', 'vol', 'ch', 'pp', 'fig', 'inc', 'ltd', 'co', 'e.g', 'i.e', 'a.m', 'p.m', 'cf', 'al', 'approx', 'dept', 'est', 'min', 'max', 'sec', 'esp']);

// 古腾伯格式的版权样板行：抽取器目前没剥干净（stripGutenbergMarkers 用了改写前的行号，
// END 标记会漏进 source.txt），精華包自己先挡掉，别让版权声明占了要點名額。
const BOILERPLATE_RE = [
  /\*\*\*\s*(START|END) OF (THE|THIS) PROJECT GUTENBERG/i,
  /^Updated editions will replace/i,
  /^concept and trademark/i,
  /^Project Gutenberg is a registered trademark/i,
  /^electronic works to protect/i,
  /^START OF (THE|THIS) PROJECT GUTENBERG/i,
  /^END OF (THE|THIS) PROJECT GUTENBERG/i,
];
function isBoilerplate(line) {
  const t = line.trim();
  if (!t) return false;
  return BOILERPLATE_RE.some((re) => re.test(t));
}

// 切句：分句必须是原行的一个子串，行号回查才查得到。
function splitClauses(text) {
  const out = [];
  let buf = '';
  const flush = () => { if (buf.trim()) out.push(buf.trim()); buf = ''; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    buf += ch;
    if (CLAUSE_END.includes(ch)) { flush(); continue; }
    if (ch === ';' || ch === '!' || ch === '?') { flush(); continue; }
    if (ch === '.') {
      const before = buf.slice(0, -1);
      const ab = /([A-Za-z][A-Za-z.]*)$/.exec(before);
      if (ab && EN_ABBREV.has(ab[1].toLowerCase().replace(/\.$/, ''))) continue;  // 缩写点，不切
      if (/\d$/.test(before) && /^\s*\d/.test(text.slice(i + 1))) continue;         // 小数点，不切
      flush();
      continue;
    }
  }
  flush();
  return out;
}

// 去掉分句开头的残标点（上句留下的收尾引号等）。只动开头，尾部不动，
// 剩下的仍然是原行的连续子串，行号回查照样查得到。
function tidyClause(text) {
  return text.replace(/^[」』）)\]】〉》、，,。；：:！？!\s]+/, '');
}

// 判定一条分句是不是「可判定的事实／数字／术语／禁止项」，并给出类型标签。
function classifyClause(text) {
  const kinds = [];
  let score = 0;
  if (NUM_UNIT_RE.test(text)) { score += 4; kinds.push('數字'); }
  if (DEF_RE.test(text)) { score += 3; kinds.push('定義'); }
  if (PROHIBITION_RE.test(text)) { score += 2; kinds.push('禁止'); }
  if (QUOTE_RE.test(text)) { score += 2; kinds.push('術語'); }
  if (text.length >= 12 && text.length <= 140) score += 1;
  if (text.length > 180) score -= 2;
  if (text.length < 8) score -= 3;
  if (/[。！？；]$/.test(text)) score += 1;
  return { score, kinds };
}

// 类型标签：按 数字 > 定义 > 禁止 > 术语 的优先级取前两个。
function kindLabel(kinds) {
  const order = ['數字', '定義', '禁止', '術語'];
  const ranked = order.filter((k) => kinds.includes(k));
  return ranked.slice(0, 2).join('·') || '事實';
}

// ============================ 精華包 ============================
// 精華包是给 Agent 读的唯一入口：它只给「可回查」的结论，不复述全文。
// 硬规矩：每条要點都是 source.txt 某一行的原文截取，行号写死，错了比没有更糟。
function collectChunkCandidates(lines, chunks) {
  return chunks.map((c) => {
    const cands = [];
    for (let ln = c.startLine; ln <= c.endLine; ln++) {
      const raw = lines[ln - 1];
      if (raw === undefined) continue;
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith('#')) continue;              // 标题行
      if (/^[-=*_\s]+$/.test(line)) continue;           // 分隔线
      if (isBoilerplate(line)) continue;               // 版权样板行
      if (line.length < 6) continue;
      for (const cl of splitClauses(line)) {
        const text = tidyClause(cl);
        if (!text) continue;
        const info = classifyClause(text);
        if (!info.kinds.length) continue;              // 没有可判定信号 → 不用
        cands.push({ line: ln, text, score: info.score, kinds: info.kinds });
      }
    }
    // 权重：候选越多、分数越高，这一章越「可判定」，分到的要點额度也越多。
    const weight = cands.reduce((a, x) => a + Math.max(0, x.score), 0) + cands.length;
    return { chunk: c, cands, weight };
  });
}

// 把要點行数预算按章权重分配，单章上限 8 条，至少 1 条（有候选的章）。
function allocatePoints(prepared, budget, minPerChunk) {
  const alloc = prepared.map((p) => ({ ...p, want: 0 }));
  const usable = alloc.filter((p) => p.cands.length > 0);
  if (!usable.length) return alloc;
  const sumW = usable.reduce((a, p) => a + p.weight, 0) || 1;
  for (const p of usable) {
    p.want = Math.max(minPerChunk, Math.min(MAX_POINTS_PER_CHUNK, Math.round(budget * p.weight / sumW)));
  }
  // 总量对齐：先砍超额，再补不足（顺序固定，结果可复现）。
  const total = () => usable.reduce((a, p) => a + p.want, 0);
  let guard = 0;
  while (total() > budget && guard++ < 10000) {
    const victim = usable.filter((p) => p.want > minPerChunk).sort((a, b) => b.want - a.want || (a.chunk.id < b.chunk.id ? -1 : 1))[0];
    if (!victim) break;
    victim.want -= 1;
  }
  guard = 0;
  while (total() < budget && guard++ < 10000) {
    const room = usable.filter((p) => p.want < MAX_POINTS_PER_CHUNK && p.want < p.cands.length)
      .sort((a, b) => (b.want / b.weight) - (a.want / a.weight) || (a.chunk.id < b.chunk.id ? -1 : 1))[0];
    if (!room) break;
    room.want += 1;
  }
  return alloc;
}

// 选一条要點：按分数取，同一行只取一条（保证行号分散），不够再允许同行取第二句。
function pickPoints(cands, want) {
  const sorted = cands.slice().sort((a, b) => (b.score - a.score) || (a.line - b.line));
  const picked = [];
  const perLine = new Map();
  for (const c of sorted) {
    if (picked.length >= want) break;
    const n = perLine.get(c.line) || 0;
    if (n >= 1) continue;
    perLine.set(c.line, n + 1);
    picked.push(c);
  }
  for (const c of sorted) {
    if (picked.length >= want) break;
    if (picked.some((p) => p.text === c.text)) continue;
    picked.push(c);
  }
  picked.sort((a, b) => (a.line - b.line) || (b.score - a.score));
  return picked;
}

// 全文扫描「数字 + 单位 + 对象」的句子：这是 A 类产物「完成标志」的来源。
function collectMetrics(lines, max) {
  const hits = [];
  const seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    if (isBoilerplate(line)) continue;
    for (const cl of splitClauses(line)) {
      const text = tidyClause(cl);
      if (!text || !NUM_UNIT_RE.test(text)) continue;
      const key = text.replace(/\s+/g, '');
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push({ line: i + 1, text, artifact: ARTIFACT_RE.test(text) });
    }
  }
  // 有「对象/产出物」标记的排前面，其余按行号补齐。
  hits.sort((a, b) => (b.artifact - a.artifact) || (a.line - b.line));
  const picked = hits.slice(0, max);
  picked.sort((a, b) => a.line - b.line);
  return { list: picked, total: hits.length };
}

// 关键术语：篇名 + 引号短术语 + 「X者」定义头，按出现次数排序。
// 定义头要洗一遍虚词：「禮也者」是古文的话题标记，剥掉句尾「也」才是术语本体；
// 「此四者」这种剥完只剩数词的直接丢掉，否则术语表会被碎片占满。
const FUNC_LEAD_RE = /^[夫其此凡是之也以]+/;
const FUNC_TAIL_RE = /[也之夫其此凡是]+$/;
const NUM_ONLY_RE = /^[〇零一二三四五六七八九十百千万亿两兩\d]+$/;
function cleanDefinitionHead(raw) {
  const t = String(raw || '').replace(FUNC_LEAD_RE, '').replace(FUNC_TAIL_RE, '');
  if (!t || NUM_ONLY_RE.test(t)) return null;
  return t;
}
function collectTerms(lines, chunks, max) {
  const cands = new Map();   // 术語 → { line, minCount }
  const add = (term, line, minCount, maxLen) => {
    const t = String(term || '').trim();
    if (!t || t.length > (maxLen || 24)) return;
    if (cands.has(t)) return;
    cands.set(t, { line, minCount });
  };
  for (const c of chunks) if (c.title) add(c.title, c.startLine, 1, 48);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isBoilerplate(line)) continue;
    for (const m of line.matchAll(/「([^」]{2,12})」/g)) {
      if (!/[，。；！？、：]/.test(m[1])) add(m[1], i + 1, 2);
    }
    for (const m of line.matchAll(/"([^"]{3,48})"/g)) {
      if (!/[，。；！？、：]/.test(m[1])) add(m[1], i + 1, 2, 48);
    }
    // 英文专有术语：连续两个以上首字母大写的词组（Formless Substance / the Certain Way）。
    // 句首那个词不算——那是句子开头，不是术语。
    for (const m of line.matchAll(/\b([A-Z][A-Za-z'’-]+(?:\s+[A-Z][A-Za-z'’-]+){1,3})\b/g)) {
      const before = line.slice(0, m.index).trimEnd();
      const tail = before.slice(-1);
      if (tail === '' || '.!?;:'.includes(tail)) continue;   // 句首，跳过
      const t = m[1].trim();
      if (t.length < 8 || t.length > 40) continue;
      add(t, i + 1, 2, 40);
    }
    for (const cl of splitClauses(line.trim())) {
      const d = /([\u4e00-\u9fff]{1,4})者[，,]/.exec(cl);
      if (!d) continue;
      const head = cleanDefinitionHead(d[1]);
      if (!head) continue;
      add(head, i + 1, head.length >= 2 ? 2 : 8);   // 单字術語要够高频才留
    }
  }
  const pool = [...cands.entries()].slice(0, MAX_TERM_CANDIDATES);
  const rows = [];
  for (const [term, meta] of pool) {
    let count = 0;
    let firstLine = meta.line;
    for (let i = 0; i < lines.length; i++) {
      const n = countIn(lines[i], term);
      if (!n) continue;
      count += n;
      if (firstLine === meta.line) firstLine = i + 1;
    }
    if (count < meta.minCount) continue;
    rows.push({ term, count, firstLine });
  }
  rows.sort((a, b) => (b.count - a.count) || (a.firstLine - b.firstLine));
  return rows.slice(0, max);
}
function countIn(hay, needle) {
  let n = 0;
  let idx = hay.indexOf(needle);
  while (idx >= 0) { n += 1; idx = hay.indexOf(needle, idx + needle.length); }
  return n;
}

// 生成精華包文本。cfg = { pointBudget, maxMetrics, maxTerms }
function buildPack(manifest, sourceText, cfg) {
  const lines = sourceText.split('\n').map((l) => l.replace(/\r$/, ''));
  const rawChunks = (manifest.chunks && manifest.chunks.length ? manifest.chunks : manifest.outline) || [];
  const chunks = rawChunks.map((c) => ({
    id: c.id, title: c.title || '', startLine: c.startLine, endLine: c.endLine, words: c.words || 0,
  }));
  const prepared = collectChunkCandidates(lines, chunks);
  const alloc = allocatePoints(prepared, cfg.pointBudget, cfg.minPerChunk === undefined ? 1 : cfg.minPerChunk);
  const route = manifest.route || {};
  const stats = manifest.stats || {};
  const noise = manifest.noise || {};
  const classMeta = route.classMeta || {};

  const out = [];
  const push = (s) => out.push(s);

  // ---------- 头部 ----------
  const routeName = classMeta[route.recommended] ? classMeta[route.recommended].name : '';
  const confidence = route.confidence || 'unknown';
  const needArb = confidence === 'low';
  const scoreLine = ['A', 'B', 'C', 'D', 'E', 'F']
    .map((k) => k + ' ' + ((route.scores && route.scores[k] !== undefined) ? route.scores[k] : '?')).join(' ｜ ');
  const inputs = manifest.inputs || {};
  const fileCount = Array.isArray(inputs.files) ? inputs.files.length : 1;

  push('# 精華包：' + (cfg.title || '長文'));
  push('');
  push('> **這是節選，不是全文。** 每條要點都是 `_extracted/source.txt` 某一行的原文截取，');
  push('> 行號（`[L123]`）即 source.txt 的行號，可直接回查。');
  push('> 本包只覆蓋全文的一小部分：細節以原文為準，寫產品前對關鍵斷言回查 source.txt。');
  push('');

  push('## 0. 路由與體量');
  push('');
  push('| 項目 | 內容 |');
  push('|---|---|');
  push('| 腳本建議路由 | ' + (route.recommended || '?') + (routeName ? '（' + routeName + '）' : '') + (cfg.routeOverride ? '；本輪人工覆蓋為 **' + cfg.routeOverride + '**' : '') + ' |');
  push('| 置信度 | ' + confidence + '（最高分 ' + (route.topScore !== undefined && route.topScore !== null ? route.topScore : '?')
    + '，與次高差 ' + (route.scoreGap !== undefined && route.scoreGap !== null ? route.scoreGap : '?') + '） |');
  push('| 人工仲裁 | ' + (needArb ? '**需要**（置信度 low：先讀前 2 個章節切片再裁決）' : '不需要（但仍要自己覆核範圍）') + ' |');
  push('| 六類特徵分 | ' + scoreLine + ' |');
  push('| 判據說明 | ' + cell(String(route.reason || '').replace(/\*\*/g, '')) + ' |');
  push('| 原文體量 | ' + num(stats.chars || 0) + ' 字 / ' + num(stats.words || 0) + ' 詞 / ' + num(stats.lines || lines.length) + ' 行 / ' + chunks.length + ' 塊 |');
  push('| 篇數 | ' + fileCount + ' 份輸入，' + chunks.length + ' 篇 |');
  push('| 噪音記錄 | ' + noiseText(noise, stats, sourceText) + ' |');
  push('| 範圍檢查警告 | ' + (route.scopeWarning ? '**有**——' + cell(route.scopeWarning) : '無') + ' |');
  push('');

  // ---------- 篇目大綱 ----------
  push('## 1. 篇目大綱（每篇一行）');
  push('');
  push('| # | 篇名 | 行區間 | 字數 | 一句話要點 |');
  push('|---|---|---|---|---|');
  const outlineCap = Math.max(1, MAX_PACK_LINES - 120);
  const shown = chunks.slice(0, outlineCap);
  for (let i = 0; i < shown.length; i++) {
    const c = shown[i];
    const p = alloc[i] ? pickPoints(alloc[i].cands, 1)[0] : null;
    const one = p ? truncate(p.text, 40) : firstClause(lines, c);
    push('| ' + (i + 1) + ' | ' + cell(c.title || '(無標題)') + ' | L' + c.startLine + '-L' + c.endLine
      + ' | ' + num(c.words) + ' | ' + cell(one || '—') + ' |');
  }
  if (shown.length < chunks.length) {
    push('');
    push('> 章數過多，大綱表僅列前 ' + shown.length + '/' + chunks.length + ' 章（體量上限）。');
  }
  push('');

  // ---------- 每章要點 ----------
  push('## 2. 每章要點（每章 ≤ ' + MAX_POINTS_PER_CHUNK + ' 條，全部帶行號）');
  push('');
  let pointTotal = 0;
  let emptyChunks = 0;
  for (let i = 0; i < alloc.length; i++) {
    const p = alloc[i];
    const c = p.chunk;
    const picks = pickPoints(p.cands, p.want);
    if (!picks.length) { emptyChunks += 1; continue; }
    push('### ' + c.id + ' ' + (c.title || '(無標題)') + '（L' + c.startLine + '-L' + c.endLine + '，' + num(c.words) + ' 詞）');
    for (const q of picks) {
      push('- [L' + q.line + ']【' + kindLabel(q.kinds) + '】' + truncate(q.text, MAX_POINT_CHARS));
      pointTotal += 1;
    }
    push('');
  }
  if (emptyChunks) push('> ' + emptyChunks + ' 章沒抽出可判定要點（正文過短或只有敘述句），未列入本節。');
  if (emptyChunks) push('');

  // ---------- 量化指標 ----------
  const metrics = collectMetrics(lines, cfg.maxMetrics);
  push('## 3. 量化指標（數字 ＋ 單位 ＋ 對象/產出物）');
  push('');
  if (!metrics.list.length) {
    push('> 全文沒掃到「數字＋單位」的句子。');
  } else {
    for (const m of metrics.list) push('- [L' + m.line + ']【數字】' + truncate(m.text, MAX_POINT_CHARS));
  }
  push('');
  push('> 全文符合「數字＋單位」的句子共 ' + metrics.total + ' 條，本節列出 ' + metrics.list.length + ' 條。');
  push('');

  // ---------- 關鍵術語 ----------
  const terms = collectTerms(lines, chunks, cfg.maxTerms);
  push('## 4. 關鍵術語表');
  push('');
  if (!terms.length) {
    push('> 沒掃到高頻術語。');
  } else {
    push('| 術語 | 出現次數 | 首次行 |');
    push('|---|---|---|');
    for (const t of terms) push('| ' + cell(t.term) + ' | ' + t.count + ' | L' + t.firstLine + ' |');
  }
  push('');

  // ---------- 回查說明 ----------
  push('## 5. 回查說明');
  push('');
  push('- 行號單位：`source.txt` 的行號（1 起算，與 ground-check 的 span 同一套座標）。');
  push('- 抽查方式：把 `- [L123]【類型】…` 裡的 `[L123]` 取出，到 source.txt 的第 123 行找同一段文字。');
  push('- 對不上就是錯的：**行號錯了比沒有精華包更糟**，發現不一致請回報，不要在錯的座標上寫產品。');
  push('- 本包不覆蓋全文：需要原文語氣、完整上下文或罕見段落時，直接讀 `_extracted/source.txt` 對應行區間。');
  push('');

  const text = out.join('\n');
  return {
    text,
    chars: text.length,
    lines: out.length,
    points: pointTotal,
    metrics: metrics.list.length,
    metricsTotal: metrics.total,
    terms: terms.length,
    emptyChunks,
    chunks: chunks.length,
  };
}

// 表格单元格里的原文：竖线会破表，换成全角竖线。
function cell(s) {
  return String(s == null ? '' : s).replace(/\|/g, '｜').replace(/\r?\n/g, ' ').trim();
}
function firstClause(lines, c) {
  for (let ln = c.startLine; ln <= c.endLine; ln++) {
    const raw = lines[ln - 1];
    if (!raw) continue;
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (isBoilerplate(line)) continue;
    const cl = tidyClause(splitClauses(line)[0] || '');
    if (cl) return truncate(cl, 40);
  }
  return '—';
}
function noiseText(noise, stats, sourceText) {
  const parts = [];
  if (noise.tocBlocksRemoved) parts.push('目錄塊 ×' + noise.tocBlocksRemoved);
  if (noise.copyrightBlocksRemoved) parts.push('版權塊 ×' + noise.copyrightBlocksRemoved);
  if (noise.copyrightLinesRemoved) parts.push('版權行 ×' + noise.copyrightLinesRemoved);
  if (noise.repeatedLinesRemoved) parts.push('重複頁眉頁腳行 ×' + noise.repeatedLinesRemoved);
  if (noise.bulletSymbolsRestored) parts.push('OCR 項目符號 ×' + noise.bulletSymbolsRestored);
  const inBytes = stats.inputBytes || 0;
  const outBytes = Buffer.byteLength(sourceText, 'utf8');
  const diff = inBytes - outBytes;
  const byteText = inBytes ? '（輸入 ' + num(inBytes) + ' 字節 → 淨正文 ' + num(outBytes) + ' 字節，差 ' + num(diff) + '）' : '';
  if (!parts.length) return '本輪沒刪任何噪音塊' + byteText;
  return parts.join('、') + byteText + '（抽取器按塊/行計噪音，未逐字統計）';
}

// ============================ prepare ============================
function cmdPrepare() {
  const input = positional();
  const outDirOpt = opt('--out-dir', null);
  const nameOpt = opt('--name', null);
  const routeOpt = opt('--route', null);
  const force = flag('--force');

  if (!input) { console.error('缺少輸入檔或目錄'); usage(); process.exit(2); }
  if (!outDirOpt) { console.error('缺少 --out-dir（工作目錄一律由它傳入）'); usage(); process.exit(2); }
  const src = resolve(input);
  if (!existsSync(src)) { console.error('找不到輸入: ' + src); process.exit(2); }
  if (routeOpt && !['A', 'B', 'C', 'D', 'E', 'F'].includes(routeOpt)) {
    console.error('--route 只能是 A|B|C|D|E|F，收到: ' + routeOpt);
    process.exit(2);
  }

  const outDir = resolve(outDirOpt);
  const extractedDir = join(outDir, '_extracted');
  const packPath = join(outDir, 'distill-pack.md');
  const skillRoot = join(outDir, 'skill');
  mkdirSync(outDir, { recursive: true });

  // ---- 第 1 步：抽取 ----
  const ex = runNode(EXTRACT_SCRIPT, [src, '--out-dir', extractedDir]);
  if (ex.code !== 0) {
    console.error('extract-text.mjs 失敗（exit ' + ex.code + '）:');
    console.error((ex.err || ex.out || '').trim());
    process.exit(2);
  }
  const manifestPath = join(extractedDir, 'manifest.json');
  const sourcePath = join(extractedDir, 'source.txt');
  if (!existsSync(manifestPath) || !existsSync(sourcePath)) {
    console.error('抽取器沒有產出 manifest.json / source.txt: ' + extractedDir);
    process.exit(2);
  }
  let manifest;
  try { manifest = JSON.parse(readFileSync(manifestPath, 'utf8')); }
  catch (e) { console.error('manifest.json 解析失敗: ' + e.message); process.exit(2); }
  const sourceText = readFileSync(sourcePath, 'utf8');

  // ---- 第 2 步：精華包 ----
  const title = nameOpt || kebab(basename(src));
  const route = manifest.route || {};
  const charBudget = Math.floor((manifest.stats && manifest.stats.chars ? manifest.stats.chars : sourceText.length) * MAX_PACK_RATIO);
  const chunkCount = (manifest.chunks || manifest.outline || []).length || 1;
  const lineBudget = Math.max(chunkCount, MAX_PACK_LINES - 120 - chunkCount);
  const baseBudget = Math.max(chunkCount, Math.min(MAX_POINTS_PER_CHUNK * chunkCount, lineBudget,
    Math.floor(charBudget * 0.55 / (MAX_POINT_CHARS * 0.9))));
  // 体积/行数守不住就逐级降配，直到满足红线（顺序固定，结果可复现）。
  // minPerChunk = 1：每章至少一条要點（覆盖优先）。
  // minPerChunk = 0：预算吃紧时允许某些章 0 条（章节大纲仍完整）——
  // 51 章的书光「每章 1 条」就够 4,600 字，红线根本守不住，那时宁少勿多。
  const configs = [
    { pointBudget: baseBudget, maxMetrics: MAX_METRICS, maxTerms: MAX_TERMS, minPerChunk: 1 },
    { pointBudget: Math.floor(baseBudget * 0.75), maxMetrics: MAX_METRICS, maxTerms: MAX_TERMS, minPerChunk: 1 },
    { pointBudget: Math.floor(baseBudget * 0.5), maxMetrics: 30, maxTerms: 30, minPerChunk: 1 },
    { pointBudget: Math.floor(baseBudget * 0.35), maxMetrics: 20, maxTerms: 20, minPerChunk: 1 },
    { pointBudget: Math.floor(baseBudget * 0.25), maxMetrics: 10, maxTerms: 12, minPerChunk: 0 },
    { pointBudget: Math.floor(baseBudget * 0.15), maxMetrics: 0, maxTerms: 8, minPerChunk: 0 },
    { pointBudget: Math.floor(baseBudget * 0.08), maxMetrics: 0, maxTerms: 6, minPerChunk: 0 },
    { pointBudget: Math.floor(baseBudget * 0.04), maxMetrics: 0, maxTerms: 4, minPerChunk: 0 },
  ];
  let pack = null;
  for (const cfg of configs) {
    if (cfg.pointBudget < 1) continue;
    const p = buildPack(manifest, sourceText, {
      pointBudget: cfg.pointBudget, maxMetrics: cfg.maxMetrics, maxTerms: cfg.maxTerms,
      title, routeOverride: routeOpt,
    });
    // 兜底留**最小**的一份：红线守不住时，宁可少给也不要给最大的
    if (!pack || p.chars < pack.chars) pack = p;
    if (p.chars <= charBudget && p.lines <= MAX_PACK_LINES) { pack = p; break; }
  }
  const sizeRatio = manifest.stats && manifest.stats.chars ? pack.chars / manifest.stats.chars : 0;
  const packOver = pack.chars > charBudget || pack.lines > MAX_PACK_LINES;

  let packStatus = '已寫入';
  if (existsSync(packPath) && !force) {
    packStatus = '已存在且未加 --force → 保留舊檔';
  } else {
    writeFileSync(packPath, pack.text, 'utf8');
  }

  // ---- 第 3 步：腳手架（可優雅降級）----
  // 技能名必須等於目錄名（lint-skill.mjs 的硬性要求），所以產物放在 <work>/skill/<name>/，
  // 直接把 --name 傳給骨架腳本會被它按目錄名改掉。
  const skillDir = join(skillRoot, title);
  let scaffoldStatus;
  let scaffoldNotes = [];
  if (!existsSync(SCAFFOLD_SCRIPT)) {
    scaffoldStatus = '未建立（scripts/scaffold-skill.mjs 尚不存在，已跳過骨架初始化；精華包照常產出）';
  } else {
    const sc = runNode(SCAFFOLD_SCRIPT, [
      '--manifest', manifestPath, '--out-dir', skillDir,
      '--name', title, ...(routeOpt ? ['--route', routeOpt] : []), ...(force ? ['--force'] : []),
    ]);
    const scOut = sc.out || '';
    scaffoldNotes = scOut.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('注意'));
    // 骨架腳本的摘要標籤有簡繁兩種寫法（包內其餘腳本用簡體，舊版用繁體），
    // 兩種都認：抓不到會靠 fallback 蒙對路徑，換個技能名就會指到不存在的目錄。
    const rootLine = scOut.split('\n').map((l) => l.trim())
      .find((l) => l.startsWith('产物根目录') || l.startsWith('產物根目錄'));
    const realRoot = rootLine ? rootLine.split('：').slice(1).join('：').trim() : skillDir;
    scaffoldStatus = sc.code === 0
      ? '已建立（' + realRoot + '）'
      : '建立失敗（exit ' + sc.code + '）：' + clip((sc.err || sc.out || '').trim(), 60);
  }

  // ---- 摘要（≤ 30 行）----
  const lines = [];
  lines.push('── prepare 完成');
  lines.push('輸入      : ' + src);
  lines.push('工作目錄  : ' + outDir);
  lines.push('抽取      : ' + extractedDir + '（' + ((manifest.chunks || []).length) + ' 塊 / '
    + num((manifest.stats && manifest.stats.words) || 0) + ' 詞）');
  lines.push('路由建議  : ' + (route.recommended || '?')
    + ((route.classMeta && route.classMeta[route.recommended]) ? '（' + route.classMeta[route.recommended].name + '）' : '')
    + '　置信度 ' + (route.confidence || '?')
    + '　特徵分 ' + ['A', 'B', 'C', 'D', 'E', 'F'].map((k) => k + (route.scores ? route.scores[k] : '?')).join('/'));
  lines.push('人工仲裁  : ' + (route.confidence === 'low' ? '需要（置信度 low，先讀前 2 個章節切片）' : '不需要'));
  if (route.scopeWarning) lines.push('範圍檢查  : 有警告——' + clip(route.scopeWarning, 52));
  lines.push('精華包    : ' + packPath + '　' + packStatus);
  lines.push('　　　　　  ' + pack.lines + ' 行 / ' + num(pack.chars) + ' 字（全文的 ' + (sizeRatio * 100).toFixed(1) + '%'
    + '，紅線 15%）' + (packOver ? '　**仍超紅線**' : ''));
  lines.push('要點      : ' + pack.points + ' 條（每章 ≤ ' + MAX_POINTS_PER_CHUNK + '，行號可回查）');
  lines.push('量化指標  : ' + pack.metrics + ' 條（全文命中 ' + pack.metricsTotal + ' 條）');
  lines.push('關鍵術語  : ' + pack.terms + ' 條');
  lines.push('骨架      : ' + scaffoldStatus);
  for (const n of scaffoldNotes.slice(0, 3)) lines.push('　　　　　  ' + clip(n, 58));
  lines.push('下一步    : 讀精華包 → 寫 skill/<name>/SKILL.md → 對關鍵斷言回查 _extracted/source.txt');
  lines.push('　　　　　  驗收：node scripts/pipeline.mjs verify ' + skillDir + ' --manifest '
    + manifestPath + ' --source ' + sourcePath + ' --grounding <grounding.json> --original <原文>');

  for (const l of lines.slice(0, 30)) console.log(l);
  if (lines.length > 30) console.log('（摘要已截斷）');

  process.exit(scaffoldStatus.startsWith('建立失敗') ? 1 : 0);
}

// ============================ verify ============================
function cmdVerify() {
  const skillArg = positional();
  if (!skillArg) { console.error('缺少技能目錄'); usage(); process.exit(2); }
  const skillDir = resolve(skillArg);
  if (!existsSync(skillDir) || !statSync(skillDir).isDirectory()) {
    console.error('不是目錄: ' + skillDir);
    process.exit(2);
  }
  const manifestPath = opt('--manifest', null);
  const sourcePath = opt('--source', null);
  const groundingPath = opt('--grounding', null);
  const originalPath = opt('--original', null);
  const skipEval = flag('--skip-eval');
  const allowCopy = flag('--allow-copy');
  const notice = opt('--notice', null);
  const permission = opt('--permission', null);
  const adjudicated = opt('--adjudicated-route', null);

  // 明確給了路徑卻不存在 → 缺什麼，直接 exit 2。
  const given = [
    ['--manifest', manifestPath], ['--source', sourcePath],
    ['--grounding', groundingPath], ['--original', originalPath],
  ];
  for (const [label, p] of given) {
    if (p && !existsSync(resolve(p))) {
      console.error('找不到 ' + label + ' 指定的檔案: ' + resolve(p));
      process.exit(2);
    }
  }

  const gates = [];
  const addGate = (name, res) => {
    const s = summarize(res.out, res.err);
    gates.push({ name, code: res.code, summary: s.text, status: s.status, skipped: false });
  };
  const skipGate = (name, why) => gates.push({ name, code: '-', summary: why, status: 'SKIP', skipped: true });

  // 1) lint
  addGate('lint-skill.mjs', runNode(LINT_SCRIPT, [skillDir]));

  // 2) ground-check
  if (sourcePath && groundingPath) {
    const args = ['--source', resolve(sourcePath), '--grounding', resolve(groundingPath)];
    if (manifestPath) args.push('--manifest', resolve(manifestPath));
    addGate('ground-check.mjs', runNode(GROUND_SCRIPT, args));
  } else {
    skipGate('ground-check.mjs', !sourcePath && !groundingPath
      ? '未提供 --source / --grounding，閘門未執行'
      : '缺 ' + (!sourcePath ? '--source' : '--grounding') + '，閘門未執行');
  }

  // 3) license-scan
  if (originalPath) {
    const args = ['--original', resolve(originalPath), '--target', skillDir];
    if (allowCopy) {
      args.push('--allow-copy');
      args.push('--notice', notice || 'Project Gutenberg');
      args.push('--permission', permission || 'public domain');
    }
    addGate('license-scan.mjs', runNode(LICENSE_SCRIPT, args));
  } else {
    skipGate('license-scan.mjs', '未提供 --original，閘門未執行');
  }

  // 4) eval init
  if (skipEval) skipGate('eval-skill.mjs init', '--skip-eval，閘門未執行');
  else addGate('eval-skill.mjs init', runNode(EVAL_SCRIPT, ['init', skillDir]));

  // 5) retrospect record
  const retroArgs = ['record', skillDir];
  if (manifestPath) retroArgs.push('--manifest', resolve(manifestPath));
  if (adjudicated) retroArgs.push('--adjudicated-route', adjudicated);
  addGate('retrospect.mjs record', runNode(RETROSPECT_SCRIPT, retroArgs));

  // ---- 表格 ----
  console.log('── verify：' + skillDir);
  console.log(padTo('閘門', 24) + padTo('exit', 6) + '結論');
  for (const g of gates) {
    const mark = g.skipped ? 'SKIP' : (g.code === 0 ? 'PASS' : 'FAIL');
    const concl = mark + '　' + clip(g.summary, 72);
    console.log(padTo(g.name, 24) + padTo(String(g.code), 6) + concl);
  }
  const executed = gates.filter((g) => !g.skipped);
  const failed = executed.filter((g) => g.code !== 0);
  const inputBad = failed.filter((g) => g.code === 2);
  console.log('執行 ' + executed.length + '/' + gates.length + ' 個閘門'
    + (failed.length ? '，失敗 ' + failed.length + ' 個' : '，全部通過'));
  if (inputBad.length) {
    console.log('輸入有問題：' + inputBad.map((g) => g.name + '（exit 2）').join('、')
      + '——對應的來源檔缺失或格式不對，補齊後重跑。');
  }
  console.log(failed.length ? 'HAS FAILURE' : 'ALL PASS');
  process.exit(inputBad.length ? 2 : (failed.length ? 1 : 0));
}

// ============================ 入口 ============================
const cmd = argv[0];
if (cmd === 'prepare') cmdPrepare();
else if (cmd === 'verify') cmdVerify();
else {
  usage();
  process.exit(2);
}
