# PaperViz website · 双语官网

[中文](https://zevin17.github.io/PaperViz/) · [English](https://zevin17.github.io/PaperViz/en.html)

Run the commands from the repository root with Node.js 24+ and Python 3. A local installation of Google Chrome can replace the Playwright Chromium download.

在仓库根目录运行以下命令。需要 Node.js 24+ 和 Python 3。若本机已安装可用的 Google Chrome，可跳过 Chromium 下载。

```sh
npm ci
npx playwright install chromium
npm run site:public
npm install --prefix site/.env-qa --no-save axe-core@4
node tests/site/screen-scope.cjs
node tests/site/release.cjs --source
node tests/site/review.cjs --source
node tests/site/rotation.cjs --source
```

The public site uses the checked-in `public/` directory. Serve its **contents** from the root of the `gh-pages` branch. The Vercel configuration also serves this directory without an install step. The default canonical URL and project can be overridden as a pair with `PV_SITE` and `PV_REPO`. The site includes 16 verified screenshots from the installed reader, the two manuals, the font licenses and a link to the source ZIP. It contains no installers or analytics.

公开站点只发布 `public/` 下的静态文件。将该目录的内容放在 `gh-pages` 分支根目录。Vercel 配置同样直接使用该目录。可以同时指定 `PV_SITE` 和 `PV_REPO` 更换站点与仓库地址。网页包含安装版截图、两份手册、字体许可和源码下载入口。

`npm run site` builds a separate local preview under `site/dist`. A package-linked site uses `--strict` with the repository and site variables. It requires both reviewed release installers and their matching checksums. Publish these links only after the corresponding release is available.

`npm run site` 在 `site/dist` 下生成独立预览。待正式发行包可用后，才使用 `--strict`、仓库和站点变量构建带安装包链接的版本。构建会核验两个平台的安装包。
