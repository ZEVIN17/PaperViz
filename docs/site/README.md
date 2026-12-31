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

Use `npm run site:source` for an isolated preview without installers. For the live site, put the exact release DMG, EXE and local `SHA256SUMS.txt` in `release/`. Run the following checks before publishing.

`npm run site:source` 生成独立的源码预览。发布官网时，将该版本的 DMG、EXE 和供本地检查的 `SHA256SUMS.txt` 放入 `release/`，执行以下命令。

```sh
npm run site:public
node tests/site/release.cjs --published
node tests/site/review.cjs --published --strict
node tests/site/rotation.cjs --published
```

The published pages link to the two installers in the matching GitHub Release. Confirm both URLs serve the reviewed files before deploying the contents of `public/` to the root of `gh-pages`. Vercel serves the same directory. Set `PV_SITE` and `PV_REPO` together to target a different project.

先确认 GitHub Release 中的两个安装包可以直接下载，且内容与核验过的文件相同。将 `public/` 的内容部署到 `gh-pages` 根目录。Vercel 也直接使用此目录。切换项目时请同时设置 `PV_SITE` 和 `PV_REPO`。
