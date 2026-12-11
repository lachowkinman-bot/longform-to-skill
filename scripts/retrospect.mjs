#!/usr/bin/env node
// retrospect.mjs — 实战复盘与自我进化引擎（Continuous Retrospective & Evolution Engine）
//
// 子命令：
//   record <target-skill-dir> [--manifest <file>] [--adjudicated-route A|B|C|D|E|F] [--note <文字>]...
//       读取本次转化的中间报告（extract-text 统计 / lint 结果 / evals/benchmark.json 胜率与失败断言），
//       提炼成一条标准 JSON 记录，追加进 evolution/telemetry.jsonl。
//   distill-case <target-skill-dir> [...]
//       出现「低置信度路由」「章节切分异常」「A/B 未达标断言」时，抽取**脱敏后的结构特征样本**
//       （不存受版权保护的长篇原文，只留结构骨架与测试断言），追加进 evolution/regression-fixtures.json，
//       纳入未来 run-benchmark.mjs 的必测回归题库。
//   propose [--min-count <n>]
//       扫描 telemetry.jsonl，聚合高频失败模式，生成 evolution/NEXT-PATCH-PROPOSAL.md。
//   apply --patch <patch.json>
//       用户确认后应用补丁：先备份 → 写入 → lint + benchmark 门禁 → 任一失败立即从备份回滚。
//
// 退出码：0 成功 / 1 失败（门禁未过且已回滚） / 2 输入有问题
//
// V8.1 可移植性铁律：
//   1) SKILL_ROOT 用 fileURLToPath(new URL('..', import.meta.url)) 绝对锚定，绝不依赖 process.cwd()；
//   2) evolution/ 与记忆文件缺失时自动初始化干净副本（分发包不必携带历史遥测日志）；
//   3) 安装目录只读时把记忆区降级到 ~/.longform-to-skill/evolution，绝不中断用户的书籍转化主流程；
//   4) 改核心文件前备份到 evolution/backups/<timestamp>/，门禁失败立即回滚，目标机技能永远可用。
import {
  existsSync, readFileSync, writeFileSync, mkdirSync, appendFileSync,
  readdirSync, copyFileSync, accessSync, constants as FS_CONST,
  openSync, closeSync, unlinkSync
} from 'node:fs';
import { join, resolve, dirname, basename, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

// ---------- 绝对锚定：技能根目录永远从脚本自身位置推出来 ----------
const SKILL_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const LINT = join(SKILL_ROOT, 'scripts', 'lint-skill.mjs');
const BENCH = join(SKILL_ROOT, 'scripts', 'run-benchmark.mjs');

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const optAll = (k) => {
  const out = [];
  for (let i = 0; i < args.length; i++) if (args[i] === k && args[i + 1]) out.push(args[i + 1]);
  return out;
};
const has = (k) => args.includes(k);

function fail(msg, code) { console.error(msg); process.exit(code === undefined ? 2 : code); }

// ---------- 小工具 ----------
function nowIso() { return new Date().toISOString(); }
function stampId() { return nowIso().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-'); }
function sha256Of(p) { return createHash('sha256').update(readFileSync(p)).digest('hex'); }
function readJson(p) { try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { return null; } }
function writeJson(p, obj) { writeFileSync(p, JSON.stringify(obj, null, 2) + '\n', 'utf8'); }

function runNode(script, argv) {
  try {
    const out = execFileSync(process.execPath, [script].concat(argv), {
      encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe']
    });
    return { code: 0, out: out || '', err: '' };
  } catch (e) {
    return {
      code: typeof e.status === 'number' ? e.status : 1,
      out: (e.stdout || '').toString(),
      err: (e.stderr || e.message || '').toString()
    };
  }
}

// ---------- 进化记忆区：自动初始化 + 只读降级 ----------
function probeWritable(dir) {
  const probe = join(dir, '.write-probe-' + process.pid);
  let fd = null;
  try {
    fd = openSync(probe, 'a');
    return true;
  } catch (e) {
    return false;
  } finally {
    if (fd !== null) { try { closeSync(fd); } catch (e) { /* 忽略 */ } }
    try { unlinkSync(probe); } catch (e) { /* 忽略 */ }
  }
}

function evolutionHome() {
  return {
    preferred: join(SKILL_ROOT, 'evolution'),
    fallback: join(homedir(), '.longform-to-skill', 'evolution')
  };
}

// 每次运行都检查记忆区是否齐全：目录、遥测日志、回归题库、变更日志。
// 缺失就自动建立干净的初始文件——分发时不必附带历史私人遥测日志。
function ensureEvolution() {
  const { preferred, fallback } = evolutionHome();
  const candidates = [];
  candidates.push({ dir: preferred, mode: 'skill', reason: '' });
  candidates.push({ dir: fallback, mode: 'home', reason: '安装目录不可写（或不存在可写路径）' });

  const tried = [];
  for (const c of candidates) {
    try {
      mkdirSync(c.dir, { recursive: true });
      if (!probeWritable(c.dir)) throw new Error('目录不可写');
      const t = join(c.dir, 'telemetry.jsonl');
      if (!existsSync(t)) writeFileSync(t, '', 'utf8');
      const r = join(c.dir, 'regression-fixtures.json');
      if (!existsSync(r)) {
        writeJson(r, { schema: 'regression-fixtures/1', generatedAt: nowIso(), cases: [] });
      }
      const g = join(c.dir, 'CHANGELOG.md');
      if (!existsSync(g)) {
        writeFileSync(g, '# 进化变更日志\n\n> 由 scripts/retrospect.mjs 维护。补丁通过 lint + benchmark 门禁后才追加记录。\n', 'utf8');
      }
      return { dir: c.dir, mode: c.mode, fallback: c.mode !== 'skill', reason: c.reason, tried };
    } catch (e) {
      tried.push(c.dir + ' → ' + (e && e.message ? e.message : String(e)));
    }
  }
  throw new Error('无法初始化进化记忆区（已尝试：\n' + tried.join('\n') + '）');
}

function evolutionNotice(evo) {
  if (evo.mode === 'skill') return '进化记忆区：' + evo.dir;
  return '进化记忆区：' + evo.dir + '\n  ⚠ 安装目录不可写，已降级到用户家目录（' + evo.reason + '）';
}

// ---------- 读取中间报告 ----------
function findManifests(targetDir, explicit) {
  const out = [];
  const push = (p) => { if (p && existsSync(p)) out.push(resolve(p)); };
  // 显式指定 manifest 时**只用它**，不再自动发现其它分卷——
  // 否则「单独复盘某一卷」会被同目录下的其它卷污染。
  if (explicit) { push(explicit); return out; }
  const base = resolve(targetDir);
  const roots = [base, dirname(base), dirname(dirname(base))];
  for (const d of roots) {
    push(join(d, '_extracted', 'manifest.json'));
    const ex = join(d, '_extracted');
    if (!existsSync(ex)) continue;
    for (const e of readdirSync(ex, { withFileTypes: true })) {
      if (e.isDirectory()) push(join(ex, e.name, 'manifest.json'));
    }
  }
  const seen = new Set();
  return out.filter((p) => { if (seen.has(p)) return false; seen.add(p); return true; });
}

// 分卷名取 manifest 所在目录名（_extracted/vol3/manifest.json → vol3），
// 直接放在 _extracted/ 下的叫 extracted。
function partName(manifestPath) {
  const dir = dirname(manifestPath);
  const base = basename(dir);
  return base === 'extracted' ? 'extracted' : base;
}
function loadParts(targetDir, explicit) {
  const paths = findManifests(targetDir, explicit);
  return paths.map((p) => {
    const m = readJson(p);
    return { part: partName(p), path: p, manifest: m };
  }).filter((p) => p.manifest);
}

function readLint(targetDir) {
  const r = runNode(LINT, [targetDir]);
  const m = /PASS\s+errors=(\d+)\s+warnings=(\d+)\s+lines=(\d+)/.exec(r.out + r.err);
  const f = /FAIL\s+errors=(\d+)\s+warnings=(\d+)\s+lines=(\d+)/.exec(r.out + r.err);
  const g = m || f;
  return {
    ok: r.code === 0,
    errors: g ? Number(g[1]) : null,
    warnings: g ? Number(g[2]) : null,
    lines: g ? Number(g[3]) : null,
    detail: (r.out + r.err).trim().split('\n').slice(-1)[0] || ''
  };
}

function readAb(targetDir) {
  const bench = readJson(join(targetDir, 'evals', 'benchmark.json'));
  const grades = readJson(join(targetDir, 'evals', 'grades.json'));
  // with_skill 未达标 = 技能缺陷；baseline 未达标 = 技能确实带来了价值的证据。
  // 两者混在一起会把「技能好使」误报成「技能有毛病」——这是复盘引擎最容易犯的错：
  // 基准组本来就该答错，它答对才说明技能没价值。
  const failed = [];
  const baselineGaps = [];
  if (grades && Array.isArray(grades.tasks)) {
    for (const t of grades.tasks) {
      const groups = t.groups || {};
      for (const gname of Object.keys(groups)) {
        const res = groups[gname] && groups[gname].results;
        if (!Array.isArray(res)) continue;
        for (const a of res) {
          if (a.passed === false) {
            const rec = {
              task: t.id, group: gname, type: a.type || 'unknown',
              note: String(a.note || '').slice(0, 160),
              detail: String(a.detail || '').slice(0, 240)
            };
            if (gname === 'baseline') baselineGaps.push(rec);
            else failed.push(rec);
          }
        }
      }
    }
  }
  // 产物必须持续满足的断言类型（来自 evals.json 的断言定义，与本次是否达标无关）
  const assertionTypes = [];
  const evals = readJson(join(targetDir, 'evals', 'evals.json'));
  if (evals && Array.isArray(evals.tasks)) {
    for (const t of evals.tasks) {
      for (const a of (t.assertions || [])) {
        const type = a.type || 'unknown';
        if (assertionTypes.indexOf(type) < 0) assertionTypes.push(type);
      }
    }
  }
  return {
    benchmark: bench,
    failedAssertions: failed,
    baselineGaps: baselineGaps,
    assertionTypes: assertionTypes,
    withSkillPassRate: bench && bench.assertion ? bench.assertion.with_skill.pass_rate : null,
    baselinePassRate: bench && bench.assertion ? bench.assertion.baseline.pass_rate : null,
    passRateDelta: bench ? bench.pass_rate_delta : null,
    winRate: bench && bench.blind ? bench.blind.win_rate : null,
    relativeGain: bench && bench.blind ? bench.blind.relative_gain : null,
    redundancyWarning: bench ? !!bench.redundancy_warning : null,
    triggerRecall: bench && bench.trigger && bench.trigger.with_skill ? bench.trigger.with_skill.recall : null,
    falseTrigger: bench && bench.trigger && bench.trigger.with_skill ? bench.trigger.with_skill.false_trigger : null
  };
}

// ---------- 失败信号识别 ----------
const TINY_CHUNK_WORDS = 300;   // 小于此体量的块视为碎块
const TINY_CHUNK_RATIO = 0.15;

function detectFailures(parts, ab, adjudicatedRoute) {
  const failures = [];
  const routes = [];
  for (const p of parts) {
    const m = p.manifest;
    if (!m || !m.route) continue;
    routes.push({ part: p.part, route: m.route.recommended, confidence: m.route.confidence, gap: m.route.scoreGap });
  }
  const distinct = [...new Set(routes.map((r) => r.route))];

  if (distinct.length > 1) {
    failures.push({
      kind: 'route-split-mismatch', count: routes.length,
      detail: '同一套作品的不同分卷被判成不同类型：' + routes.map((r) => r.part + '=' + r.route + '(' + r.confidence + ')').join('、')
    });
  }
  if (adjudicatedRoute) {
    const wrong = routes.filter((r) => r.route !== adjudicatedRoute);
    if (wrong.length) {
      failures.push({
        kind: 'route-adjudicated-differs', count: wrong.length,
        detail: '抽取器建议 ' + wrong.map((r) => r.part + '=' + r.route).join('、') + '，人工裁决为 ' + adjudicatedRoute
      });
    }
  }
  const lowConf = routes.filter((r) => r.confidence === 'low');
  if (lowConf.length) {
    failures.push({
      kind: 'route-low-confidence', count: lowConf.length,
      detail: lowConf.map((r) => r.part + '=' + r.route).join('、') + ' 置信度为 low，需人工裁决'
    });
  }

  // 章节切分异常：碎块过多 / 走了非常规切分路径 / 章号不连续
  let totalChunks = 0, tinyChunks = 0;
  const vias = new Set();
  for (const p of parts) {
    const m = p.manifest;
    if (!m || !Array.isArray(m.chunks)) continue;
    totalChunks += m.chunks.length;
    for (const c of m.chunks) if ((c.words || 0) < TINY_CHUNK_WORDS) tinyChunks++;
    // chunkVia 挂在 manifest.inputs[]（每个输入文件一层），不在顶层。
    // 旧版 manifest 的 inputs 是单个对象，新版才是数组——两种形状都要认。
    const inputs = Array.isArray(m.inputs) ? m.inputs : (m.inputs ? [m.inputs] : []);
    for (const inp of inputs) {
      if (inp && inp.chunkVia && inp.chunkVia.via) vias.add(inp.chunkVia.via);
    }
    if (m.chunkVia && m.chunkVia.via) vias.add(m.chunkVia.via);
  }
  const tinyRatio = totalChunks ? tinyChunks / totalChunks : 0;
  if (totalChunks && tinyRatio > TINY_CHUNK_RATIO) {
    failures.push({
      kind: 'chunk-split-anomaly', count: tinyChunks,
      detail: '碎块率 ' + Math.round(tinyRatio * 100) + '%（' + tinyChunks + '/' + totalChunks + ' 块小于 ' + TINY_CHUNK_WORDS + ' 词）'
    });
  }
  for (const v of vias) {
    if (v !== 'markdown-heading') {
      failures.push({
        kind: 'chunk-split-anomaly', count: 1,
        detail: '走了非常规切分路径：' + v + '（常规 Markdown 标题切分失效的信号）'
      });
    }
  }

  if (ab.failedAssertions.length) {
    const byType = {};
    for (const f of ab.failedAssertions) byType[f.type] = (byType[f.type] || 0) + 1;
    failures.push({
      kind: 'ab-assertion-fail', count: ab.failedAssertions.length,
      detail: '未达标断言 ' + ab.failedAssertions.length + ' 条（类型分布：' +
        Object.keys(byType).map((k) => k + '×' + byType[k]).join('、') + '）'
    });
  }
  if (ab.relativeGain !== null && ab.relativeGain < 15) {
    failures.push({
      kind: 'ab-low-gain', count: 1,
      detail: '相对增益仅 ' + ab.relativeGain + '%（< 15% 冗余预警线）'
    });
  }
  for (const p of parts) {
    const m = p.manifest;
    if (!m || !m.noise) continue;
    const n = m.noise;
    if (n.copyrightBlocksRemoved) {
      failures.push({
        kind: 'copyright-false-positive', count: n.copyrightBlocksRemoved,
        detail: p.part + ' 误删 ' + n.copyrightBlocksRemoved + ' 个版权块（版权页误杀正文）'
      });
    }
    if (n.tocBlocksRemoved) {
      // 正确识别并删除目录是**应有行为**，不是缺陷。
      // 真正的缺陷是目录边界判错、把正文一起吞掉——只有触到上限才说明这件事。
      if (n.tocOversizeWarning) {
        failures.push({
          kind: 'toc-oversize-warning', count: n.tocBlocksRemoved,
          detail: p.part + ' 目录移除触顶：' + n.tocOversizeWarning
        });
      }
    }
  }
  return { failures, routes, distinct, totalChunks, tinyChunks, tinyRatio, vias: [...vias] };
}

// 人工声明的额外失败信号：有些缺陷已经在更早的版本里修好了，
// 当前中间报告看不出痕迹，但**仍需要长期回归**——这类信号由调用方显式声明。
// 例：--signal chunk-split-anomaly --signal-detail "常规标题切分曾把整卷切碎"
function extraSignals() {
  const kinds = optAll('--signal');
  if (!kinds.length) return [];
  const detail = opt('--signal-detail', '（人工声明的历史缺陷，需要长期回归）');
  return kinds.map((k) => ({ kind: k, count: 1, detail: detail }));
}

// ---------- 结构特征提炼（脱敏：只留骨架，不留原文） ----------
const CH_TITLE_PATTERNS = [
  { re: /^第[一二三四五六七八九十百\d]+章/, label: '第X章' },
  { re: /^第[一二三四五六七八九十百\d]+部分/, label: '第X部分' },
  { re: /^第[一二三四五六七八九十百\d]+篇/, label: '第X篇' },
  { re: /^附录\s*[A-Z\d一二三四五六七八九十]/i, label: '附录X' },
  { re: /^第[一二三四五六七八九十百\d]+节/, label: '第X节' }
];
function titlePatterns(titles) {
  const set = new Set();
  for (const t of titles) {
    for (const p of CH_TITLE_PATTERNS) if (p.re.test(String(t).trim())) { set.add(p.label); break; }
  }
  return [...set];
}
function chapterNumbers(titles) {
  const nums = [];
  for (const t of titles) {
    const m = /^第([一二三四五六七八九十百\d]+)章/.exec(String(t).trim());
    if (m) nums.push(cnNum(m[1]));
  }
  return nums.filter((n) => n !== null);
}
function cnNum(s) {
  if (/^\d+$/.test(s)) return Number(s);
  const map = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  if (map[s]) return map[s];
  if (s.startsWith('十')) return 10 + (map[s[1]] || 0);
  if (s.endsWith('十')) return (map[s[0]] || 0) * 10;
  if (s.includes('十')) {
    const [a, b] = s.split('十');
    return (map[a] || 0) * 10 + (map[b] || 0);
  }
  return null;
}
function isConsecutive(nums) {
  if (nums.length < 2) return true;
  for (let i = 1; i < nums.length; i++) if (nums[i] !== nums[i - 1] + 1) return false;
  return true;
}

// 脱敏闸门：回归样本里不允许出现长段原文。超过阈值的字符串一律拒绝入库。
const MAX_FIELD_CHARS = 200;
function assertDesensitized(obj, path) {
  const walk = (v, p) => {
    if (typeof v === 'string') {
      if (v.length > MAX_FIELD_CHARS) {
        throw new Error('回归样本含疑似原文的长字符串（' + p + '，' + v.length + ' 字符）：回归题库只允许结构骨架与断言');
      }
      return;
    }
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, p + '[' + i + ']')); return; }
    if (v && typeof v === 'object') { for (const k of Object.keys(v)) walk(v[k], p + '.' + k); }
  };
  walk(obj, path || 'case');
}

