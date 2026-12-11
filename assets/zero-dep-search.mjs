#!/usr/bin/env node
/**
 * zero-dep-search.mjs —— 零依赖 BM25 全文检索脚本（仅使用 Node.js 内建模块）。
 *
 * 定位：作为「长文转 Skill」技能的可复用资产模板。
 * 约束：无任何第三方依赖；跨平台（路径一律走 node:path）；不依赖 process.cwd()。
 *
 * 注意：检索对象应当是产物自己重写过的知识库，不是原始规范/书籍原文——
 * 受版权保护的原文不能随技能包分发。
 *
 * 用法：
 *   node scripts/zero-dep-search.mjs "<查询串>" [选项]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* ------------------------------------------------------------------ */
/* 常量                                                                */
/* ------------------------------------------------------------------ */

const SELF_PATH = fileURLToPath(import.meta.url);
const SELF_DIR = path.dirname(SELF_PATH);
// 默认知识库目录：脚本上级目录下的 references/
const DEFAULT_DIR = path.resolve(SELF_DIR, '..', 'references');

const K1 = 1.2;              // BM25 词频饱和参数
const B = 0.75;              // BM25 文档长度归一化参数
const DEFAULT_TOP = 10;      // 默认返回条数
const SNIPPET_LIMIT = 200;   // 命中片段最大字符数
const CONTEXT_LIMIT = 90;    // 单行上下文最大字符数

