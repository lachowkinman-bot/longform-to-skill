#!/usr/bin/env node
// extract-text.mjs — 多格式长文抽取（0 依赖工程版）
// 只用 Node.js 内建模块。不需要 npm install / pip install，解压即可运行。
//
// 用法:
//   node extract-text.mjs <文件或目录> [选项]
//
// 标准输出（--out-dir，默认 _extracted/）：
//   _extracted/manifest.json      结构化清单：统计、章节大纲、噪音记录、推荐蒸馏路由
//   _extracted/source.txt          清洗后的扁平正文（防编造闸门按行区间取证）
//   _extracted/chunks/<id>.md      按章节切分的 markdown 切片
//
// 选项:
//   --out-dir <目录>        默认 _extracted
//   --manifest <文件>       默认 <out-dir>/manifest.json
//   --source <文件>         默认 <out-dir>/source.txt
//   --json <文件>           额外写一份清单（兼容旧调用方式）
//   --index <文件>          额外写一份检索索引（模块 → 行区间）
//   --min-chunk-words <N>   低于此词数整篇一块，默认 3000
//   --chunk-words <N>       单块目标词数，超过则再切，默认 2200
//   --keep-toc              保留目录块
//   --strip-gutenberg       剥离古腾堡头尾
//   --pdf-tool <模式>       auto | none | pdftotext，默认 auto
//   --max-bytes <N>         单文件上限，默认 268435456（256 MB）
//
// 支持格式：epub / docx / odt / pdf / html / xhtml / md / txt，以及目录批量导入。
// 退出码：0 成功 / 2 输入或解析失败
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, join, basename, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync, inflateSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';

// 技能包版本：从 SKILL.md 的 frontmatter 读，不写死。
// 写死的后果：技能包升到 v1.3.0，抽取器还报 v1.1.0，
// 进化引擎的「遥测产自旧引擎」时效提醒会对每一条遥测都误报。
function readSkillVersion() {
  try {
    const p = fileURLToPath(new URL('../SKILL.md', import.meta.url));
    const t = readFileSync(p, 'utf8');
    const m = /version:\s*(\S+)/.exec(t.slice(0, 4000));
    return m ? m[1] : 'unknown';
  } catch (e) {
    return 'unknown';
  }
}

// ============================ CLI ============================
const args = process.argv.slice(2);
const opt = (k, dflt) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : dflt; };
const flag = (k) => args.includes(k);
const input = args[0] && !args[0].startsWith('--') ? args[0] : null;
if (!input) {
  console.error('用法: node extract-text.mjs <文件或目录> [--out-dir _extracted] [--manifest <f>] [--source <f>]');
  console.error('      [--json <f>] [--index <f>] [--min-chunk-words N] [--chunk-words N]');
  console.error('      [--keep-toc] [--strip-gutenberg] [--pdf-tool auto|none|pdftotext] [--max-bytes N]');
  process.exit(2);
}
const outDir = resolve(opt('--out-dir', '_extracted'));
const manifestPath = resolve(opt('--manifest', join(outDir, 'manifest.json')));
const sourceOut = resolve(opt('--source', join(outDir, 'source.txt')));
const legacyJson = opt('--json', null);
const indexOut = opt('--index', null);
const chunksDir = resolve(opt('--chunks-dir', join(outDir, 'chunks')));
const CHUNK_WORDS = parseInt(opt('--chunk-words', '2200'), 10);
const MIN_CHUNK_WORDS = parseInt(opt('--min-chunk-words', '3000'), 10);
const MAX_BYTES = parseInt(opt('--max-bytes', String(256 * 1024 * 1024)), 10);
const keepToc = flag('--keep-toc');
const stripGutenberg = flag('--strip-gutenberg');
const PDF_TOOL = opt('--pdf-tool', 'auto');
// --legacy：还原本轮加固前的行为，用来跑「修复前 vs 修复后」对比。
const LEGACY = args.includes('--legacy');

// ============================ 通用工具 ============================
const ENT = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', middot: '·', bull: '•', times: '×', copy: '©', reg: '®', deg: '°',
};
function decodeEntities(s) {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, e) => {
    if (e[0] === '#') {
      const code = (e[1] === 'x' || e[1] === 'X') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try { return String.fromCodePoint(code); } catch { return m; }
      }
      return m;
    }
    const k = e.toLowerCase();
    return ENT[k] !== undefined ? ENT[k] : m;
  });
}
const countWords = (s) => (s.match(/[A-Za-z0-9'’-]+|[\u4e00-\u9fff]/g) || []).length;
const countCjk = (s) => (s.match(/[\u4e00-\u9fff]/g) || []).length;

// ============================ 编码处理（中文乱码的根） ============================
// Node 内置 TextDecoder 带完整 ICU，gbk/gb18030/utf-16 全都支持，
// 所以中文编码问题不需要任何第三方库就能解。
//
// 乱码检测：UTF-8 字节被当 GBK 解，会产生一批极罕见字——
// 「銆」是「。」的乱码、「锛」是「，」的乱码、「鈥」是破折号的乱码。
// 这三个字在正常中文里几乎不出现，出现即说明编码错了。
const MOJIBAKE_MARK = /[銆锛鈥]/g;
const mojibakeRate = (t) => { const m = t.match(MOJIBAKE_MARK); return m ? m.length / Math.max(1, t.length) : 0; };

// 逐行解码：真实文件经常是混合编码——古腾堡头部是 UTF-8，正文却是 GBK。
// 整体按单一编码解码，必然有一半是乱码。逐行挑最合适的编码才是正解。
const DEC_UTF8_STRICT = new TextDecoder('utf-8', { fatal: true });
const DEC_UTF8_LOSSY = new TextDecoder('utf-8', { fatal: false });
const DEC_GB = [new TextDecoder('gb18030', { fatal: false }), new TextDecoder('gbk', { fatal: false }), new TextDecoder('big5', { fatal: false })];
function decodeLine(bytes) {
  try { return DEC_UTF8_STRICT.decode(bytes); }
  catch { /* 不是合法 UTF-8，换别的 */ }
  for (const d of DEC_GB) {
    const t = d.decode(bytes);
    const bad = (t.match(/\uFFFD/g) || []).length;
    if (bad / Math.max(1, t.length) < 0.05) return t;
  }
  return DEC_UTF8_LOSSY.decode(bytes);
}

function decodeBuffer(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: buf.toString('utf8', 3), encoding: 'utf-8-bom' };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: buf.toString('utf16le', 2), encoding: 'utf-16le' };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return { text: swapped.toString('utf16le'), encoding: 'utf-16be' };
  }
  // 策略：整体按 UTF-8 宽松解，只修复真正坏掉的行。
  // 早期版本是「严格 UTF-8 失败就整体改用 GBK」——这在只有最后一行截断的文件上
  // 会把整份文件都弄乱（实测一份 70 万字的 UTF-8 书被整体 GBK 解成乱码）。
  const lossy = DEC_UTF8_LOSSY.decode(buf);
  const lines = lossy.split('\n');
  let broken = 0;
  for (const l of lines) if (l.indexOf('\uFFFD') >= 0) broken++;
  const brokenTotal = broken;

  if (broken === 0) {
    return { text: lossy, encoding: 'utf-8', mojibake: mojibakeRate(lossy) > 0.001 };
  }

  // 坏行占比高 → 这份文件整体就不是 UTF-8，整体换编码
  if (broken / Math.max(1, lines.length) > 0.3) {
    let best = null;
    for (const enc of ['gb18030', 'gbk', 'big5']) {
      const t = new TextDecoder(enc, { fatal: false }).decode(buf);
      const score = mojibakeRate(t) * 10 + (t.match(/\uFFFD/g) || []).length / Math.max(1, t.length);
      if (!best || score < best.score) best = { text: t, encoding: enc, score };
    }
    if (best) { best.mojibake = mojibakeRate(best.text) > 0.001; return best; }
  }

  // 坏行占比低 → 逐行修复（用原始字节重新解那一行）
  const rawLines = buf.toString('latin1').split('\n');
  let repaired = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].indexOf('\uFFFD') < 0) continue;
    const bytes = Buffer.from(rawLines[i] === undefined ? '' : rawLines[i], 'latin1');
    let best = null;
    for (const d of DEC_GB) {
      const t = d.decode(bytes);
      const score = (t.match(/\uFFFD/g) || []).length * 10 + mojibakeRate(t) * 10;
      if (!best || score < best.score) best = { t, score };
    }
    if (best) { lines[i] = best.t; repaired++; }
  }
  const fixed = lines.join('\n');
  const left = (fixed.match(/\uFFFD/g) || []).length;
  return {
    text: fixed,
    encoding: 'utf-8(repaired ' + repaired + ' lines)',
    mojibake: mojibakeRate(fixed) > 0.001,
    repairedLines: repaired,
    brokenBefore: brokenTotal,
    replacementCharsLeft: left,
  };
}

// ============================ ZIP 读取（EPUB / DOCX / ODT） ============================
function readZip(buf) {
  let eocd = -1;
  const floor = Math.max(0, buf.length - 22 - 65536);
  for (let i = buf.length - 22; i >= floor; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP（找不到中央目录结束记录）');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) throw new Error('ZIP 中央目录损坏');
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt32LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    const lnameLen = buf.readUInt16LE(lho + 26);
    const lextraLen = buf.readUInt16LE(lho + 28);
    const start = lho + 30 + lnameLen + lextraLen;
    const comp = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = Buffer.from(comp);
    else if (method === 8) data = inflateRawSync(comp);
    else throw new Error('不支持的 ZIP 压缩方法: ' + method);
    files[name] = data;
    off += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

// ============================ HTML / XHTML → blocks ============================
function htmlToBlocks(html) {
  let s = String(html);
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '');
  s = s.replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, '');
  s = s.replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (m, lv, inner) => '\n@@H' + lv + '@@ ' + inner + '\n');
  s = s.replace(/<\/(p|div|li|tr|td|th|section|article|blockquote|pre|figcaption)\s*>/gi, '\n');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s);
  const blocks = [];
  let cur = { level: 0, title: null, text: [] };
  const flush = () => {
    const text = cur.text.join('\n').trim();
    if (cur.title !== null || text) blocks.push({ level: cur.level, title: cur.title, text });
  };
  for (const raw of s.split('\n')) {
    const line = raw.trim();
    const hm = /^@@H([1-6])@@\s*(.*)$/.exec(line);
    if (hm) { flush(); cur = { level: +hm[1], title: hm[2].trim(), text: [] }; continue; }
    if (line) cur.text.push(line);
  }
  flush();
  // 断行修复对任何格式都适用：扫描件包成 EPUB/HTML 时正文同样是被硬切的行。
  // 注意标题在 b.title、正文在 b.text，两者分开——所以这里不能加 !b.title 的守卫：
  // EPUB/HTML 的标题块里带着它后面的正文，加了守卫就等于不修。
  for (const b of blocks) {
    if (!LEGACY && b.text) b.text = repairWrappedLines(b.text.split('\n')).join('\n');
  }
  return blocks;
}

// ============================ EPUB ============================
function parseEpub(buf) {
  const files = readZip(buf);
  // 注意：files[键] 返回的是内容不是键，这里要的是文件名，必须从 Object.keys 里取
  const opfName = Object.keys(files).find((k) => k.toLowerCase().endsWith('.opf'));
  if (!opfName) throw new Error('EPUB 里找不到 content.opf');
  const opf = files[opfName].toString('utf8');
  const base = opfName.includes('/') ? opfName.slice(0, opfName.lastIndexOf('/') + 1) : '';
  const manifest = {};
  for (const m of opf.matchAll(/<item\b[^>]*\bid=['"]([^'"]+)['"][^>]*>/g)) {
    const h = /href=['"]([^'"]+)['"]/.exec(m[0]);
    if (h) manifest[m[1]] = h[1];
  }
  for (const m of opf.matchAll(/<item\b[^>]*\bhref=['"]([^'"]+)['"][^>]*>/g)) {
    const i = /\bid=['"]([^'"]+)['"]/.exec(m[0]);
    if (i) manifest[i[1]] = m[1];
  }
  const spine = [];
  for (const m of opf.matchAll(/<itemref\b[^>]*\bidref=['"]([^'"]+)['"][^>]*>/g)) spine.push(m[1]);
  const hrefs = spine.map((id) => manifest[id]).filter(Boolean);
  const list = hrefs.length ? hrefs : Object.values(manifest).filter((h) => /\.x?html?$/i.test(h));
  const blocks = [];
  for (const href of list) {
    const rel = decodeURIComponent(href).replace(/^\//, '');
    const data = files[base + rel] || files[rel];
    if (!data) continue;
    const part = htmlToBlocks(data.toString('utf8'));
    let pendingTitle = null;
    for (const b of part) {
      if (b.level === 1 && b.title && !b.text.trim()) { pendingTitle = b.title; continue; }
      if (pendingTitle && b.text.trim()) { b.title = pendingTitle; b.level = 1; pendingTitle = null; }
      blocks.push(b);
    }
  }
  return blocks;
}

// ============================ DOCX（含表格） ============================
function docxCellText(cellXml) {
  let t = '';
  for (const tm of cellXml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)) t += decodeEntities(tm[1]);
  return t.replace(/\s+/g, ' ').trim();
}
function docxTableToMd(tblXml) {
  const rows = [];
  for (const rm of tblXml.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)) {
    const cells = [];
    for (const cm of rm[1].matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)) cells.push(docxCellText(cm[1]));
    if (cells.length) rows.push(cells);
  }
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r) => { const c = r.slice(); while (c.length < width) c.push(''); return c; };
  const out = ['| ' + pad(rows[0]).join(' | ') + ' |', '| ' + Array(width).fill('---').join(' | ') + ' |'];
  for (let i = 1; i < rows.length; i++) out.push('| ' + pad(rows[i]).join(' | ') + ' |');
  return out.join('\n');
}
function parseDocx(buf) {
  const files = readZip(buf);
  const doc = files['word/document.xml'];
  if (!doc) throw new Error('DOCX 里找不到 word/document.xml');
  const xml = doc.toString('utf8');
  const blocks = [];
  let cur = { level: 0, title: null, text: [] };
  // flush 之后必须清空 cur.text：表格分支会调 flush 但不重建 cur，
  // 于是表格之后的段落又灌回同一个 cur，下次 flush 把之前的正文再吐一遍——
  // 实测整节内容重复输出，行数比原文多 30%。
  const flush = () => {
    const text = cur.text.join('\n').trim();
    if (cur.title !== null || text) blocks.push({ level: cur.level, title: cur.title, text });
    cur.text = [];
  };
  // <w:tbl 也会匹配到 <w:tblPr / <w:tblGrid / <w:tblW / <w:tblLook，
  // 嵌套计数一乱，整张表连同后面的正文都会被吃掉——实测丢掉一半正文。
  // 所以开标签必须精确匹配：<w:tbl> 或 <w:tbl 后接空白再接属性。
  const TBL_OPEN = /<w:tbl(?:\s[^>]*)?>/g;
  const P_OPEN = /<w:p(?:\s[^>]*)?>/g;
  const nextMatch = (re, from) => { re.lastIndex = from; const m = re.exec(xml); return m ? { idx: m.index, len: m[0].length } : null; };
  let pos = 0;
  while (pos < xml.length) {
    const pM = nextMatch(P_OPEN, pos);
    const tM = nextMatch(TBL_OPEN, pos);
    const pIdx = pM ? pM.idx : -1;
    const tIdx = tM ? tM.idx : -1;
    if (pIdx < 0 && tIdx < 0) break;
    if (tIdx >= 0 && (pIdx < 0 || tIdx < pIdx)) {
      let depth = 1, j = tIdx + tM.len;
      while (depth > 0 && j < xml.length) {
        const o = nextMatch(TBL_OPEN, j);
        const c = xml.indexOf('</w:tbl>', j);
        if (c < 0) { j = xml.length; break; }
        if (o && o.idx < c) { depth++; j = o.idx + o.len; continue; }
        depth--; j = c + 8;
      }
      const md = docxTableToMd(xml.slice(tIdx, j));
      if (md) { flush(); cur = { level: 0, title: null, text: [] }; blocks.push({ level: 0, title: null, text: md }); }
      pos = j;
      continue;
    }
    const pEnd = xml.indexOf('</w:p>', pIdx);
    if (pEnd < 0) break;
    const p = xml.slice(pIdx, pEnd + 6);
    const st = /<w:pStyle\b[^>]*w:val=['"]([^'"]+)['"]/.exec(p);
    const style = st ? st[1] : '';
    const t = docxCellText(p);
    if (!t) { pos = pEnd + 6; continue; }
    const hm = /^Heading\s?(\d)$/i.exec(style);
    const isTitle = /^(Title|Subtitle)$/i.test(style);
    const level = isTitle ? 1 : hm ? Math.min(6, +hm[1]) : 0;
    if (level) { flush(); cur = { level, title: t, text: [] }; }
    else cur.text.push(t);
    pos = pEnd + 6;
  }
  flush();
  return blocks;
}

// ============================ ODT ============================
function parseOdt(buf) {
  const files = readZip(buf);
  const content = files['content.xml'];
  if (!content) throw new Error('ODT 里找不到 content.xml');
  let xml = content.toString('utf8');
  xml = xml.replace(/<office:automatic-styles[\s\S]*?<\/office:automatic-styles>/g, '');
  xml = xml.replace(/<office:styles[\s\S]*?<\/office:styles>/g, '');
  const blocks = [];
  let cur = { level: 0, title: null, text: [] };
  const flush = () => {
    const text = cur.text.join('\n').trim();
    if (cur.title !== null || text) blocks.push({ level: cur.level, title: cur.title, text });
  };
  const stripTags = (s) => decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  const re = /<text:h\b([^>]*)>([\s\S]*?)<\/text:h>|<text:p(?:\s[^>]*)?>([\s\S]*?)<\/text:p>|<table:table(?:\s[^>]*)?>([\s\S]*?)<\/table:table>/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[2] !== undefined) {
      const lv = /text:outline-level=['"](\d+)['"]/.exec(m[1]);
      const title = stripTags(m[2]);
      if (title) { flush(); cur = { level: lv ? Math.min(6, +lv[1]) : 1, title, text: [] }; }
      continue;
    }
    if (m[3] !== undefined) {
      const t = stripTags(m[3]);
      if (t) cur.text.push(t);
      continue;
    }
    if (m[4] !== undefined) {
      const rows = [];
      for (const rm of m[4].matchAll(/<table:table-row(?:\s[^>]*)?>([\s\S]*?)<\/table:table-row>/g)) {
        const cells = [];
        for (const cm of rm[1].matchAll(/<table:table-cell(?:\s[^>]*)?>([\s\S]*?)<\/table:table-cell>/g)) {
          const paras = [];
          for (const pm of cm[1].matchAll(/<text:p\b[^>]*>([\s\S]*?)<\/text:p>/g)) paras.push(stripTags(pm[1]));
          cells.push(paras.filter(Boolean).join(' '));
        }
        if (cells.length) rows.push(cells);
      }
      if (rows.length) {
        const width = Math.max(...rows.map((r) => r.length));
        const pad = (r) => { const c = r.slice(); while (c.length < width) c.push(''); return c; };
        const md = ['| ' + pad(rows[0]).join(' | ') + ' |', '| ' + Array(width).fill('---').join(' | ') + ' |'];
        for (let i = 1; i < rows.length; i++) md.push('| ' + pad(rows[i]).join(' | ') + ' |');
        flush();
        blocks.push({ level: 0, title: null, text: md.join('\n') });
      }
    }
  }
  flush();
  return blocks;
}