// ---------- record ----------
function cmdRecord(targetDir) {
  const evo = ensureEvolution();
  const target = resolve(targetDir);
  if (!existsSync(target)) fail('目标技能目录不存在: ' + target);

  const parts = loadParts(target, opt('--manifest', null));
  if (!parts.length) fail('找不到任何 extract-text 的 manifest.json（可用 --manifest 指定）');

  const lint = readLint(target);
  const ab = readAb(target);
  const adjudicatedRoute = opt('--adjudicated-route', null);
  const det = detectFailures(parts, ab, adjudicatedRoute);
  const failures = det.failures.concat(extraSignals());

  let words = 0, cjk = 0, chunks = 0;
  for (const p of parts) {
    const s = p.manifest.stats || {};
    words += s.inputWords || s.words || 0;
    cjk += s.cjk || 0;
    chunks += (p.manifest.chunks || []).length;
  }

  const skillMd = join(target, 'SKILL.md');
  const skillVersion = existsSync(skillMd)
    ? (/metadata:[\s\S]*?version:\s*(\S+)/.exec(readFileSync(skillMd, 'utf8')) || [])[1] || null
    : null;

  const record = {
    schema: 'telemetry/1',
    id: 'tel-' + stampId() + '-' + Math.random().toString(36).slice(2, 7),
    timestamp: nowIso(),
    engine: 'retrospect/v8.1',
    skill: {
      name: (existsSync(skillMd) ? (/^name:\s*(\S+)/m.exec(readFileSync(skillMd, 'utf8')) || [])[1] : null) || basename(target),
      dir: target,
      version: skillVersion
    },
    source: {
      parts: parts.length,
      volumes: det.routes.map((r) => ({ part: r.part, route: r.route, confidence: r.confidence, gap: r.gap })),
      routeSet: det.distinct,
      routeConsensus: det.distinct.length <= 1,
      adjudicatedRoute: adjudicatedRoute || null
    },
    scale: { inputWords: words, cjk: cjk, chunks: chunks },
    extraction: {
      anomalies: det.failures.filter((f) => f.kind.indexOf('chunk') >= 0 || f.kind.indexOf('route') >= 0 || f.kind.indexOf('copyright') >= 0 || f.kind.indexOf('toc') >= 0).map((f) => f.kind),
      chunkVia: det.vias,
      tinyChunkRatio: Math.round(det.tinyRatio * 1000) / 1000,
      manifestVersions: [...new Set(parts.map((p) => (p.manifest.version !== undefined ? 'v' + p.manifest.version : '?')))],
      // 引擎年代：这条遥测是哪个版本的抽取器产出的。
      // 提案时要用它判断「这条缺陷是不是早就修好了」——
      // 遥测是当时的快照，不是当前状态。
      engineEra: [...new Set(parts.map((p) => p.manifest.skillVersion || (p.manifest.version !== undefined ? 'extractor-v' + p.manifest.version : 'unknown')))]
    },
    lint: lint,
    ab: {
      withSkillPassRate: ab.withSkillPassRate,
      baselinePassRate: ab.baselinePassRate,
      passRateDelta: ab.passRateDelta,
      winRate: ab.winRate,
      relativeGain: ab.relativeGain,
      redundancyWarning: ab.redundancyWarning,
      triggerRecall: ab.triggerRecall,
      falseTrigger: ab.falseTrigger,
      // 技能自己的失败（要修的）
      failedAssertions: ab.failedAssertions,
      // 基准组的失败（技能价值的证据，不进提案清单）
      baselineGaps: ab.baselineGaps,
      valueEvidence: {
        baselineMissed: ab.baselineGaps.length,
        withSkillMissed: ab.failedAssertions.length,
        note: '基准组答错才是技能的增量价值来源；把它当缺陷是复盘引擎最容易犯的错'
      }
    },
    failures: failures,
    notes: optAll('--note')
  };

  const p = join(evo.dir, 'telemetry.jsonl');
  // 遥测是「一次转化的投影」，不是原始事件：分类逻辑改了，同一次转化要能重投影，
  // 否则新旧两套口径会把同一件事算两遍（--replace 按签名替换旧记录，不叠加）。
  const signature = record.skill.name + '|' + record.source.parts + '|' + record.scale.inputWords;
  record.signature = signature;
  if (has('--replace') && existsSync(p)) {
    const kept = [];
    for (const line of readFileSync(p, 'utf8').split('\n')) {
      const t = line.trim();
      if (!t) continue;
      const old = readJsonLine(t);
      // 旧记录没有 signature 字段（字段是后加的），按内容重算一次签名
      const oldSig = old && (old.signature ||
        ((old.skill && old.skill.name) + '|' + (old.source && old.source.parts) + '|' + (old.scale && old.scale.inputWords)));
      if (oldSig === signature) continue;
      kept.push(t);
    }
    writeFileSync(p, kept.join('\n') + (kept.length ? '\n' : ''), 'utf8');
  }
  appendFileSync(p, JSON.stringify(record) + '\n', 'utf8');

  console.log(evolutionNotice(evo));
  console.log('遥测已写入: ' + p);
  console.log('  技能     ' + record.skill.name + '  版本 ' + (record.skill.version || '未标注'));
  console.log('  分卷     ' + record.source.parts + ' 卷  路由 ' + (record.source.routeSet.join('/') || '—') +
    '  裁决 ' + (adjudicatedRoute || '未提供'));
  console.log('  体量     ' + words + ' 词（汉字 ' + cjk + '）  块 ' + chunks);
  console.log('  lint     ' + (lint.ok ? 'PASS' : 'FAIL') + '  errors=' + lint.errors + ' warnings=' + lint.warnings + ' lines=' + lint.lines);
  console.log('  A/B      Δ' + record.ab.passRateDelta + 'pp  胜率 ' + record.ab.winRate + '%  相对增益 ' + record.ab.relativeGain + '%');
  console.log('  失败信号 ' + (record.failures.length ? '' : '（无）'));
  for (const f of record.failures) console.log('    - ' + f.kind + ' ×' + f.count + '  ' + f.detail);
  return 0;
}

