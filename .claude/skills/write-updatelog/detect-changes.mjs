#!/usr/bin/env node
// 变更检测：自「最后一条更新日志提交」以来，SFP-wiki 与服务端三个实例改了哪些文件。
// 零依赖，仅用 Node 内置模块。供 write-updatelog Skill 在自动模式下调用。
//
// 用法：
//   node .claude/skills/write-updatelog/detect-changes.mjs
//   node .claude/skills/write-updatelog/detect-changes.mjs --since 2026-12-01T00:00:00+08:00
//   node .claude/skills/write-updatelog/detect-changes.mjs --json
//   node .claude/skills/write-updatelog/detect-changes.mjs --wiki D:/path/wiki --server //host/share/xlpy
//
// 检测范围（服务端）：仅 velocity / vanilla / lobby，不含 frp 等其他实例。

import {execFileSync} from 'node:child_process';
import {readdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const argv = process.argv.slice(2);

function arg(name, fallback) {
  const i = argv.indexOf(name);
  if (i === -1) return fallback;
  const value = argv[i + 1];
  if (!value || value.startsWith('--')) {
    console.error(`❌ ${name} 缺少参数值`);
    process.exit(1);
  }
  return value;
}

const asJson = argv.includes('--json');
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..', '..');
const wikiRoot = arg('--wiki', 'E:\\Dev\\MC\\SFP-wiki');
const serverRoot = arg('--server', '\\\\Win-qcllaki0b0g\\d\\xlpy');
const instances = ['xlpy_velocity', 'xlpy_vanilla', 'xlpy_lobby'];

// ---- 1. 基准时间：最后一条日志的提交时间 ----
let sinceIso = arg('--since', null);
let baseCommit = null;
let baseSource = sinceIso ? '由 --since 指定' : '';
if (!sinceIso) {
  try {
    sinceIso = execFileSync('git', ['-C', repoRoot, 'log', '-1', '--format=%cI', '--', 'logs/'], {
      encoding: 'utf8',
    }).trim();
    baseCommit = execFileSync('git', ['-C', repoRoot, 'log', '-1', '--format=%h', '--', 'logs/'], {
      encoding: 'utf8',
    }).trim();
    baseSource = `最后一条日志提交 ${baseCommit}`;
  } catch {
    // 没有日志提交时退回 30 天前，并提示人工确认
    const d = new Date();
    d.setDate(d.getDate() - 30);
    sinceIso = d.toISOString();
    baseSource = '仓库中没有日志提交，默认最近 30 天（请人工确认）';
  }
}
const sinceMs = Date.parse(sinceIso);
if (Number.isNaN(sinceMs)) {
  console.error(`❌ 无法解析基准时间: ${sinceIso}`);
  process.exit(1);
}

function git(args) {
  try {
    return execFileSync('git', ['-C', wikiRoot, ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
  } catch {
    return '';
  }
}

// ---- 2. SFP-wiki：git 提交 + 工作区变更 ----
function collectWiki() {
  const commits = [];
  const raw = git(['log', `--since=${sinceIso}`, '--date=iso', '--format=%h%x09%ad%x09%s', '--name-only']);
  if (raw) {
    let current = null;
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      if (/^[0-9a-f]{7,}\t/.test(line)) {
        const [hash, date, subject] = line.split('\t');
        current = {hash, date: date.slice(0, 19), subject, files: []};
        commits.push(current);
      } else if (current) {
        current.files.push(line.trim());
      }
    }
  }
  const status = git(['status', '--porcelain']).split('\n').filter(Boolean).map((l) => l.trim());
  return {commits, status};
}

// ---- 3. 服务端：mtime 扫描 + 噪音过滤 ----
// 完全跳过的目录（大体积 / 纯运行时数据），避免超时和噪音
const SKIP_DIRS = new Set([
  'logs', 'cache', '.cache', 'libraries', 'versions', '.paper', 'crash-reports',
  'pb_files', '.git', 'world', 'world_nether', 'world_the_end', '.lss',
  'natives', 'backup', 'backups', 'old', '.gradle', 'node_modules',
]);
// 忽略的扩展名（运行时日志 / 数据库 / 归档 / 缓存 / 图片音频）
const SKIP_EXT = /\.(log|gz|zip|7z|xz|tar|db|db-shm|db-wal|sqlite|sqlite3|lck|lock|bak|tmp|mcpack|cedata|png|jpe?g|gif|webp|ogg|mp3|wav|nbt|dat|mca)$/i;
// 忽略的具体文件名（服务器每次启动都会重写）
const SKIP_NAMES = new Set(['usercache.json', 'latest.log', 'MCDR.log', 'catalogue_meta_cache.json.xz', 'about.txt']);
// 视为「值得写进日志」的配置类扩展名
const CONFIG_EXT = /\.(yml|yaml|conf|properties|toml|json|txt|bat|sh|cfg|mcdr|pyz|jar|lua)$/i;
// 路径中出现这些片段的，是依赖库 / 资源包 / 语言包 / 自动生成的配置注释，
// 它们会随插件重装或启动批量刷新，不代表运营上的实际改动，归为噪音。
const NOISE_PATH = /\/(?:\.libs?|\.?cache|ResourcePack|resources|translations|languages?|lang|config-comments|messages|\.mcpack|data|tmp|generated|font|packs?|textures|assets)(?:\/|$)/i;
const MAX_DEPTH = 12; // 防止异常深层目录拖慢扫描

function classify(filePath, name, instance) {
  const rel = path.relative(path.join(serverRoot, instance), filePath).replace(/\\/g, '/');
  if (!CONFIG_EXT.test(name) || NOISE_PATH.test(rel)) return {kind: 'other', rel};
  return {kind: 'config', rel};
}

function walkInstance(instance) {
  const root = path.join(serverRoot, instance);
  const config = [];
  const other = [];
  let skipped = 0;
  let errors = 0;

  function walk(dir, depth) {
    if (depth > MAX_DEPTH) return;
    let entries;
    try {
      entries = readdirSync(dir, {withFileTypes: true});
    } catch {
      errors++;
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) {
          skipped++;
          continue;
        }
        walk(path.join(dir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        if (SKIP_NAMES.has(entry.name) || SKIP_EXT.test(entry.name)) continue;
        let st;
        try {
          st = statSync(path.join(dir, entry.name));
        } catch {
          errors++;
          continue;
        }
        if (st.mtimeMs <= sinceMs) continue;
        const item = classify(path.join(dir, entry.name), entry.name, instance);
        item.mtime = new Date(st.mtimeMs).toISOString();
        (item.kind === 'config' ? config : other).push(item);
      }
    }
  }

  walk(root, 0);
  config.sort((a, b) => b.mtime.localeCompare(a.mtime));
  return {config, otherCount: other.length, skippedDirs: skipped, errors};
}

const wiki = collectWiki();
const servers = instances.map((name) => ({name, ...walkInstance(name)}));

// ---- 4. 输出 ----
if (asJson) {
  console.log(JSON.stringify({since: sinceIso, baseCommit, baseSource, wiki, servers}, null, 2));
  process.exit(0);
}

// 基准时间来自 git（带 +08:00），文件 mtime 存的是 UTC ISO，
// 统一按运行环境本地时区显示，避免两者差 8 小时。
const fmtTime = (iso) => {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
const line = '='.repeat(60);
console.log(line);
console.log('变更检测报告');
console.log(`基准时间: ${fmtTime(sinceIso)}  (${baseSource})`);
console.log(line);

console.log('\n【SFP-wiki】(源码仓库)');
if (wiki.commits.length === 0) {
  console.log('  基准时间之后没有新的提交');
} else {
  console.log(`  新提交 ${wiki.commits.length} 条：`);
  for (const c of wiki.commits) {
    console.log(`  · ${c.hash} ${c.date} ${c.subject}`);
    for (const f of c.files) console.log(`      ${f}`);
  }
}
console.log(`  工作区未提交变更: ${wiki.status.length ? wiki.status.join(' | ') : '无'}`);

for (const s of servers) {
  console.log(`\n【服务端 ${s.name}】`);
  if (s.config.length === 0) {
    console.log('  没有配置类文件变更');
  } else {
    console.log(`  配置类变更 ${s.config.length} 个：`);
    for (const f of s.config) console.log(`  · ${fmtTime(f.mtime)}  ${f.rel}`);
  }
  console.log(`  其他变更文件: ${s.otherCount} 个（已过滤日志/数据库/资源文件）`);
  if (s.errors) console.log(`  扫描时无法访问的文件/目录: ${s.errors} 个（已跳过）`);
}

const totalConfig = servers.reduce((n, s) => n + s.config.length, 0);
const totalCommits = wiki.commits.length + (wiki.status.length ? 1 : 0);
console.log(`\n${line}`);
console.log(`合计: SFP-wiki ${totalCommits} 项变更 + 服务端 ${totalConfig} 个配置文件变更`);
console.log('请据此理解本次更新内容，按 Skill 流程撰写日志。');
