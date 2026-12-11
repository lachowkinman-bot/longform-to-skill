#!/usr/bin/env node
// ground-check.mjs — 防编造闸门（词法层）。检查每条 claim 的断言词是否真的出现在它声明的原文行区间里。
// 想法来自 virgiliojr94/book-to-skill (MIT) 的 fidelity gate，本实现为原创重写，只用 Node 内置模块。
//
// 用法:
//   node ground-check.mjs --source <txt> --grounding <json> [--slack N]
//                          [--manifest <source.json>] [--sample N] [--strict-sample]
//
// --manifest 传入抽取器产出的清单后，闸门额外做两件事：
//   1) 跨度对齐检查：每条 span 必须落在清单的某个分块上，不能横切任意边界
//   2) 覆盖度检查：长书（分块 > 20）时，断言必须散布在足够多的分块上，
//      否则「14 条断言全在第 1 章」也会显示成 PASS
// --sample N 从清单里确定性地抽 N 个分块（等距），报告抽样覆盖；
//   配合 --strict-sample 时，抽样里没有断言的分块会报出来。
//
// 退出码: 0 全部落地 / 1 有发现 / 2 输入有问题
import { readFileSync, lstatSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const has = (k) => args.includes(k);
const srcPath = opt('--source');
const gPath = opt('--grounding');
const manifestPath = opt('--manifest');
const slack = parseInt(opt('--slack') || '0', 10);
const MIN_COVERAGE = parseFloat(opt('--min-coverage') || '0.3');
const sampleN = parseInt(opt('--sample') || '0', 10);
if (!srcPath || !gPath) {
  console.error('用法: node ground-check.mjs --source <txt> --grounding <json> [--slack N] [--manifest <json>] [--sample N] [--strict-sample]');
  process.exit(2);
}

for (const p of [srcPath, gPath, manifestPath].filter(Boolean)) {
  const abs = resolve(p);
  if (lstatSync(abs).isSymbolicLink()) { console.error('拒绝符号链接输入: ' + abs); process.exit(2); }
}

const norm = (s) => s
  .toLowerCase()
  .replace(/[\u2018\u2019\u02bc\u0060\u00b4]/g, "'")
  .replace(/[\u201c\u201d]/g, '"')
  .replace(/-\n\s*/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const srcLines = readFileSync(resolve(srcPath), 'utf8').split('\n');
const fullNorm = norm(srcLines.join('\n'));
let g;
try { g = JSON.parse(readFileSync(resolve(gPath), 'utf8')); }
catch (e) { console.error('grounding JSON 解析失败: ' + e.message); process.exit(2); }

let chunks = null;
if (manifestPath) {
  try {
    const m = JSON.parse(readFileSync(resolve(manifestPath), 'utf8'));
    chunks = Array.isArray(m.chunks) ? m.chunks : null;
    if (!chunks || !chunks.length) { console.error('清单里没有 chunks: ' + manifestPath); process.exit(2); }
  } catch (e) { console.error('清单 JSON 解析失败: ' + e.message); process.exit(2); }
}

const spans = g.spans || {};
const claims = g.claims || [];
if (!Object.keys(spans).length || !claims.length) { console.error('grounding 需要非空的 spans 和 claims'); process.exit(2); }

const spanText = {};
for (const [id, s] of Object.entries(spans)) {
  const a = Math.max(1, s.start - slack);
  const b = Math.min(srcLines.length, s.end + slack);
  spanText[id] = norm(srcLines.slice(a - 1, b).join('\n'));
}

// 跨度必须**完全落在单个 chunk 内**。
// 旧实现只要求「与任一 chunk 有重叠」，横切两章的 span 照样通过——
// 闸门名��检查跨度对齐，实际管不住；分块数与断言数对不上时没人会发现。
const chunksOfSpan = (sp) => {
  if (!chunks) return [];
  return chunks.filter((c) => sp.start >= c.startLine && sp.end <= c.endLine);
};

const findings = [];
let checked = 0;
const touched = new Set();

for (const c of claims) {
  if (!c.span || !spans[c.span]) { findings.push({ id: c.id, type: 'BAD_SPAN', msg: 'claim 指向不存在的 span: ' + c.span }); continue; }
  if (!Array.isArray(c.terms) || c.terms.length === 0) { findings.push({ id: c.id, type: 'NO_TERMS', msg: 'claim 没有 terms，永远不会被检查' }); continue; }
  checked++;
  const sp = spans[c.span];
  const hit = c.terms.some((t) => spanText[c.span].includes(norm(t)));
  if (hit) {
    for (const ch of chunksOfSpan(sp)) touched.add(ch.id);
    continue;
  }
  const elsewhere = Object.keys(spans).filter((id) => spanText[id].includes(norm(c.terms[0])));
  const anywhere = fullNorm.includes(norm(c.terms[0]));
  if (elsewhere.length) findings.push({ id: c.id, type: 'WRONG_SPAN', msg: '声明在 ' + c.span + '，但断言词只出现在 ' + elsewhere.join(', ') + '：' + c.claim });
  else if (anywhere) findings.push({ id: c.id, type: 'OUTSIDE_SPANS', msg: '断言词在全文出现但不在任何已声明区间：' + c.claim });
  else findings.push({ id: c.id, type: 'UNFOUND', msg: '断言词在原文里完全找不到：' + c.claim });
}

// 跨度对齐：span 必须落在某个分块上
if (chunks) {
  for (const [id, s] of Object.entries(spans)) {
    if (!chunksOfSpan(s).length) {
      findings.push({ id, type: 'SPAN_NOT_CHUNKED', msg: 'span L' + s.start + '-' + s.end + ' 不落在任何分块上，区间边界是手画的' });
    }
  }
}

// 单块过大 = 标题识别多半出错了。这是「分块数」门槛抓不到的一类事故：
// 一本被切错的书只有几块，反而逃过了覆盖度检查。
if (chunks) {
  for (const c of chunks) {
    const w = c.words || 0;
    if (w > 25000) findings.push({
      id: c.id, type: 'CHUNK_TOO_LARGE',
      msg: '这一块有 ' + w + ' 词，明显过大——多半是某个标题行识别错了（正文里以编号开头的句子被当成标题），把后续正文全吞进来了',
    });
  }
}

// 覆盖度：长书里断言必须散布
let coverage = null;
if (chunks && chunks.length > 20) {
  const ratio = touched.size / chunks.length;
  coverage = { touched: touched.size, total: chunks.length, ratio };
  if (ratio < MIN_COVERAGE) {
    findings.push({
      id: 'coverage', type: 'LOW_COVERAGE',
      msg: '断言只落在 ' + touched.size + '/' + chunks.length + ' 个分块上（' + (ratio * 100).toFixed(0) + '%），'
        + '长书的断言不能全挤在一章里——要么补登记，要么这个跨度划得太宽'
        + '（阈值可用 --min-coverage 调整）',
    });
  }
}

// 确定性抽样
let sampled = null;
if (chunks && sampleN > 0) {
  const step = Math.max(1, Math.floor(chunks.length / sampleN));
  const picked = [];
  for (let i = 0; i < chunks.length && picked.length < sampleN; i += step) picked.push(chunks[i]);
  const uncovered = picked.filter((c) => !touched.has(c.id));
  sampled = { picked: picked.map((c) => ({ id: c.id, title: c.title, start: c.startLine, end: c.endLine })), uncovered: uncovered.map((c) => c.id) };
  if (has('--strict-sample') && uncovered.length) {
    findings.push({
      id: 'sample', type: 'SAMPLE_MISSED',
      msg: '抽样到的 ' + uncovered.length + ' 个分块没有对应断言: ' + uncovered.join(', '),
    });
  }
}

for (const x of findings) console.log('ERROR  ' + x.type + '  ' + x.id + '  ' + x.msg);
console.log('---');
if (chunks) {
  console.log('分块 ' + chunks.length + '  断言覆盖 ' + touched.size + ' 块'
    + (coverage ? '（' + (coverage.ratio * 100).toFixed(0) + '%）' : '')
    + (sampled ? '  抽样 ' + sampled.picked.length + ' 块（未命中 ' + sampled.uncovered.length + '）' : ''));
  for (const c of chunks) {
    console.log('  ' + (touched.has(c.id) ? '[x]' : '[ ]') + ' ' + c.id + '  L' + c.startLine + '-' + c.endLine + '  ' + (c.title || '').slice(0, 48));
  }
}
console.log((findings.length === 0 ? 'PASS' : 'FAIL') + '  claims=' + claims.length + ' checked=' + checked + ' spans=' + Object.keys(spans).length + ' slack=' + slack + ' findings=' + findings.length);
console.log('注意：这是词法闸门。否定句、换词改写、跨页借用都会漏判或误判；claims 由写技能的人自己登记，没登记的断言不会被检查。');
process.exit(findings.length === 0 ? 0 : 1);
