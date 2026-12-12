#!/usr/bin/env node
/**
 * scaffold-skill.mjs —— 从 manifest.json 一键生成产品技能骨架。
 *
 * 定位：把「读 manifest → 挑模板 → 产目录 → 填大纲与占位符」这段确定性工作从 Agent 身上卸下来，
 *       Agent 只做真正需要判断的部分（写内容）。
 * 约束：零第三方依赖（只用 node: 内建模块）；路径一律 node:path；
 *       资源路径从 import.meta.url 推，不依赖 process.cwd()；不覆盖既有内容（除非 --force）。
 *
 * 用法：
 *   node scripts/scaffold-skill.mjs --manifest <manifest.json> --out-dir <目录> \
 *        [--name <kebab-case>] [--title <标题>] [--route A|B|C|D|E|F] [--force] \
 *        [--license public|open|restricted]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* ------------------------------------------------------------------ */
/* 常量                                                                */
/* ------------------------------------------------------------------ */

const SELF_DIR = path.dirname(fileURLToPath(import.meta.url));
// 技能包根目录（longform-to-skill/）：资源路径一律从 import.meta.url 推，不依赖 process.cwd()
const PKG_ROOT = fileURLToPath(new URL('..', import.meta.url));
const ASSETS_DIR = path.join(PKG_ROOT, 'assets');

// 路由 → 模板（规格第 1 条）。E 没有专属模板，用 D 的轻量骨架。
const ROUTE_TEMPLATES = {
  A: 'template-sop-skill.md',
  B: 'template-reference-skill.md',
  C: 'template-reviewer-skill.md',
  D: 'template-lite-skill.md',
  E: 'template-lite-skill.md',
  F: 'template-craft-skill.md'
};

// 路由 → 六类名称（manifest 里没有 classMeta 就退回这张表）
const ROUTE_NAMES = {
  A: '操作方法论',
  B: '技术规范',
  C: '思维洞察',
  D: '单篇长文/合集',
  E: '人文思想/哲学经典',
  F: '创作技法/修辞美学'
};

// 需要阶段文件的路由（规格第 2 条）
const STAGE_ROUTES = new Set(['A', 'C', 'F']);

const DEFAULT_ROUTE = 'D';
const DEFAULT_STAGES = 4;
const MIN_STAGES = 3;
const MAX_STAGES = 5;
const DEFAULT_MODULES = 5;
const SEARCH_WORD_THRESHOLD = 30000;   // 原文体量超过这个数就挂检索器（规格第 4 条）
const OUTLINE_CAP = 60;                // SKILL.md 里最多列多少条篇目，避免正文超 500 行

/* ------------------------------------------------------------------ */
/* 通用工具                                                            */
/* ------------------------------------------------------------------ */