// CJK 字符范围（中日韩统一表意文字、扩展 A、假名、谚文）
const CJK_PATTERN = /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/;
// 分词规则：CJK 连续块 或 ASCII 词（含小数点、连字符、撇号）
const TOKEN_PATTERN = /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]+|[a-z0-9]+(?:[.'_\-][a-z0-9]+)*/g;
// markdown 标题（# ~ ######）
const HEADING_PATTERN = /^(#{1,6})[ \t]+(.+?)[ \t]*$/;

/* ------------------------------------------------------------------ */
/* 通用工具                                                            */
/* ------------------------------------------------------------------ */

function fail(message) {
  console.error('错误：' + message);
  process.exit(2);
}

function truncate(text, limit) {
  const s = text === null || text === undefined ? '' : String(text);
  return s.length > limit ? s.slice(0, limit) + '…' : s;
}

function escapeRegExp(text) {
  return text.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/* ------------------------------------------------------------------ */
/* 分词：ASCII 按空白与标点切分并小写化；CJK 用「单字 + 二元组」切分     */
/* ------------------------------------------------------------------ */

// --legacy：还原「无停用词 / 无词干 / 标题不入索引」的旧检索行为，供前后对比。
const LEGACY_SEARCH = process.argv.includes('--legacy');

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'of', 'to', 'in', 'on', 'at', 'by', 'for',
  'with', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'it', 'its', 'this', 'that', 'these',
  'those', 'there', 'here', 'which', 'who', 'whom', 'whose', 'what', 'when', 'where', 'why', 'how', 'do', 'does',
  'did', 'not', 'no', 'so', 'than', 'too', 'very', 'can', 'will', 'just', 'should', 'now', 'may', 'might', 'must',
  'shall', 'would', 'could', 'have', 'has', 'had', 'i', 'you', 'he', 'she', 'we', 'they', 'them', 'his', 'her',
  'their', 'our', 'your', 'my', 'me', 'us', 'also', 'only', 'other', 'some', 'any', 'all', 'each', 'more', 'most',
  'such', 'into', 'over', 'under', 'after', 'before', 'between', 'both', 'same', 'per', 'via', 'upon', 'within',
  'without', 'about', 'above', 'below', 'up', 'down', 'out', 'off', 'again', 'further', 'once', 'because', 'while',
  'during', 'against', 'among', 'through', 'across', 'behind', 'beyond', 'near', 'rather', 'whether', 'yet', 'since',
  'though', 'although', 'unless', 'until', 'whereby', 'wherein'
]);

// 轻量词干化：只做最保守的几类，避免把 "status" 砍成 "statu" 这种误伤。
function stem(w) {
  if (w.length < 4) return w;
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('sses')) return w.slice(0, -2);
  // 以 s 结尾但词干是 ss/us/is/os/x/z/ch/sh 的，去掉 s 会毁掉词
  if (w.endsWith('s') && !/(ss|us|is|os|[xz]|ch|sh)$/.test(w)) return w.slice(0, -1);
  if (w.endsWith('ing') && w.length > 5) {
    let b = w.slice(0, -3);
    if (/([bdfglmnprt])\1$/.test(b) && b.length > 3) b = b.slice(0, -1);
    return b;
  }
  if (w.endsWith('ed') && w.length > 4) {
    let b = w.slice(0, -2);
    if (/([bdfglmnprt])\1$/.test(b) && b.length > 3) b = b.slice(0, -1);
    return b;
  }
  if (w.endsWith('ly') && w.length > 5) return w.slice(0, -2);
  return w;
}

// 双轨分词：
//   ASCII 轨 —— 转小写 → 去停用词 → 轻量词干化
//   CJK  轨 —— 单字 + 相邻二元组滑动窗口（无需词典即可检索中文古籍与古籍白话）
// 索引与查询必须走同一套规则，否则词形对不上。
function tokenize(text, opts) {
  const tokens = [];
  if (!text) return tokens;
  const dropStop = !!(opts && opts.dropStop);
  const lower = String(text).toLowerCase();
  TOKEN_PATTERN.lastIndex = 0;
  let m = null;
  while ((m = TOKEN_PATTERN.exec(lower)) !== null) {
    const chunk = m[0];
    if (CJK_PATTERN.test(chunk)) {
      for (let i = 0; i < chunk.length; i += 1) {
        tokens.push(chunk[i]);
        if (i + 1 < chunk.length) tokens.push(chunk.slice(i, i + 2));
      }
    } else {
      if (dropStop && !LEGACY_SEARCH && STOPWORDS.has(chunk)) continue;
      tokens.push(LEGACY_SEARCH ? chunk : stem(chunk));
    }
  }
  return tokens;
}

/* ------------------------------------------------------------------ */
/* 正文读取与段落切分                                                  */
/* ------------------------------------------------------------------ */

function readLines(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const rawLines = raw.split(/\r\n|\r|\n/);
  const lines = [];
  for (let i = 0; i < rawLines.length; i += 1) {
    lines.push({ no: i + 1, text: rawLines[i] });
  }
  return lines;
}

// 按空行切段；每段记录所属模块、起始行号与文本
function splitParagraphs(lines) {
  const paragraphs = [];
  let buffer = [];

  const flush = function () {
    if (buffer.length === 0) return;
    const text = buffer.map(function (l) { return l.text; }).join('\n');
    paragraphs.push({
      startLine: buffer[0].no,
      endLine: buffer[buffer.length - 1].no,
      lines: buffer.slice(),
      lineTokens: buffer.map(function (l) { return tokenize(l.text, { dropStop: true }); }),
      text: text,
      tokens: tokenize(text, { dropStop: true }),
      headingTokens: [],
      module: null
    });
    buffer = [];
  };

  for (const line of lines) {
    if (line.text.trim() === '') flush();
    else buffer.push(line);
  }
  flush();
  return paragraphs;
}

// 把段落归入模块区间（区间互不重叠），并统计每模块段落数
function assignModules(paragraphs, modules) {
  const sorted = modules.slice().sort(function (a, b) { return a.start - b.start; });
  const counts = new Map();
  let cursor = 0;

  for (const paragraph of paragraphs) {
    paragraph.module = null;
    while (cursor < sorted.length && sorted[cursor].end < paragraph.startLine) cursor += 1;
    for (let i = cursor; i < sorted.length; i += 1) {
      const m = sorted[i];
      if (m.start > paragraph.startLine) break;
      if (paragraph.startLine >= m.start && paragraph.startLine <= m.end) {
        paragraph.module = m;
        break;
      }
    }
    if (paragraph.module) {
      const key = paragraph.module.key;
      counts.set(key, (counts.get(key) || 0) + 1);
      // 标题路径并入检索语料。跨语种场景的关键：正文可能是英文、模块标题是中文
      // （例如 RFC 的正文是英文，而模块叫「方法与状态码」），
      // 不把标题纳入语料，中文查询就永远命中不了。
      paragraph.headingTokens = LEGACY_SEARCH ? [] : tokenize(paragraph.module.headingPath.join(' '), { dropStop: true });
    }
  }

  for (const m of modules) {
    m.count = counts.get(m.key) || 0;
  }
  return counts;
}

/* ------------------------------------------------------------------ */
/* 索引：加载、归一化、自动推导                                        */
/* ------------------------------------------------------------------ */

function normalizeModules(rawModules) {
  return (rawModules || []).map(function (m, i) {
    const title = typeof m.title === 'string' && m.title ? m.title : ('模块 ' + (i + 1));
    const headingPath = (Array.isArray(m.headingPath) && m.headingPath.length)
      ? m.headingPath.map(function (h) { return String(h); })
      : [title];
    return {
      key: (typeof m.key === 'string' && m.key) ? m.key : ('ch' + pad2(i + 1)),
      title: title,
      headingPath: headingPath,
      start: Number(m.start) || 0,
      end: Number(m.end) || 0,
      count: Number(m.count) || 0,
      clausePrefix: (typeof m.clausePrefix === 'string' && m.clausePrefix) ? m.clausePrefix : null
    };
  });
}

// 从标题推断条款号前缀：「第 2 章」→ 第；「3.2 适用范围」→ 3.2
function detectClausePrefix(title) {
  const cn = /^第\s*[0-9一二三四五六七八九十百千零两]+\s*(章|节|条|款|项|篇|部分)/.exec(title);
  if (cn) return '第';
  const num = /^([0-9]+(?:\.[0-9]+)*)/.exec(title);
  if (num) return num[1];
  return null;
}

// 扫描正文中的 markdown 标题，自动推导模块（模块区间互不重叠，父级信息进入 headingPath）
function deriveModules(lines) {
  const headings = [];
  for (const line of lines) {
    const m = HEADING_PATTERN.exec(line.text);
    if (m) headings.push({ level: m[1].length, title: m[2].trim(), line: line.no });
  }

  const modules = [];
  const lastLine = lines.length ? lines[lines.length - 1].no : 0;

  if (headings.length === 0) {
    modules.push({
      key: 'ch01', title: '全文', headingPath: ['全文'],
      start: 1, end: Math.max(lastLine, 1), count: 0, clausePrefix: null
    });
    return modules;
  }

  if (headings[0].line > 1) {
    modules.push({
      key: 'pre', title: '开篇', headingPath: ['开篇'],
      start: 1, end: headings[0].line - 1, count: 0, clausePrefix: null
    });
  }

  const stack = [];
  let seq = 0;
  for (let i = 0; i < headings.length; i += 1) {
    const h = headings[i];
    while (stack.length > 0 && stack[stack.length - 1].level >= h.level) stack.pop();
    const headingPath = stack.map(function (s) { return s.title; }).concat([h.title]);
    const end = (i + 1 < headings.length) ? headings[i + 1].line - 1 : lastLine;
    seq += 1;
    modules.push({
      key: 'ch' + pad2(seq),
      title: h.title,
      headingPath: headingPath,
      start: h.line,
      end: Math.max(end, h.line),
      count: 0,
      clausePrefix: detectClausePrefix(h.title)
    });
    stack.push(h);
  }
  return modules;
}

function readJsonFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    fail('索引文件不是合法 JSON：' + filePath + '（' + err.message + '）');
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* BM25 打分                                                           */
/* ------------------------------------------------------------------ */

function buildStats(paragraphs) {
  const df = new Map();
  const hdf = new Map();
  let total = 0;
  let htotal = 0;
  for (const p of paragraphs) {
    total += p.tokens.length;
    const seen = new Set(p.tokens);
    for (const t of seen) df.set(t, (df.get(t) || 0) + 1);
    const ht = p.headingTokens || [];
    htotal += ht.length;
    const hseen = new Set(ht);
    for (const t of hseen) hdf.set(t, (hdf.get(t) || 0) + 1);
  }
  return {
    N: paragraphs.length,
    df: df,
    avgdl: paragraphs.length > 0 ? total / paragraphs.length : 0,
    hdf: hdf,
    havgdl: paragraphs.length > 0 ? htotal / paragraphs.length : 0
  };
}

const HEADING_WEIGHT = 0.55;   // 标题命中的权重（低于正文）
const SECTION_OPEN_BONUS = 0.12; // 模块首段微偏置：定义通常写在段首

function bm25(tf, dl, avgdl, term, df, N) {
  const n = df.get(term) || 0;
  if (n === 0) return 0;
  const f = tf.get(term) || 0;
  if (f === 0) return 0;
  const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
  return idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * (dl / avgdl)));
}