// ---------- 剖面表 ----------
// 合成剖面 → 它能稳定复现的目标类型。
// 合成器只会生成它会生成的那种结构：拿一个剖面去考它生成不了的类型，断言必然失败——
// 那不是回归，是题库把自己的脖子拧了。旧实现只有两种剖面（中文顾问书 / OCR 顾问书），
// 两种都路由到 C，于是「期望路由是 A / B / D / F」的回归题永远判不过（实测 6 条只过 2 条）。
const PROFILE_ROUTE = {
  'zh-advisory-multi-volume': ['C'],
  'zh-advisory-single': ['C'],
  'ocr-header-cluster': ['C'],
  'guji-procedure': ['A'],
  'guji-clause': ['B'],
  'guji-criticism': ['F'],
  'en-frame-narrative': ['D']
};
// 每种剖面的合成章数：判据要对着合成样本成立，不能拿原书的块数去卡合成样本的块数。
const PROFILE_CHAPTERS = {
  'zh-advisory-multi-volume': 14,
  'zh-advisory-single': 14,
  'ocr-header-cluster': 8,
  'guji-procedure': 10,
  'guji-clause': 12,
  'guji-criticism': 12,
  'en-frame-narrative': 8
};

// 剖面按「期望目标类型」选，不再按输入格式选。
function profileForCase(expectedRoute) {
  switch (expectedRoute) {
    case 'A': return 'guji-procedure';
    case 'B': return 'guji-clause';
    case 'F': return 'guji-criticism';
    case 'D': return 'en-frame-narrative';
    default: return 'ocr-header-cluster';
  }
}

