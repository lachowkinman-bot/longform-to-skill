#!/usr/bin/env node
// license-scan.mjs — 检查产物技能里有没有把受版权保护的原文原样打包进去，以及该附的署名有没有附。
// 0 依赖，只用 Node 内建模块。
//
// 为什么需要它：B 类（技术规范）产物「必须配检索器」，最自然的做法就是把原文
// 当作检索语料放进 references/。但不同原文的许可条款不一样，不能一刀切：
//
//   许可类型 A｜禁止复制（默认）
//     受保护且未授予复制许可 → 产物只能含重写内容，逐字重合不得超过阈值。
//   许可类型 B｜允许复制，但须附版权声明与许可段落
//     例：RFC 2616 的条款明确写着「derivative works that ... assist in its
//     implementation may be prepared, copied, published and distributed, in whole
//     or in part, without restriction of any kind, provided that the above
//     copyright notice and this paragraph are included on all such copies」。
//     这时逐字收录是被许可的，但**署名必须出现在衍生作品里**，也就是产物自己的
//     SKILL.md，不能只埋在 source.txt 内部。
//
// 用法:
//   node license-scan.mjs --original <原始正文> --target <产物目录或文件>
//                           [--max-ratio 0.05] [--min-len 40]
//                           [--allow-copy] [--notice "Copyright (C) ..."]
//                           [--permission "may be copied and furnished to others"]
//
// 退出码: 0 通过 / 1 检出问题 / 2 参数或输入有问题
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const originalPath = opt('--original', null);
const targetPath = opt('--target', null);
const MAX_RATIO = parseFloat(opt('--max-ratio', '0.05'));
const MIN_LEN = parseInt(opt('--min-len', '40'), 10);
const ALLOW_COPY = args.includes('--allow-copy');
const NOTICE = opt('--notice', 'Copyright');
const PERMISSION = opt('--permission', null);

if (!originalPath || !targetPath) {
  console.error('用法: node license-scan.mjs --original <原始正文> --target <产物目录或文件> [--max-ratio 0.05] [--allow-copy] [--notice "..."] [--permission "..."]');
  process.exit(2);
}
for (const p of [originalPath, targetPath]) {
  if (!existsSync(resolve(p))) { console.error('路径不存在: ' + p); process.exit(2); }
}

function substantive(text) {
  return text.split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= MIN_LEN && /[\p{L}\p{N}]/u.test(l) && !/^[-=|\s*#]+$/.test(l));
}
function collect(p) {
  const st = statSync(resolve(p));
  if (st.isFile()) return [{ path: p, text: readFileSync(resolve(p), 'utf8') }];
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const q = join(d, e.name);
      if (e.isDirectory()) walk(q);
      else if (['.md', '.txt', '.json'].includes(extname(e.name).toLowerCase())) {
        out.push({ path: q, text: readFileSync(q, 'utf8') });
      }
    }
  };
  walk(resolve(p));
  return out;
}
const flat = (t) => t.split().join(' ');

const origSet = new Set(substantive(readFileSync(resolve(originalPath), 'utf8')));
const files = collect(targetPath);

let totalSubstantive = 0;
let verbatim = 0;
const offenders = [];
for (const f of files) {
  const lines = substantive(f.text);
  totalSubstantive += lines.length;
  let n = 0;
  const samples = [];
  for (const l of lines) {
    if (origSet.has(l)) {
      n++;
      if (samples.length < 2) samples.push(l);
    }
  }
  verbatim += n;
  if (n > 0) offenders.push({ file: f.path, count: n, of: lines.length, samples });
}

const ratio = totalSubstantive ? verbatim / totalSubstantive : 0;
console.log('原始正文实质行: ' + origSet.size);
console.log('产物实质行: ' + totalSubstantive + '，其中与原文逐字相同: ' + verbatim + '（' + (ratio * 100).toFixed(1) + '%）');
for (const o of offenders) {
  console.log('  ' + o.file + '  ' + o.count + '/' + o.of + ' 行逐字相同');
  for (const s of o.samples) console.log('      「' + s.slice(0, 88) + '」');
}

// 署名检查：必须在产物自己的文本里（不是只埋在抄进来的原文里）
const targetFlat = flat(files.map((f) => f.text).join('\n'));
const hasNotice = targetFlat.includes(NOTICE);
const hasPermission = PERMISSION ? targetFlat.includes(PERMISSION) : true;
const attributionOk = hasNotice && hasPermission;

if (ratio > MAX_RATIO) {
  console.log('---');
  if (!ALLOW_COPY) {
    console.log('FAIL  产物里 ' + (ratio * 100).toFixed(1) + '% 的实质行与原文逐字相同，超过上限 ' + (MAX_RATIO * 100).toFixed(1) + '%');
    console.log('原文受版权保护且未授予复制许可时，产物只能包含**重写后**的内容：抽结构与判断规则、保留条款号与关键约束值，措辞用自己的话。');
    console.log('检索器要检索的是产物自己的知识库，不是原文。');
    process.exit(1);
  }
  if (!attributionOk) {
    console.log('FAIL  原文的许可允许复制，但产物缺少应附的署名：');
    if (!hasNotice) console.log('  缺版权声明（找：' + NOTICE + '）');
    if (!hasPermission) console.log('  缺许可段落（找：' + PERMISSION + '）');
    console.log('许可条款要求「该版权声明与许可段落须包含在所有副本与衍生作品中」——衍生作品就是产物技能本身，');
    console.log('不能只把声明埋在抄进来的原文里。');
    process.exit(1);
  }
  console.log('PASS  逐字收录 ' + (ratio * 100).toFixed(1) + '%（超过阈值），但原文许可允许复制，且版权声明与许可段落已附在产物中');
  process.exit(0);
}

console.log('---');
console.log('PASS  未检出原文搬运（逐字重合 ' + (ratio * 100).toFixed(1) + '% ≤ ' + (MAX_RATIO * 100).toFixed(1) + '%）');
process.exit(0);