function scoreParagraph(paragraph, queryTerms, stats) {
  if (paragraph.tokens.length === 0 && (!paragraph.headingTokens || paragraph.headingTokens.length === 0)) {
    return { score: 0, by: 'none' };
  }
  const tf = new Map();
  for (const t of paragraph.tokens) tf.set(t, (tf.get(t) || 0) + 1);
  const dl = paragraph.tokens.length;
  const avgdl = stats.avgdl > 0 ? stats.avgdl : 1;
  let body = 0;
  for (const term of queryTerms) body += bm25(tf, dl, avgdl, term, stats.df, stats.N);

  const ht = new Map();
  for (const t of (paragraph.headingTokens || [])) ht.set(t, (ht.get(t) || 0) + 1);
  const hdl = (paragraph.headingTokens || []).length;
  const havgdl = stats.havgdl > 0 ? stats.havgdl : 1;
  let heading = 0;
  for (const term of queryTerms) heading += bm25(ht, hdl, havgdl, term, stats.hdf, stats.N);

  const by = body > 0 && heading > 0 ? 'both' : (body > 0 ? 'body' : (heading > 0 ? 'heading' : 'none'));
  let score = body + heading * HEADING_WEIGHT;
  // 首段偏置只在真的命中时给——否则会冒出一堆 0.1 分的噪音条目
  if (by !== 'none' && paragraph.module && paragraph.module.start === paragraph.startLine) score += SECTION_OPEN_BONUS;
  return { score: score, by: by, body: body, heading: heading };
}