// ---------- distill-case ----------
function cmdDistillCase(targetDir) {
  const evo = ensureEvolution();
  const target = resolve(targetDir);
  if (!existsSync(target)) fail('目标技能目录不存在: ' + target);

  const parts = loadParts(target, opt('--manifest', null));
  if (!parts.length) fail('找不到任何 extract-text 的 manifest.json（可用 --manifest 指定）');

  const ab = readAb(target);
  const adjudicatedRoute = opt('--adjudicated-route', null);
  const det = detectFailures(parts, ab, adjudicatedRoute);

  const triggers = det.failures.concat(extraSignals()).filter((f) => f.kind === 'route-low-confidence' || f.kind === 'route-adjudicated-differs'
    || f.kind === 'route-split-mismatch' || f.kind === 'chunk-split-anomaly' || f.kind === 'ab-assertion-fail');
  // 人工裁决过的路由一定要进回归题库：
  // 裁决本身就是「这个类型必须锁住」。分类器修好之后不再有失败信号，
  // 题目若也跟着消失，下次再改回去时就没有人盯着它了。
  const manualAdjudication = !!adjudicatedRoute;
  if (!triggers.length && !manualAdjudication) {
    console.log(evolutionNotice(evo));
    console.log('未检出可沉淀的失败信号（低置信度路由 / 章节切分异常 / A/B 未达标断言）—— 不产出回归样本。');
    return 0;
  }

  let words = 0, cjk = 0;
  const allTitles = [];
  for (const p of parts) {
    const s = p.manifest.stats || {};
    words += s.inputWords || s.words || 0;
    cjk += s.cjk || 0;
    for (const c of (p.manifest.chunks || [])) allTitles.push(c.title || '');
  }
  const nums = chapterNumbers(allTitles);
  const dominant = det.routes.length
    ? det.routes.map((r) => r.route).sort((a, b) => det.routes.filter((x) => x.route === a).length - det.routes.filter((x) => x.route === b).length)[0]
    : null;
  const expectedRoute = adjudicatedRoute || dominant;
  const wrongRoutes = det.routes.map((r) => r.route).filter((r) => r !== expectedRoute);

  // 剖面按「期望目标类型」选，不再按输入格式选。
  // 旧规则只看「是不是纯文本」，于是所有 .txt 素材都落到中文顾问书剖面，
  // 而那个剖面恒定路由到 C——期望 A / B / D / F 的回归题永远判不过，
  // 题库不是变强了，是被自己的合成器限死了。
  const profile = profileForCase(expectedRoute, det.vias, parts.length);

  // 合成样本的章数：回归测试跑的是「结构等价的最小复现文本」，
  // 判据必须对着合成样本成立，不能拿原书的块数去卡合成样本的块数。
  const synthChapters = PROFILE_CHAPTERS[profile] || 14;

  const assertions = [];
  if (expectedRoute) assertions.push({ kind: 'route', expect: [expectedRoute], note: '路由必须落在裁决路由内' });
  if (wrongRoutes.length) assertions.push({ kind: 'route-not', expect: [...new Set(wrongRoutes)], note: '历史误判类型不得复现' });
  assertions.push({
    kind: 'chapter-continuity', expect: true,
    note: '切分后章号必须连续无缺口（合成样本 ' + synthChapters + ' 章）'
  });
  assertions.push({
    kind: 'chunk-count-range',
    expect: [Math.max(1, Math.floor(synthChapters * 0.5)), synthChapters * 2],
    note: '切块数量应与章数量同阶（合成样本 ' + synthChapters + ' 章）'
  });
  if (profile === 'ocr-header-cluster') {
    assertions.push({ kind: 'chunk-via', expect: 'header-clustering', note: '无 # 标记的书稿必须走页眉聚类切分' });
  }
  // A/B 断言类型：产物必须持续满足的要求（来自 evals.json）+ 技能自己没达标的类型。
  // baseline 未达标不进这里——那是技能价值的证据，不是缺陷。
  const abTypes = new Map();
  for (const type of (ab.assertionTypes || [])) abTypes.set(type, { missed: [] });
  for (const f of ab.failedAssertions) {
    if (!abTypes.has(f.type)) abTypes.set(f.type, { missed: [] });
    abTypes.get(f.type).missed.push(f.task + '/' + f.group);
  }
  for (const entry of abTypes.entries()) {
    assertions.push({
      kind: 'ab-assertion', expect: entry[0],
      note: (entry[1].missed.length ? '技能未达标：' + entry[1].missed.join('、') + '；' : '') +
        '产物必须持续满足的断言类型（人工复核项）'
    });
  }

  const kase = {
    id: 'reg-' + stampId() + '-' + Math.random().toString(36).slice(2, 7),
    createdAt: nowIso(),
    origin: {
      skill: basename(target),
      parts: parts.length,
      source: '实战复盘（脱敏：不含原文）'
    },
    signals: triggers.length ? triggers.map((f) => f.kind) : ['manual-adjudication'],
    structure: {
      profile: profile,
      parts: parts.length,
      words: words,
      cjk: cjk,
      cjkRatio: words ? Math.round((cjk / words) * 100) / 100 : 0,
      chunkCount: det.totalChunks,
      tinyChunkRatio: Math.round(det.tinyRatio * 1000) / 1000,
      titlePatterns: titlePatterns(allTitles),
      chapterCount: nums.length,
      synthChapters: synthChapters,
      chunkVia: det.vias,
      expectedRoute: expectedRoute
    },
    assertions: assertions,
    containsSourceText: false
  };

  assertDesensitized(kase, kase.id);

  const p = join(evo.dir, 'regression-fixtures.json');
  const store = readJson(p) || { schema: 'regression-fixtures/1', cases: [] };
  if (!Array.isArray(store.cases)) store.cases = [];
  // 回归题库和遥测一样是「一次转化的投影」：分类逻辑改过之后要能重投影（--replace），
  // 按「技能 | 剖面 | 分卷数」替换旧样本，不把同一份案例在两套口径下各存一份。
  // 重投影的替换键不能带剖面：剖面是按「期望路由」推出来的，
  // 分类器一改、剖面就跟着变——带着剖面做键，重投影会变成「再存一份」，
  // 旧题永远留在题库里。键只认「哪本书 + 几卷」。
  const caseSig = kase.origin.skill + '|' + kase.origin.parts;
  if (has('--replace')) {
    const inherited = [];
    store.cases = store.cases.filter((c) => {
      const sig = (c && c.origin) ? c.origin.skill + '|' + c.origin.parts : '';
      if (sig !== caseSig) return true;
      // 重投影时继承历史误判的禁止项：分类器修好之后，当前检测不再产生误判，
      // 但「以前误判成 X」这件事仍然要守住——那正是回归题存在的理由。
      for (const a of (c.assertions || [])) {
        if (a.kind === 'route-not') {
          for (const x of (a.expect || [])) if (inherited.indexOf(x) < 0) inherited.push(x);
        }
      }
      return false;
    });
    if (inherited.length) {
      const rn = kase.assertions.find((a) => a.kind === 'route-not');
      if (rn) {
        for (const x of inherited) if (rn.expect.indexOf(x) < 0) rn.expect.push(x);
      } else {
        kase.assertions.push({
          kind: 'route-not', expect: inherited.slice(),
          note: '历史误判类型不得复现（自旧回归样本继承）'
        });
      }
    }
  }
  store.cases.push(kase);
  store.updatedAt = nowIso();
  writeJson(p, store);

  console.log(evolutionNotice(evo));
  console.log('回归样本已入库: ' + p);
  console.log('  编号   ' + kase.id);
  console.log('  剖面   ' + profile + '   触发信号 ' + kase.signals.join('、'));
  console.log('  结构   词 ' + words + ' / 块 ' + det.totalChunks + ' / 章 ' + nums.length + ' / 章号连续 ' + isConsecutive(nums));
  console.log('  断言   ' + assertions.length + ' 条：' + assertions.map((a) => a.kind).join('、'));
  console.log('  脱敏   已校验：不含长篇原文（所有字符串 ≤ ' + MAX_FIELD_CHARS + ' 字符）');
  return 0;
}