function fail(message) {
  console.error('错误：' + message);
  process.exit(2);
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// kebab-case：先去掉档名的扩展名，再把非小写字母数字折成单个连字符（与 pipeline.mjs 的口径一致）
function kebab(text) {
  return String(text || '').trim()
    .replace(/\.[A-Za-z0-9]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function isValidName(text) {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(text) && text.length <= 64;
}

// 需要 Agent 补写的占位符
function todo(text) {
  return '<!-- TODO: LLM_FILL: ' + text + ' -->';
}

function readJsonFile(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    fail('读不了文件：' + filePath + '（' + err.message + '）');
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    fail('不是合法 JSON：' + filePath + '（' + err.message + '）');
  }
  return null;
}

// 只在「没有前导 / 的绝对路径」之外做替换，避免把 markdown 链接或命令里的东西改坏
function isNoiseTitle(title) {
  if (!title) return true;
  if (/^\*\*\*.*\*\*\*$/.test(title)) return true;                 // 古腾堡书尾标记
  if (/^\s*END OF/i.test(title)) return true;
  if (/^\s*(正文|全文|前言|序|目录)\s*$/.test(title)) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/* 命令行参数                                                          */
/* ------------------------------------------------------------------ */

const OPT_MAP = {
  '--manifest': 'manifest',
  '--out-dir': 'outDir',
  '--name': 'name',
  '--title': 'title',
  '--route': 'route',
  '--license': 'license'
};

function printUsage() {
  console.log([
    '用法：node scripts/scaffold-skill.mjs --manifest <manifest.json> --out-dir <目录> [选项]',
    '',
    '选项：',
    '  --manifest <file>  extract-text.mjs 产出的 manifest.json（必填）',
    '  --out-dir <dir>    产物技能根目录（必填，不存在就建）',
    '  --name <kebab>     技能名（默认取 --out-dir 的目录名，其次取 manifest 输入文件名）',
    '  --title <标题>     技能标题（默认用 name）',
    '  --route A|B|C|D|E|F  覆盖路由（默认用 manifest.route.recommended）',
    '  --license <许可>   public|open|restricted（默认从 manifest 推断，判不出按受保护处理）',
    '  --force            允许覆盖同名文件',
    '  --help             显示本用法'
  ].join('\n'));
}

function parseArgs(argv) {
  const opts = {
    manifest: null, outDir: null, name: null, title: null,
    route: null, license: null, force: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') { opts.force = true; continue; }
    if (arg === '--help' || arg === '-h') { printUsage(); process.exit(0); }
    let key = arg;
    let value = null;
    const eq = arg.indexOf('=');
    if (eq > 0) {
      key = arg.slice(0, eq);
      value = arg.slice(eq + 1);
    }
    if (!OPT_MAP[key]) fail('未知选项：' + arg);
    if (value === null) {
      value = argv[i + 1];
      if (value === undefined) fail('选项 ' + key + ' 缺少取值。');
      i += 1;
    }
    opts[OPT_MAP[key]] = value;
  }
  if (!opts.manifest) fail('缺少 --manifest。');
  if (!opts.outDir) fail('缺少 --out-dir。');
  return opts;
}

/* ------------------------------------------------------------------ */
/* manifest 解析                                                       */
/* ------------------------------------------------------------------ */

function resolveRoute(manifest, override) {
  const notes = [];
  const rec = manifest.route && manifest.route.recommended
    ? String(manifest.route.recommended).trim().toUpperCase() : '';
  if (override) {
    const r = String(override).trim().toUpperCase();
    if (!ROUTE_TEMPLATES[r]) fail('未知路由：' + override + '（可选 A/B/C/D/E/F）');
    if (rec && rec !== r) notes.push('路由已从 manifest 的 ' + rec + ' 覆盖为 ' + r + '（--route）');
    return { route: r, confidence: (manifest.route && manifest.route.confidence) || null, notes };
  }
  if (rec && ROUTE_TEMPLATES[rec]) {
    return { route: rec, confidence: (manifest.route && manifest.route.confidence) || null, notes };
  }
  notes.push('manifest 没有可用的路由推荐，按保守默认取 ' + DEFAULT_ROUTE);
  return { route: DEFAULT_ROUTE, confidence: null, notes };
}

function wordCount(manifest) {
  const stats = manifest.stats || {};
  return Number(stats.words) || Number(stats.inputWords) || 0;
}

// 篇目列表：优先 outline，退回 chunks
function readOutline(manifest) {
  const raw = (Array.isArray(manifest.outline) && manifest.outline.length) ? manifest.outline
    : (Array.isArray(manifest.chunks) && manifest.chunks.length) ? manifest.chunks
      : [];
  return raw.map((entry, i) => {
    const headingPath = Array.isArray(entry.headingPath) ? entry.headingPath.map(String) : [];
    let title = String(entry.title || '').trim();
    if (!title && headingPath.length) title = String(headingPath[headingPath.length - 1]).trim();
    return {
      id: entry.id || ('ch' + String(i + 1).padStart(2, '0')),
      title: title,
      headingPath: headingPath,
      start: Number(entry.startLine) || 0,
      end: Number(entry.endLine) || 0,
      words: Number(entry.words) || 0,
      noise: isNoiseTitle(title)
    };
  });
}

// 许可状态：公版/开放许可 → references/grounding.json；其余 → 技能根目录
function resolveLicense(manifest, override) {
  if (override) {
    const v = String(override).trim().toLowerCase();
    if (v === 'public' || v === 'open') return { status: v, source: '--license' };
    if (v === 'restricted') return { status: 'restricted', source: '--license' };
    fail('未知许可状态：' + override + '（可选 public|open|restricted）');
  }
  const candidates = [
    manifest.license, manifest.licence, manifest.rights,
    manifest.inputs && manifest.inputs.license,
    manifest.route && manifest.route.license
  ];
  for (const c of candidates) {
    if (typeof c !== 'string' || !c.trim()) continue;
    const s = c.toLowerCase();
    if (/public\s*domain|公版|gutenberg|cc0|cc[\s-]*by|open\s*licen[cs]e|开放许可|mit|apache|bsd/.test(s)) {
      return { status: 'public', source: 'manifest' };
    }
    if (/copyright|all\s*rights\s*reserved|受版权保护|保留所有权利|proprietary|restricted/.test(s)) {
      return { status: 'restricted', source: 'manifest' };
    }
  }
  return { status: 'restricted', source: 'default' };
}

/* ------------------------------------------------------------------ */
/* 名称、标题、描述                                                    */
/* ------------------------------------------------------------------ */

// 技能名必须等于目录名（lint-skill.mjs 的硬性要求），所以名字与产物根目录一起决定。
// 规则：显式给了 --name 就用它（产物写到 <out-dir>/<name>/）；没给就用 --out-dir 的目录名；
// 目录名不是 kebab-case 时退回 manifest 输入文件名。
function resolveName(opts, dirBase, sourceStem) {
  const notes = [];
  let name;
  if (opts.name) {
    name = kebab(opts.name);
    if (!name) fail('--name 转成 kebab-case 后是空的。');
    if (name !== dirBase) {
      notes.push('技能名 ' + name + ' 与 --out-dir 的目录名 ' + dirBase + ' 不同，产物写到 <out-dir>/' + name
        + '/（lint 要求 frontmatter 的 name 与目录名一致）');
    }
  } else if (isValidName(dirBase)) {
    name = dirBase;
  } else {
    name = kebab(sourceStem);
    if (!name) fail('推不出技能名：请给 --name。');
    notes.push('--out-dir 的目录名 ' + dirBase + ' 不符合 kebab-case，技能名改用 ' + name
      + '，产物写到 <out-dir>/' + name + '/');
  }
  return { name, notes };
}

function pickTriggers(sourceStem, chapters) {
  const list = [];
  if (sourceStem) list.push(sourceStem);
  for (const c of chapters) {
    if (c.noise) continue;
    const t = c.title.length > 16 ? c.title.slice(0, 16) : c.title;
    if (t && list.indexOf(t) < 0) list.push(t);
    if (list.length >= 3) break;
  }
  return list.slice(0, 3);
}

function buildDescription(ctx) {
  const triggers = pickTriggers(ctx.sourceStem, ctx.chapters);
  const triggerText = triggers.length ? triggers.map(t => '「' + t + '」').join('') : '「这个方法」';
  const head = '把《' + ctx.sourceStem + '》编译成「按阶段推进的行动指导」技能：'
    + ctx.routeName + '类产物，' + ctx.shapeNote + '。';
  const use = '当用户说' + triggerText + '时使用。';
  const notUse = ctx.licenseStatus === 'restricted'
    ? '不要用于：需要逐字引用原文措辞的场合、需要规范条文编号的场合——原文受版权保护时，本技能只提供重写后的判断规则。'
    : '不要用于：需要规范条文编号的场合——本技能只保留重写后的判断规则，不含条款号。';
  return [head, use, notUse];
}

/* ------------------------------------------------------------------ */
/* 模板填充                                                            */
/* ------------------------------------------------------------------ */

function setName(text, name) {
  if (/^name:.*$/m.test(text)) return text.replace(/^name:.*$/m, 'name: ' + name);
  return text;
}

// 把 frontmatter 里的 description 块换成三行成品描述
function setDescription(text, lines) {
  const idx = text.indexOf('description:');
  if (idx < 0) return text;
  const lineEnd = text.indexOf('\n', idx);
  const head = text.slice(0, idx);
  const tail = text.slice(lineEnd + 1);
  const isBlock = /^description:\s*\|[ \t]*$/.test(text.slice(idx, lineEnd).trim());
  if (!isBlock) {
    return head + 'description: ' + lines.join(' ') + tail;
  }
  const tailLines = tail.split('\n');
  let i = 0;
  while (i < tailLines.length && (/^ {2}/.test(tailLines[i]) || tailLines[i].trim() === '')) i += 1;
  const body = lines.map(l => '  ' + l).join('\n');
  return head + 'description: |\n' + body + '\n' + tailLines.slice(i).join('\n');
}

// 在 frontmatter 之后插入一行说明
function insertAfterFrontmatter(text, note) {
  const lines = text.split('\n');
  let end = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') { end = i; break; }
  }
  if (end < 0) return text;
  lines.splice(end + 1, 0, '', note);
  return lines.join('\n');
}

// 在指定小节标题前插入一段
function insertBefore(text, marker, block) {
  const idx = text.indexOf(marker);
  if (idx < 0) return text.replace(/\s*$/, '\n\n') + block + '\n';
  return text.slice(0, idx) + block + '\n' + text.slice(idx);
}

// 替换一张 markdown 表格：按表头单元格数量重建行
function replaceTable(text, headerMatch, rows) {
  const lines = text.split('\n');
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*\|/.test(lines[i]) && headerMatch.test(lines[i])) { start = i; break; }
  }
  if (start < 0) return text;
  let end = start + 1;
  while (end < lines.length && /^\s*\|/.test(lines[end])) end += 1;
  const headerCells = lines[start].split('|').map(c => c.trim()).filter(c => c !== '');
  const table = [lines[start], lines[start + 1] && /^\s*\|?[\s:-]+\|/.test(lines[start + 1]) ? lines[start + 1] : '|---|---|'];
  for (const cells of rows) {
    const padded = cells.slice(0, headerCells.length);
    while (padded.length < headerCells.length) padded.push('（待补）');
    table.push('| ' + padded.join(' | ') + ' |');
  }
  return lines.slice(0, start).concat(table, lines.slice(end)).join('\n');
}