/* ------------------------------------------------------------------ */
/* 命中片段 / 上下文 / 条款号                                          */
/* ------------------------------------------------------------------ */

function pickHitLineIndex(paragraph, queryTerms) {
  let best = 0;
  let bestCount = -1;
  for (let i = 0; i < paragraph.lines.length; i += 1) {
    const tokens = new Set(paragraph.lineTokens[i]);
    let count = 0;
    for (const t of queryTerms) if (tokens.has(t)) count += 1;
    if (count > bestCount) {
      bestCount = count;
      best = i;
    }
  }
  return best;
}

function buildContext(paragraph, hitIndex) {
  const parts = [];
  if (hitIndex > 0) parts.push(paragraph.lines[hitIndex - 1]);
  parts.push(paragraph.lines[hitIndex]);
  if (hitIndex < paragraph.lines.length - 1) parts.push(paragraph.lines[hitIndex + 1]);
  return parts.map(function (l) {
    return truncate(l.text.replace(/\s+/g, ' ').trim(), CONTEXT_LIMIT);
  }).join(' / ');
}

// 依据 clausePrefix 从命中行里抽出条款号，例如 第 3 条 / 3.2；
// 模块前缀抽不到时，回退到通用条款号形态（第 N 条 / N.M）
function extractClause(lineText, prefix) {
  if (prefix) {
    const re = new RegExp(
      escapeRegExp(prefix) +
      '\\s*([0-9０-９一二三四五六七八九十百千零两]+)?' +
      '\\s*(条|款|项|章|节)?'
    );
    const m = re.exec(lineText);
    if (m) {
      const value = m[0].trim();
      if (value) return value;
    }
  }
  const cn = /第\s*[0-9０-９一二三四五六七八九十百千零两]+\s*(?:条|款|项)/.exec(lineText);
  if (cn) return cn[0].trim();
  const num = /(?:^|[\s(（])([0-9]+(?:\.[0-9]+)+)(?=[\s)）:：、。]|$)/.exec(lineText);
  if (num) return num[1].trim();
  return null;
}

