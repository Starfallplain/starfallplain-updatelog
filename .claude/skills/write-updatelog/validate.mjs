#!/usr/bin/env node
// 更新日志发布前校验。零依赖，仅用 Node 内置模块。
// 用法: node .claude/skills/write-updatelog/validate.mjs logs/YYYY-MM-DD-X.md

import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';

const filePath = process.argv[2];

if (!filePath) {
  console.error('❌ 用法: node .claude/skills/write-updatelog/validate.mjs <日志文件路径>');
  process.exit(1);
}

const errors = [];
const warnings = [];

// 1. 文件名格式 + 位于 logs/ 下
const fileName = path.basename(filePath);
const namePattern = /^(\d{4})-(\d{2})-(\d{2})-(\d+)\.md$/;
if (!namePattern.test(fileName)) {
  errors.push(`文件名不符合 YYYY-MM-DD-X.md 格式: ${fileName}`);
}
if (path.basename(path.dirname(path.resolve(filePath))) !== 'logs') {
  errors.push(`文件必须直接位于 logs/ 目录下: ${filePath}`);
}

// 读取正文（trim 掉首尾空白）
let markdown = '';
if (!existsSync(filePath)) {
  errors.push(`文件不存在: ${filePath}`);
} else {
  markdown = readFileSync(filePath, 'utf8').trim();
}

const lines = markdown.split(/\r?\n/);

// 2. 首行是单个一级标题：# 开头、标题非空、不超过 40 字符
const firstLine = lines[0] ?? '';
const h1Match = /^#\s+(.+)$/.exec(firstLine);
if (!h1Match) {
  errors.push('首行必须是一级标题（格式: # 标题）');
} else {
  const title = h1Match[1].trim();
  if (!title) {
    errors.push('一级标题不能为空');
  }
  if (title.length > 40) {
    errors.push(`一级标题不能超过 40 个字符（当前 ${title.length} 个）`);
  }
}
const h1Count = lines.filter((line) => /^#\s+.+$/.test(line)).length;
if (h1Count > 1) {
  errors.push(`全文只能有一个一级标题（当前 ${h1Count} 个）`);
}

// 3. 至少一个规定的二级标题分区，且分区下有内容
const sections = ['新增内容', '调整与平衡', '修复问题', '已知问题'];
let hasNonEmptySection = false;
for (let i = 0; i < lines.length; i++) {
  const section = /^##\s+(.+?)\s*$/.exec(lines[i]);
  if (!section || !sections.includes(section[1].trim())) {
    continue;
  }
  let body = '';
  for (let j = i + 1; j < lines.length; j++) {
    if (/^##\s+/.test(lines[j])) {
      break;
    }
    body += `${lines[j]}\n`;
  }
  if (body.trim()) {
    hasNonEmptySection = true;
    break;
  }
}
if (!hasNonEmptySection) {
  errors.push(`至少需要一个有内容的规定分区（${sections.join(' / ')}）`);
}

// 4. 正文非空且总长度 > 50 字符
if (markdown.length <= 50) {
  errors.push(`正文总长度必须大于 50 个字符（当前 ${markdown.length} 个）`);
}

// 5. 疑似敏感内容：只警告，不阻断
if (/password|token|secret|密钥/i.test(markdown)) {
  warnings.push('检测到疑似敏感内容（password / token / secret / 密钥），请人工确认后再发布');
}

for (const warning of warnings) {
  console.warn(`⚠️  ${warning}`);
}

if (errors.length) {
  for (const error of errors) {
    console.error(`❌ ${error}`);
  }
  console.error(`\n校验未通过：${errors.length} 项问题，请修正后重跑。`);
  process.exit(1);
}

// 6. 全部通过
console.log('✅ 校验通过');