// ============================ PDF ============================
// 纯 JS PDF 解析层：对象扫描 → 过滤器链解码 → 页面树遍历 → 内容流文本化 → 字体 CMap 还原。
// 只用 node:zlib 等内建模块，不依赖任何外部二进制工具。
//
// 三个踩过的坑（保留注释，防止回退）：
//   1) FlateDecode 是 **zlib** 格式（0x78 头），用 inflateRawSync 必定失败；
//   2) 真实 PDF 普遍用过滤器链 [ /ASCII85Decode /FlateDecode ]（ReportLab 默认如此），
//      只认 FlateDecode 会让所有内容流都解不出来；
//   3) 流数据边界要信字典里的 /Length，不能靠搜 'endstream'——
//      二进制流里可能真的出现这六个字母。

// ---- 过滤器 ----
// ASCII85（Adobe）：以 ~> 结束；'z' 代表 4 个 0 字节；忽略空白字符。
function pdfAscii85Decode(bytes) {
  const out = [];
  const tuple = [];
  for (let i = 0; i < bytes.length; i += 1) {
    const c = bytes[i];
    if (c === 0x7e) {
      if (bytes[i + 1] === 0x3e) break;   // '~>' 结束
      continue;
    }
    if (c === 0x7a && tuple.length === 0) {
      out.push(0, 0, 0, 0);
      continue;
    }
    if (c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x0c || c === 0x00) continue;
    if (c < 0x21 || c > 0x75) continue;
    tuple.push(c - 0x21);
    if (tuple.length === 5) {
      let v = 0;
      for (const d of tuple) v = v * 85 + d;  // 85^5 超过 2^32，必须算术展开而非位运算
      out.push(Math.floor(v / 16777216) % 256, Math.floor(v / 65536) % 256, Math.floor(v / 256) % 256, v % 256);
      tuple.length = 0;
    }
  }
  if (tuple.length) {
    const n = tuple.length;
    for (let i = n; i < 5; i += 1) tuple.push(84);  // 'u' 补齐
    let v = 0;
    for (const d of tuple) v = v * 85 + d;
    const b = [Math.floor(v / 16777216) % 256, Math.floor(v / 65536) % 256, Math.floor(v / 256) % 256, v % 256];
    for (let i = 0; i < n - 1; i += 1) out.push(b[i]);
  }
  return Buffer.from(out);
}

// ASCIIHex：十六进制字符直到 '>'；奇数位补 0。
function pdfAsciiHexDecode(bytes) {
  const hex = [];
  for (let i = 0; i < bytes.length; i += 1) {
    const c = bytes[i];
    if (c === 0x3e) break;
    const ch = String.fromCharCode(c);
    if ((c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66)) hex.push(ch);
  }
  if (hex.length % 2) hex.push('0');
  const out = Buffer.alloc(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex[i * 2] + hex[i * 2 + 1], 16);
  return out;
}

// RunLength：0~127 是复制 n+1 个字节；129~255 是重复 257-n 次；128 是结束。
function pdfRunLengthDecode(bytes) {
  const out = [];
  let i = 0;
  while (i < bytes.length) {
    const len = bytes[i];
    i += 1;
    if (len === 128) break;
    if (len < 128) {
      for (let j = 0; j <= len && i < bytes.length; j += 1) { out.push(bytes[i]); i += 1; }
    } else {
      const b = bytes[i]; i += 1;
      for (let j = 0; j < 257 - len; j += 1) out.push(b);
    }
  }
  return Buffer.from(out);
}

// PNG / TIFF 预测器：解压后再反向预测。内容流很少用，但 ObjStm / XRef 流会用。
function pdfUnpredict(data, parms) {
  const p = parms || {};
  const predictor = Number(p.Predictor) || 1;
  if (predictor <= 1) return data;
  const colors = Number(p.Colors) || 1;
  const bpc = Number(p.BitsPerComponent) || 8;
  const columns = Number(p.Columns) || 1;
  const bpp = Math.ceil((colors * bpc) / 8);
  const rowLen = Math.ceil((colors * bpc * columns) / 8);
  if (predictor === 2) {
    if (bpc !== 8) return data;
    const rows = Math.floor(data.length / rowLen);
    for (let r = 0; r < rows; r += 1) {
      const off = r * rowLen;
      for (let i = bpp; i < rowLen; i += 1) data[off + i] = (data[off + i] + data[off + i - bpp]) & 0xff;
    }
    return data;
  }
  const rows = Math.floor(data.length / (rowLen + 1));
  const out = Buffer.alloc(rows * rowLen);
  let prev = Buffer.alloc(rowLen);
  for (let r = 0; r < rows; r += 1) {
    const base = r * (rowLen + 1);
    const ft = data[base];
    const row = Buffer.from(data.subarray(base + 1, base + 1 + rowLen));
    for (let i = 0; i < rowLen; i += 1) {
      const left = i >= bpp ? row[i - bpp] : 0;
      const up = prev[i] || 0;
      const upLeft = i >= bpp ? (prev[i - bpp] || 0) : 0;
      let v = row[i];
      if (ft === 1) v += left;
      else if (ft === 2) v += up;
      else if (ft === 3) v += (left + up) >> 1;
      else if (ft === 4) {
        const q = left + up - upLeft;
        const pa = Math.abs(q - left), pb = Math.abs(q - up), pc = Math.abs(q - upLeft);
        v += (pa <= pb && pa <= pc) ? left : (pb <= pc ? up : upLeft);
      }
      row[i] = v & 0xff;
    }
    row.copy(out, r * rowLen);
    prev = row;
  }
  return out;
}

// PDF 的 FlateDecode 是 **zlib 格式**（带 0x78 头），不是裸 deflate。
// 之前统一用 inflateRawSync，真 PDF 一个都解不出来——纯 JS 路径其实一直是坏的，
// 只是被 catch 掉以后悄悄退到 pdftotext 兜底，看不出来。
function pdfInflate(bytes) {
  try { return inflateSync(bytes); } catch { /* 继续试裸 deflate */ }
  try { return inflateRawSync(bytes); } catch { return null; }
}

function pdfApplyFilter(name, bytes, parms) {
  if (name === 'FlateDecode' || name === 'Fl') {
    const out = pdfInflate(bytes);
    if (!out) return null;
    return pdfUnpredict(out, parms);
  }
  if (name === 'ASCII85Decode' || name === 'A85') return pdfAscii85Decode(bytes);
  if (name === 'ASCIIHexDecode' || name === 'AHx') return pdfAsciiHexDecode(bytes);
  if (name === 'RunLengthDecode' || name === 'RL') return pdfRunLengthDecode(bytes);
  return bytes;  // 未知过滤器（DCTDecode/JPXDecode 是图像流）保留原样
}

function pdfFilterNames(dict) {
  const fv = pdfDictValue(dict, 'Filter');
  if (!fv) return [];
  if (fv.kind === 'name') return [fv.name];
  if (fv.kind === 'array') return (fv.text.match(/\/[A-Za-z0-9]+/g) || []).map((s) => s.slice(1));
  return [];
}

function pdfDecodeParms(dict) {
  const pv = pdfDictValue(dict, 'DecodeParms');
  if (!pv) return [];
  const dicts = [];
  if (pv.kind === 'dict') dicts.push(pv.text);
  else if (pv.kind === 'array') {
    const re = /<<[\s\S]*?>>/g;
    let x;
    while ((x = re.exec(pv.text))) dicts.push(x[0]);
  }
  return dicts.map((d) => {
    const out = {};
    const re = /\/([A-Za-z]+)\s+(-?\d+)/g;
    let p;
    while ((p = re.exec(d))) out[p[1]] = Number(p[2]);
    return out;
  });
}

// ---- 对象层 ----
// 找 stream 关键字：必须是独立单词（前面不能是字母数字），后面紧跟 EOL。
function pdfFindStreamKeyword(raw, from, limit) {
  let i = raw.indexOf('stream', from);
  while (i >= 0 && i < limit) {
    const before = i > 0 ? raw.charAt(i - 1) : ' ';
    const after = raw.charAt(i + 6);
    if (!/[\w]/.test(before) && (after === '\r' || after === '\n')) return i;
    i = raw.indexOf('stream', i + 6);
  }
  return -1;
}

function pdfParseObjects(buf) {
  const raw = buf.toString('latin1');
  const headers = [];
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(raw))) {
    headers.push({ num: Number(m[1]), gen: Number(m[2]), at: m.index, bodyStart: m.index + m[0].length });
  }
  const objs = new Map();
  for (let i = 0; i < headers.length; i += 1) {
    const h = headers[i];
    const limit = i + 1 < headers.length ? headers[i + 1].at : raw.length;
    const si = pdfFindStreamKeyword(raw, h.bodyStart, limit);
    let dict, streamStart = -1;
    if (si >= 0) {
      dict = raw.slice(h.bodyStart, si);
      let p = si + 6;
      if (raw.charAt(p) === '\r') p += 1;
      if (raw.charAt(p) === '\n') p += 1;
      streamStart = p;
    } else {
      const ei = raw.indexOf('endobj', h.bodyStart);
      dict = raw.slice(h.bodyStart, ei < 0 ? limit : Math.min(ei, limit));
    }
    objs.set(h.num, { num: h.num, gen: h.gen, absStart: h.bodyStart, dict: dict, streamStart: streamStart, limit: limit });
  }
  return { raw: raw, objs: objs, buf: buf };
}

// 从指定位置解析一个 PDF 值
function pdfValueAt(dict, pos) {
  let p = pos;
  while (p < dict.length && /\s/.test(dict.charAt(p))) p += 1;
  if (dict.slice(p, p + 2) === '<<') {
    const d = pdfExtractDict(dict, p);
    return d ? { kind: 'dict', text: d } : null;
  }
  if (dict.charAt(p) === '[') {
    let depth = 0;
    const start = p;
    while (p < dict.length) {
      const c = dict.charAt(p);
      if (c === '[') depth += 1;
      else if (c === ']') { depth -= 1; if (depth === 0) { p += 1; break; } }
      p += 1;
    }
    return { kind: 'array', text: dict.slice(start, p) };
  }
  const rm = /^(\d+)\s+(\d+)\s+R/.exec(dict.slice(p));
  if (rm) return { kind: 'ref', num: Number(rm[1]) };
  const nm = /^\/[^\s/\]>]+/.exec(dict.slice(p));
  if (nm) return { kind: 'name', name: nm[0].slice(1) };
  const nv = /^[+-]?(\d+\.?\d*|\.\d+)/.exec(dict.slice(p));
  if (nv) return { kind: 'num', value: Number(nv[0]) };
  return null;
}

// 字典取值：只看**顶层**键，跳过嵌套字典与数组。
// 这一步是必须的：Type0 字体字典里，/DescendantFonts 数组内部也有 /Subtype，
// 用朴素正则会先命中内层的 /Subtype /CIDFontType0，把 CID 字体误判成简单字体。
// 返回 {kind:'dict'|'array'|'ref'|'name'|'num', ...}
function pdfDictValue(dict, key) {
  // 先剥掉字典自身最外层的 << >>，内部即「顶层」。
  // 不剥的话，外层 << 会把深度基准抬到 1，里面的键就永远匹配不到顶层规则。
  let body = dict;
  const trimmed = dict.replace(/^\s+/, '');
  if (trimmed.slice(0, 2) === '<<') {
    const d = pdfExtractDict(trimmed, 0);
    if (d) body = d.slice(2, -2);
  }
  let depth = 0;
  let i = 0;
  const n = body.length;
  while (i < n) {
    const c = body.charAt(i);
    if (c === '<' && body.charAt(i + 1) === '<') { depth += 1; i += 2; continue; }
    if (c === '>' && body.charAt(i + 1) === '>') { depth -= 1; i += 2; continue; }
    if (c === '[') { depth += 1; i += 1; continue; }
    if (c === ']') { depth -= 1; i += 1; continue; }
    if (c === '/' && depth === 0) {
      let j = i + 1;
      while (j < n && !/[\s()<>[\]{}/%]/.test(body.charAt(j))) j += 1;
      if (body.slice(i + 1, j) === key) {
        let k = j;
        while (k < n && /\s/.test(body.charAt(k))) k += 1;
        if (body.charAt(k) === '=') return pdfValueAt(body, k + 1);
        return pdfValueAt(body, j);
      }
      i = j;
      continue;
    }
    i += 1;
  }
  return null;
}

// 平衡的 << >> 提取（资源字典里有嵌套字典，不能用非贪婪正则）
function pdfExtractDict(text, start) {
  if (text.slice(start, start + 2) !== '<<') return null;
  let depth = 0;
  let i = start;
  while (i < text.length - 1) {
    if (text.charAt(i) === '<' && text.charAt(i + 1) === '<') { depth += 1; i += 2; continue; }
    if (text.charAt(i) === '>' && text.charAt(i + 1) === '>') {
      depth -= 1; i += 2;
      if (depth === 0) return text.slice(start, i);
      continue;
    }
    i += 1;
  }
  return null;
}

function pdfResolveLength(obj, parsed) {
  const lv = pdfDictValue(obj.dict, 'Length');
  if (!lv) return null;
  if (lv.kind === 'num') return lv.value;
  if (lv.kind === 'ref') {
    const ref = parsed.objs.get(lv.num);
    if (!ref) return null;
    const rm = /^\s*(\d+)/.exec(ref.dict);
    return rm ? Number(rm[1]) : null;
  }
  return null;
}

// 取对象的流数据：按 /Length 切边界，再按过滤器链顺序解码。
function pdfObjectStream(obj, buf, parsed) {
  if (!obj || obj.streamStart < 0) return null;
  const len = pdfResolveLength(obj, parsed);
  const start = obj.streamStart;
  let end;
  if (len !== null && len >= 0 && start + len <= buf.length) end = start + len;
  else {
    const ei = parsed.raw.indexOf('endstream', start);
    end = ei < 0 ? buf.length : ei;
  }
  let bytes = buf.subarray(start, end);
  const filters = pdfFilterNames(obj.dict);
  const parms = pdfDecodeParms(obj.dict);
  for (let i = 0; i < filters.length; i += 1) {
    bytes = pdfApplyFilter(filters[i], bytes, parms[i]);
    if (!bytes) return null;
  }
  return bytes;
}

// ---- ToUnicode CMap ----
// 十六进制 → UTF-16BE 字符串
function hexToUtf16(hex) {
  const h = hex.length % 4 === 0 ? hex : hex + '0'.repeat((4 - hex.length % 4) % 4);
  let s = '';
  for (let i = 0; i + 4 <= h.length; i += 4) {
    const u = parseInt(h.substr(i, 4), 16);
    if (!Number.isFinite(u)) break;
    s += String.fromCharCode(u);
  }
  return s;
}

// 解析 ToUnicode CMap：beginbfchar / beginbfrange 两种标准映射块
function parseToUnicodeCMap(text) {
  const map = new Map();
  let codeBytes = 2;
  const note = (src) => { const b = Math.max(1, Math.ceil(src.length / 2)); if (b > codeBytes) codeBytes = Math.min(4, b); };
  const charRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m;
  while ((m = charRe.exec(text))) {
    const pr = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let p;
    while ((p = pr.exec(m[1]))) {
      note(p[1]);
      map.set(parseInt(p[1], 16), hexToUtf16(p[2]));
    }
  }
  const rangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = rangeRe.exec(text))) {
    const body = m[1];
    // 形式一：<lo> <hi> <dstStart>（连续区间）
    const f1 = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let r;
    while ((r = f1.exec(body))) {
      note(r[1]);
      const lo = parseInt(r[1], 16), hi = parseInt(r[2], 16), dst = parseInt(r[3], 16);
      const n = Math.min(hi - lo, 65535);
      for (let i = 0; i <= n; i += 1) map.set(lo + i, String.fromCharCode(dst + i));
    }
    // 形式二：<lo> <hi> [ <d1> <d2> … ]（数组映射）
    const f2 = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([\s\S]*?)\]/g;
    while ((r = f2.exec(body))) {
      note(r[1]);
      const lo = parseInt(r[1], 16);
      const items = [];
      const ir = /<([0-9A-Fa-f]+)>/g;
      let it;
      while ((it = ir.exec(r[3]))) items.push(hexToUtf16(it[1]));
      items.forEach((v, i) => map.set(lo + i, v));
    }
  }
  return { map: map, codeBytes: codeBytes };
}

// ---- 字体上下文 ----
// Type0 + 预定义 UCS-2 编码（UniGB-UCS2-H 等）时，字符码本身就是 UCS-2，
// 可以直接按 UTF-16BE 还原，不需要 ToUnicode 流（ReportLab 的中文 PDF 就属这一类）。
const UCS2_ENCODINGS = /-(UCS2|UTF16)-H$/;
function pdfFontMode(f) {
  if (f.cmap && f.cmap.map.size) return { mode: 'cmap', map: f.cmap.map, codeBytes: f.cmap.codeBytes };
  if (f.isCid && f.encoding && UCS2_ENCODINGS.test(f.encoding)) return { mode: 'ucs2', map: null, codeBytes: 2 };
  return { mode: 'latin1', map: null, codeBytes: 1 };
}

function pdfFontInfo(obj, parsed) {
  const d = obj.dict;
  const st = pdfDictValue(d, 'Subtype');
  const subtype = st && st.kind === 'name' ? st.name : '';
  const isCid = subtype === 'Type0';
  let encoding = null;
  const ev = pdfDictValue(d, 'Encoding');
  if (ev) {
    if (ev.kind === 'name') encoding = ev.name;
    else if (ev.kind === 'dict') {
      const be = pdfDictValue(ev.text, 'BaseEncoding');
      encoding = be && be.kind === 'name' ? be.name : null;
    }
  }
  let cmap = null;
  const tu = pdfDictValue(d, 'ToUnicode');
  if (tu && tu.kind === 'ref') {
    const t = parsed.objs.get(tu.num);
    if (t) {
      const data = pdfObjectStream(t, parsed.buf, parsed);
      if (data) {
        const cm = parseToUnicodeCMap(data.toString('latin1'));
        if (cm.map.size) cmap = cm;
      }
    }
  }
  return { subtype: subtype, isCid: isCid, encoding: encoding, cmap: cmap };
}

function pdfResourcesFor(obj, parsed) {
  let rv = pdfDictValue(obj.dict, 'Resources');
  if (!rv) return null;
  if (rv.kind === 'ref') {
    const t = parsed.objs.get(rv.num);
    if (!t) return null;
    rv = pdfDictValue(t.dict, 'Resources');
    if (!rv) return { kind: 'dict', text: t.dict };
  }
  if (rv.kind !== 'dict') return null;
  return rv.text;
}