// ---------- propose ----------
const PLAYBOOK = {
  'route-adjudicated-differs': {
    root: '抽取器的六类特征权重与该题材的真实骨架不匹配：建议路由与人工裁决相反，说明特征表里缺了这一类文本的骨架信号。',
    files: ['references/distillation-strategies.md', 'scripts/extract-text.mjs'],
    action: '把这类文本的**结构特征**（骨架词、层级结构、叙述人称）抽象成一条判据补进六类识别特征，不要写具体书名或专有名词。',
    gain: '把「读前 2 章人工裁决」的比例降下来，省掉一次复核往返。'
  },
  'route-split-mismatch': {
    root: '同一套作品的不同分卷被路由到不同类型，说明特征分对「卷与卷之间的体量／题材差异」不稳定。',
    files: ['scripts/extract-text.mjs'],
    action: '补一条跨分卷一致性判据：多卷输入时按**合并后的整体特征**路由，并逐卷记录差异供人工复核。',
    gain: '分卷作品不必再逐卷人工裁决，路由结论一次给对。'
  },
  'route-low-confidence': {
    root: '特征分差距不足，置信度落到 low，说明证据只够「倾向」不够「判定」。',
    files: ['references/distillation-strategies.md'],
    action: '为该结构特征补一条可判定的硬判据（可数、可定位），把软证据升级为结构证据。',
    gain: '置信度从 low 升到 medium/high，减少「不要盲从」的复核负担。'
  },
  'chunk-split-anomaly': {
    root: '切分路径在常规标题切分上失效（碎块过多或走了非常规路径），说明标题信号在某种输入形态下不可靠。',
    files: ['scripts/extract-text.mjs'],
    action: '为该输入形态补一条切分兜底路径，并把它的**触发条件**写成可检测的量化判据（页数、字数、锚点数）。',
    gain: '碎块率下降，检索命中率与闸门覆盖率同步提升。'
  },
  'ab-assertion-fail': {
    root: 'A/B 里有断言长期未达标，说明技能缺少一类**可被观察**的行为约束，或断言本身判据太松。',
    files: ['references/ab-eval-protocol.md'],
    action: '把未达标断言抽象成一条通用行为约束写进产物骨架（先问什么、再做什么、什么不能做），并让断言改用位置／顺序判据。',
    gain: '断言通过率提升，同时避免「为了过断言而灌规则」。'
  },
  'ab-low-gain': {
    root: '挂载技能后的相对增益低于 15%，说明技能提供的内容与基础模型重叠，没有改变做事顺序。',
    files: ['references/distillation-strategies.md'],
    action: '把术语换成动作：明确「什么情境下问哪一句」，并把输出契约写成步骤顺序。',
    gain: '增量价值维度回升，误触发率不受影响。'
  },
  'copyright-false-positive': {
    root: '版权判定把正文当成版权声明剔除了，说明强声明词的上下文边界仍然太松。',
    files: ['scripts/extract-text.mjs'],
    action: '把版权判定再收窄到「强声明词 + 边缘版面位置」双条件，并补一条回归题。',
    gain: '正文不再被误删，同时版权声明仍被剔除。'
  },
  'toc-false-positive': {
    root: '目录页被当成正文切块，检索语料里混进了导航文本。',
    files: ['scripts/extract-text.mjs'],
    action: '补一条目录页识别判据（条目密度 + 页码模式），并把误判样本存成回归题。',
    gain: '检索命中率提升，噪声块减少。'
  }
};