/* ------------------------------------------------------------------ */
/* 命令行参数                                                          */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
  const opts = {
    query: '', dir: null, index: null, source: null,
    top: DEFAULT_TOP, json: false, list: false, build: false, help: false
  };
  const positional = [];

  const needValue = function (name, value) {
    if (value === undefined || value === null || value === '') {
      fail('选项 ' + name + ' 缺少取值。');
    }
    return value;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--list') opts.list = true;
    else if (arg === '--build') opts.build = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--dir') opts.dir = needValue('--dir', argv[++i]);
    else if (arg === '--index') opts.index = needValue('--index', argv[++i]);
    else if (arg === '--source') opts.source = needValue('--source', argv[++i]);
    else if (arg === '--top') opts.top = needValue('--top', argv[++i]);
    else if (arg.startsWith('--dir=')) opts.dir = arg.slice('--dir='.length);
    else if (arg.startsWith('--index=')) opts.index = arg.slice('--index='.length);
    else if (arg.startsWith('--source=')) opts.source = arg.slice('--source='.length);
    else if (arg.startsWith('--top=')) opts.top = arg.slice('--top='.length);
    else if (arg === '--legacy') opts.legacy = true;   // 前后对比用；行为由 LEGACY_SEARCH 常量控制
    else if (arg.startsWith('-')) fail('未知选项：' + arg);
    else positional.push(arg);
  }

  opts.query = positional.join(' ').trim();

  if (typeof opts.top !== 'number') {
    const parsed = parseInt(String(opts.top), 10);
    if (!isFinite(parsed) || parsed < 1) fail('--top 需要一个正整数。');
    opts.top = parsed;
  }

  return opts;
}

function printUsage() {
  console.log([
    '用法：node scripts/zero-dep-search.mjs "<查询串>" [选项]',
    '',
    '选项：',
    '  --dir <目录>    知识库目录（默认：脚本上级目录下的 references/）',
    '  --index <文件>  预生成索引 JSON（默认：<目录>/index.json）',
    '  --source <文件> 被检索正文（默认：<目录>/source.txt）',
    '  --top <N>       返回条数（默认 10）',
    '  --json          输出机器可读 JSON',
    '  --list          只列出模块（标题 + 行区间）',
    '  --build         从正文扫描 markdown 标题自动推导模块并写出索引，然后退出',
    '  --help          显示本用法',
    '',
    '示例：',
    '  node scripts/zero-dep-search.mjs "合同" --top 5',
    '  node scripts/zero-dep-search.mjs "boundary" --json',
    '  node scripts/zero-dep-search.mjs --build --dir ./references'
  ].join('\n'));
}

/* ------------------------------------------------------------------ */
/* 主流程                                                              */
/* ------------------------------------------------------------------ */