// 资源字典里的 /Font << /F1 5 0 R … >> → 资源名 → 字体对象号
function pdfFontResourceMap(resourcesText, parsed) {
  const map = new Map();
  if (!resourcesText) return map;
  const fv = pdfDictValue(resourcesText, 'Font');
  if (!fv) return map;
  let fontDict = null;
  if (fv.kind === 'ref') {
    const t = parsed.objs.get(fv.num);
    if (t) fontDict = t.dict;
  } else if (fv.kind === 'dict') fontDict = fv.text;
  if (!fontDict) return map;
  const re = /\/([A-Za-z0-9#+._-]+)\s+(\d+)\s+\d+\s+R/g;
  let m;
  while ((m = re.exec(fontDict))) map.set(m[1], Number(m[2]));
  return map;
}

function pdfBuildFontContext(parsed) {
  const fonts = new Map();
  for (const obj of parsed.objs.values()) {
    if (/\/Type\s*\/Font\b/.test(obj.dict)) fonts.set(obj.num, pdfFontInfo(obj, parsed));
  }
  let cmapCount = 0;
  for (const f of fonts.values()) if (f.cmap) cmapCount += 1;
  return {
    fonts: fonts,
    count: cmapCount,
    // 页面 → 资源名 → 解码模式
    forPage: function (pageObj) {
      const map = new Map();
      const res = pdfResourcesFor(pageObj, parsed);
      for (const [name, num] of pdfFontResourceMap(res, parsed)) {
        const f = fonts.get(num);
        if (f) map.set(name, pdfFontMode(f));
      }
      return map;
    },
    // 兜底：所有字体模式并起来
    globalMode: function () {
      const merged = new Map();
      let codeBytes = 2;
      for (const f of fonts.values()) {
        if (!f.cmap) continue;
        for (const [k, v] of f.cmap.map) if (!merged.has(k)) merged.set(k, v);
        if (f.cmap.codeBytes > codeBytes) codeBytes = f.cmap.codeBytes;
      }
      return merged.size ? { mode: 'cmap', map: merged, codeBytes: codeBytes } : null;
    }
  };
}

// ---- 页面树 ----
function pdfKidsOrder(parsed) {
  let root = null;
  for (const obj of parsed.objs.values()) {
    if (/\/Type\s*\/Pages\b/.test(obj.dict) && !/\/Parent\s/.test(obj.dict)) { root = obj; break; }
  }
  if (!root) return [];
  const order = [];
  const seen = new Set();
  const walk = (obj) => {
    if (!obj || seen.has(obj.num)) return;
    seen.add(obj.num);
    const kids = pdfDictValue(obj.dict, 'Kids');
    if (kids && kids.kind === 'array') {
      const re = /(\d+)\s+\d+\s+R/g;
      let m;
      while ((m = re.exec(kids.text))) {
        const kid = parsed.objs.get(Number(m[1]));
        if (kid) walk(kid);
      }
      return;
    }
    if (/\/Type\s*\/Page(?![s])/.test(obj.dict)) order.push(obj.num);
  };
  walk(root);
  return order;
}

function pdfPageObjects(parsed) {
  const pages = [];
  for (const obj of parsed.objs.values()) {
    if (/\/Type\s*\/Page(?![s])/.test(obj.dict)) pages.push(obj);
  }
  const order = pdfKidsOrder(parsed);
  if (order.length) {
    const byNum = new Map(pages.map((p) => [p.num, p]));
    const ordered = [];
    for (const num of order) if (byNum.has(num)) ordered.push(byNum.get(num));
    for (const p of pages) if (ordered.indexOf(p) < 0) ordered.push(p);
    return ordered;
  }
  return pages.sort((a, b) => a.num - b.num);
}

// ---- 内容流 → 文本 ----
function pdfHexToBuf(hex) {
  const clean = String(hex).replace(/[^0-9A-Fa-f]/g, '');
  const n = Math.floor(clean.length / 2);
  const b = Buffer.alloc(n);
  for (let i = 0; i < n; i += 1) b[i] = parseInt(clean.substr(i * 2, 2), 16);
  return b;
}

// 按当前字体的解码模式还原字符码
function decodeCodeBytes(bytes, mode) {
  if (!bytes || !bytes.length) return '';
  if (!mode || mode.mode === 'latin1') {
    // 带 BOM 的 UTF-16BE 字面量串
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      let s = '';
      for (let i = 2; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      return s;
    }
    return bytes.toString('latin1');
  }
  if (mode.mode === 'ucs2') {
    let s = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return s;
  }
  // cmap：按码宽逐码查表
  const width = mode.codeBytes || 2;
  let out = '';
  for (let i = 0; i + width <= bytes.length; i += width) {
    let code = 0;
    for (let j = 0; j < width; j += 1) code = code * 256 + bytes[i + j];
    const u = mode.map.get(code);
    out += (u !== undefined) ? u : '\uFFFD';
  }
  return out;
}

// 用 CMap 还原十六进制码
function decodeHexCodes(hex, mode) {
  return decodeCodeBytes(pdfHexToBuf(hex), mode);
}

function pdfTokens(s) {
  const T = [];
  let i = 0;
  const isWs = (c) => c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f' || c === '\0';
  while (i < s.length) {
    const c = s[i];
    if (isWs(c)) { i += 1; continue; }
    if (c === '%') { while (i < s.length && s[i] !== '\n') i += 1; continue; }
    if (c === '(') {
      // 字面量串 → 原始字节（转义在词法层处理掉）
      let depth = 1, j = i + 1;
      const bytes = [];
      while (j < s.length && depth > 0) {
        const ch = s[j];
        if (ch === '\\') {
          const nxt = s[j + 1];
          if (nxt === 'n') { bytes.push(0x0a); j += 2; continue; }
          if (nxt === 'r') { bytes.push(0x0d); j += 2; continue; }
          if (nxt === 't') { bytes.push(0x09); j += 2; continue; }
          if (nxt === 'b') { bytes.push(0x08); j += 2; continue; }
          if (nxt === 'f') { bytes.push(0x0c); j += 2; continue; }
          if (nxt === '(' || nxt === ')' || nxt === '\\') { bytes.push(s.charCodeAt(j + 1)); j += 2; continue; }
          if (nxt === '\r') { j += 2; if (s[j] === '\n') j += 1; continue; }  // 续行
          if (nxt === '\n') { j += 2; continue; }
          if (nxt >= '0' && nxt <= '7') {
            let oct = '';
            let k = j + 1;
            while (k < s.length && oct.length < 3 && s[k] >= '0' && s[k] <= '7') { oct += s[k]; k += 1; }
            bytes.push(parseInt(oct, 8) & 0xff);
            j = k;
            continue;
          }
          bytes.push(s.charCodeAt(j + 1) || 0x20);
          j += 2;
          continue;
        }
        if (ch === '(') { depth += 1; bytes.push(0x28); j += 1; continue; }
        if (ch === ')') {
          depth -= 1;
          j += 1;
          if (depth === 0) break;
          bytes.push(0x29);
          continue;
        }
        bytes.push(s.charCodeAt(j));
        j += 1;
      }
      T.push({ t: 'str', v: Buffer.from(bytes) });
      i = j;
      continue;
    }
    if (c === '<' && s[i + 1] === '<') { T.push({ t: 'op', v: '<<' }); i += 2; continue; }
    if (c === '>' && s[i + 1] === '>') { T.push({ t: 'op', v: '>>' }); i += 2; continue; }
    if (c === '<') {
      const j = s.indexOf('>', i);
      T.push({ t: 'hex', v: s.slice(i + 1, j < 0 ? s.length : j) });
      i = j < 0 ? s.length : j + 1;
      continue;
    }
    if (c === '[') { T.push({ t: '[' }); i += 1; continue; }
    if (c === ']') { T.push({ t: ']' }); i += 1; continue; }
    if (c === '/') {
      let j = i + 1;
      while (j < s.length && !/[\s()<>[\]{}/%]/.test(s[j])) j += 1;
      T.push({ t: 'name', v: s.slice(i + 1, j) });
      i = j;
      continue;
    }
    let j = i;
    while (j < s.length && !/[\s()<>[\]{}/%]/.test(s[j])) j += 1;
    if (j === i) j += 1;
    const v = s.slice(i, j);
    T.push({ t: /^[+-]?(\d+\.?\d*|\.\d+)$/.test(v) ? 'num' : 'op', v });
    i = j;
  }
  return T;
}

function pdfContentToText(content, fontMap) {
  const globalMode = fontMap && fontMap.global ? fontMap.global : null;
  let currentMode = null;
  const val = (tk) => {
    if (tk.t === 'hex') return decodeCodeBytes(pdfHexToBuf(tk.v), currentMode);
    if (tk.t === 'str') return decodeCodeBytes(tk.v, currentMode);
    return '';
  };
  let out = '';
  let stack = [];
  let y = null;
  for (const tk of pdfTokens(content)) {
    if (tk.t === 'num' || tk.t === 'str' || tk.t === 'hex' || tk.t === 'name') { stack.push(tk); continue; }
    if (tk.t === '[') { stack.push(tk); continue; }
    if (tk.t === ']') {
      const arr = [];
      while (stack.length && stack[stack.length - 1].t !== '[') arr.unshift(stack.pop());
      if (stack.length) stack.pop();
      stack.push({ t: 'arr', v: arr });
      continue;
    }
    const op = tk.v;
    if (op === 'Tj' || op === "'" || op === '"') {
      const a = stack.pop();
      out += a ? val(a) : '';
      if (op !== 'Tj') out += '\n';
      stack = [];
      continue;
    }
    if (op === 'TJ') {
      const a = stack.pop();
      if (a && a.t === 'arr') {
        for (const it of a.v) {
          if (it.t === 'num') { if (parseFloat(it.v) <= -120) out += ' '; }
          else if (it.t === 'str' || it.t === 'hex') out += val(it);
        }
      }
      stack = [];
      continue;
    }
    if (op === 'Td' || op === 'TD') {
      const ty = stack.pop();
      const nty = parseFloat(ty && ty.v);
      if (Number.isFinite(nty) && nty < -0.5) out += '\n';
      stack = [];
      continue;
    }
    if (op === 'Tm') {
      const e = stack.pop();
      const ny = parseFloat(e && e.v);
      if (Number.isFinite(ny)) { if (y !== null && Math.abs(ny - y) > 1.5) out += '\n'; y = ny; }
      stack = [];
      continue;
    }
    if (op === 'T*') { out += '\n'; stack = []; continue; }
    if (op === 'Tf') {
      const size = stack.pop();
      const nm = stack.pop();
      if (nm && nm.t === 'name' && fontMap && fontMap.byName) {
        currentMode = fontMap.byName.get(nm.v) || globalMode;
      } else {
        currentMode = globalMode;
      }
      stack = [];
      continue;
    }
    if (op === 'BT') { if (out && !out.endsWith('\n')) out += '\n'; stack = []; continue; }
    stack = [];
  }
  return out;
}

function pdfPages(parsed, fontCtx) {
  const buf = parsed.buf;
  const pages = [];
  for (const p of pdfPageObjects(parsed)) {
    const byName = fontCtx.forPage(p);
    const fontMap = { byName: byName, global: fontCtx.globalMode() };
    const cv = pdfDictValue(p.dict, 'Contents');
    const refs = [];
    if (cv) {
      if (cv.kind === 'ref') refs.push(cv.num);
      else if (cv.kind === 'array') {
        const re = /(\d+)\s+\d+\s+R/g;
        let m;
        while ((m = re.exec(cv.text))) refs.push(Number(m[1]));
      }
    }
    let content = '';
    for (const num of refs) {
      const so = parsed.objs.get(num);
      if (!so) continue;
      const data = pdfObjectStream(so, buf, parsed);
      if (!data) continue;
      content += data.toString('latin1') + '\n';
    }
    if (!content) continue;
    pages.push(pdfContentToText(content, fontMap));
  }
  if (!pages.length) {
    // 兜底：扫描所有流，找带 BT/Tj 的
    for (const obj of parsed.objs.values()) {
      const data = pdfObjectStream(obj, buf, parsed);
      if (!data) continue;
      const c = data.toString('latin1');
      if (/\bBT\b/.test(c) && /\bT[jJ]\b/.test(c)) {
        pages.push(pdfContentToText(c, { byName: new Map(), global: fontCtx.globalMode() }));
      }
    }
  }
  return pages;
}
const PAGE_SIG = /\bpage\s*#|#\s*\/\s*#|\bof\s*#\b|\u00a9|copyright|confidential|all rights reserved|\u7248\u6743|\u5185\u90e8/i;
function pdfHeadingGuess(line) {
  const t = line.trim();
  if (!t || t.length > 80) return false;
  if (/[.!?]$/.test(t)) return false;
  if (PAGE_SIG.test(t)) return false;
  const words = t.split(/\s+/).length;
  if (words > 9) return false;
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 3 && letters === letters.toUpperCase()) return true;
  if (/^[A-Z][a-z]/.test(t) && words <= 6) return true;
  if (/^\d+[.)]\s+\S/.test(t)) return true;
  return false;
}
function parsePdf(filePath, buf) {
  const parsed = pdfParseObjects(buf);
  const fontCtx = pdfBuildFontContext(parsed);
  let pages = pdfPages(parsed, fontCtx);
  let via = 'builtin';
  const builtinChars = pages.join('\n').replace(/\s+/g, '').length;
  if (PDF_TOOL !== 'none') {
    const flat = pages.join('\n');
    if (flat.replace(/\s+/g, '').length < 50) {
      try {
        const alt = execFileSync('pdftotext', ['-layout', filePath, '-'], { maxBuffer: 128 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8');
        if (alt.replace(/\s+/g, '').length > flat.replace(/\s+/g, '').length) { pages = alt.split('\f'); via = 'pdftotext'; }
      } catch { /* 没有外部工具就继续用内置结果 */ }
    }
  }
  const norm = (l) => l.toLowerCase().replace(/\d+/g, '#').replace(/[^\p{L}\p{N}#\s]/gu, '').replace(/\s+/g, ' ').trim();
  const freq = new Map();
  for (const p of pages) {
    const seen = new Set();
    for (const l of p.split('\n')) {
      const n = norm(l);
      if (n.length < 6 || n.length > 90 || seen.has(n)) continue;
      seen.add(n);
      freq.set(n, (freq.get(n) || 0) + 1);
    }
  }
  const threshold = Math.max(3, Math.ceil(pages.length * 0.6));
  const drop = new Set([...freq.entries()].filter(([n, c]) => c >= threshold && (n.length <= 30 || PAGE_SIG.test(n))).map(([n]) => n));
  const kept = pages.map((p) => p.split('\n').filter((l) => {
    const n = norm(l);
    return !(n.length >= 6 && drop.has(n));
  }).join('\n'));

  const blocks = [];
  let cur = { level: 0, title: null, text: [] };
  const flush = () => {
    const t = cur.text.join('\n').trim();
    if (cur.title !== null || t) blocks.push({ level: cur.level, title: cur.title, text: t });
  };
  for (const raw of kept.join('\n').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (pdfHeadingGuess(line)) { flush(); cur = { level: 1, title: line, text: [] }; continue; }
    cur.text.push(line);
  }
  flush();
  const text = kept.join('\n');
  const suspicious = countCjk(text) === 0 && /[\u0080-\u00ff]{3,}/.test(text);
  return { blocks, via, suspicious, builtinChars, fontCmaps: fontCtx.count, pages: pages.length };
}

// ============================ Markdown / 纯文本 ============================
const NUM = '(?:[IVXLCDM]{1,7}|\\d{1,3}|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|THIRTEEN|FOURTEEN|FIFTEEN|SIXTEEN|SEVENTEEN|EIGHTEEN|NINETEEN|TWENTY|THIRTY|FORTY|FIFTY)';
function isAllCapsTitle(t) {
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters.length < 3) return false;
  if (letters !== letters.toUpperCase()) return false;
  if (/[.?!]/.test(t)) return false;
  if (t.split(/\s+/).length > 12) return false;
  return true;
}
// 标题行不该带句末标点。正文里「第四回中既將薛家母子在榮府內寄居等事略已表明，此回則暫不能寫矣．如」
// 这种以编号开头的句子，会被当成章节标题，然后把后面整本书吞成一块——
// 实测一份 16 万字的中文书因此变成单块 13.7 万词。带句末标点的一律不是标题。
const SENT_END = /[。．，；！？,;!?]/;
const SHAPES = [
  { id: 'markdown', strict: false, max: 160, test: (t) => /^#{1,6}\s+\S/.test(t) },
  { id: 'bold', strict: false, max: 120, test: (t) => /^\*\*[^*\n]+\*\*$/.test(t) },
  { id: 'cjk', strict: false, loose: true, max: 120, test: (t) => /^第[一二三四五六七八九十百千零〇0-9]+[章节部分篇回卷]/.test(t) && !SENT_END.test(t) },
  // 中���古籍的体例有两种，都与「第N章」相反：
  //   「篇第N」——量词夹在中间，编号在末尾（勸學篇第一 / 性惡篇第二十三）
  //   「卷N」  —— 量词在前，编号在后（卷三）
  // 只认「第N章」的话，整本古籍会塌成一块。
  // 中古籍的体例有多种：「始計第一」（篇名 + 编号，量词可以离得很远）、
  // 「性惡篇第二十三」（量词在中间）、「卷三」（量词在前）。
  // 共同点：整行很短，且以「第N」或「量词N」结尾。
  { id: 'cjk-suffix', strict: false, loose: true, max: 24, test: (t) => t.length <= 24 && !SENT_END.test(t) && (/^[^。！？；，、]{1,16}第[一二三四五六七八九十百千零〇0-9]{1,4}$/.test(t) || /^[卷部][一二三四五六七八九十百千零〇0-9]+$/.test(t)) },
  { id: 'keyword', strict: false, loose: true, max: 120, test: (t) => new RegExp('^(?:chapter|part|section|book|appendix|prologue|epilogue)\\s+' + NUM + '\\b', 'i').test(t) && !SENT_END.test(t) },
  { id: 'roman', strict: true, max: 80, test: (t) => (LEGACY ? /^[IVXLCDM]{1,7}$/.test(t) : /^[IVXLCDM]{1,7}\.?$/.test(t)) },
  // 英文罗马数字标题带后缀："I. The beginning of things"（Meditations 体例）
  ...(LEGACY ? [] : [{ id: 'roman-head', strict: true, max: 80, test: (t) => /^[IVXLCDM]{1,7}\.\s+[A-Z][^.]{1,70}$/.test(t) }]),
  // 中文方括号标题：【主题】
  ...(LEGACY ? [] : [{ id: 'cjk-bracket', strict: false, loose: true, max: 40, test: (t) => /^【[^】]{1,32}】\s*$/.test(t) }]),
  { id: 'numbered', strict: true, max: 80, test: (t) => /^\d{1,2}(?:\.\d{1,2}){0,2}\.?\s+[A-Z\u4e00-\u9fff]/.test(t) && !SENT_END.test(t) },
  { id: 'allcaps', strict: true, max: 80, test: isAllCapsTitle },
];
function shapeOf(t) {
  if (!t) return null;
  for (const s of SHAPES) {
    if (t.length > s.max) continue;
    if (s.test(t)) return s;
  }
  return null;
}
function parseMarkdown(text) {
  const blocks = [];
  let cur = { level: 0, title: null, text: [] };
  const mdLines = dropPageNumberLines(text.split('\n'));
  const flush = () => {
    const t = cur.text.join('\n').trim();
    if (cur.title !== null || t) blocks.push({ level: cur.level, title: cur.title, text: t });
  };
  for (const raw of mdLines) {
    const line = raw.replace(/\s+$/, '');
    const hm = /^(#{1,6})\s+(.*)$/.exec(line);
    if (hm) { flush(); cur = { level: hm[1].length, title: hm[2].trim(), text: [] }; continue; }
    const bm = /^\*\*([^*\n]+)\*\*$/.exec(line.trim());
    if (bm) { flush(); cur = { level: 2, title: bm[1].trim(), text: [] }; continue; }
    cur.text.push(line);
  }
  flush();
  return blocks;
}
// ============================ 页眉聚类切分（OCR 书稿兜底） ============================
// 中文扫描书的 OCR 文本没有 '#' 标记；「第X章」前缀又常被 OCR 认成 SOS / SAS 之类，
// 所以常规标题正则会整本塌成一块。实测一本 35 万字的中文 OCR 书只切出 1 块。
//
// 但正式出版物的**页眉**是稳定的：偶数书页印「书名 / 页码」，奇数书页印
// 「第X章 章标题 / 页码」。页眉在整章内重复出现，可以按标题聚类还原章节边界；
// 而「扉页」（整页只有「第X章」几个大字）是更可靠的章号锚点。
//
// 判据：
//   1) 每页首/末的短行里找带页码的那一行 → 页眉块（去掉页码即章标题候选）
//   2) 与大量其它页眉字符高度重合的那一族是「书名页眉」（偶数页），剔除
//   3) 剩下重复出现 >=3 次的短标题聚成一类 = 一章
//   4) 整页 <=15 字且含「第…章 / 附录 / Part / Chapter」的扉页 = 高权重锚点，强制断章
const OCR_CH_MARKER = /第\s*[一二三四五六七八九十百零]+\s*[章节部分卷篇]|附\s*录\s*[A-Za-z]|\bPart\s+[IVXLC\d]+|\bChapter\s+\d+/i;
const OCR_NUM_TAIL = /[/|｜]\s*\d{1,4}\s*$/;
const OCR_NUM_HEAD = /^\s*\d{1,4}\s*[/|｜]/;
const OCR_TITLEPAGE_MAX = 15;   // 扉页的整页字数上限
const OCR_HEADER_MIN = 3;       // 页眉标题最短字数
const OCR_HEADER_MAX = 46;      // 页眉标题最长字数

// 章锚点：标题里带「第X章 / 第X部分 / 附录 / Part / Chapter」才算真正的章节边界。
// 用来判断「切出来的到底是章，还是目录条目」。
const CHAPTER_ANCHOR_RE = /第\s*[一二三四五六七八九十百零\d]+\s*[章节部卷篇]|附\s*录|\bPart\s+[IVXLC\d]+\b|\bChapter\s+\d+\b/i;

// 统计常规切分路径里的章锚点：数量 + 分布跨度。
// 关键判据：真正切出来的章，章号应该铺满整本书；
// 如果所有章号都挤在文档前 20%，那八成是「目录」被当成了章节标题。
function chapterAnchorStats(blocks) {
  const idx = [];
  for (let i = 0; i < blocks.length; i++) {
    const t = (blocks[i] && blocks[i].title) || '';
    if (t && CHAPTER_ANCHOR_RE.test(t)) idx.push(i);
  }
  if (!idx.length) return { count: 0, spread: 0, last: -1 };
  const last = idx[idx.length - 1];
  return { count: idx.length, spread: blocks.length > 1 ? last / (blocks.length - 1) : 1, last: last };
}

function ocrNormTitle(s) {
  return String(s || '').replace(/[\s\u3000]+/g, '')
    .replace(/[/|｜·.,;:：，。、;'"''""''《》()（）\[\]【】—\-_~·]/g, '')
    .toLowerCase();
}
// 字符集合的重合度：比编辑距离更适合 OCR——错一个字不至于判成两章。
// 末尾若干字单独再算一遍：OCR 常把书名里的字认错（「建立协助关系」→「MRAM, 建立
// 协助关系」），但尾巴往往还在，靠尾巴才能把同一族聚起来。
function ocrTitleSim(a, b) {
  if (!a || !b) return 0;
  const sa = new Set(a), sb = new Set(b);
  let inter = 0;
  for (const c of sa) if (sb.has(c)) inter++;
  const overall = inter / Math.min(sa.size, sb.size);
  const tail = Math.min(8, a.length, b.length);
  const ta = new Set(a.slice(-tail)), tb = new Set(b.slice(-tail));
  let ti = 0;
  for (const c of ta) if (tb.has(c)) ti++;
  const suffix = ti / Math.min(ta.size, tb.size);
  return Math.max(overall, suffix * 0.9);
}
function ocrSplitPages(text) {
  if (text.indexOf('\f') >= 0) return text.split('\f');
  return text.split(/\n{3,}/);
}
// 中文数字 / 阿拉伯数字 → 整数：把「第一章」和「第7章」统一成同一个章号
function ocrNumToInt(s) {
  const t = String(s || '').trim();
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  const D = { '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  // 十位形必须先判：「十」只有一个字，但它是 10 不是非法值
  let m = /^十([一二三四五六七八九])?$/.exec(t);
  if (m) return 10 + (m[1] ? D[m[1]] : 0);
  m = /^([一二三四五六七八九])十([一二三四五六七八九])?$/.exec(t);
  if (m) return D[m[1]] * 10 + (m[2] ? D[m[2]] : 0);
  if (t.length === 1) return D[t] === undefined ? -1 : D[t];
  return -1;
}
// 整数 → 中文数字（用于把锚点记住的章号补回标题前缀）
function ocrCnNum(n) {
  const D = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const v = Number(n);
  if (!isFinite(v) || v <= 0) return String(n);
  if (v < 10) return D[v];
  if (v === 10) return '十';
  if (v < 20) return '十' + D[v % 10];
  if (v < 100) return D[Math.floor(v / 10)] + '十' + (v % 10 ? D[v % 10] : '');
  return String(v);
}
// 章号键：第X章 / 第X部分 / 附录 / Part N / Chapter N。
// 有章号的页眉一律按章号分组，不按字面相似度——否则「第一章」和「第十一章」
// 会因为字集高度重合被错误地并成一族。
const OCR_CH_NUM_RE = /第\s*([一二三四五六七八九十百零〇两\d]+)\s*([章节部卷篇])/;
function ocrChapterKey(title) {
  const s = String(title || '');
  const m = OCR_CH_NUM_RE.exec(s);
  if (m) {
    const num = ocrNumToInt(m[1]);
    if (num >= 0) return { num: num, unit: m[2], key: m[2] + ':' + num, at: m.index };
  }
  let p = /\bPart\s+([IVXLC\d]+)\b/i.exec(s);
  if (p) return { num: 0, unit: 'Part', key: 'Part:' + p[1].toUpperCase(), at: p.index };
  p = /\bChapter\s+(\d+)\b/i.exec(s);
  if (p) return { num: parseInt(p[1], 10), unit: 'Chapter', key: 'Chapter:' + p[1], at: p.index };
  if (/附\s*录/.test(s)) return { num: 0, unit: '附录', key: '附录', at: s.indexOf('附') };
  return null;
}
// 去掉标题里的章号，剩下的才是章标题本身
function ocrStripChapterKey(title) {
  return String(title || '').replace(OCR_CH_NUM_RE, '')
    .replace(/^[\s”"’'、,，:：·—\-]+/, '').trim();
}
// 从一页里取页眉。三种版式都遇到过：
//   奇数页「第X章 标题/ 页码」——页码在行尾
//   偶数页「页码/ 书名」      ——页码在行首
//   OCR 把页眉拆成多行「第X章」/「标题」/「/ 页码」
function ocrPageHeader(page) {
  const ne = [];
  for (const l of page.split('\n')) { const t = l.trim(); if (t) ne.push(t); }
  if (!ne.length) return null;
  const win = (a, b) => ne.slice(Math.max(0, a), Math.min(ne.length, b));
  // (a) 页码在行尾
  for (const winRange of [[0, 4], [ne.length - 2, ne.length]]) {
    const seg = win(winRange[0], winRange[1]);
    for (let i = 0; i < seg.length; i++) {
      const line = seg[i];
      if (line.length > 40) continue;              // 页眉页码都是短行
      const abs = winRange[0] + i;
      const m = OCR_NUM_TAIL.exec(line);
      if (m) {
        const title = win(Math.max(0, abs - 2), abs + 1).join(' ').replace(OCR_NUM_TAIL, '').trim();
        return { title: title, num: +m[1], kind: 'tail' };
      }
      // OCR 常把页码拆成两行：「第X章 标题」/「/」/「009」
      if (/^[/|｜]$/.test(line) && abs + 1 < ne.length && /^\d{1,4}$/.test(ne[abs + 1])) {
        const title = win(Math.max(0, abs - 2), abs + 1).join(' ').trim();
        return { title: title, num: +ne[abs + 1], kind: 'tail' };
      }
    }
  }
  // (b) 页码在行首
  for (const winRange of [[0, 4], [ne.length - 2, ne.length]]) {
    const seg = win(winRange[0], winRange[1]);
    for (let i = 0; i < seg.length; i++) {
      const abs = winRange[0] + i;
      const line = seg[i];
      const m = OCR_NUM_HEAD.exec(line);
      if (m) {
        const title = win(abs, abs + 1).join(' ').replace(OCR_NUM_HEAD, '').trim();
        return { title: title, num: +m[1], kind: 'head' };
      }
      // 裸页码行 + 下一行以「/」开头
      if (/^\d{1,4}$/.test(line) && abs + 1 < ne.length && /^\s*[/|｜]/.test(ne[abs + 1])) {
        const title = win(abs + 1, abs + 2).join(' ').replace(/^\s*[/|｜]\s*/, '').trim();
        return { title: title, num: +line, kind: 'head' };
      }
    }
  }
  return null;
}
// 目录页：整页塞满了「标题 / 页码」的条目，页码出现次数远超正常书页
function ocrTocLikePage(page) {
  const hits = page.match(/\/\s*\d{1,4}/g);
  return !!(hits && hits.length >= 5);
}
// 扉页与章首页：整页开头就是「第X章 + 章标题」的大字块。
// 严格判据（整页 <=15 字且含章号）来自需求；另外放宽一档——
// OCR 书稿里真正的扉页很少是「只有几个字的一页」，更常见的是「章首页」：
// 正文第一行就是「第X章」，且本页没有运行页眉页码。
function ocrTitlePageInfo(page, head, tocLike) {
  if (tocLike) return null;
  const ne = [];
  for (const l of page.split('\n')) { const t = l.trim(); if (t) ne.push(t); }
  if (ne.length < 2) return null;
  const compact = ne.join('').replace(/\s+/g, '');
  if (compact.length <= OCR_TITLEPAGE_MAX && OCR_CH_MARKER.test(compact)) {
    return { num: -1, unit: '', key: null, title: compact, strict: true };
  }
  if (head) return null;                          // 有页眉页码 → 普通书页
  const pre = ne.slice(0, 3).join(' ');
  const key = ocrChapterKey(pre);
  // 章号必须出现在页首（允许 OCR 把「第」「一章」拆两行），
  // 正文里顺口提到「第一部分」不算扉页。
  if (!key || key.at > 4) return null;
  const t = ocrStripChapterKey(pre)
    .replace(/\s*[/|｜]\s*\d{0,4}\s*$/, '')          // 尾部常挂着一个孤零零的页码
    .replace(/[\s/|·—–-]+$/, '')
    .trim();
  // 章标题必须像标题：不能是正文句子，也不宜过长
  const title = (t && t.length <= 30 && !/[。！？]/.test(t)) ? t : null;
  return { num: key.num, unit: key.unit, key: key.key, title: title, strict: false };
}
// 页眉候选的门槛：短、不是句子、不含连排页码
function ocrTitleish(t) {
  if (!t) return false;
  if (t.length < OCR_HEADER_MIN || t.length > OCR_HEADER_MAX) return false;
  if (/[。！？]/.test(t)) return false;
  if (/(\d\s*){3,}/.test(t)) return false;
  return true;
}
// 只取中文字符：OCR 认错的章号（「第五章」→「BAS」）是拉丁字母，
// 章标题文字本身还认得准，比对时把拉丁字母和标点剔掉。
function ocrCjkSet(s) {
  const m = String(s || '').match(/[\u4e00-\u9fff]/g);
  return new Set(m || []);
}
function ocrCjkSim(a, b) {
  if (!a || !b || !a.size || !b.size) return 0;
  let inter = 0;
  for (const c of a) if (b.has(c)) inter++;
  return inter / Math.min(a.size, b.size);
}

function chunkByHeaderClustering(text) {
  const DBG = !!process.env.EXTRACT_DEBUG_CHUNK;
  const bail = (why) => { if (DBG) console.error('[hc-bail] ' + why); return null; };
  const pages = ocrSplitPages(text);
  if (pages.length < 8) return bail('pages<8');

  const per = pages.map((p, idx) => {
    const tocLike = ocrTocLikePage(p);
    const head = tocLike ? null : ocrPageHeader(p);
    return {
      idx: idx, page: p, tocLike: tocLike, head: head,
      anchor: ocrTitlePageInfo(p, head, tocLike),
      words: countWords(p)
    };
  });

  const cand = per.filter((x) => x.head && ocrTitleish(x.head.title));
  const anchorCount = per.filter((x) => x.anchor).length;
  if (DBG) console.error('[hc] pages=' + per.length + ' cand=' + cand.length
    + ' anchors=' + anchorCount + ' tocPages=' + per.filter((x) => x.tocLike).length);
  if (cand.length < 6) return bail('cand<6');

  // ---- 1) 剔除书名页眉 ----
  // 正式出版物偶数页印书名、奇数页印章标题。书名会被 OCR 打成各种碎片
  // （「MRAM,」「DRAM,」「过程咨询亚: 建立协助关系」…），靠字面聚类抓不住。
  // 改用「中文部分最像的那一族」：书名的中文串在全书反复出现，
  // 和它像的页眉数量远超任何一个章节页眉。
  const looseAll = cand.filter((c) => !ocrChapterKey(c.head.title));
  let bookSet = null, bookCount = 0;
  for (const c of looseAll) {
    const s = ocrCjkSet(c.head.title);
    if (s.size < 3) continue;
    let cnt = 0;
    for (const d of looseAll) {
      if (ocrCjkSim(s, ocrCjkSet(d.head.title)) >= 0.75) cnt++;
    }
    if (cnt > bookCount) { bookCount = cnt; bookSet = s; }
  }
  const bookUsable = !!bookSet && bookCount >= Math.max(8, per.length * 0.2);
  if (DBG) console.error('[hc] bookSet=' + (bookSet ? [...bookSet].join('') : '-')
    + ' count=' + bookCount + ' usable=' + bookUsable);
  const isBookHeader = (c) => {
    if (ocrChapterKey(c.head.title)) return false;     // 有章号的一定是章标题
    if (bookUsable && ocrCjkSim(ocrCjkSet(c.head.title), bookSet) >= 0.75) return true;
    return false;
  };
  const chapCands = cand.filter((c) => !isBookHeader(c));
  if (chapCands.length < 6) return bail('chapCands<6');

  // ---- 2) 章登记表：以章号为主键 ----
  const reg = [];
  const regOf = new Map();
  const pageGroup = new Map();      // 页序号 → 章组
  const getReg = (key) => {
    if (!key) return null;
    if (regOf.has(key.key)) return regOf.get(key.key);
    const g = {
      key: key.key, num: key.num, unit: key.unit,
      cjk: new Set(), titles: new Map(), pages: [], anchorTitle: null, anchorPages: []
    };
    reg.push(g); regOf.set(key.key, g);
    return g;
  };
  const addToReg = (g, raw, rec) => {
    g.titles.set(raw, (g.titles.get(raw) || 0) + 1);
    g.pages.push(rec);
    for (const ch of ocrCjkSet(raw)) g.cjk.add(ch);
    pageGroup.set(rec.idx, g);
  };
  // 2a) 带章号的页眉
  for (const c of chapCands) {
    const key = ocrChapterKey(c.head.title);
    if (!key) continue;
    addToReg(getReg(key), c.head.title, c);
  }
  // 2b) 扉页/章首页锚点：章号权威，用来补齐「页眉全被认错」的章
  for (const x of per) {
    if (!x.anchor || !x.anchor.key) continue;
    const g = getReg({ key: x.anchor.key, num: x.anchor.num, unit: x.anchor.unit });
    if (!g.anchorTitle && x.anchor.title) {
      // 只有当这一章的运行页眉和扉页大字说的是同一件事，才把扉页大字登记进去。
      // 否则说明扉页的章号被 OCR 认错了（「第六章」→「第7章」），
      // 登记进去会把这个章的标题整个带偏。
      const at = ocrCjkSet(x.anchor.title);
      const consistent = g.pages.length === 0 || ocrCjkSim(at, g.cjk) >= 0.7;
      if (consistent) {
        g.anchorTitle = x.anchor.title;
        g.titles.set(x.anchor.title, (g.titles.get(x.anchor.title) || 0) + 3);   // 扉页大字权重更高
        for (const ch of at) g.cjk.add(ch);
      }
    }
    g.anchorPages.push(x.idx);
    pageGroup.set(x.idx, g);
  }
  // ---- 3) 没有章号的页眉：按中文字符归族 ----
  // 只看中文：OCR 把章号认错时留下的是一堆拉丁字母（「MRAM,」「SHAM:」），
  // 按整串字面聚类会把不同章的页眉并成一家，中文并集再一污染，章节边界就全乱了。
  const looseFams = [];
  for (const c of chapCands) {
    if (ocrChapterKey(c.head.title)) continue;
    const raw = c.head.title;
    const s = ocrCjkSet(raw);
    let fam = null;
    for (const f of looseFams) {
      if (!s.size || !f.rep.size) continue;
      if (ocrCjkSim(s, f.rep) >= 0.75) { fam = f; break; }
    }
    if (!fam) { fam = { rep: new Set(s), cjk: new Set(), titles: new Map(), pages: [] }; looseFams.push(fam); }
    fam.titles.set(raw, (fam.titles.get(raw) || 0) + 1);
    fam.pages.push(c);
    for (const ch of s) fam.cjk.add(ch);
  }
  // ---- 4) 认领 + 剔除残留书名 ----
  // 匹配用认领前的快照，免得第一章被认领后中文并集变大，把后面的族全吸过来。
  const claimTargets = reg.map((g) => ({ g: g, cjk: new Set(g.cjk) }));
  // 页码距离：同一章的页眉必然挨着，跨章认领说明认错了
  const rangeOf = (pages) => {
    let lo = Infinity, hi = -Infinity;
    for (const p of pages) { if (p.idx < lo) lo = p.idx; if (p.idx > hi) hi = p.idx; }
    return [lo, hi];
  };
  // 先按页码跨度把松散族切开：同一章的运行页眉必然挨着，
  // 中间隔了几十页还同族，说明中间已经换章了（「于预」被认成「干预」就会串味）。
  const gapMax = Math.max(10, Math.ceil(per.length * 0.06));
  const segFams = [];
  for (const fam of looseFams) {
    let cur = null;
    for (const c of fam.pages) {
      if (!cur || (c.idx - cur.pages[cur.pages.length - 1].idx) > gapMax) {
        cur = { rep: new Set(ocrCjkSet(c.head.title)), cjk: new Set(), titles: new Map(), pages: [] };
        segFams.push(cur);
      }
      cur.titles.set(c.head.title, (cur.titles.get(c.head.title) || 0) + 1);
      cur.pages.push(c);
      for (const ch of ocrCjkSet(c.head.title)) cur.cjk.add(ch);
    }
  }
  const looseAlive = [];
  for (const fam of segFams) {
    if (fam.cjk.size < 2) continue;                    // 纯 OCR 垃圾（"DRAM." 这类）
    const fr = rangeOf(fam.pages);
    let best = null, bestSim = 0, bestBucket = -1, bestDist = Infinity;
    for (const t of claimTargets) {
      const sim = ocrCjkSim(fam.cjk, t.cjk);
      if (sim < 0.7) continue;
      const tr = rangeOf(t.g.pages);
      const dist = fr[1] < tr[0] ? tr[0] - fr[1] : (fr[0] > tr[1] ? fr[0] - tr[1] : 0);
      const bucket = Math.round(sim / 0.05);           // 相似度先分档，档内再看距离
      if (!best || bucket > bestBucket || (bucket === bestBucket && dist < bestDist)) {
        best = t.g; bestSim = sim; bestBucket = bucket; bestDist = dist;
      }
    }
    if (best) {
      // 章号被认错（「第五章」→「BAS」），但标题文字还在：认领回这一章
      for (const c of fam.pages) addToReg(best, c.head.title, c);
    } else {
      looseAlive.push(fam);
    }
  }
  const bookCut = Math.max(8, Math.ceil(per.length * 0.2));
  // 前置页眉（「序」「前言」）保留成独立的章
  let frontSeq = 0;
  for (const fam of looseAlive) {
    if (fam.pages.length >= bookCut) continue;         // 还是书名
    if (fam.pages.length < 3) continue;
    const g = getReg({ key: 'front:' + (frontSeq++), num: frontSeq, unit: '前置' });
    for (const [t, k] of fam.titles) g.titles.set(t, (g.titles.get(t) || 0) + k);
    g.cjk = fam.cjk;
    g.pages = fam.pages;
    for (const c of fam.pages) pageGroup.set(c.idx, g);
  }
  if (DBG) console.error('[hc] reg=' + reg.length + ' groups=' + JSON.stringify(reg.map((g) => g.key + '(' + g.pages.length + ')')));
  // 注意：这里不要再打印 merged —— 它在下面第 6 步才声明，
  // 提前引用会撞 TDZ（Cannot access 'merged' before initialization），
  // 除错模式会因此整个崩掉。章清单由第 8 步统一打印。

  // ---- 5) 逐页定章：页眉家族变化、或遇到扉页/章首页锚点，即开新章 ----
  const chapters = [];
  let cur = null;
  for (let i = 0; i < per.length; i++) {
    const x = per[i];
    const g = pageGroup.get(i) || null;
    const isAnchor = !!x.anchor;
    if (isAnchor || g) {
      if (!cur || cur.g !== g || isAnchor) {
        cur = { g: g, start: i, anchor: x.anchor || null, title: null };
        chapters.push(cur);
      }
    }
    // 其它页（书名页眉页、目录页）继承当前章
  }
  if (chapters.length < 3) return bail('chapters<3');

  // ---- 6) 合并：章首页并进正文章；相邻同章并成一章 ----
  const merged1 = [];
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    if (ch.anchor && ch.g) {
      // 找到后面第一个有章组的章
      let j = i + 1;
      while (j < chapters.length && !chapters[j].g) j++;
      if (j < chapters.length) {
        const nx = chapters[j].g;
        const sameGroup = nx === ch.g;
        // 章首页的章号被 OCR 认错时（「第六章」认成「第7章」），
        // 按扉页上的标题文字认回它真正属于的那一章
        const titleMatch = !sameGroup && ch.anchor.title && ch.anchor.title.length >= 3
          && ocrCjkSim(ocrCjkSet(ch.anchor.title), nx.cjk) >= 0.7;
        if (sameGroup || titleMatch) {
          const tgt = chapters[j];
          tgt.start = ch.start;
          if (titleMatch && ch.anchor.title) {
            // 章号认错时，扉页上的大字才是这一章真正的标题
            tgt.g.titles.set(ch.anchor.title, (tgt.g.titles.get(ch.anchor.title) || 0) + 2);
            for (const c of ocrCjkSet(ch.anchor.title)) tgt.g.cjk.add(c);
          }
          i = j - 1;
          continue;
        }
      }
    }
    merged1.push(ch);
  }
  const merged = [];
  for (const ch of merged1) {
    const last = merged[merged.length - 1];
    if (last && last.g && ch.g && last.g === ch.g) continue;   // 同章相邻 → 并入上一章
    merged.push(ch);
  }
  // ---- 7) 章标题：优先挑「中文字多、拉丁乱码少」的那一版 ----
  // 同一章的页眉长短不一，还常带着 OCR 认错的拉丁前缀（「BAS ”内在心理…」），
  // 光按长度取最长会把乱码前缀选进来。
  for (const ch of merged) {
    if (!ch.title && ch.g) {
      const g = ch.g;
      let best = null, bestScore = -1;
      for (const [t, n] of g.titles) {
        const cjk = (t.match(/[\u4e00-\u9fff]/g) || []).length;
        const latin = (t.match(/[A-Za-z]/g) || []).length;
        const score = cjk * 2 - latin + (n > 1 ? 1 : 0);
        if (!best || score > bestScore || (score === bestScore && t.length > best.length)) {
          best = t; bestScore = score;
        }
      }
      ch.title = best || g.anchorTitle;
    }
    // 这一章的页眉全被 OCR 认错时（章号读不出来），用锚点记录的章号补回标题前缀，
    // 否则大纲里会少一章号，看着像漏章。
    if (ch.title && ch.g && /^[章节部卷篇]$/.test(ch.g.unit || '') && ch.g.num > 0
      && !/第\s*[一二三四五六七八九十百零\d]+\s*[章节部卷篇]/.test(ch.title)) {
      ch.title = '第' + ocrCnNum(ch.g.num) + ch.g.unit + ' ' + ch.title;
    }
    if (!ch.title) ch.title = '正文';
  }
  // ---- 8) 产出 blocks ----
  const blocks = [];
  for (let i = 0; i < merged.length; i++) {
    const ch = merged[i];
    const end = i + 1 < merged.length ? merged[i + 1].start : per.length;
    const body = per.slice(ch.start, end).map((x) => x.page).join('\n').trim();
    if (!body && !ch.title) continue;
    blocks.push({ level: 1, title: ch.title || '正文', text: body });
  }
  if (blocks.length < 3) return bail('blocks<3');
  if (DBG) console.error('[hc] chapters=' + merged.length + ' -> ' + JSON.stringify(merged.map((c) => (c.g ? c.g.key : 'null') + '@' + c.start + ':' + c.title)));
  return {
    blocks: blocks, via: 'header-clustering', families: reg.length,
    anchors: anchorCount, pages: per.length, tocPages: per.filter((x) => x.tocLike).length
  };
}

function parsePlain(text) {
  const lines = LEGACY ? text.split('\n').map((l) => l.replace(/\s+$/, '')) : dropPageNumberLines(text.split('\n').map((l) => l.replace(/\s+$/, '')));
  const trimmed = lines.map((l) => l.trim());
  const isBlank = (i) => i < 0 || i >= trimmed.length || trimmed[i] === '';
  const runs = [];
  for (let i = 0; i < trimmed.length; i++) {
    const s = shapeOf(trimmed[i]);
    if (!s) continue;
    const item = { line: i + 1, kind: s.id, text: trimmed[i] };
    const last = runs[runs.length - 1];
    if (last && last.end === i) { last.items.push(item); last.end = i + 1; }
    else runs.push({ start: i, end: i + 1, items: [item] });
  }
  const headings = [];
  for (const run of runs) {
    if (run.items.length >= 3) continue;
    const tail = run.items[run.items.length - 1];
    const tailShape = SHAPES.find((x) => x.id === tail.kind);
    // 「前一行必须空行」是西文排版的假设。中文书的章节标题常常紧跟正文，
    // 照搬这条会让整本书塌成一块——实测一本 16 万字的中文书只切出 3 个章节。
    // 放宽条件：形状本身宽松（章节/条款型）、行短、且没有句末标点。
    const looseOk = !LEGACY && tailShape.loose && tail.text.length <= 40 && !SENT_END.test(tail.text);
    if (!isBlank(run.start - 1) && !looseOk) continue;
    if (tailShape.strict && !isBlank(run.end)) continue;
    for (const it of run.items) headings.push(it);
  }
  const hs = new Set(headings.map((h) => h.line));
  const blocks = [];
  let cur = { level: 0, title: null, text: [] };
  const flush = () => {
    const t = cur.text.join('\n').trim();
    if (cur.title !== null || t) blocks.push({ level: cur.level, title: cur.title, text: t });
  };
  for (let i = 0; i < lines.length; i++) {
    if (hs.has(i + 1)) {
      const h = headings.find((x) => x.line === i + 1);
      flush();
      cur = { level: 1, title: h.text, text: [] };
      continue;
    }
    cur.text.push(lines[i]);
  }
  flush();
  // 标题已经识别出来了，再对正文做断行修复——顺序反了会把标题并进段落。
  for (const b of blocks) {
    if (!LEGACY && b.text) b.text = repairWrappedLines(b.text.split('\n')).join('\n');
  }
  return blocks;
}

// ============================ 噪音清洗：OCR 断行 / 页码孤行 / 公版书头尾 ============================
const CJK_ONLY = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const PARA_START = /^[\s\u3000]{1,6}/;               // 行首缩进 = 新段
const LIST_START = /^(?:[一二三四五六七八九十百]+[、．.]|第[一二三四五六七八九十百千\d]+[条章节回卷篇部]|[-*•·]|\d+[.)、]|「|『|“|"|#|>)/;  // 列表/引用/标题 = 独立行
const SENT_TAIL = /[。！？；：」』）)\]]$/;

// 中文书籍与扫描件普遍是「硬换行」：一个段落被切成很多行，行末没有标点。
// 直接按行输出会把段落打散。中文还不需要空格连接，西文需要。
function repairWrappedLines(lines) {
  // 用分段数组而不是字符串拼接：逐段追加再 join 是线性的，
  // 直接 out[i] = out[i] + t 在 16 万词的段落上会退化成 O(n²)，
  // 实测单份 16 万词素材的抽取从 2 秒变成 40 秒。
  const out = [];
  let parts = null;
  let last = '';
  const flush = () => { if (parts) { out.push(parts.join('')); parts = null; last = ''; } };
  for (const raw of lines) {
    const t = raw.replace(/\s+$/, '');
    if (!t) { flush(); out.push(''); continue; }
    const cjkBoundary = CJK_ONLY.test(last.slice(-1)) && CJK_ONLY.test(t.slice(0, 1));
    const joinable = last
      && !PARA_START.test(t)
      && !LIST_START.test(t)
      && !SENT_TAIL.test(last);
    if (joinable) { parts.push((cjkBoundary ? '' : ' ') + t); last = t; }
    else { flush(); parts = [t]; last = t; }
  }
  flush();
  return out;
}

// 孤立的页码行：整行只有数字/罗马数字/Page N，且全文出现多次
function dropPageNumberLines(lines) {
  const isPage = (l) => /^\s*(?:\d{1,4}|[ivxlcdm]{1,7}|page\s*\d{1,4}|-\s*\d{1,4}-\s*)\s*$/i.test(l);
  const hits = lines.filter(isPage).length;
  if (hits < 3) return lines;
  return lines.filter((l) => !isPage(l));
}

// 公版书头尾：无论有没有 --strip-gutenberg，识别到标记就剥掉
function stripGutenbergMarkers(text) {
  const s = text.indexOf('*** START OF THE PROJECT GUTENBERG');
  if (s >= 0) {
    const after = text.indexOf('\n', s);
    if (after >= 0) text = text.slice(after + 1);
  }
  // END 的位置必须在 START 前缀切掉之后重算：
  // 旧实现先算好 e 再 slice，slice 让文本整体前移，lastIndexOf('\n', e) 于是落在
  // END 标记之后，标记与后面的授权尾巴整段留在 source.txt 里（还会多切出一个废章）。
  const e = text.indexOf('*** END OF THE PROJECT GUTENBERG');
  if (e >= 0) {
    const before = text.lastIndexOf('\n', e);
    if (before >= 0) text = text.slice(0, before);
  }
  return text;
}

// ============================ 格式识别 ============================
const EXT = {
  '.epub': 'epub', '.docx': 'docx', '.odt': 'odt', '.pdf': 'pdf',
  '.html': 'html', '.htm': 'html', '.xhtml': 'html',
  '.md': 'md', '.markdown': 'md', '.txt': 'txt', '.text': 'txt',
};
function detectFormat(p) {
  const e = extname(p).toLowerCase();
  if (EXT[e]) return EXT[e];
  const head = readFileSync(p).subarray(0, 2048).toString('latin1');
  if (/<html|<!DOCTYPE html/i.test(head)) return 'html';
  if (/^#\s|\n#{1,6}\s/.test(head)) return 'md';
  return 'txt';
}

// ============================ 清洗 ============================
// 版权页识别拆成两档，这是 V6 修的一个真实误杀：
// 旧规则「见 © 就删整块」把 OCR 识别错的圆点项目符号当成了版权声明，
// 结果把整章正文连坐删掉——卷三《第一章 何为过程咨询》就是这样没的。
// 现在：© 本身只是弱信号，必须与明确版权词在 80 字内共现才算版权声明；
// 且只在前 5% / 后 5% 的版面范围内逐行清理。出现在正文区间的孤立 © 一律
// 还原成项目符号 •，正文保留。
const COPYRIGHT_STRONG_RE = /copyright|all\s+rights\s+reserved|版权|版權|isbn|图书在版编目|出版发行|印次|前言版权/i;
const COPYRIGHT_CTX = 80;           // © 与版权词的共现窗口（字符）
const COPYRIGHT_EDGE_RATIO = 0.05;  // 只有首尾这个比例的版面才允许按版权页清理

// 一行是不是版权声明：
//   1) 这一行自带明确版权词（版权 / 版权所有 / ISBN / 印次 / 出版发行…）
//   2) 行里有 ©，且前后 80 字内出现版权词（真正的版权声明行）
// 单独一个孤立的 ©（OCR 把圆点项目符号认成 ©）不算版权声明。
function ocrCopyrightLine(line) {
  if (!line) return false;
  if (COPYRIGHT_STRONG_RE.test(line)) return true;
  const i = line.indexOf('©');
  if (i < 0) return false;
  const lo = Math.max(0, i - COPYRIGHT_CTX);
  const hi = Math.min(line.length, i + COPYRIGHT_CTX);
  return COPYRIGHT_STRONG_RE.test(line.slice(lo, hi));
}

// 孤立 ©（附近没有版权声明词）→ 项目符号。返回替换后的文本与替换次数。
function restoreBulletSymbols(text) {
  if (!text || text.indexOf('\u00a9') < 0) return { text: text, fixed: 0 };
  let fixed = 0;
  const out = text.replace(/\u00a9/g, (m, offset, whole) => {
    const lo = Math.max(0, offset - COPYRIGHT_CTX);
    const hi = Math.min(whole.length, offset + COPYRIGHT_CTX);
    if (COPYRIGHT_STRONG_RE.test(whole.slice(lo, hi))) return m;  // 真版权声明，原样保留
    fixed++;
    return '\u2022';
  });
  return { text: out, fixed: fixed };
}
// ============================ OCR 环境探测 ============================
// 扫描版 PDF（每页一张图、没有文字层）是抽取器最常撞上的硬熔断场景。
// 但本机往往早就装了 Tesseract / poppler，只是没人告诉用户「你只是没跑那一行」。
// 这里主动探一次，把「能做但要跑一下」和「真的做不了」分开，
// 前者给出可直接执行的批处理命令，后者才走标准熔断提示。
function probeCmd(names, args) {
  for (const cmd of names) {
    try {
      const out = execFileSync(cmd, args, {
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 8000,
        windowsHide: true
      });
      const first = String(out).split('\n').map((s) => s.trim()).filter(Boolean)[0] || '';
      return { present: true, command: cmd, version: first.slice(0, 120) };
    } catch (e) {
      // 命令不存在 / 执行失败都当成「没有」，继续试下一个候选名
    }
  }
  return { present: false, command: null, version: null };
}

function probeOcrEnvironment() {
  const tesseract = probeCmd(['tesseract', 'tesseract.exe'], ['--version']);
  const pdftoppm = probeCmd(['pdftoppm', 'pdftoppm.exe'], ['-v']);
  const python = probeCmd(['python', 'python3', 'python.exe'], ['--version']);
  const env = { tesseract: tesseract, pdftoppm: pdftoppm, python: python };
  env.canOcr = !!(tesseract.present && (pdftoppm.present || python.present));
  return env;
}

// 针对扫描版 PDF 生成可直接执行的批处理 OCR 命令。
// 语言包默认 chi_sim+eng：中文书稿 + 书里的英文术语，两者都要。
function buildOcrAssist(pdfPath, env) {
  const base = basename(pdfPath);
  const stem = base.replace(/\.[^.]+$/, '');
  const outDir = '_ocr/' + stem;
  const langs = 'chi_sim+eng';
  const cmds = [];
  if (env.pdftoppm.present) {
    cmds.push('pdftoppm -r 300 -png "' + base + '" "' + outDir + '/page"');
  }
  if (env.tesseract.present) {
    if (env.pdftoppm.present) {
      cmds.push('for f in "' + outDir + '/page-"*.png; do tesseract "$f" "${f%.png}" -l ' + langs + ' ; done');
    } else if (env.python.present) {
      // 没有 pdftoppm 时用 PyMuPDF 自己渲染 + OCR，一行 python 搞定。
      // 整体用单引号包住（bash / PowerShell 都认），内部路径用双引号。
      const py = 'import fitz,os; d=fitz.open(r"' + base + '"); os.makedirs(r"' + outDir
        + '",exist_ok=True); [open(r"' + outDir + '/p%04d.txt"%(i+1),"w",encoding="utf-8")'
        + '.write(p.get_textpage_ocr(language="' + langs + '",dpi=300,full=True).extractText())'
        + ' for i,p in enumerate(d)]';
      cmds.push('python -c \'' + py + '\'');
    }
  }
  cmds.push('node extract-text.mjs "' + outDir + '" --out-dir _extracted');
  return {
    canOcr: env.canOcr,
    detected: env,
    suggestedLanguages: langs,
    languageHint: '中文书稿建议 chi_sim+eng（chi_tra 用于繁体；两者混用会把简体字误判成繁体，慎用）',
    outputDir: outDir,
    commands: cmds,
    note: '本机已具备 OCR 工具，可直接执行以下命令完成「图片页 → 文本」；执行后重跑 extract-text.mjs 即得正常分块。'
  };
}

function cleanBlocks(blocks, opts) {
  const noise = { tocBlocksRemoved: 0, copyrightBlocksRemoved: 0, copyrightLinesRemoved: 0, repeatedLinesRemoved: 0, bulletSymbolsRestored: 0, items: [] };
  let work = blocks.slice();

  if (!opts.keepToc) {
    // ---- 目录移除的边界（V9）：只删目录，不许连坐正文 ----
    // 旧实现把「标题是目录」的**整块**丢掉。PG 电子书的框架书信就跟着一起没了：
    // Frankenstein 一次吞掉 5,614 字（11%），而噪音记录只写「移除 1 个目录块」，
    // 事后完全看不出有正文被吃掉。现在改成：
    //   1) 逐行判定，只删「确属目录」的那几行，遇到正文立刻停手；
    //   2) 三个硬上限：目录最多 120 行、单次删除不超过全文 3%、正文锚点即停；
    //   3) 删除比例写进 noise，触顶就报 toc-oversize-warning。
    const TOC_MAX_LINES = 120;      // 目录最多 120 行
    const TOC_MAX_LINE_CHARS = 40;  // 单行超过 40 字 = 叙事段落，不是目录条目
    const TOC_MAX_RATIO = 0.03;     // 单次目录删除不得超过全文 3%
    // 正文锚点：目录之后若出现这些，说明目录已经结束、后面是正文
    const TOC_BODY_ANCHOR = /^(?:letter\s+\d+|[序前引自附原]言|引子|自序|卷[一二三四五六七八九十\d]+|第[一二三四五六七八九十\d]+[章卷篇節节]|chapter\s+\d+|part\s+[ivxlc\d]+)/i;
    const docChars = work.reduce((s, b) => s + ((b.title || '') + (b.text || '')).length, 0);
    const tocBudget = Math.max(200, Math.ceil(docChars * TOC_MAX_RATIO));
    let tocChars = 0;
    let tocLines = 0;
    let tocOversize = false;
    const nextMeaningful = (lines, from) => {
      for (let k = from; k < lines.length; k++) { const t = lines[k].trim(); if (t) return t; }
      return '';
    };
    // 正文開始的判据要带上下文：
    // 目录条目本身就长得像正文锚点（目录里写「Letter 1」，正文开头也写「Letter 1」），
    // 光看锚点词分不出两者。唯一可靠的区分是「后面几步内是不是叙事段落」——
    // 目录后面还是条目，正文锚点后面几步内就是段落。
    const proseWithin = (lines, from, n) => {
      let seen = 0;
      for (let k = from; k < lines.length; k++) {
        const t = lines[k].trim();
        if (!t) continue;
        seen++;
        if (seen > n) break;
        if (t.length > TOC_MAX_LINE_CHARS) return true;
      }
      return false;
    };
    const out = [];
    let i = 0;
    while (i < work.length) {
      let j = i;
      while (j < work.length && work[j].title !== null && work[j].text.trim() === '' && (j - i) < TOC_MAX_LINES) j++;
      if (j - i >= 3) {
        // 连续「有标题、无正文」的块 = 目录条目；同样受行数与比例上限约束
        const chars = work.slice(i, j).reduce((s, b) => s + (b.title || '').length, 0);
        if (tocLines + (j - i) > TOC_MAX_LINES || tocChars + chars > tocBudget) {
          tocOversize = true;
          for (let k = i; k < j; k++) out.push(work[k]);   // 触顶：保留，不删
          i = j;
          continue;
        }
        noise.tocBlocksRemoved += j - i;
        tocLines += j - i;
        tocChars += chars;
        noise.items.push({ kind: 'toc', title: work[i].title, blocks: j - i });
        i = j;
        continue;
      }
      out.push(work[i]); i++;
    }
    work = out;
    // 中文目录是「目 录」标题 + 一串列表行，整块都在同一个 block 里，
    // 上面那条「连续 >=3 个无正文标题」的规则抓不到它，得按标题名单独识别。
    const TOC_TITLE = /^(目\s*录|目\s錄|索\s*引|contents|table\s+of\s+contents|toc)$/i;
    const kept = [];
    for (const b of work) {
      if (!b.title || !TOC_TITLE.test(b.title.trim())) { kept.push(b); continue; }
      const lines = (b.text || '').split('\n');
      let cut = 0;
      for (let k = 0; k < lines.length; k++) {
        if (cut >= TOC_MAX_LINES) { tocOversize = true; break; }
        const line = lines[k];
        const t = line.trim();
        const next = nextMeaningful(lines, k + 1);
        if (t.length > TOC_MAX_LINE_CHARS) break;                      // 叙事段落
        if (next.length > TOC_MAX_LINE_CHARS) break;                  // 下一行已是正文
        // 正文锚点（顶格）且其后 4 行内有叙事段落 → 正文开始，停手
        if (t && !/^\s/.test(line) && TOC_BODY_ANCHOR.test(t) && proseWithin(lines, k + 1, 4)) break;
        if (tocChars + t.length > tocBudget) { tocOversize = true; break; }
        cut++;
        tocChars += t.length;
        tocLines++;
      }
      const rest = lines.slice(cut);
      const restText = rest.join('\n');
      if (!restText.trim()) {
        noise.tocBlocksRemoved++;
        noise.items.push({ kind: 'toc-title', title: b.title, blocks: 1, lines: cut });
        continue;                                    // 整块确实是目录 → 丢掉
      }
      // 目录后面还跟着正文：只删目录部分，正文留下（标题是目录名，不能当正文章名）
      noise.items.push({ kind: 'toc-title', title: b.title, blocks: 1, lines: cut, keptBody: true });
      b.title = null;
      b.text = restText;
      kept.push(b);
    }
    work = kept;
    noise.tocLinesRemoved = tocLines;
    noise.tocCharsRemoved = tocChars;
    noise.tocRatio = docChars ? Math.round((tocChars / docChars) * 10000) / 10000 : 0;
    if (tocOversize) {
      noise.tocOversizeWarning = '目录移除触及上限（' + TOC_MAX_LINES + ' 行 / 全文 '
        + Math.round(TOC_MAX_RATIO * 100) + '%）：已停止继续删除，超出部分按正文保留。'
        + '请检查该文档的目录结构是否被误判。';
      noise.items.push({ kind: 'toc-oversize-warning', lines: tocLines, chars: tocChars, ratio: noise.tocRatio });
    }
  }

  // ---- 版权页清理：位置 + 强声明词双重验证（逐行，不再整块连坐） ----
  // 旧实现「见 © 就删整块」把 OCR 认错的圆点项目符号当成版权声明，
  // 一删就是整章正文（卷三《第一章 何为过程咨询》就是这样没的）。
  // 现在：
  //   1) 位置用**字符偏移**判定首尾 5%（按块数算会把开头好几页都算进去）；
  //   2) 判定到**行**而不是块：只有版权声明行被剔掉，同一块里的正文原样保留；
  //   3) 整块都是版权内容（剔完就空了）才整块移除。
  const totalChars = work.reduce((s, b) => s + ((b.title || '') + (b.text || '')).length + 2, 0);
  const edgeChars = Math.max(200, Math.ceil(totalChars * COPYRIGHT_EDGE_RATIO));
  let offset = 0;
  let copyrightLines = 0;
  const copyrightPositions = [];
  for (let i = 0; i < work.length; i++) {
    const b = work[i];
    if (!b) { offset += 2; continue; }
    const len = ((b.title || '') + (b.text || '')).length + 2;
    const inEdge = offset < edgeChars || (offset + len) > (totalChars - edgeChars);
    if (inEdge) {
      const lines = (b.text || '').split('\n');
      const kept = lines.filter((l) => !ocrCopyrightLine(l));
      if (kept.length !== lines.length) {
        copyrightLines += lines.length - kept.length;
        copyrightPositions.push(i);
        b.text = kept.join('\n');
        // 整块都是版权内容（剔完空了、也没标题）→ 整块移除
        if (!b.text.trim() && !(b.title || '').trim() && lines.join('').trim()) b.__drop = true;
      }
    }
    offset += len;
  }
  if (copyrightLines) {
    noise.copyrightLinesRemoved = copyrightLines;
    noise.items.push({ kind: 'copyright-lines', lines: copyrightLines, positions: copyrightPositions });
  }
  const beforeCopy = work.length;
  work = work.filter((b) => b && !b.__drop);
  noise.copyrightBlocksRemoved = beforeCopy - work.length;
  if (noise.copyrightBlocksRemoved) {
    noise.items.push({ kind: 'copyright', blocks: noise.copyrightBlocksRemoved });
  }
  // 剩下的块里，正文区间的孤立 © 还原成项目符号（OCR 把「•」认成「©」）
  let bulletFixed = 0;
  for (const b of work) {
    if (!b || typeof b.text !== 'string' || b.text.indexOf('\u00a9') < 0) continue;
    const r = restoreBulletSymbols(b.text);
    if (r.fixed) { b.text = r.text; bulletFixed += r.fixed; }
    if (typeof b.title === 'string' && b.title.indexOf('\u00a9') >= 0) {
      b.title = restoreBulletSymbols(b.title).text;
    }
  }
  if (bulletFixed) {
    noise.bulletSymbolsRestored = bulletFixed;
    noise.items.push({ kind: 'ocr-bullet-symbol', count: bulletFixed });
  }

  const normLine = (l) => l.toLowerCase().replace(/\d+/g, '#').replace(/[^\p{L}\p{N}#\s]/gu, '').replace(/\s+/g, ' ').trim();
  const occ = new Map();
  for (const b of work) {
    const ls = (b.text || '').split('\n');
    ls.forEach((l, i) => {
      const n = normLine(l);
      if (n.length < 6 || n.length > 90) return;
      const e = occ.get(n) || { count: 0, edge: true, sample: l };
      e.count++;
      e.edge = e.edge && (i === 0 || i === ls.length - 1);
      occ.set(n, e);
    });
  }
  const repeated = new Set([...occ.entries()]
    .filter(([, e]) => e.count >= 3 && e.edge && (normLine(e.sample).length <= 30 || PAGE_SIG.test(e.sample)))
    .map(([n]) => n));
  if (repeated.size) {
    for (const b of work) {
      if (!b.text) continue;
      const before = b.text.split('\n').length;
      b.text = b.text.split('\n').filter((l) => {
        const n = normLine(l);
        return !(n.length >= 6 && repeated.has(n));
      }).join('\n');
      const after = b.text.split('\n').length;
      if (after < before) noise.repeatedLinesRemoved += before - after;
    }
    if (noise.repeatedLinesRemoved) noise.items.push({ kind: 'repeated-header-footer', lines: noise.repeatedLinesRemoved });
  }
  return { blocks: work, noise };
}

// ============================ 切片 ============================
function chunkBlocks(blocks, opts) {
  const allText = blocks.map((b) => (b.title || '') + ' ' + (b.text || '')).join('\n');
  const totalWords = countWords(allText);
  const chunks = [];
  // 切分层级：顶层标题 ≥3 个时按顶层切（章节是读者找东西的单位）；
  // 否则按「标题数最多的层级」切——否则「一个 H1 + 很多 H2」的文档会只切出 1 块。
  const titled = blocks.filter((b) => b.title);
  let baseLevel = 1;
  if (titled.length) {
    const lvCount = new Map();
    for (const b of titled) { const lv = b.level || 1; lvCount.set(lv, (lvCount.get(lv) || 0) + 1); }
    if ((lvCount.get(1) || 0) >= 3) baseLevel = 1;
    else {
      let best = 0;
      for (const [lv, c] of lvCount) if (c > best) { best = c; baseLevel = lv; }
    }
  }
  const tops = blocks.filter((b) => b.title && (b.level || 1) === baseLevel);
  if (!tops.length) {
    chunks.push({ id: '', title: '', headingPath: [], level: 0, blocks });
    return { chunks, totalWords };
  }
  let current = null;
  const groups = [];
  for (const b of blocks) {
    if (b.title && (b.level || 1) === baseLevel) { current = { title: b.title, path: [b.title], blocks: [b] }; groups.push(current); continue; }
    if (!current) { current = { title: '', path: [], blocks: [b] }; groups.push(current); continue; }
    current.blocks.push(b);
  }
  for (const g of groups) {
    const words = countWords(g.blocks.map((b) => (b.title || '') + ' ' + (b.text || '')).join('\n'));
    if (words <= opts.chunkWords) {
      chunks.push({ id: '', title: g.title, headingPath: g.path, level: 1, blocks: g.blocks });
      continue;
    }
    const subs = [];
    let cur = null;
    for (const b of g.blocks) {
      if (b.level >= 2 && b.title) { cur = { title: b.title, path: g.path.concat([b.title]), blocks: [b] }; subs.push(cur); continue; }
      if (!cur) { cur = { title: g.title, path: g.path, blocks: [b] }; subs.push(cur); continue; }
      cur.blocks.push(b);
    }
    if (subs.length === 1) {
      chunks.push({ id: '', title: g.title, headingPath: g.path, level: 1, blocks: g.blocks });
      continue;
    }
    for (const s of subs) {
      chunks.push({ id: '', title: s.title, headingPath: s.path, level: 2, blocks: s.blocks });
    }
  }
  return { chunks, totalWords };
}

// ============================ 蒸馏路由判定 ============================
// ============================ 蒸馏路由判定 ============================
// 六类特征评分（0~100）+ 置信度。
//
// 为什么不再只靠硬阈值：
//   「哲学连接词出现 8 次就是 E」这种阈值在题材边界上必然误判，而且判定依据藏在
//   代码里，Agent 看不见，只能盲从。现在脚本给出六类的特征分与 confidence，
//   置信度不够时把裁决权交回给 Agent（见 SKILL.md 的「低置信度仲裁」规则）。
//
// 设计原则：**结构判据优先于词频**。硬判据来自文档结构（步骤+验收、编号层级、
// 论证连接），可靠性高于词频；词频只用来给六类打分和算置信度。
const ROUTE_B_MIN_WORDS = 30000;
const ROUTE_D_MAX_WORDS = 15000;
const CLAUSE_MIN = 20;
const A_STEPS_MIN = 2;
const A_ACCEPT_MIN = 2;
const A_SPREAD_MIN = 3;
const A_STEPS_STRONG = 4;
const A_MAX_WORDS = 60000;

// C 类硬判据的两个下限：隐喻与第一人称都要够。
// 旧口径是「隐喻 + 第一人称 >= 3」（和），隐喻为 0 的书只要有 3 次「我，」就算数——
// 《礼记》的 4 次「我」全在引书语录里，却因此被判成 C 且 confidence=high。
const C_METAPHOR_MIN = 2;
const C_FIRSTPERSON_MIN = 3;

// 量化指标句：古籍工序书的「完成标志」不是「验收合格」，而是可核对的数。
// 口径必须能数出来：以「每」起头 + 数字 + 度量衡单位（每亩…二十五亩 / 每石得面一百二十斤）。
// 放宽成「数字 + 单位」会误伤：礼记有 89 处、世说新语 45 处（尺寸与匹数），天工开物才是 334 处。
const METRIC_UNITS = '亩|畝|石|斤|兩|两|尺|寸|斗|升|匹|丈|頃|顷|斛|鍾|钟|担|合|鈞|钧|株|頭|头|枚|片|克|公斤|公尺|公升|噸|吨|%';
const QUANT_METRIC_RE = new RegExp(
  '(?:每|每一|凡)[^。\\n]{0,12}?[0-9０-９一二三四五六七八九十百千兩两]+(?:之)?(?:' + METRIC_UNITS + ')',
  'g');

// 古籍篇名：「曲礼上第一」「檀弓下第四」「原道第一」——篇名本身就是编号层级，
// 但它不带「章/篇」后缀，现代正则认不出来，于是礼记 49 个篇名的 clause 全是 0。
// 「上/下卷」更进一步：同一篇分上下 = 两层层级（曲礼上/下），是规范手册的骨架信号；
// 平铺的篇名（世说新语 36 篇）只是一份篇章清单，不该当成规范层级。
const GUJI_CHAPTER = /^[^\s]{1,10}(?:上|下)?第[一二三四五六七八九十百千]+$/;
const GUJI_CHAPTER_VOL = /^[^\s]{1,10}(?:上|下)第[一二三四五六七八九十百千]+$/;
// 两层古籍篇名（曲礼上/曲礼下）出现到这个数，才算「有层级」→ 规范手册（B）。
// 平铺的篇名（世说新语 36 篇）只是一份篇章清单，不该当成规范层级。
const GUJI_VOL_MIN = 4;
// 古籍篇目到这个数 = 有序卷次（工序全书），可作为「可执行顺序结构」的证据 → A。
const GUJI_CHAPTER_MIN = 8;

const ROUTE_CLASSES = {
  A: { name: '操作方法论', hint: '可执行分步流程 + 可判定的完成标志' },
  B: { name: '规范手册', hint: '编号层级 + 规范措辞' },
  C: { name: '思维洞察', hint: '视角类叙述特征' },
  D: { name: '单篇长文/合集', hint: '无强结构特征的连续叙述' },
  E: { name: '人文思想/哲学经典', hint: '命题与论证连接词' },
  F: { name: '创作技法/修辞美学', hint: '技法术语密度' }
};

// 置信度判据（用户口径：最高分与次高分差距 < 15 即为 low）
const CONF_HIGH_GAP = 25;   // 差距 ≥ 此值才可能 high
const CONF_MED_GAP = 15;    // 差距 ≥ 此值 → medium；低于 → low
const CONF_MIN_TOP = 35;    // 最高分低于此值不能算 high（总分偏低）
const CONF_LOW_TOP = 25;    // 最高分低于此值直接 low
const CONF_FLOOR = 45;      // 六类都没到这个分 → 走体量兜底并标记 low

// 饱和归一：计数类特征 → 0~1（count / cap，超出封顶）
const sat = (n, cap) => (cap > 0 ? Math.min(1, Math.max(0, n) / cap) : 0);

function detectRoute(text, headings, blockAccept, inputWords) {
  // 编号层级：标题或正文行以条款号开头（1.2 / 3.2.7 / 第 3 条 / 第一章）
  // 英文技术文档的条款前缀不止 Section/Chapter：几何与逻辑教材还用
  // PROPOSITION / DEFINITION / AXIOM / POSTULATE / THEOREM / LEMMA / REQUIREMENT。
  const NUM_HEAD = /^(?:第\s*[一二三四五六七八九十百千\d]+\s*[条章节回卷篇部]|[一二三四五六七八九十百]+[、．.]|\d+(?:\.\d+)*\s*[、.．]?\s*\S|\b(?:Section|Part|Chapter|Article|Proposition|Definition|Axiom|Postulate|Theorem|Lemma|Corollary|Requirement|Exercise)\s+[IVXLC\d]+\b)/i;
  // 编号层级 vs 叙事回目：两者都长得像「第X章 / Chapter 1」，
  // 但规范手册的层级是「I. Introductory / 1. Form the possessive...」，
  // 小说的回目是「Chapter 1 / CHAPTER XII. / Volume I」——平坦、没有子编号。
  // 回目不算层级，否则小说会被当成规范手册（Frankenstein 24 个回目把 B 撑到 68 分）。
  const NARRATIVE_TITLE = /^(?:chapter|part|letter|volume|canto|act|scene|book)\s+[0-9ivxlc]+\b|^第\s*[一二三四五六七八九十百千零〇两\d]+\s*[回卷部幕折]/i;
  const allHeadings = (headings || []).map((h) => String(h).trim());
  const clauseHeadings = allHeadings.filter((h) => NUM_HEAD.test(h) && !NARRATIVE_TITLE.test(h)).length;
  const narrativeChapters = allHeadings.filter((h) => NARRATIVE_TITLE.test(h)).length;
  const clauseBody = (text.match(/^\s*\d+(?:\.\d+)+\s+\S/gm) || []).length;
  const gujiClause = (headings || []).filter((h) => GUJI_CHAPTER.test(String(h).trim())).length;
  const gujiVolClause = (headings || []).filter((h) => GUJI_CHAPTER_VOL.test(String(h).trim())).length;
  // 第一人称：排除引号内的对话与引文（「」『』""''）。
  // 魏晋人物语录、礼记引书语录里的「我」都不是叙述者的「我」，
  // 把它们算进思辨叙��，会把制度条文集与人物品评集一起判成 C。
  const quoteFreeText = text
    .replace(/[「」『』][^「」『』]{0,400}[「」『』]/g, '')
    .replace(/"[^"]{0,400}"/g, '');
  const signals = {
    // 英文规范关键词只认全大写：技术规范写 MUST / SHALL / REQUIRED，
    // 小说散文里的 must / shall 是日常口语。大小写不敏感时，
    // Frankenstein 有 176 处、Alice 有 72 处「规范措辞」，两本小说都被当成规范手册。
    normative: (text.match(/必须|应当|禁止|不得|\bMUST\b|\bSHALL\b|\bREQUIRED\b|\bPROHIBIT\b/g) || []).length,
    clause: clauseHeadings + clauseBody + gujiClause,
    clauseHeadings,
    clauseBody,
    narrativeChapters,
    gujiClause,
    gujiVolClause,
    // 步骤标记：英文序数步骤与 PART 必须顶格才算「步骤」——
    // 否则小说散文里的 "the first step" 也会被算成步骤，小说就不会触发范围检查警告。
    steps: (text.match(/第[一二三四五六七八九十百零]+步|步骤\s*[0-9一二三四五六七八九十]|\bStep\s*\d+|(?m:^\s*\b(?:First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth)\s+Step\b)|(?m:^\s*\bPART\s+[IVXLC]+\b)|\bThought\s*#?\s*\d+|\bSection\s+[IVXLC]+\b/gi) || []).length,
    acceptance: (text.match(/验收|完成标准|通过标准|合格标准|判定标准|验收条件|验收方法|验收标准|交付标准|完成条件|检查清单|核对表|核对项|\bacceptance criteria\b|\bdefinition of done\b|\bcompletion criteria\b|\bchecklist\b|\btest(?:ing)? criteria\b|\bquality standards?\b/gi) || []).length
      + (text.match(QUANT_METRIC_RE) || []).length,
    // 隐喻：补入古典汉语的比喻词（譬如/犹如/恰如/宛如）。
    // 现行词表只认现代汉语的比喻词，魏晋人物的「譬如」一个都数不到，
    // C 类硬判据（隐喻 >= 2 且第一人称 >= 3）就永远落不了地。
    metaphor: (text.match(/就像|如同|本质上|好比|打个比方|譬如|猶如|犹如|譬之|比如|恰如|宛如/g) || []).length,
    firstPerson: (quoteFreeText.match(/我[们]?[，。、；：]/g) || []).length,
    // 人文思想 / 哲学经典：命题与论证的连接词，而不是叙事人称
    // V6 校准：中文管理/咨询类书稿大量用「因此/所以/由此」推进论证，
    // 这些通用因果词本身不能证明「这是哲学经典」——把它们拆成低权重的
    // causal 特征，E 类只认真正的思辨连接词（意味着/归根到底/诚然…）。
    philosophy: (text.match(/意味着|意即|归根到底|可见|诚然|尚需论证|由此可见|不证自明|\bit follows\b|\bought to\b|\bvirtue\b|\bthe good life\b/gi) || []).length,
    // 通用因果连接词：单独计分、单独封顶，不参与 E 的硬判据
    causal: (text.match(/因此|所以|由此|故而|因而|于是乎|然而|从而|\btherefore\b|\bthus\b|\bhence\b/gi) || []).length,
    // 框架词汇（B/C 的实体信号）：知识库与审查框架类文本的骨架词
    framework: (text.match(/模型|原则|维度|步骤|陷阱|客户|用户|诊断|评估|框架|层次|分类|准则|策略|机制|流程|干预|指标|模式/g) || []).length,
    // 多层级列表 / 对照结构（B/C 的结构信号）：有表、有编号层级、有并列项
    hierarchy: (text.match(/表\s*\d+\s*[-—]\s*\d+|[（(]\s*[0-9]{1,2}\s*[)）]|[①②③④⑤⑥⑦⑧⑨⑩]|(?:模块|象限|阶段|步骤|原则|模型|层次|维度|客户)\s*[一二三四五六七八九十0-9]+/g) || []).length,
    // 创作技法 / 修辞美学：技法术语密度
    // 创作技法 / 修辞美学：技法术语密度。
    // V9 补入古典文论术语：现行词表只认现代与英文技法词，
    // 《文心雕龙》的「神思/风骨/比兴/熔裁」一个都认不出，craft=1，
    // 于是这部书被判成 D（置信度 low）。补表后实测 craft=76，F 硬判据成立、路由翻正。
    craft: (text.match(/章法|韻律|韵律|情节|情節|意象|敘事視角|叙述视角|描寫|描写|修辭|修辞|伏筆|伏笔|白描|敘事結構|叙事结构|神思|風骨|风骨|比興|比兴|熔裁|鎔裁|練字|练字|隱秀|隐秀|情采|文體|文体|夸飾|誇飾|聲律|声律|文采|辭采|辞采|用典|典故|煉字|炼字|裁剪|熔冶|鎔冶|構思|构思|警策|體勢|体势|事類|事类|附會|附会|比喻|緣情|缘情|言志|詠懷|咏怀|體物|体物|篇法|字法|句法|篇制|骨力|情景|文氣|文气|\bplot\b|\brhythm\b|\bmetaphor\b|\bnarrat\w*|\bimagery\b|\bdiction\b|\bforeshadow\w*/gi) || []).length,
    // 以下是评分用的补充特征
    // 命题/概念类词：哲学与思想类文本的实体信号（E）
    proposition: (text.match(/本质|目的|德性|伦理|理性|幸福|智慧|正义|形而上学|伦理学|美学|道德|自由意志|\bvirtue\b|\bethic(?:s|al)?\b|\bwisdom\b|\bhappiness\b|\bjustice\b|\bmetaphysic\w*|\bepistemolog\w*|\bontolog\w*|\bmoral(?:ity)?\b/gi) || []).length,
    // 思辨提问：论证推进的标志（E）
    question: (text.match(/是否|何以|为什么|为何|难道|该不该|\bwhether\b|\bwhy\s+(?:is|are|do|does|did|should|would|must)\b|\bshould\s+we\b/gi) || []).length,
    // 抽象思辨：视角类叙述的另一半（C）
    abstract: (text.match(/看似|实则|未必|值得追问|换个角度|换个视角|\bparadox\b|\btension\b|\bsubjective\b|\bperspective\b|\barguably\b/gi) || []).length,
    // 文体与风格词：与 craft 互补（F）
    style: (text.match(/文风|笔法|象征|典故|铺陈|呼应|叙述者|文体|\bprose\b|\bnarrator\b|\bsymbolism\b|\bvoice\b|\btone\b|\bfiction\b/gi) || []).length,
    // 示例标记（F / C）
    example: (text.match(/例如|比如|举例|试举|实例|\bfor example\b|\bfor instance\b|\bsuch as\b/gi) || []).length,
    // 术语/字段/参数表：规范手册的实体信号（B）
    terms: (text.match(/术语|字段|取值范围|参数|定义如下|字段名|\bglossary\b|\bterminolog\w*|\bfield name\b|\bparameter\b|\bschema\b/gi) || []).length,
    // 章节/小节数量（D 的篇章感）
    sections: (headings || []).length
  };
  // 验收条件的「覆盖面」比出现次数更能说明问题：
  // 贯穿多个章节 = 这份文档真的在讲怎么做完并验证；零星提及 = 只是顺口一说。
  const acceptSpread = (blockAccept || []).filter((n) => n >= 1).length;
  signals.acceptSpread = acceptSpread;

  // ---------- 六类特征评分（0~100）----------
  // 每类 = Σ(权重 × 归一化特征)，权重和为 100。
  // 归一化用饱和函数：count/cap 封顶，避免长文档靠「词多」碾压其他类。
  const feat = {
    steps: sat(signals.steps, 6),
    acceptance: sat(signals.acceptance, 4),
    acceptSpread: sat(acceptSpread, 5),
    clause: sat(signals.clause, 25),
    clauseHeadings: sat(signals.clauseHeadings, 10),
    normative: sat(signals.normative, 30),
    terms: sat(signals.terms, 8),
    metaphor: sat(signals.metaphor, 6),
    firstPerson: sat(signals.firstPerson, 8),
    abstract: sat(signals.abstract, 8),
    philosophy: sat(signals.philosophy, 8),
    // 通用因果连接词单独封顶：它能证明「这是议论文体」，不能证明「这是哲学经典」
    causal: sat(signals.causal, 6),
    framework: sat(signals.framework, 25),
    hierarchy: sat(signals.hierarchy, 15),
    proposition: sat(signals.proposition, 8),
    question: sat(signals.question, 6),
    craft: sat(signals.craft, 10),
    style: sat(signals.style, 8),
    example: sat(signals.example, 8),
    // 无流程结构：步骤/验收/编号层级/规范措辞全为 0
    noStructure: (signals.steps + signals.acceptance + signals.clause + signals.normative === 0) ? 1 : 0,
    // 体量适配：单篇长文区间最像 D
    volumeFit: (inputWords >= 3000 && inputWords <= 25000) ? 1 : (inputWords > 25000 ? 0.6 : 0.4),
    sections: sat(signals.sections, 6)
  };
  const softScores = {
    A: 30 * feat.steps + 25 * feat.acceptance + 20 * feat.acceptSpread + 15 * feat.clause,
    // V6 校准：把「框架词汇」与「多层级列表」算进 B/C。
    // 一份满是「模型/原则/维度/客户/诊断」且有对照表的咨询方法论，
    // 它的骨架是知识库（B）或审查框架（C），不是哲学命题集（E）。
    B: 30 * feat.clause + 25 * feat.normative + 15 * feat.clauseHeadings + 10 * feat.terms + 20 * feat.framework,
    C: 35 * feat.metaphor + 30 * feat.firstPerson + 20 * feat.abstract + 15 * feat.framework,
    D: 40 * feat.noStructure + 30 * feat.volumeFit + 30 * feat.sections,
    // E 只认真正的思辨连接词；通用因果词权重压到 20、且单独封顶
    E: 30 * feat.philosophy + 28 * feat.proposition + 22 * feat.question + 20 * feat.causal,
    F: 50 * feat.craft + 30 * feat.style + 20 * feat.example
  };
  // 软特征（词频型证据）封顶 70：词频只能提供「倾向性」证据，
  // 到不了「结构性判据」那档把握。让两种证据在同一把尺子上比高低，
  // 否则长文档里「therefore」几百次就能把 E 顶到 100，跟结构判据撞个满怀。
  const SOFT_CAP = 70;
  const featureScores = {};
  const scores = {};
  for (const k of Object.keys(softScores)) {
    featureScores[k] = Math.round(softScores[k] * 10) / 10;
    scores[k] = Math.min(softScores[k], SOFT_CAP);
  }

  // ---------- 结构性硬判据（已验证，优先于词频）----------
  // A（操作方法论）= 有可执行的顺序结构 + 有验收条件。
  // 顺序结构可以是显式步骤标记（第 N 步 / Step N），也可以是编号层级本身——
  // 一份写成 2.1 / 2.2 / 2.3 的产品规范，读出来就是一条执行序列。
  // 两条都要满足：只有步骤没有验收是教程，只有验收没有顺序是规范手册。
  // 另加体量上限：34 万字的大部头拆不成「几个步骤 + 验收条件」，那种只能走 B。
  // 实测：一份 4 万字产品规范的验收条件分布在 5 个章节（成体系 -> A），
  // 而 HTTP 规范的 4 处 acceptance criteria 集中在 1 处（零星 -> B）。
  const aDecisive = (signals.steps >= A_STEPS_MIN || signals.clause >= CLAUSE_MIN || signals.gujiClause >= GUJI_CHAPTER_MIN)
    && ((signals.acceptance >= A_ACCEPT_MIN && acceptSpread >= A_SPREAD_MIN)
        || signals.steps >= A_STEPS_STRONG)
    && inputWords <= A_MAX_WORDS;
  const decisive = [];
  const boost = (k, v) => { if (scores[k] < v) scores[k] = v; };
  if (aDecisive) { decisive.push('A'); boost('A', 90); }
  // V6 新增：框架型文本优先归 B / C，且必须排在 E 之前。
  // 「模型/原则/维度/客户/诊断」密集 + 有多层级列表或对照表 —— 这是知识库（B）
  // 或审查框架（C）的骨架，而不是哲学命题集（E）。
  // B 与 C 难分时同时标记，让置信度自动落到 low，把裁决权交回 Agent。
  const frameworkDecisive = signals.framework >= 12 && signals.hierarchy >= 4;
  if (!decisive.length && frameworkDecisive) {
    const bScore = featureScores.B || 0;
    const cScore = featureScores.C || 0;
    if (Math.abs(bScore - cScore) <= 12) {
      decisive.push('B'); decisive.push('C');
      boost('B', 90); boost('C', 90);
    } else if (bScore > cScore) {
      decisive.push('B'); boost('B', 90);
    } else {
      decisive.push('C'); boost('C', 90);
    }
  }
  // 优先级：越具体的结构特征越靠前。
  // A（可执行流程 + 验收）最具体；F（技法术语）与 E（论证连接词）是题材特征；
  // C（叙事视角）是文体特征；B（编号层级 + 规范措辞）是兜底——编号层级本身
  // 不等于规范手册，古书的章节编号也会命中它。
  if (!decisive.length && signals.metaphor >= C_METAPHOR_MIN && signals.firstPerson >= C_FIRSTPERSON_MIN
      && signals.philosophy < 8
      && scores.C >= scores.A && scores.C >= scores.B) { decisive.push('C'); boost('C', 90); }
  // ---- 「无教学结构」：没有任何可执行结构、编号层级与规范措辞 ----
  // 判据必须能数出来，四条全中才算：
  //   ① 步骤与验收为 0 —— 没有可执行的动作；
  //   ② 编号层级为 0（排除纯叙事回目）—— 规范手册有层级，小说只有平坦回目；
  //   ③ 规范措辞为 0 —— 技术规范写 MUST/SHALL，小说里的 must 是日常口语。
  // 它是「这本书在讲怎么做」的否定式证据：小说、访谈、史料、诗集都会落进来，
  // 正好是 D（单篇/片段合集）与范围检查该接手的那一类。
  const hierarchyCount = signals.clauseHeadings + signals.clauseBody + signals.gujiClause + signals.gujiVolClause;
  const noInstruction = signals.steps === 0 && signals.acceptance === 0
    && hierarchyCount === 0 && signals.normative === 0;
  signals.noInstruction = noInstruction ? 1 : 0;
  // F 创作技法 / 修辞美学：技法术语密集
  // 排除「无教学结构」的文本：小说会顺口用到 craft 词表里的英文文学词
  // （Frankenstein 12 处 narrat*/imagery），但它不是一本讲写法的书。
  if (!decisive.length && signals.craft >= 8 && !noInstruction) { decisive.push('F'); boost('F', 90); }
  // B 的层级证据有两条：现代编号层级（>= CLAUSE_MIN），或两层古籍篇名（曲礼上/曲礼下，>= GUJI_VOL_MIN）。
  // 平铺的篇名（世说新语 36 篇）只是一份篇章清单，拿它当规范层级会把人物品评集判成规范手册。
  // B 排在 E 前面：编号层级 >= 20 比「思辨连接词 >= 8」更硬——
  // 一份有 20 多个编号章节的书（技术手册），即使通篇没有 MUST，也还是手册不是哲学散文。
  if (!decisive.length
      && ((signals.clauseHeadings + signals.clauseBody) >= CLAUSE_MIN || signals.gujiVolClause >= GUJI_VOL_MIN)
      && scores.B >= scores.A && scores.B >= scores.C) { decisive.push('B'); boost('B', 90); }
  // E 人文思想 / 哲学经典：**思辨**连接词要多于规范性措辞。
  // V6 校准：通用因果词（因此/所以/由此/然而）已拆出，不再参与本判据——
  // 中文管理类书稿靠因果词推进论证，用它当判据会把方法论书全判成哲学。
  // 排除「无教学结构」的文本：Frankenstein 的 22 处「it follows」是叙述者口吻，不是哲学论证。
  if (!decisive.length && signals.philosophy >= 8 && signals.philosophy >= signals.normative && !noInstruction) { decisive.push('E'); boost('E', 90); }
  // D 单篇文章：没有任何可执行结构与编号层级 —— 保守归 D。
  // 这是「范围检查」之前的兜底路由，不代表「这本书有行动指导」。
  if (!decisive.length && noInstruction && signals.sections >= 3) { decisive.push('D'); boost('D', 90); }
  // 两种结构判据同时成立 → 真的分不出来，最高分与次高分只差 6 分，
  // 置信度自动落到 low，把裁决权交回 Agent。
  if (decisive.length > 1) {
    decisive.slice().sort((a, b) => scores[b] - scores[a]).forEach((k, i) => { scores[k] = i === 0 ? 92 : 86; });
  }

  // ---------- 排序、置信度、兜底 ----------
  const ranked = Object.keys(scores)
    .map((k) => ({ k: k, v: scores[k] }))
    .sort((a, b) => (b.v - a.v) || (a.k < b.k ? -1 : 1));
  const top = ranked[0];
  const second = ranked[1];
  const gap = Math.round((top.v - second.v) * 10) / 10;
  const topScore = Math.round(top.v * 10) / 10;

  // 体量兜底：六类都没什么把握时的老规矩（>3 万字按大部头，<1.5 万字按单篇）。
  // 走到这里必然是低置信度——这正是要交给 Agent 裁决的情形。
  const fallback = inputWords > ROUTE_B_MIN_WORDS ? 'B' : 'D';

  let recommended, reason, confidence;
  if (decisive.length === 1) {
    recommended = decisive[0];
    reason = '结构特征成立（' + ROUTE_CLASSES[recommended].name + '｜' + ROUTE_CLASSES[recommended].hint + '）：'
      + '步骤 ' + signals.steps + ' / 验收条件 ' + signals.acceptance + '（覆盖 ' + acceptSpread + ' 处）/ '
      + '编号层级 ' + signals.clause + ' / 思辨连接词 ' + signals.philosophy + '（通用因果词 ' + signals.causal + '）/ '
      + '框架词汇 ' + signals.framework + ' / 多层级结构 ' + signals.hierarchy
      + '；原文 ' + inputWords + ' 词。压过体量阈值';
  } else if (decisive.length > 1) {
    recommended = top.k;
    reason = '多种结构特征同时成立（' + decisive.join('/') + '），取特征分最高者 ' + top.k
      + '（' + topScore + ' 分）；原文 ' + inputWords + ' 词';
  } else if (topScore < CONF_FLOOR) {
    recommended = fallback;
    reason = '六类特征分都不高（最高 ' + top.k + ' ' + topScore + ' 分，次高 ' + second.k + ' ' + second.v.toFixed(1)
      + ' 分，差距 ' + gap + '），按体量兜底判为 ' + fallback + '；原文 ' + inputWords + ' 词。**判定依据不足，需人工/Agent 仲裁**';
  } else {
    recommended = top.k;
    reason = '按六类特征分取最高者 ' + top.k + '（' + topScore + ' 分，次高 ' + second.k + ' ' + second.v.toFixed(1)
      + ' 分，差距 ' + gap + '）；原文 ' + inputWords + ' 词';
  }

  // 置信度：用户口径——最高分与次高分差距 < 15 记为 low；总分偏低同样不能算 high。
  if (gap < CONF_MED_GAP || topScore < CONF_LOW_TOP) confidence = 'low';
  else if (gap < CONF_HIGH_GAP || topScore < CONF_MIN_TOP) confidence = 'medium';
  else confidence = 'high';

  // 没有流程结构（步骤/验收/编号层级全为 0）的文档，不管多大都不该当成方法论——
  // 小说、史料、访谈都属这类。体量大不等于规范手册，得先做范围检查。
  // 流程性只看「步骤 / 验收 / 正文层级 / 古籍篇名」，不看章标题凑出来的编号：
  // 小说用 "CHAPTER I" 当章标题就会被 clause 撑起，scopeWarning 永远不触发。
  const procedural = signals.steps + signals.acceptance + signals.clauseBody + signals.gujiClause;
  let scopeWarning = null;
  if (procedural === 0) {
    scopeWarning = '未检出任何流程结构（步骤 / 验收条件 / 编号层级均为 0）：'
      + '这更可能是叙述性或资料性文本而非方法论，Step 0 范围检查要先确认「原文有可执行的行动主张」这一条。';
    if (signals.metaphor + signals.firstPerson + signals.normative > 0) {
      reason += '。但无流程结构，判定需以范围检查为准';
    }
  }
  // 低置信度时把裁决权交回 Agent：给出建议，但明确要求复核。
  if (confidence === 'low') {
    reason += '。置信度 low：建议读前 2 个章节切片后按 references/distillation-strategies.md 自行裁决，不要盲从本路由';
  }
  return {
    recommended,
    reason,
    confidence,
    scoreGap: gap,
    topScore: topScore,
    scores: Object.keys(scores).reduce((acc, k) => { acc[k] = Math.round(scores[k] * 10) / 10; return acc; }, {}),
    featureScores: featureScores,
    classMeta: ROUTE_CLASSES,
    ranked: ranked.map((r) => ({ route: r.k, name: ROUTE_CLASSES[r.k].name, score: Math.round(r.v * 10) / 10 })),
    signals,
    scopeWarning,
    thresholds: {
      routeBMinWords: ROUTE_B_MIN_WORDS, routeDMaxWords: ROUTE_D_MAX_WORDS, clauseMin: CLAUSE_MIN,
      aStepsMin: A_STEPS_MIN, aAcceptMin: A_ACCEPT_MIN, aSpreadMin: A_SPREAD_MIN, aStepsStrong: A_STEPS_STRONG,
      aMaxWords: A_MAX_WORDS,
      confHighGap: CONF_HIGH_GAP, confMedGap: CONF_MED_GAP, confMinTop: CONF_MIN_TOP, confLowTop: CONF_LOW_TOP, confFloor: CONF_FLOOR
    },
    override: '这是建议。置信度为 medium/low 时不要盲从：读前 2 个章节切片，按 references/distillation-strategies.md 自行裁决，并在交付报告里写明覆盖理由。'
  };
}

// ============================ 输出 ============================
function buildOutput(chunkList) {
  const flat = [];
  const chunks = [];
  let lastFile = null;
  for (const c of chunkList) {
    const own = [];
    if (c.file && c.file !== lastFile) {
      flat.push('# ' + c.file, '');
      own.push('# ' + c.file, '');
      lastFile = c.file;
    }
    const start = flat.length + 1;
    for (const b of c.blocks) {
      if (b.title) {
        const l = '#'.repeat(Math.max(1, Math.min(6, b.level || 1))) + ' ' + b.title;
        own.push(l); flat.push(l);
      }
      for (const l of (b.text || '').split('\n')) { own.push(l); flat.push(l); }
      own.push(''); flat.push('');
    }
    const end = flat.length;
    chunks.push({
      id: 'ch' + String(chunks.length + 1).padStart(2, '0'),
      title: c.title || '',
      headingPath: c.headingPath.length ? c.headingPath.slice() : [c.title || '正文'],
      file: c.file || null,
      level: c.level,
      startLine: start,
      endLine: end,
      words: countWords(c.blocks.map((b) => (b.title || '') + ' ' + (b.text || '')).join('\n')),
      own,
    });
  }
  while (flat.length && !flat[flat.length - 1].trim()) flat.pop();
  return { flat, chunks };
}

// ============================ 主流程 ============================
function walk(dir, acc) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (EXT[extname(e.name).toLowerCase()]) acc.push(p);
  }
  return acc;
}
function parseOne(filePath) {
  const fmt = detectFormat(filePath);
  const buf = readFileSync(filePath);
  if (fmt === 'epub') return { format: fmt, blocks: parseEpub(buf) };
  if (fmt === 'docx') return { format: fmt, blocks: parseDocx(buf) };
  if (fmt === 'odt') return { format: fmt, blocks: parseOdt(buf) };
  if (fmt === 'pdf') {
    const r = parsePdf(filePath, buf);
    const out = { format: fmt, blocks: r.blocks, via: r.via, suspicious: r.suspicious, builtinChars: r.builtinChars, pages: r.pages };
    // 扫描版探测：页数不少但有效文字几乎为零 → 大概率是纯图片页。
    // 此时不去硬熔断，而是先探本机有没有 OCR 工具：能 OCR 就给可执行命令，不能才报熔断。
    const pdfWords = countWords(r.blocks.map((b) => (b.title || '') + ' ' + (b.text || '')).join('\n'));
    if ((r.pages || 0) >= 8 && pdfWords < 30) {
      const env = probeOcrEnvironment();
      out.ocrAssist = buildOcrAssist(filePath, env);
      out.scannedLikely = true;
    }
    return out;
  }
  if (fmt === 'html') { const d = decodeBuffer(buf); return { format: fmt, blocks: htmlToBlocks(d.text), encoding: d.encoding, mojibake: d.mojibake }; }
  const dec = decodeBuffer(buf);
  let text = dec.text;
  // 公版书头尾自动剥离：Gutenberg / 维基文库的版权声明长且会干扰章节识别与检索。
  if (!LEGACY && (stripGutenberg || !args.includes('--keep-license-header'))) text = stripGutenbergMarkers(text);
  else if (stripGutenberg) {
    const s = text.indexOf('*** START OF');
    const e = text.indexOf('*** END OF');
    if (s >= 0 && e > s) text = text.slice(text.indexOf('\n', s) + 1, text.lastIndexOf('\n', e));
  }
  const isMd = fmt === 'md';
  let blocks = isMd ? parseMarkdown(text) : parsePlain(text);
  let chunkVia = null;
  // 兜底切分：常规标题识别切出来的章太少（<3），或者章号全挤在文档开头
  // （说明抓到的是「目录」而不是正文里的章标题），说明这份文本没有可靠的
  // '#' 标记或章号格式 —— 多半是 OCR 出来的书稿。这时换页眉聚类路径，
  // 比把整本书塌成一块强得多。
  const plainWords = countWords(blocks.map((b) => (b.title || '') + ' ' + (b.text || '')).join('\n'));
  const multiPage = text.indexOf('\f') >= 0;
  if (multiPage && plainWords > 30000) {
    const stats = chapterAnchorStats(blocks);
    const hc = chunkByHeaderClustering(text);
    if (process.env.EXTRACT_DEBUG_CHUNK) {
      console.error('[chunk-debug] stdAnchors=' + stats.count + ' spread=' + stats.spread.toFixed(3)
        + ' | hc=' + (hc ? (hc.blocks.length + '块/' + hc.families + '族/' + hc.anchors + '扉页/' + hc.pages + '页') : 'null'));
      if (hc) for (const b of hc.blocks) console.error('   [hc] ' + b.title);
    }
    // 触发条件：章锚点太少 / 章号前段集中（目录误判） / 页眉聚类切出更多章
    const tocLookalike = stats.count >= 1 && stats.spread < 0.5;
    const hcBetter = hc && hc.blocks.length > stats.count;
    if (hc && (stats.count < 3 || tocLookalike || hcBetter)) {
      blocks = hc.blocks;
      chunkVia = hc;
      chunkVia.reason = stats.count < 3 ? '章锚点不足'
        : (tocLookalike ? '章号集中在文首（目录误判）' : '页眉聚类切出更多章节');
    }
  }
  return { format: isMd ? 'md' : 'txt', blocks, encoding: dec.encoding, mojibake: dec.mojibake, chunkVia: chunkVia };
}

const absIn = resolve(input);
if (!existsSync(absIn)) { console.error('路径不存在: ' + absIn); process.exit(2); }
const st = statSync(absIn);
const files = st.isDirectory() ? walk(absIn, []).sort() : [absIn];
if (!files.length) { console.error('目录里没有可解析的文件（支持 epub/docx/odt/pdf/html/md/txt）'); process.exit(2); }

let totalBytes = 0;
for (const f of files) {
  const size = statSync(f).size;
  if (size > MAX_BYTES) {
    console.error('文件超过大小上限（' + MAX_BYTES + ' 字节）: ' + f + ' 可用 --max-bytes 调大');
    process.exit(2);
  }
  totalBytes += size;
}
if (totalBytes > 1024 * 1024 * 1024) { console.error('总体积超过 1 GB，拆分后再处理'); process.exit(2); }

const perFile = st.isDirectory();
const parsed = [];
const chunkList = [];
const perFileRoutes = [];
const noiseAll = { tocBlocksRemoved: 0, copyrightBlocksRemoved: 0, copyrightLinesRemoved: 0, repeatedLinesRemoved: 0, bulletSymbolsRestored: 0, items: [] };
let totalWords = 0;
let blockCount = 0;
let allText = '';
for (const f of files) {
  let r;
  try { r = parseOne(f); }
  catch (e) { console.error('解析失败 ' + f + ': ' + e.message); if (process.env.EXTRACT_DEBUG) console.error(e.stack); process.exit(2); }
  // 路径只用于显示：相对 cwd 的路径在目录外会变成一串 ../..，那就只给文件名
  const rel = relative(process.cwd(), f);
  const shown = (rel && !rel.startsWith('..')) ? rel : basename(f);
  parsed.push({
    path: shown,
    format: r.format,
    bytes: statSync(f).size,
    blocks: r.blocks.length,
    via: r.via || null,
    encoding: r.encoding || null,
    mojibake: r.mojibake || false,
    suspicious: r.suspicious || false,
    builtinChars: r.builtinChars === undefined ? null : r.builtinChars,
    pages: r.pages === undefined ? null : r.pages,
    scannedLikely: r.scannedLikely || false,
    ocrAssist: r.ocrAssist || null,
    chunkVia: r.chunkVia ? {
      via: r.chunkVia.via, chapters: r.chunkVia.blocks.length,
      headerFamilies: r.chunkVia.families, titlePageAnchors: r.chunkVia.anchors, pages: r.chunkVia.pages
    } : null
  });
  const cl = cleanBlocks(r.blocks, { keepToc });
  const bodyText = cl.blocks.map((b) => (b.title || '') + ' ' + (b.text || '')).join('\n');
  const fileWords = countWords(bodyText);
  const fileHeadings = cl.blocks.filter((b) => b.title).map((b) => b.title);
  const ACCEPT_ONE = /验收|完成标准|通过标准|合格标准|判定标准|验收条件|验收方法|验收标准|交付标准|完成条件|检查清单|核对表|核对项|\bacceptance criteria\b|\bdefinition of done\b|\bcompletion criteria\b|\bchecklist\b|\btest(?:ing)? criteria\b|\bquality standards?\b/gi;
  const fileBlockAccept = cl.blocks.map((b) => {
    const t = (b.title || '') + ' ' + (b.text || '');
    // 验收条件的「覆盖面」要按块统计：古籍工序书的完成标志是量化指标句，
    // 不算进块级计数，acceptSpread 永远是 0，A 类硬判据就永远不成立。
    return (t.match(ACCEPT_ONE) || []).length + (t.match(QUANT_METRIC_RE) || []).length;
  });
  totalWords += fileWords;
  blockCount += cl.blocks.length;
  allText += bodyText + '\n';
  // 逐文件各判一次路由：合集里各篇体量与类型都不一样，
  // 只看总和会把「三篇各 8000 字的长文」判成一本大部头。
  const fr = detectRoute(bodyText, fileHeadings, fileBlockAccept, fileWords);
  perFileRoutes.push({ file: shown, words: fileWords, route: fr.recommended, reason: fr.reason, confidence: fr.confidence, scoreGap: fr.scoreGap, topScore: fr.topScore, scores: fr.scores, signals: fr.signals });
  noiseAll.tocBlocksRemoved += cl.noise.tocBlocksRemoved;
  noiseAll.copyrightBlocksRemoved += cl.noise.copyrightBlocksRemoved;
  noiseAll.copyrightLinesRemoved += cl.noise.copyrightLinesRemoved;
  noiseAll.repeatedLinesRemoved += cl.noise.repeatedLinesRemoved;
  noiseAll.bulletSymbolsRestored += cl.noise.bulletSymbolsRestored;
  for (const it of cl.noise.items) noiseAll.items.push(Object.assign({ file: perFile ? basename(f) : null }, it));
  const { chunks: cf } = chunkBlocks(cl.blocks, { chunkWords: CHUNK_WORDS, minChunkWords: MIN_CHUNK_WORDS });
  const label = perFile ? basename(f) : null;
  for (const c of cf) chunkList.push(Object.assign({}, c, { file: label }));
}

const { flat, chunks } = buildOutput(chunkList);
const sourceText = flat.join('\n') + '\n';
const allHeadings = [];
const allBlockAccept = [];
for (const c of chunkList) {
  for (const b of c.blocks) {
    if (b.title) allHeadings.push(b.title);
    const bt = (b.title || '') + ' ' + (b.text || '');
    // 同上：块级验收计数要把量化指标句算进去，否则 acceptSpread 恒为 0。
    allBlockAccept.push((bt.match(/验收|完成标准|通过标准|合格标准|判定标准|验收条件|验收方法|验收标准|交付标准|完成条件|检查清单|核对表|核对项|\bacceptance criteria\b|\bdefinition of done\b|\bcompletion criteria\b|\bchecklist\b|\btest(?:ing)? criteria\b|\bquality standards?\b/gi)?.length || 0)
      + (bt.match(QUANT_METRIC_RE)?.length || 0));
  }
}
const route = detectRoute(allText, allHeadings, allBlockAccept, totalWords);
route.perFile = perFileRoutes;
if (perFileRoutes.length > 1) {
  // 多源合集：不能把各文件的编号层级加起来当整体特征——
  // 三篇各 8000 字的长文加起来会被当成一本有 20 处编号的手册。
  // 聚合路由取逐文件的多数票，理由写清每个文件各自被判成什么。
  const counts = {};
  for (const p of perFileRoutes) counts[p.route] = (counts[p.route] || 0) + 1;
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  route.recommended = sorted[0][0];
  route.reason = '多源合集：逐文件路由 ' + perFileRoutes.map((p) => p.file + '→' + p.route).join('，')
    + '；主体类型 ' + sorted[0][0] + '（' + sorted[0][1] + '/' + perFileRoutes.length + ' 份）';
  // 多源的置信度按**逐文件投票的集中度**重算，不能沿用聚合路由的置信度：
  // 全部文件一致 → high；打散 → low，交给 Agent 逐份看。
  const agree = sorted[0][1];
  const fileConf = agree === perFileRoutes.length ? 'high' : (agree >= perFileRoutes.length * 0.7 ? 'medium' : 'low');
  route.confidence = fileConf;
  route.scoreGap = agree === perFileRoutes.length ? null : perFileRoutes.length - agree;
  route.topScore = null;
  route.reason += '。多源置信度 ' + fileConf
    + '（' + agree + '/' + perFileRoutes.length + ' 份同向）'
    + (fileConf === 'low' ? '：类型打散，务必读前 2 个章节切片后自行裁决，不要盲从多数票' : '');
}

mkdirSync(outDir, { recursive: true });
mkdirSync(chunksDir, { recursive: true });
writeFileSync(sourceOut, sourceText, 'utf8');
for (const c of chunks) {
  writeFileSync(join(chunksDir, c.id + '.md'), c.own.join('\n').replace(/\n+$/, '') + '\n', 'utf8');
}

const manifest = {
  tool: 'extract-text.mjs',
  version: 4,
  skillVersion: readSkillVersion(),
  dependencies: 'none (Node.js builtins only)',
  inputs: parsed.length === 1 ? parsed[0] : { files: parsed },
  formats: [...new Set(parsed.map((p) => p.format))],
  stats: {
    chars: sourceText.length,
    words: countWords(sourceText),
    cjk: countCjk(sourceText),
    lines: sourceText.split('\n').length,
    blocks: blockCount,
    chunks: chunks.length,
    inputWords: totalWords,
    inputBytes: totalBytes,
  },
  route,
  ocrAssist: parsed.map((p) => p.ocrAssist).filter(Boolean),
  outline: chunks.map((c) => ({
    id: c.id, title: c.title, headingPath: c.headingPath, file: c.file,
    level: c.level, startLine: c.startLine, endLine: c.endLine, words: c.words,
  })),
  chunks: chunks.map((c) => ({
    id: c.id, title: c.title, headingPath: c.headingPath, file: c.file,
    level: c.level, startLine: c.startLine, endLine: c.endLine, words: c.words,
    slice: 'chunks/' + c.id + '.md',
  })),
  noise: noiseAll,
};
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
if (legacyJson) writeFileSync(resolve(legacyJson), JSON.stringify(manifest, null, 2), 'utf8');

if (indexOut) {
  writeFileSync(resolve(indexOut), JSON.stringify({
    source: 'source.txt',
    generatedFrom: 'auto',
    modules: chunks.map((c) => ({
      key: c.id, title: c.title, headingPath: c.headingPath,
      start: c.startLine, end: c.endLine, count: Math.max(1, c.endLine - c.startLine + 1), clausePrefix: null,
    })),
  }, null, 2), 'utf8');
}

console.log('写出 ' + manifestPath + ' / ' + sourceOut + ' / ' + chunksDir);
console.log('formats=' + manifest.formats.join(',') + '  chars=' + manifest.stats.chars + '  words=' + manifest.stats.words + '  cjk=' + manifest.stats.cjk + '  chunks=' + chunks.length);
console.log('推荐蒸馏路由: ' + route.recommended + '  —— ' + route.reason);
if (noiseAll.items.length) console.log('噪音移除: ' + noiseAll.items.map((i) => i.kind + '×' + (i.blocks || i.lines || i.count)).join(', '));
for (const p of parsed) {
  const flags = [];
  if (p.via) flags.push('pdf:' + p.via);
  if (p.encoding && p.encoding !== 'utf-8') flags.push('enc:' + p.encoding);
  if (p.suspicious) flags.push('⚠ 文字层可能是 CID 编码，内置提取可能失真');
  if (flags.length) console.log('  ' + p.path + '  [' + flags.join('  ') + ']');
}
// 扫描版 PDF：不是硬熔断，而是把「本机能不能补 OCR」讲清楚。
for (const p of parsed) {
  if (!p.ocrAssist) continue;
  const a = p.ocrAssist;
  console.log('');
  console.log('⚠ 扫描版 PDF（' + p.pages + ' 页，有效文字近乎为零）: ' + p.path);
  if (a.canOcr) {
    console.log('  本机已具备 OCR 工具，可直接执行以下命令补出文字层：');
    for (const c of a.commands) console.log('    ' + c);
    console.log('  语言包: ' + a.suggestedLanguages + '（' + a.languageHint + '）');
  } else {
    console.log('  本机未探测到 Tesseract / pdftoppm / python，无法自动 OCR。');
    console.log('  → 请先在外部把该 PDF 转成带文字层的版本，再重新运行 extract-text.mjs；');
    console.log('    切勿拿空文件往下走（下游会基于零字文本生成看似完整的产物）。');
  }
}
for (const c of chunks.slice(0, 12)) console.log('  ' + c.id + '  L' + c.startLine + '-' + c.endLine + '  ' + (c.title || '(无标题)').slice(0, 52));
if (chunks.length > 12) console.log('  … 还有 ' + (chunks.length - 12) + ' 块');