// 通用占位符清扫：把剩下的 <…> / {{…}} / {阶段名} 换成 TODO 注释
function fillGeneric(text, stageName) {
  const lines = text.split('\n');
  let inFence = false;
  const out = lines.map(line => {
    if (/^\s*```/.test(line)) { inFence = !inFence; return line; }
    if (inFence) return line;
    if (line.indexOf('<!--') >= 0) return line;
    let s = line.replace(/\{\{[^}\n]{1,120}\}\}/g, m => todo(m.slice(2, -2)));
    s = s.replace(/\{阶段名\}/g, stageName || '阶段');
    s = s.replace(/<[^<>\n]{1,120}>/g, m => todo(m.slice(1, -1)));
    return s;
  });
  return out.join('\n');
}

/* ------------------------------------------------------------------ */
/* 阶段与模块                                                          */
/* ------------------------------------------------------------------ */

function groupItems(items, n) {
  const groups = [];
  if (items.length === 0) {
    for (let i = 0; i < n; i += 1) groups.push([]);
    return groups;
  }
  const per = Math.ceil(items.length / n);
  for (let i = 0; i < n; i += 1) groups.push(items.slice(i * per, (i + 1) * per));
  return groups;
}

function groupRangeText(group) {
  if (!group.length) return '（本阶段暂未绑定原文段落）';
  const first = group[0];
  const last = group[group.length - 1];
  return 'L' + first.start + '-L' + last.end;
}

function groupTitlesText(group) {
  if (!group.length) return '';
  return group.map(c => c.title + '（L' + c.start + '-L' + c.end + '）').join('、');
}

function stageNameFor(index, group) {
  if (group.length && group[0].title) return group[0].title;
  return '第 ' + (index + 1) + ' 阶段';
}

const STAGE_SECTIONS = [
  ['## 进入判据（计数或事实）', '- （待补：可观察的事实或计数）'],
  ['## 唯一核心瓶颈', '（待补：这一阶段只解决的那一个矛盾）'],
  ['## 关键动作（不超过 3 条）',
    '1. （待补：动词开头的动作）\n   - 触发场景：（待补：什么时间/地点/情境下做）\n   - 完成标志：（待补：可被第三方观察）\n   - 时间盒：（待补：上限）'],
  ['## 完成标志', '（待补：用户自己能核对的现象）'],
  ['## 现在先别做', '- （待补：本阶段最高频的 3 个错误）'],
  ['## 退出信号', '- （待补：什么现象出现算毕业）'],
  ['## 卡住时', '- （待补：降级动作——缩小范围 / 换个例子 / 拆成更小步骤）']
];

function stageFileText(index, group) {
  const lines = [];
  lines.push('# S' + index + ' ' + stageNameFor(index, group));
  lines.push('');
  lines.push('> 原文位置：' + groupRangeText(group)
    + (group.length ? '｜覆盖篇目：' + groupTitlesText(group) : '')
    + '。行号以 source.txt 为准（抽取器清洗过，与原始文件不一定对得上）。');
  lines.push('');
  for (const [heading, body] of STAGE_SECTIONS) {
    lines.push(heading);
    lines.push(body);
    lines.push('<!-- TODO: LLM_FILL -->');
    lines.push('');
  }
  return lines.join('\n').replace(/\n+$/, '\n');
}

function moduleFileText(index, group) {
  const lines = [];
  lines.push('# 模块 ' + (index + 1) + (group.length ? '：' + group[0].title : ''));
  lines.push('');
  lines.push('> 原文位置：' + groupRangeText(group)
    + (group.length ? '｜覆盖篇目：' + groupTitlesText(group) : '')
    + '。行号以 source.txt 为准。');
  lines.push('');
  lines.push('## 条目（待重写）');
  lines.push('');
  if (group.length) {
    for (const c of group) {
      lines.push('- （待补：' + (c.title || c.id) + ' 的条款要点，标注条款号）｜原文 L' + c.start + '-L' + c.end);
    }
  } else {
    lines.push('- （待补：本模块要收哪些条目）');
  }
  lines.push('');
  lines.push('<!-- TODO: LLM_FILL -->');
  return lines.join('\n').replace(/\n+$/, '\n');
}

// 检索语料骨架：每行一个条目（篇名 + 行区间）
function sourceTxtText(chapters, kindNote) {
  const lines = [];
  lines.push('# 检索语料骨架');
  lines.push('');
  lines.push('本文件是本技能自己的知识库（不是原文）。' + kindNote);
  lines.push('每行一个条目：篇名 + 原文行区间。请把每行换成重写后的条款要点，检索器才有东西可查。');
  lines.push('');
  lines.push('<!-- TODO: LLM_FILL -->');
  lines.push('');
  for (const c of chapters) {
    if (c.noise) continue;
    lines.push('【L' + c.start + '-L' + c.end + '】' + (c.title || c.id));
  }
  return lines.join('\n').replace(/\n+$/, '\n');
}

/* ------------------------------------------------------------------ */
/* 各模板的专属填充                                                    */
/* ------------------------------------------------------------------ */

function fillSop(text, ctx) {
  const pairs = [
    ['# <标题>', '# ' + ctx.title],
    ['<一段：这套方法的核心主张是什么。不要复述原文目录，要说清「它改变的是哪种认知」。>',
      ctx.lead + '\n' + todo('一段说清这套方法的核心主张——不要复述原文目录，要说清「它改变的是哪种认知」')],
    ['- <需要的输入 1>', '- ' + todo('需要的输入 1：用户手上已经有什么、说过什么')],
    ['- <需要的输入 2>', '- ' + todo('需要的输入 2：用户目前的处境与已试过的做法')],
    ['1. <问题 1>', '1. ' + todo('分诊问题 1：问「你手上已经有什么」「你试过什么、结果如何」，每题给选项，选项直接映射到阶段判据')],
    ['2. <问题 2>', '2. ' + todo('分诊问题 2：同上，答案要能定位到某一个阶段')],
    ['3. <问题 3>', '3. ' + todo('分诊问题 3：三问之内仍定位不了，就给一个 5 分钟自测动作，用结果定阶段')],
    ['1. **当前这一步**：<动词开头，含触发场景与时间盒>', '1. **当前这一步**：' + todo('动词或动词短语开头，含触发场景与时间盒')],
    ['2. **做对的标志**：<可观察，不含形容词>', '2. **做对的标志**：' + todo('可观察，不含形容词')],
    ['3. **卡住时**：<退回哪一步，或换个什么做法>', '3. **卡住时**：' + todo('退回哪一步，或换个什么做法')],
    ['- <属性> → <效果>', '- ' + todo('人群修饰器写成 IF-THEN，写在抽象属性上（时间盒倍数、是否需要外部资源），不得引用某个阶段的具体状态')],
    ['方法来自 <作者, 书名/文章名（年份）>。', '方法来自 ' + ctx.sourceDesc + '。'],
    ['具体断言的出处登记在 <grounding.json 的位置>，可由转换器技能的 ground-check 脚本对照原文行区间复核。',
      '具体断言的出处登记在 ' + ctx.groundingPath + '，可由转换器技能的 ground-check 脚本对照原文行区间复核。']
  ];
  return applyPairs(text, pairs);
}

function fillReference(text, ctx) {
  const pairs = [
    ['# <标题>', '# ' + ctx.title],
    ['<一段：这份规范的适用范围与效力层级。「规范要求」和「本文档建议」必须分开。>',
      ctx.lead + '\n' + todo('一段说清适用范围与效力层级——「规范要求」和「本文档建议」必须分开')],
    ['<只放原则与取舍依据。每条 3 行以内。详细条款在 references/。>',
      '原则与取舍依据写在 references/core-principles.md，每条 3 行以内。\n'
      + '详细条款在 references/module-1.md … references/module-' + ctx.moduleCount + '.md。\n'
      + todo('核心原则：每条写清「原则 + 取舍依据 + 失效条件」')],
    ['1. **结论**：<直接答，1–3 句>', '1. **结论**：' + todo('直接答，1–3 句')],
    ['2. **依据**：<条款号 + 条文要点>', '2. **依据**：' + todo('条款号 + 条文要点')],
    ['3. **适用范围**：<这一条在什么条件下生效>', '3. **适用范围**：' + todo('这一条在什么条件下生效')],
    ['4. **例外**：<已知的例外或失效条件>', '4. **例外**：' + todo('已知的例外或失效条件')],
    ['5. **不确定的**：<规范没写到的部分，直说没写>', '5. **不确定的**：' + todo('规范没写到的部分，直说没写')],
    ['规范来自 <来源、版本、生效日期>。', '规范来自 ' + ctx.sourceDesc + '。'],
    ['条款出处登记在 <grounding.json 的位置：受版权保护时放技能包外，与原文一起作为验证产物>。',
      '条款出处登记在 ' + ctx.groundingPath + '。' + (ctx.groundingPath.indexOf('references/') === 0
        ? '（原文为公版/开放许可，出处可以随技能分发。）'
        : '（原文受版权保护时，出处档应移到技能包外，与原文一起作为验证产物。）')]
  ];
  return applyPairs(text, pairs);
}

function fillReviewer(text, ctx) {
  const pairs = [
    ['# <标题>', '# ' + ctx.title],
    ['<一段：这套视角的核心主张，以及它会让人不舒服的地方。>',
      ctx.lead + '\n' + todo('一段说清这套视角的核心主张，以及它会让人不舒服的地方')],
    ['- <用户想审视的那个判断>', '- ' + todo('用户想审视的那个判断')],
    ['- <用户目前的处境与已试过的做法>', '- ' + todo('用户目前的处境与已试过的做法')],
    ['1. <问题 1>', '1. ' + todo('审查问题 1：先问什么，答案要能定位到用户带来的判断')],
    ['2. <问题 2>', '2. ' + todo('审查问题 2：保留锋利度，不要改写成温和的建议')],
    ['3. <问题 3>', '3. ' + todo('审查问题 3：三问之内定位不了，就给一个 5 分钟自测动作')],
    ['1. **你现在的位置**：<一句话 + 引用用户原话>', '1. **你现在的位置**：' + todo('一句话 + 引用用户原话')],
    ['2. **这套视角会怎么看你**：<用提问框架逼出事实，不给答案>', '2. **这套视角会怎么看你**：' + todo('用提问框架逼出事实，不给答案')],
    ['3. **正例与反例**：<作者举的例子，标明哪个是哪个>', '3. **正例与反例**：' + todo('作者举的例子，标明哪个是哪个')],
    ['4. **做成的标志**：<可观察>', '4. **做成的标志**：' + todo('可观察')],
    ['5. **别让 AI 替你答**：<哪些问题必须用户自己写，为什么>', '5. **别让 AI 替你答**：' + todo('哪些问题必须用户自己写，为什么')],
    ['- <属性> → <效果>', '- ' + todo('人群修饰器写成 IF-THEN，写在抽象属性上')],
    ['方法来自 <作者, 书名（年份）>。', '方法来自 ' + ctx.sourceDesc + '。'],
    ['断言出处登记在 <grounding.json 的位置>。', '断言出处登记在 ' + ctx.groundingPath + '。']
  ];
  return applyPairs(text, pairs);
}

function fillLite(text, ctx) {
  const pairs = [
    ['# <标题>', '# ' + ctx.title],
    ['<一段：这个视角能帮用户看清什么，以及它最容易用错在哪。>',
      ctx.lead + '\n' + todo('一段说清这个视角能帮用户看清什么，以及它最容易用错在哪')],
    ['<列出 3–5 个用户会带著这个视角来问的具体处境。用用户的说法，不用你的分类。>',
      todo('列出 3–5 个用户会带著这个视角来问的具体处境——用用户的说法，不用你的分类')],
    ['- [ ] <可核对的一条>', '- [ ] ' + todo('可核对的一条')],
    ['- [ ] <可核对的一条>', '- [ ] ' + todo('可核对的一条')],
    ['- [ ] <可核对的一条>', '- [ ] ' + todo('可核对的一条')],
    ['1. **你的位置**：<一句话 + 引用用户原话>', '1. **你的位置**：' + todo('一句话 + 引用用户原话')],
    ['2. **用这个视角看**：<给出针对用户处境的具体检查项，不是复述原文>', '2. **用这个视角看**：' + todo('给出针对用户处境的具体检查项，不是复述原文')],
    ['3. **别让它变成新的空话**：<用户最容易套用的错误套法，以及怎么避开>', '3. **别让它变成新的空话**：' + todo('用户最容易套用的错误套法，以及怎么避开')],
    ['来自 <作者, 标题（年份，来源）>。', '来自 ' + ctx.sourceDesc + '。'],
    ['断言出处登记在 <grounding.json 的位置>。', '断言出处登记在 ' + ctx.groundingPath + '。']
  ];
  return applyPairs(text, pairs);
}

function applyPairs(text, pairs) {
  let out = text;
  for (const [find, replace] of pairs) {
    if (find === replace) continue;
    out = out.split(find).join(replace);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 主流程                                                              */
/* ------------------------------------------------------------------ */

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const manifestPath = path.resolve(opts.outDir ? opts.manifest : opts.manifest);
  const manifest = readJsonFile(manifestPath);

  const notes = [];
  const routing = resolveRoute(manifest, opts.route);
  notes.push(...routing.notes);
  const route = routing.route;
  const routeName = (manifest.route && manifest.route.classMeta && manifest.route.classMeta[route]
    && manifest.route.classMeta[route].name) || ROUTE_NAMES[route];

  const words = wordCount(manifest);
  const allOutline = readOutline(manifest);
  const chapters = allOutline.filter(c => !c.noise);

  // 输入档名（只用档名，不写绝对路径进产物）
  const inputPath = (manifest.inputs && manifest.inputs.path) ? String(manifest.inputs.path) : '';
  const sourceStem = path.basename(inputPath).replace(/\.[^.]+$/, '') || '原文';

  const outDir = path.resolve(opts.outDir);
  const dirBase = path.basename(outDir);
  const named = resolveName(opts, dirBase, sourceStem);
  notes.push(...named.notes);
  const name = named.name;

  // 产物根目录：name 必须等于目录名（lint 硬性要求），所以两者不一致时把产物放进 <out-dir>/<name>
  const productRoot = (name === dirBase) ? outDir : path.join(outDir, name);

  const title = opts.title || name;

  // 阶段数：按路由的主判据特征分决定（3～5）
  const signals = (manifest.route && manifest.route.signals) || {};
  let stageCount = DEFAULT_STAGES;
  if (route === 'A') {
    const steps = Number(signals.steps) || 0;
    stageCount = steps >= 6 ? 5 : (steps <= 2 ? 3 : 4);
  } else if (route === 'C') {
    const q = Number(signals.question) || 0;
    stageCount = q >= 15 ? 5 : (q <= 5 ? 3 : 4);
  } else if (route === 'F') {
    const craft = Number(signals.craft) || 0;
    stageCount = craft >= 8 ? 5 : (craft <= 2 ? 3 : 4);
  } else if (route === 'B') {
    const clause = Number(signals.clauseHeadings) || 0;
    stageCount = clause >= 40 ? 5 : (clause <= 10 ? 3 : 4);
  }
  stageCount = Math.min(MAX_STAGES, Math.max(MIN_STAGES, stageCount));

  // 模块数（B 类）：依篇目分组，预设 5 个
  const moduleCount = Math.max(1, Math.min(DEFAULT_MODULES, Math.max(1, chapters.length)));

  // 检索器：原文体量超过门檻就挂（规格第 4 条，即使路由不是 B）
  const attachSearch = words > SEARCH_WORD_THRESHOLD;

  // 模板：按路由取专属骨架；缺模板时退回 SOP 骨架并明确告知
  const templateFile = ROUTE_TEMPLATES[route];
  const templatePath = path.join(ASSETS_DIR, templateFile);
  let templateName = templateFile;
  let templateText;
  if (fs.existsSync(templatePath)) {
    templateText = fs.readFileSync(templatePath, 'utf8');
  } else {
    templateName = 'template-sop-skill.md';
    notes.push('模板 ' + templateFile + ' 尚未建立，已退回 ' + templateName + '（路由 ' + route + ' 的骨架需要人工补模板）');
    templateText = fs.readFileSync(path.join(ASSETS_DIR, templateName), 'utf8');
  }

  // grounding.json 位置：公版/开放许可 → references/；D 类与受版权保护 → 技能根目录
  const licenseInfo = resolveLicense(manifest, opts.license);
  const groundingPath = (route === 'D' || licenseInfo.status !== 'public')
    ? 'grounding.json'
    : 'references/grounding.json';
  if (licenseInfo.source === 'default') {
    notes.push('manifest 没写许可状态，按「保留所有权利」处理，grounding.json 放在技能根目录（分发前请移到包外）');
  }

  const shapeNote = STAGE_ROUTES.has(route)
    ? stageCount + ' 个阶段，每个阶段只解决一个主要矛盾'
    : (route === 'B' ? '核心原则主档 + 分模块知识库 + 零依赖检索器' : '轻量单技能，按处境给检查项');

  const ctx = {
    name: name,
    title: title,
    route: route,
    routeName: routeName,
    sourceStem: sourceStem,
    sourceDesc: sourceStem + '（' + words + ' 词 / ' + chapters.length + ' 篇 / ' + routeName + '类）',
    lead: '本技能把《' + sourceStem + '》' + (STAGE_ROUTES.has(route)
      ? '拆成 ' + stageCount + ' 个阶段'
      : (route === 'B'
        ? '拆成一份规范手册：' + moduleCount + ' 个模块的知识库 + 核心原则主档'
        : '拆成一份轻量手册')) + '，每次只解决当前这一步的一个主要矛盾。',
    shapeNote: shapeNote,
    chapters: chapters,
    stageCount: stageCount,
    moduleCount: moduleCount,
    groundingPath: groundingPath,
    licenseStatus: licenseInfo.status
  };

  /* ---------------- 1. SKILL.md ---------------- */

  let skillText = templateText;
  const kind = (templateName === 'template-reference-skill.md') ? 'reference'
    : (templateName === 'template-reviewer-skill.md') ? 'reviewer'
      : (templateName === 'template-lite-skill.md') ? 'lite' : 'sop';
  if (kind === 'reference') skillText = fillReference(skillText, ctx);
  else if (kind === 'reviewer') skillText = fillReviewer(skillText, ctx);
  else if (kind === 'lite') skillText = fillLite(skillText, ctx);
  else skillText = fillSop(skillText, ctx);

  // 阶段索引表 / 模块索引表：按表头重建
  const stageGroups = groupItems(chapters, STAGE_ROUTES.has(route) ? stageCount : 0);
  const moduleGroups = groupItems(chapters, moduleCount);
  if (STAGE_ROUTES.has(route)) {
    const rows = stageGroups.map((g, i) => [
      'S' + i,
      '（待补：识别特征；原文 ' + groupRangeText(g) + '）',
      '（待补：这一阶段只解决什么）',
      'references/stage-' + i + '.md'
    ]);
    skillText = replaceTable(skillText, /阶段.*加载|階段.*加載/, rows);
  }
  if (route === 'B') {
    const rows = moduleGroups.map((g, i) => [
      '模块 ' + (i + 1) + '（references/module-' + (i + 1) + '.md）',
      '（待补：条目范围；原文 ' + groupRangeText(g) + '）',
      '（待补：用户什么时候查这一模块）'
    ]);
    skillText = replaceTable(skillText, /模块|模組/, rows);
  }

  // 检索器用法段落（B 类模板自带「何时用检索器」，不重复插）
  if (attachSearch && route !== 'B') {
    const block = [
      '## 先检索再回答',
      '',
      '原文体量 ' + words + ' 词，超出一次载入的范围。先检索再回答，不要凭记忆作答。',
      '',
      '```bash',
      'node scripts/search.mjs "<关键词>"',
      '```',
      '',
      '检索器扫的是本技能自己的知识库（`references/source.txt`），不是原文；原文受版权保护时不随技能分发。',
      ''
    ].join('\n');
    skillText = insertBefore(skillText, '## 来源与验证', block);
  }

  // 原文篇目预填表
  const shown = chapters.slice(0, OUTLINE_CAP);
  if (shown.length) {
    const rows = shown.map(c => [
      c.title || c.id,
      'L' + c.start + '-L' + c.end,
      String(c.words || 0)
    ]);
    const table = [
      '## 原文篇目（预填）',
      '',
      '| 篇目 | 行区间 | 字数 |',
      '|---|---|---|',
      ...rows.map(r => '| ' + r.join(' | ') + ' |'),
      ''
    ].join('\n');
    const note = chapters.length > OUTLINE_CAP
      ? '（篇目共 ' + chapters.length + ' 条，此处列前 ' + OUTLINE_CAP + ' 条；行号以 source.txt 为准。）'
      : '（行号以 source.txt 为准，与原始文件不一定对得上。）';
    skillText = insertBefore(skillText, '## 来源与验证', table + '\n' + note + '\n');
  }

  // description 与 name
  skillText = setName(skillText, name);
  skillText = setDescription(skillText, buildDescription(ctx));
  skillText = insertAfterFrontmatter(skillText,
    todo('description 要按「做什么 + 何时触发 + 不该触发的相邻情况」改写；上面的触发语是脚本从篇名猜的，换成用户真实说法。'));

  // 通用占位符清扫（模板里剩下的 <…> / {{…}}）
  skillText = fillGeneric(skillText, stageNameFor(0, stageGroups[0] || []));

  /* ---------------- 2. 产出文件 ---------------- */

  const written = [];
  const skipped = [];
  const writeOut = (relPath, content) => {
    const full = path.join(productRoot, relPath);
    if (fs.existsSync(full) && !opts.force) {
      skipped.push(relPath);
      return;
    }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
    written.push(relPath);
  };

  writeOut('SKILL.md', skillText);

  // 阶段文件（A / C / F）
  if (STAGE_ROUTES.has(route)) {
    stageGroups.forEach((group, i) => {
      writeOut('references/stage-' + i + '.md', stageFileText(i, group));
    });
  }

  // B 类：核心原则、模块、检索语料、检索器
  if (route === 'B') {
    writeOut('references/core-principles.md', [
      '# 核心原则',
      '',
      '每条三行以内：原则 / 取舍依据 / 失效条件。详细条款在 references/module-*.md。',
      '',
      '- （待补：原则 1）',
      '- （待补：原则 2）',
      '- （待补：原则 3）',
      '',
      '<!-- TODO: LLM_FILL -->',
      ''
    ].join('\n'));
    moduleGroups.forEach((group, i) => {
      writeOut('references/module-' + (i + 1) + '.md', moduleFileText(i, group));
    });
    writeOut('references/source.txt', sourceTxtText(chapters, '（B 类产物：模块文件是知识库，本文件是检索语料。）'));
    const searchAsset = path.join(ASSETS_DIR, 'zero-dep-search.mjs');
    if (fs.existsSync(searchAsset)) {
      writeOut('scripts/search.mjs', fs.readFileSync(searchAsset, 'utf8'));
    } else {
      notes.push('找不到 assets/zero-dep-search.mjs，B 类产物缺少检索器');
    }
  } else if (attachSearch) {
    // 大体量但不是 B 类：补上检索语料与检索器（规格第 4 条）
    writeOut('references/source.txt', sourceTxtText(chapters, '（大体量产物：检索语料需由 Agent 用重写后的知识库替换。）'));
    const searchAsset = path.join(ASSETS_DIR, 'zero-dep-search.mjs');
    if (fs.existsSync(searchAsset)) {
      writeOut('scripts/search.mjs', fs.readFileSync(searchAsset, 'utf8'));
    } else {
      notes.push('找不到 assets/zero-dep-search.mjs，检索器未挂载');
    }
  }

  // grounding.json
  writeOut(groundingPath, JSON.stringify({
    spans: {},
    claims: [],
    _note: 'TODO: LLM_FILL —— spans 记 { "S1": { "start": 120, "end": 260, "title": "…" } }；'
      + 'claims 记 { "id": "c1", "span": "S1", "claim": "…", "terms": ["…"] }。'
      + '每条具体断言（数字、专名、术语、因果）都要登记，没登记的断言永远不会被检查。'
  }, null, 2) + '\n');

  /* ---------------- 3. 摘要 ---------------- */

  const lines = [];
  lines.push('路由：' + route + '（' + routeName + '）'
    + (routing.confidence ? '｜manifest 置信度 ' + routing.confidence : '')
    + '｜模板 assets/' + templateName);
  lines.push('产物根目录：' + productRoot);
  lines.push('技能名：' + name + '（与目录名' + (name === path.basename(productRoot) ? '一致' : '不一致，lint 会报 ERROR') + '）');
  if (STAGE_ROUTES.has(route)) {
    lines.push('阶段数：' + stageCount + '（references/stage-0.md … stage-' + (stageCount - 1) + '.md）');
  }
  if (route === 'B') {
    lines.push('模块数：' + moduleCount + '（references/module-1.md … module-' + moduleCount + '.md）');
  }
  lines.push('原文体量：' + words + ' 词 / ' + chapters.length + ' 篇'
    + '｜检索器：' + (attachSearch ? '已挂载（references/source.txt + scripts/search.mjs）' : '未挂载')
    + (attachSearch && route !== 'B' ? '（原文 > ' + SEARCH_WORD_THRESHOLD + ' 词，按规格第 4 条补挂）' : ''));
  lines.push('grounding.json：' + groundingPath
    + '（许可：' + (licenseInfo.status === 'public' ? '公版/开放许可' : '受版权保护或未知') + '）');
  const fileList = written.slice(0, 12).join('、') + (written.length > 12 ? ' …等 ' + written.length + ' 个' : '');
  lines.push('生成 ' + written.length + ' 个文件：' + fileList);
  lines.push('跳过 ' + skipped.length + ' 个（既有文件未覆盖；加 --force 可覆盖）'
    + (skipped.length ? '：' + skipped.slice(0, 6).join('、') : ''));
  for (const n of notes) lines.push('注意：' + n);
  lines.push('下一步：让 Agent 补写 <!-- TODO: LLM_FILL --> 处，再跑 '
    + 'node scripts/lint-skill.mjs ' + productRoot);

  console.log(lines.join('\n'));
}

main();
