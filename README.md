# 星落平原更新日志

这个仓库存放服务器的公开更新日志。`dist/` 下的聚合文件由 GitHub Actions 自动生成并回推到 **`dist` 分支**，**不要手动编辑**。`main` 只放源文件，禁止直接提交。

## 日志命名规范

在 `logs/` 里新建 Markdown 文件，文件名格式：

```text
YYYY-MM-DD-X.md
```

- `YYYY-MM-DD`：更新日期。
- `X`：当天第几次更新，从 1 开始；同一天多次更新依次递增（如 `2026-01-01-1.md`、`2026-01-01-2.md`）。
- 不符合这个格式的文件会被聚合脚本忽略。

正文第一行写一级标题作为日志标题：

```markdown
# 这次更新做了什么

正文随便写，支持 Markdown。
```

没写一级标题时，标题会退成 `2026-01-01 第1更`。

## 发布流程

1. 在 `logs/` 新建 `YYYY-MM-DD-X.md`，写好内容。
2. 提交并 push 到 `main`。
3. 等 1～5 分钟，GitHub Actions 会重建 `dist/changelog.json` 和 `dist/manifest.json`，并推送到 `dist` 分支。

文档站每 5 分钟探测一次 `manifest.json`，发现哈希变化才会拉取新内容，所以不需要手动通知网站。

## 本地调试

仓库零依赖，只要 Node.js 18+：

```bash
node scripts/build-changelog.mjs
```

本地运行时 `manifest.json` 里的 `commit` 是空字符串；CI 里会写入真实的 `github.sha`。

## Workflow permissions 设置（只需配置一次）

如果 Actions 报 `Permission denied` 或 push 失败：

1. 打开仓库 **Settings → Actions → General**。
2. 找到 **Workflow permissions**，选 **Read and write permissions**。
3. 保存后到 Actions 页面重跑失败的工作流。

## 数据接口（公开，无需令牌）

- 探测哈希（公开 API，无需令牌）：`https://api.github.com/repos/Starfallplain/starfallplain-updatelog/contents/dist/manifest.json?ref=dist`
  - raw 分支地址 `https://raw.githubusercontent.com/Starfallplain/starfallplain-updatelog/refs/heads/dist/dist/manifest.json` 会被 CDN 缓存较久，仅作为 API 失败时的兜底
- 拉取内容：`https://raw.githubusercontent.com/Starfallplain/starfallplain-updatelog/{commit}/dist/changelog.json`

## 如何用 Agent 写日志

仓库内置了一个 Agent Skill：`.claude/skills/write-updatelog/`（包含 `SKILL.md`、日志模板、写作规范和发布前校验脚本）。

在这个仓库里打开支持 Skill 的 Agent，直接说：

```text
写一条更新日志：新增了 Dead 重生计时调整
```

Agent 会按规范完成命名、撰写、校验、提交和 push，全程无需额外提问（信息不足时会一次性问清）。本 Skill 只负责单条日志，不会改动 `scripts/`、工作流或 `dist/`。
