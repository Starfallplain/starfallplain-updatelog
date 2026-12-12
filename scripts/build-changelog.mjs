import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, readdirSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const logsDir = path.join(root, 'logs');
const distDir = path.join(root, 'dist');
const namePattern = /^(\d{4})-(\d{2})-(\d{2})-(\d+)\.md$/;

mkdirSync(logsDir, {recursive: true});

const items = [];
for (const name of readdirSync(logsDir)) {
  const entry = path.join(logsDir, name);
  if (!statSync(entry).isFile()) {
    continue;
  }

  const matched = namePattern.exec(name);
  if (!matched) {
    console.warn(`[warn] 忽略不符合命名规范的文件: ${name}`);
    continue;
  }

  const date = `${matched[1]}-${matched[2]}-${matched[3]}`;
  const seq = Number(matched[4]);
  const markdown = readFileSync(entry, 'utf8').trim();
  const heading = /^#\s+(.+)$/m.exec(markdown);
  const title = heading ? heading[1].trim() : `${date} 第${seq}更`;

  items.push({date, seq, title, markdown});
}

items.sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq);

const changelog = {updatedAt: new Date().toISOString(), items};
const changelogText = JSON.stringify(changelog, null, 2);
mkdirSync(distDir, {recursive: true});
writeFileSync(path.join(distDir, 'changelog.json'), changelogText, 'utf8');

const manifest = {
  sha256: createHash('sha256').update(changelogText).digest('hex'),
  commit: process.env.COMMIT_SHA || '',
  builtAt: new Date().toISOString(),
};
writeFileSync(
  path.join(distDir, 'manifest.json'),
  JSON.stringify(manifest, null, 2),
  'utf8',
);

console.log(`[ok] ${items.length} 篇日志 -> dist/changelog.json`);
console.log(`[ok] sha256 ${manifest.sha256} -> dist/manifest.json`);