function doBuild(sourcePath, indexPath) {
  if (!fs.existsSync(sourcePath)) {
    fail('找不到正文文件：' + sourcePath);
  }
  const lines = readLines(sourcePath);
  const modules = deriveModules(lines);
  const paragraphs = splitParagraphs(lines);
  assignModules(paragraphs, modules);

  const index = {
    source: path.basename(sourcePath),
    generatedFrom: 'auto',
    modules: modules.map(function (m) {
      return {
        key: m.key, title: m.title, headingPath: m.headingPath,
        start: m.start, end: m.end, count: m.count, clausePrefix: m.clausePrefix
      };
    })
  };

  fs.mkdirSync(path.dirname(indexPath), { recursive: true });
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n', 'utf8');
  console.log('已写出索引：' + indexPath + '（' + modules.length + ' 个模块，来源 auto）');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.help) {
    printUsage();
    process.exit(0);
  }

  if (!opts.list && !opts.build && opts.query === '') {
    console.error('用法错误：查询串不能为空。');
    console.error('用法：node scripts/zero-dep-search.mjs "<查询串>" [选项]（--help 查看全部选项）');
    process.exit(2);
  }

  const dir = opts.dir ? path.resolve(opts.dir) : DEFAULT_DIR;
  const indexPath = opts.index ? path.resolve(opts.index) : path.join(dir, 'index.json');
  let sourcePath = opts.source ? path.resolve(opts.source) : path.join(dir, 'source.txt');

  if (opts.build) {
    doBuild(sourcePath, indexPath);
    return;
  }

  const hasIndex = fs.existsSync(indexPath);
  const hasSource = fs.existsSync(sourcePath);

  if (!hasIndex && !hasSource) {
    fail('找不到索引文件与正文文件：\n  索引：' + indexPath + '\n  正文：' + sourcePath);
  }

  let index = null;
  let autoDerived = false;

  if (hasIndex) {
    index = readJsonFile(indexPath);
    if (!index || !Array.isArray(index.modules)) {
      fail('索引文件格式不正确（缺少 modules 数组）：' + indexPath);
    }
  } else {
    // 索引缺失但正文存在：按 markdown 标题现场推导模块
    index = {
      source: path.basename(sourcePath),
      generatedFrom: 'auto',
      modules: deriveModules(readLines(sourcePath))
    };
    autoDerived = true;
  }

  // 索引里记录的正文名可作为 source.txt 的回退
  if (!fs.existsSync(sourcePath) && !opts.source && typeof index.source === 'string' && index.source) {
    const fallback = path.join(path.dirname(indexPath), index.source);
    if (fs.existsSync(fallback)) sourcePath = fallback;
  }
  if (!fs.existsSync(sourcePath)) {
    fail('找不到正文文件：' + sourcePath + '（BM25 统计量需要现场从正文计算）');
  }

  const modules = normalizeModules(index.modules);
  const lines = readLines(sourcePath);
  const paragraphs = splitParagraphs(lines);
  assignModules(paragraphs, modules);

  if (autoDerived) {
    const note = '※ 索引为自动推导（未找到 ' + path.basename(indexPath) + '，已按正文中的 markdown 标题现场推导模块）';
    if (opts.json) console.error(note);
    else console.log(note);
  }

  if (opts.list) {
    console.log('共 ' + modules.length + ' 个模块（正文：' + path.basename(sourcePath) + '）');
    for (const m of modules) {
      const titlePath = m.headingPath.join(' > ');
      console.log('[' + m.key + '] ' + titlePath + '  L' + m.start + '-L' + m.end + '  段落 ' + m.count);
    }
    return;
  }

  let queryTerms = Array.from(new Set(tokenize(opts.query, { dropStop: true })));
  if (queryTerms.length === 0) queryTerms = Array.from(new Set(tokenize(opts.query)));  // 全是停用词时退回
  const stats = buildStats(paragraphs);

  const hits = [];
  for (const paragraph of paragraphs) {
    const sc = scoreParagraph(paragraph, queryTerms, stats);
    if (sc.score > 0) hits.push({ paragraph: paragraph, score: sc.score, by: sc.by });
  }

  if (hits.length === 0) {
    if (opts.json) console.log('[]');
    else console.log('未命中: ' + opts.query);
    return;
  }

  // 同一模块的命中合并：取最高分段落为主命中，其余折叠计数
  const groups = new Map();
  for (const hit of hits) {
    const key = hit.paragraph.module ? hit.paragraph.module.key : '(未归属)';
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { module: hit.paragraph.module, best: hit, count: 1 });
    } else {
      group.count += 1;
      if (hit.score > group.best.score) group.best = hit;
    }
  }

  const ranked = Array.from(groups.values()).sort(function (a, b) {
    if (b.best.score !== a.best.score) return b.best.score - a.best.score;
    const la = a.module ? a.module.start : 0;
    const lb = b.module ? b.module.start : 0;
    return la - lb;
  }).slice(0, opts.top);

  const results = ranked.map(function (group) {
    const paragraph = group.best.paragraph;
    const hitIndex = pickHitLineIndex(paragraph, queryTerms);
    const hitLine = paragraph.lines[hitIndex];
    const module = group.module;
    const clause = module ? extractClause(hitLine.text, module.clausePrefix) : null;
    return {
      module: module ? module.key : null,
      moduleTitle: module ? module.title : '(未归属)',
      headingPath: module ? module.headingPath.slice() : [],
      line: hitLine.no,
      score: Math.round(group.best.score * 100) / 100,
      matchedBy: group.best.by,
      text: paragraph.text,
      context: buildContext(paragraph, hitIndex),
      clause: clause,
      foldedHits: group.count
    };
  });

  if (opts.json) {
    console.log(JSON.stringify(results, null, 2));
    return;
  }

  for (const r of results) {
    const titlePath = r.headingPath.length ? r.headingPath.join(' > ') : r.moduleTitle;
    console.log('[' + (r.module || '-') + '] ' + titlePath + '  L' + r.line + '  score ' + r.score.toFixed(2) + '  同模块命中 ' + r.foldedHits + ' 段  命中:' + (r.matchedBy || 'body'));
    console.log('  命中片段：' + truncate(r.text.replace(/\s*\n\s*/g, ' ').trim(), SNIPPET_LIMIT));
    console.log('  上下文：' + r.context);
    if (r.clause) console.log('  条款号：' + r.clause);
    console.log('');
  }
}

main();