function cmdPropose() {
  const evo = ensureEvolution();
  const CURRENT_VERSION = currentSkillVersion();
  const p = join(evo.dir, 'telemetry.jsonl');
  const minCount = Number(opt('--min-count', '1'));
  const records = [];
  if (existsSync(p)) {
    for (const line of readFileSync(p, 'utf8').split('\n')) {
      const t = line.trim();
      if (!t) continue;
      const r = readJsonLine(t);
      if (r) records.push(r);
    }
  }
  if (!records.length) {
    console.log(evolutionNotice(evo));
    console.log('遥测历史为空 —— 先跑 `node scripts/retrospect.mjs record <技能目录>` 再来聚合。');
    return 0;
  }

  const agg = {};
  for (const r of records) {
    for (const f of (r.failures || [])) {
      const k = f.kind;
      if (!agg[k]) agg[k] = { kind: k, count: 0, details: [], skills: new Set(), eras: new Set(), first: r.timestamp, last: r.timestamp };
      agg[k].count += (f.count || 1);
      agg[k].details.push(f.detail);
      agg[k].skills.add((r.skill && r.skill.name) || '?');
      for (const era of ((r.extraction && r.extraction.engineEra) || ['unknown'])) agg[k].eras.add(era);
      if (r.timestamp < agg[k].first) agg[k].first = r.timestamp;
      if (r.timestamp > agg[k].last) agg[k].last = r.timestamp;
    }
  }
  const list = Object.values(agg).filter((a) => a.count >= minCount).sort((a, b) => b.count - a.count);

  const lines = [];
  lines.push('# 下一轮进化提案');
  lines.push('');
  lines.push('- 生成时间：' + nowIso());
  lines.push('- 扫描遥测：' + records.length + ' 条（' + (records[0].timestamp || '?') + ' → ' + (records[records.length - 1].timestamp || '?') + '）');
  lines.push('- 聚合失败模式：' + list.length + ' 类');
  lines.push('');
  if (!list.length) {
    lines.push('当前历史里没有达到阈值的失败模式，无需提案。');
  }
  list.forEach((a, i) => {
    const pb = PLAYBOOK[a.kind] || {
      root: '该失败模式尚未沉淀处置方案，需要先人工判断根因。',
      files: ['references/'],
      action: '先人工读一遍遥测里的具体明细，再决定改哪里。',
      gain: '未知。'
    };
    lines.push('## P-' + (i + 1) + '　' + a.kind + '（历史出现 ' + a.count + ' 次）');
    lines.push('');
    lines.push('- **问题根因**：' + pb.root);
    const stale = [...a.eras].filter((e) => verOlder(e, CURRENT_VERSION));
    if (stale.length) {
      lines.push('- ⚠ **时效提醒**：这条遥测产自 ' + stale.join('、') + ' 期，当前引擎是 ' + CURRENT_VERSION +
        '。遥测是**当时的快照**，不是当前状态——应用前先用现行版重跑确认这条缺陷还在' +
        '（`node scripts/extract-text.mjs <原文> --out-dir _check`，看路由与切分是否已经对）；' +
        '确认已修就撤掉这条提案，不要再写一条规则去「覆盖」它。');
    }
    lines.push('- **历史出现次数**：' + a.count + '（涉及技能：' + [...a.skills].join('、') + '；首次 ' + a.first + '，最近 ' + a.last + '）');
    lines.push('- **建议修改文件**：' + pb.files.map((f) => '`' + f + '`').join('、'));
    lines.push('- **建议动作**：' + pb.action);
    lines.push('- **预期收益**：' + pb.gain);
    lines.push('- **历史明细**：');
    for (const d of a.details.slice(0, 5)) lines.push('  - ' + d);
    lines.push('');
  });
  // 技能价值的证据（不是缺陷，不进提案清单）
  const gaps = [];
  for (const r of records) {
    for (const g of ((r.ab && r.ab.baselineGaps) || [])) gaps.push(g);
  }
  if (gaps.length) {
    lines.push('## 附：技能价值的证据（不是缺陷，不进提案清单）');
    lines.push('');
    lines.push('基准组（不挂技能）在这 ' + gaps.length + ' 条断言上没达标——这正是技能补上的地方。');
    lines.push('把它们当缺陷去「修」，等于要把技能改回基准水平。');
    lines.push('');
    const gapTypes = {};
    for (const g of gaps) gapTypes[g.type] = (gapTypes[g.type] || 0) + 1;
    for (const t of Object.keys(gapTypes)) lines.push('- ' + t + ' 类型：基准组未达标 ' + gapTypes[t] + ' 条');
    lines.push('');
  }
  lines.push('## 如何应用');
  lines.push('');
  lines.push('1. 把上面的建议**抽象化**成通用规则（禁止写死具体书名或专有名词，见 `references/evolution-protocol.md`）。');
  lines.push('2. 写成补丁文件（`evolution/patches/<id>.json`），先向用户呈现 Diff 摘要并取得明确确认。');
  lines.push('3. 执行 `node scripts/retrospect.mjs apply --patch evolution/patches/<id>.json`：');
  lines.push('   脚本会先备份到 `evolution/backups/<时间戳>/`，再写入，随后强制跑 lint 与 benchmark，');
  lines.push('   **任一验证失败立即从备份回滚**并报告失败原因。');
  lines.push('4. 通过后由脚本把变更追加进 `evolution/CHANGELOG.md`，提案关闭。');
  lines.push('');
  lines.push('> 建议一次只改一处（文件或规则各一处），改完重跑一轮 A/B 并排比两轮 `benchmark.json`——');
  lines.push('> 同时改三处又只跑一轮，测不出是哪一處起的作用。');
  lines.push('');

  const out = join(evo.dir, 'NEXT-PATCH-PROPOSAL.md');
  writeFileSync(out, lines.join('\n'), 'utf8');
  console.log(evolutionNotice(evo));
  console.log('提案已生成: ' + out);
  console.log('  扫描 ' + records.length + ' 条遥测，聚合 ' + list.length + ' 类失败模式');
  for (const a of list) console.log('  - ' + a.kind + ' ×' + a.count);
  return 0;
}

