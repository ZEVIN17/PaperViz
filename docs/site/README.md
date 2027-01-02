# PaperViz website · 双语官网

[中文](https://zevin17.github.io/PaperViz/) · [English](https://zevin17.github.io/PaperViz/en.html)

Run the commands from the repository root with Node.js 24+ and Python 3. A local installation of Google Chrome can replace the Playwright Chromium download.

在仓库根目录运行以下命令。需要 Node.js 24+ 和 Python 3。若本机已安装可用的 Google Chrome，可跳过 Chromium 下载。

```sh
npm ci
npx playwright install chromium
npm run site:source
npm install --prefix site/.env-qa --no-save axe-core@4
node tests/site/screen-scope.cjs
node tests/site/release.cjs --source
node tests/site/review.cjs --source
node tests/site/rotation.cjs --source
```

验证下载区时，先生成源码预览，再用两份候选安装包运行 `npm run site -- --strict` 与 `node tests/site/ai-install.cjs`。测试覆盖中英文、键盘复制和剪贴板被禁用的情况。源码页和旧版不展示安装入口。

After both previews are built, run `node tests/site/ai-install.cjs` to check the English and Chinese prompts and the manual copy fallback. The test never writes to the system clipboard.

Use `npm run site:source` for an isolated preview without installers. For the live site, put the exact release DMG, EXE and local `SHA256SUMS.txt` in `release/`. Run the following checks before publishing.

`npm run site:source` 生成独立的源码预览。发布官网时，将该版本的 DMG、EXE 和供本地检查的 `SHA256SUMS.txt` 放入 `release/`，执行以下命令。

```sh
npm run site:public
node tests/site/release.cjs --published
node tests/site/review.cjs --published --strict
node tests/site/rotation.cjs --published
```

The published pages link to the two installers in the matching GitHub Release. Confirm both URLs serve the reviewed files before deploying the contents of `public/` to the root of `gh-pages`. Vercel serves the same directory. The desktop feed is pinned to the official origin.

先确认 GitHub Release 中的两个安装包可以直接下载，且内容与核验过的文件相同。将 `public/` 的内容部署到 `gh-pages` 根目录。Vercel 也直接使用此目录。桌面消息源固定为官方域名。


[版本发布与独立公告 / Release and independent notices](../RELEASE.md)

更新公告只编辑 `site/news.json`。用 `npm run news:preview` 预览，`npm run news:stage` 仅更新本地目录。无需重新打包应用。官网发布构建会向 GitHub 核对正式版标签和两份安装包的摘要。

For news, edit `site/news.json`, preview with `npm run news:preview` and update only the local catalog with `npm run news:stage`. No desktop rebuild is necessary. A full site publication checks the latest GitHub tag and both uploaded digests.