function readJsonLine(line) {
  try { return JSON.parse(line); } catch (e) { return null; }
}

// 当前技能包版本：用来判断一条遥测是不是旧引擎时代留下的
function currentSkillVersion() {
  const p = join(SKILL_ROOT, 'SKILL.md');
  if (!existsSync(p)) return 'unknown';
  return (/metadata:[\s\S]*?version:\s*(\S+)/.exec(readFileSync(p, 'utf8')) || [])[1] || 'unknown';
}
function verTuple(v) {
  const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(v || ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : null;
}
// 认不出的版本一律当作「更旧」：宁可多提醒一次，也不要基于过期遥测去改核心代码
function verOlder(a, b) {
  const x = verTuple(a), y = verTuple(b);
  if (!x || !y) return true;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
}

// ---------- apply：备份 → 写入 → 门禁 → 回滚 ----------
const PATCHABLE = /^(SKILL\.md|scripts\/[A-Za-z0-9._-]+\.mjs|references\/[A-Za-z0-9._-]+\.md|assets\/[A-Za-z0-9._-]+\.md)$/;

function cmdApply() {
  const evo = ensureEvolution();
  const patchPath = opt('--patch', null);
  if (!patchPath) fail('用法: node scripts/retrospect.mjs apply --patch <patch.json>');
  if (!existsSync(patchPath)) fail('补丁文件不存在: ' + patchPath);
  const patch = readJson(patchPath);
  if (!patch || !Array.isArray(patch.files) || !patch.files.length) fail('补丁格式不对：需要一个含 files[] 的 JSON');

  // 1) 路径与范围校验：只允许改核心三类文件，且必须落在 SKILL_ROOT 内
  for (const f of patch.files) {
    const rel = String(f.path || '');
    if (!PATCHABLE.test(rel)) fail('不允许修改这个路径: ' + rel + '（只允许 SKILL.md / scripts/*.mjs / references/*.md / assets/*.md）');
    const abs = resolve(SKILL_ROOT, rel);
    const inside = relative(SKILL_ROOT, abs);
    if (inside.startsWith('..') || isAbsolute(inside)) fail('路径越界: ' + rel);
    if (typeof f.content !== 'string' && (!Array.isArray(f.edits) || !f.edits.length)) {
      fail('补丁缺少 edits[] 或 content: ' + rel);
    }
    for (const e of (f.edits || [])) {
      if (typeof e.find !== 'string' || typeof e.replace !== 'string') fail('edit 必须有 find 与 replace 字符串: ' + rel);
    }
  }

  // 2) 备份
  const stamp = stampId();
  const bkDir = join(evo.dir, 'backups', stamp);
  mkdirSync(bkDir, { recursive: true });
  const bkManifest = { schema: 'backup/1', stamp, createdAt: nowIso(), patchId: patch.id || null, files: [] };
  for (const f of patch.files) {
    const abs = resolve(SKILL_ROOT, f.path);
    if (!existsSync(abs)) { bkManifest.files.push({ path: f.path, existed: false }); continue; }
    const dst = join(bkDir, f.path);
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(abs, dst);
    bkManifest.files.push({ path: f.path, existed: true, sha256: sha256Of(abs) });
  }
  writeJson(join(bkDir, 'manifest.json'), bkManifest);

  // 3) 写入
  const applied = [];
  try {
    for (const f of patch.files) {
      const abs = resolve(SKILL_ROOT, f.path);
      // 新增文件：补丁直接给完整内容（edits[] 只适用于「改已有文件」）。
      // 旧格式改不了新文件，于是新增脚本只能绕过进化引擎直接落盘——
      // 绕过就绕过了备份与门禁，出事没法回滚。
      if (typeof f.content === 'string') {
        if (existsSync(abs)) fail('补丁要给已有文件 ' + f.path + ' 写内容，请改用 edits[]');
        writeFileSync(abs, f.content, 'utf8');
        applied.push(f.path);
        continue;
      }
      let text = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
      for (const e of f.edits) {
        const hits = text.split(e.find).length - 1;
        if (hits === 0) throw new Error('补丁锚点在 ' + f.path + ' 里找不到：' + e.find.slice(0, 60));
        if (hits > 1 && !e.all) throw new Error('补丁锚点在 ' + f.path + ' 里出现 ' + hits + ' 次，请补足上下文或设 all:true');
        text = e.all ? text.split(e.find).join(e.replace) : text.replace(e.find, e.replace);
      }
      writeFileSync(abs, text, 'utf8');
      applied.push(f.path);
    }
  } catch (e) {
    rollback(bkDir, bkManifest);
    console.error('补丁写入失败，已从备份回滚：' + (e && e.message ? e.message : String(e)));
    process.exit(1);
  }

  // 4) 门禁：lint + benchmark
  console.log('已应用改动：' + applied.join('、'));
  console.log('备份目录：' + bkDir);
  const lint = runNode(LINT, [SKILL_ROOT]);
  const lintOk = lint.code === 0;
  console.log('门禁 1/2 lint-skill.mjs: ' + (lintOk ? 'PASS' : 'FAIL'));
  if (!lintOk) console.log((lint.out + lint.err).trim().split('\n').slice(-12).join('\n'));

  // 门禁的工作目录放系统临时目录，不污染技能包（抽取产物有好几 MB）
  const gateWork = join(tmpdir(), 'longform-to-skill-gate', stamp);
  const bench = runNode(BENCH, ['--quiet', '--work', join(gateWork, 'work'), '--out', join(gateWork, 'results.json')]);
  const benchFail = bench.code === 1;
  const benchSkip = bench.code === 2;
  console.log('门禁 2/2 run-benchmark.mjs: ' + (benchFail ? 'FAIL' : (benchSkip ? 'SKIP（无可运行测试）' : 'PASS')));
  if (benchFail) console.log((bench.out + bench.err).trim().split('\n').slice(-15).join('\n'));

  if (!lintOk || benchFail) {
    const restored = rollback(bkDir, bkManifest);
    const reason = [];
    if (!lintOk) reason.push('lint-skill.mjs 未通过：' + (lint.out + lint.err).trim().split('\n').slice(-3).join(' / '));
    if (benchFail) reason.push('run-benchmark.mjs 有回归未通过：' + (bench.out + bench.err).trim().split('\n').slice(-3).join(' / '));
    const logPath = join(evo.dir, 'rollbacks.jsonl');
    appendFileSync(logPath, JSON.stringify({
      schema: 'rollback/1', timestamp: nowIso(), patchId: patch.id || null,
      backup: bkDir, restored: restored, reason: reason.join(' | ')
    }) + '\n', 'utf8');
    console.error('');
    console.error('门禁未过，已立即从备份回滚，目标机技能保持可用。');
    for (const r of reason) console.error('  - ' + r);
    console.error('  已还原：' + restored.join('、'));
    console.error('  备份仍在：' + bkDir);
    process.exit(1);
  }

  // 5) 通过：写 CHANGELOG，关闭提案
  const skillMd = join(SKILL_ROOT, 'SKILL.md');
  const version = (/metadata:[\s\S]*?version:\s*(\S+)/.exec(readFileSync(skillMd, 'utf8')) || [])[1] || patch.version || '未标注';
  const entry = [
    '## ' + (patch.version || version) + '　' + (patch.title || patch.id || '进化补丁'),
    '',
    '- 时间：' + nowIso(),
    '- 提案编号：' + (patch.id || '—'),
    '- 改动文件：' + applied.map((a) => '`' + a + '`').join('、'),
    '- 依据：' + (patch.rationale || '（未填写）'),
    '- 门禁：lint-skill.mjs PASS；run-benchmark.mjs ' + (benchSkip ? 'SKIP（无可运行测试）' : 'PASS'),
    '- 备份：' + bkDir,
    ''
  ].join('\n');
  const cl = join(evo.dir, 'CHANGELOG.md');
  const old = existsSync(cl) ? readFileSync(cl, 'utf8') : '# 进化变更日志\n';
  writeFileSync(cl, old.replace(/\s*$/, '') + '\n\n' + entry, 'utf8');
  console.log('');
  console.log('门禁全部通过，变更已记入 ' + cl + '（版本 ' + version + '）。');
  if (benchSkip) console.log('注意：benchmark 无可运行测试（缺少 tests/fixtures 与回归题库），本次只过了 lint 门禁。');
  return 0;
}

function rollback(bkDir, bkManifest) {
  const restored = [];
  for (const f of bkManifest.files) {
    const abs = resolve(SKILL_ROOT, f.path);
    if (!f.existed) {
      if (existsSync(abs)) { try { unlinkSync(abs); } catch (e) { /* 忽略 */ } }
      restored.push(f.path + '（删除新增文件）');
      continue;
    }
    copyFileSync(join(bkDir, f.path), abs);
    const now = sha256Of(abs);
    restored.push(f.path + (now === f.sha256 ? '（已还原，哈希一致）' : '（已还原，哈希不一致，需人工检查）'));
  }
  return restored;
}

// ---------- 入口 ----------
if (!cmd) {
  console.error('用法: node scripts/retrospect.mjs <record|distill-case|propose|apply> [参数]');
  console.error('  record <skill-dir> [--manifest <file>] [--adjudicated-route A|B|C|D|E|F] [--note <文字>]');
  console.error('  distill-case <skill-dir> [同上]');
  console.error('  propose [--min-count <n>]');
  console.error('  apply --patch <patch.json>');
  process.exit(2);
}
try {
  if (cmd === 'record') {
    const t = args[1];
    if (!t) fail('用法: node scripts/retrospect.mjs record <target-skill-dir>');
    process.exit(cmdRecord(t));
  }
  if (cmd === 'distill-case') {
    const t = args[1];
    if (!t) fail('用法: node scripts/retrospect.mjs distill-case <target-skill-dir>');
    process.exit(cmdDistillCase(t));
  }
  if (cmd === 'propose') process.exit(cmdPropose());
  if (cmd === 'apply') process.exit(cmdApply());
  fail('未知子命令: ' + cmd);
} catch (e) {
  console.error('执行失败: ' + (e && e.message ? e.message : String(e)));
  process.exit(1);
}
