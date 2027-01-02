'use strict'
const glyphs = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v3q0 2 2 2h12q2 0 2-2v-3"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V3H5a2 2 0 0 0-2 2v10h2"/>',
  zoom: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4"/>',
  close: '<path d="m5 5 14 14M5 19 19 5"/>',
  file: '<path d="M6 2h8l5 5v15H5V2zM14 2v6h5M9 12h6m-6 4h4"/>',
  arrow: '<path d="m5 19 14-14H7m12 0v12"/>',
  next: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  play: '<path fill="currentColor" stroke="none" d="M6 4.8Q6 3 7.8 4l12 7q1.6 1 0 2l-12 7Q6 21 6 19Z"/>',
  pause: '<path stroke-width="4" d="M8 5v14M16 5v14"/>',
  menu: '<path d="M3 7h18M3 16h18"/>',
}
function icon(name) {
  return `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[name]}</svg>`
}
const { reading } = require('./reading.cjs')

function render({
  lang,
  repo,
  prefix,
  version,
  downloads,
  sourceOnly = false,
  screens,
  sizes = {},
  attachments = {},
  guide = 'PaperViz-Guide-' + lang + '.pdf',
}) {
  const zh = lang === 'zh'
  const t = (a, b) => (zh ? a : b)
  const title = t(
    'PaperViz · 读论文，记下带出处的笔记',
    'PaperViz · Read papers and keep notes linked to the source',
  )
  const desc = t(
    '开源的本地 PDF 阅读器。对照译文、查看图表，把不同论文的引文放进同一份便笺。离线查词和标注，可选接入问答模型、Zotero 和 Obsidian。',
    'An open-source PDF reader for Mac and Windows. Read translations side by side, inspect figures and connect notes to their sources. Works offline, with optional AI, Zotero and Obsidian.',
  )
  const edition = require('../desktop/version-label.cjs')(version)
  const here = t('index.html', 'en.html')
  const other = t('en.html', 'index.html')
  const locale = `<a class="locale" lang="${t('en', 'zh-CN')}" href="${other}">${t('English', '简体中文')}</a>`
  const project = repo || 'ZEVIN17/PaperViz'
  const author = project.split('/')[0]
  const gh = 'https://github.com/' + project
  const ready = downloads.some(Boolean)
  const agentInstall =
    !sourceOnly &&
    project === 'ZEVIN17/PaperViz' &&
    !version.startsWith('0.') &&
    downloads.filter(Boolean).length === 2
  const instruction =
    t(
      '帮我从 GitHub 下载安装 PaperViz，并完成默认配置。首次安装时，允许连接你当前已登录的本机客户端，用你的模型配置问答和翻译，并核验两项设置。请按官方指南执行 ',
      'Install PaperViz from GitHub with its default settings. On first install, connect your signed-in local client, use your model for both chat and translation, and verify both settings. Follow ',
    ) +
    gh +
    '/blob/main/INSTALL.md'
  const sourceUrl = gh + '/archive/refs/heads/main.zip'
  const howTo = gh + '/blob/main/docs/DEVELOPMENT.md#' + t('zh', 'en')
  const { highlights, setup, steps, faq, alt: descriptions } = reading(t)
  const ratio = Math.min(
    ...steps.map(({ key }) => (sizes[key] ? sizes[key].width / sizes[key].height : 1440 / 869)),
  )
  function frame(i) {
    return `data-frame="${i}" aria-hidden="${i !== 0}"${i ? ' inert' : ''}`
  }
  function frames(items, first = false) {
    return items
      .map(({ key }, i) => `<div class="scene" ${frame(i)}>${shot(key, first && !i)}</div>`)
      .join('')
  }
  function controls(items) {
    return `<div class="pager">
<button class="rotate" type="button" aria-label="${t('暂停轮播', 'Pause slideshow')}">${icon('pause')}${icon('play')}</button>
${items.map(({ label }, i) => `<button type="button" data-pick="${i}" aria-pressed="${!i}">${label}<span aria-hidden="true"></span></button>`).join('')}
</div>`
  }
  function shot(type, priority = false) {
    const alt = descriptions[type]
    const file = screens[type]
    if (!file) return ''
    const { width, height } = sizes[type] || { width: 1440, height: 869 }
    const preview = file.replace('.png', '.webp')
    const source = width > 960 ? `${file.replace('.png', '-720.webp')} 720w, ${preview} ${width}w` : preview
    return `<a class="shot" href="${file}" data-shot="${type}" aria-label="${t('放大', 'Enlarge')} · ${alt}"><picture>
<source type="image/webp" srcset="${source}" sizes="(max-width:840px) 91vw, (max-width:1360px) 52vw, 710px">
<img width="${width}" height="${height}" src="${file}" fetchpriority="${priority ? 'high' : 'low'}" loading="${priority ? 'eager' : 'lazy'}" alt="${alt}"></picture><span>${icon('zoom')}</span></a>`
  }
  const feedbackFile = 'PaperViz-feedback-' + lang + '.txt'
  const heroAlt = descriptions[highlights[0].key]
  const url = prefix + (zh ? '' : here)
  const image = prefix + 'share-' + lang + '.png'
  return `<!doctype html>
<html lang="${t('zh-CN', 'en')}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}">
<meta name="author" content="${author}">
<meta name="theme-color" content="#f5f0e6"><meta name="color-scheme" content="light dark">
${!repo ? '<meta name="robots" content="noindex,nofollow">' : `<link rel="canonical" href="${url}"><meta property="og:url" content="${url}">`}
<link rel="alternate" hreflang="zh-CN" href="${prefix || 'index.html'}"><link rel="alternate" hreflang="en" href="${prefix}en.html">
<link rel="alternate" hreflang="x-default" href="${prefix || 'index.html'}">
<meta property="og:type" content="website"><meta property="og:site_name" content="PaperViz">
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}">
<meta property="og:locale" content="${t('zh_CN', 'en_US')}"><meta property="og:locale:alternate" content="${t('en_US', 'zh_CN')}">
<meta property="og:image" content="${image}"><meta property="og:image:alt" content="${heroAlt}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${image}"><meta name="twitter:image:alt" content="${heroAlt}">
<link rel="icon" href="mark.svg">${repo ? '<link rel="preload" href="fonts/newsreader.woff2" as="font" type="font/woff2" crossorigin>' : ''}
<link rel="stylesheet" href="screen.css"><script src="desk.js"></script>
</head><body>
<a class="skip" href="#reader">${t('跳至正文', 'Skip to content')}</a>
<header class="wrap">
<a href="${here}" class="brand"><img src="mark.svg" width="42" height="42" alt="">PaperViz</a>
<nav id="links" aria-label="${t('主导航', 'Main')}">
<a href="#setup">${t('快速上手', 'Setup')}</a><a href="#desk">${t('工作台', 'Desk')}</a>
<a href="#guide">${t('阅读工具', 'Tools')}</a><a href="#download">${ready || sourceOnly ? t('下载', 'Download') : t('安装', 'Install')}</a>
</nav>
<div class="utility">
<a class="repository" href="${gh}" aria-label="GitHub · ${project}" title="GitHub · ${project}" target="_blank" rel="noopener"><img src="github.svg" alt="" width="21" height="21"><span>${author}<span class="slug"> / PaperViz</span></span></a>
${locale}
<button id="theme" aria-label="${t('切换主题', 'Switch theme')}">${icon('sun')}</button>
<button id="menu" aria-controls="links" aria-expanded="false" aria-label="${t('导航菜单', 'Navigation menu')}">${icon('menu')}</button></div>
</header>
<main>
<section id="reader" class="hero wrap" tabindex="-1" data-rotation aria-label="${t('PaperViz 功能概览', 'PaperViz highlights')}" aria-roledescription="${t('轮播', 'carousel')}">
${controls(highlights)}
<div class="lead">
<div class="kicker"><span></span>${t('开源的本地论文阅读器', 'Open-source research reader')}<a class="byline" href="https://github.com/${author}" target="_blank" rel="noopener">${author}</a></div>
<h1 class="stack">${highlights.map(({ title }, i) => `<span class="headline" ${frame(i)}>${title}</span>`).join('')}</h1>
<div class="stack intro">${highlights.map(({ body }, i) => `<p ${frame(i)}>${body}</p>`).join('')}</div>
<div class="actions">
${ready || sourceOnly ? `<a class="action primary" href="#download">${icon('download')}<span>${sourceOnly ? t('下载源码', 'Get the source') : t('下载 PaperViz', 'Get PaperViz')}</span></a>` : `<a class="action primary" href="${gh}" target="_blank" rel="noopener"><span>${t('查看 GitHub 项目', 'View on GitHub')}</span>${icon('arrow')}</a>`}
<a class="action secondary" href="#guide"><span>${t('试读 BERT', 'Explore BERT')}</span>${icon('next')}</a>
</div>
</div>
<div class="hero-art stack"><img class="specimen" src="specimen.svg" alt="">
${frames(highlights, true)}
</div>
</section>
<section id="setup" class="wrap chapter setup" aria-labelledby="setup-title">
<div class="chapter-copy">
<div class="kicker"><span></span>${t('快速上手', 'Getting started')}</div>
<h2 id="setup-title">${t('从你常用的工具开始。', 'Start with the tools you know.')}</h2>
<p>${t('在书桌管理 Zotero 文献，自动整理 Obsidian 笔记。先预览，再授权。', 'Manage Zotero papers from the desk and organize notes in Obsidian. Preview changes before you opt in.')}</p>
<p>${t('在设置中连接 WorkBuddy 等服务，分别选择问答和翻译模型。', 'Connect WorkBuddy or another provider in Settings. Choose separate models for chat and translation.')}</p>
</div>
<div class="setup-tour" data-rotation role="group" aria-label="${t('首次设置', 'First launch')}" aria-roledescription="${t('轮播', 'carousel')}">
${controls(setup)}
<div class="stack">${frames(setup)}</div>
</div>
</section>
<section id="desk" class="wrap chapter library" aria-labelledby="desk-title">
<div class="chapter-copy">
<div class="kicker"><span></span>${t('本地工作台', 'Your local library')}</div>
<h2 id="desk-title">${t('回到上次读的那一页。', 'Right where you left off.')}</h2>
<p>${t('按课题整理 PDF，论文、便笺和标注都保存在本机。只记得一句话？搜原文，或在全部便笺里找回自己的想法。', 'Group PDFs by topic. Papers, notes and highlights stay on your computer. Remember a phrase? Search the text or look through all your notes.')}</p>
<p>${t('点「继续阅读」，回到 BERT 第 8 页。打开「研究回顾」，上次记下的疑问和讨论还在。', 'Resume BERT on page 8 in one click. Open Recap to revisit the notes and conversations you left there.')}</p>
</div>
${shot('desk')}
</section>
<section id="guide" class="wrap modules" aria-labelledby="guide-title">
<div class="kicker"><span></span>${t('阅读工具', 'Reading tools')}</div>
<h2 id="guide-title">${t('带着问题读 BERT。', 'Read BERT, one question at a time.')}</h2>
<div class="desk">
<div class="guide-body">
<div class="steps" role="tablist" aria-labelledby="guide-title">
${steps.map(({ key, label }, i) => `<button role="tab" id="step-${key}" aria-controls="panel-${key}" aria-selected="${!i}" tabindex="${i ? -1 : 0}">${label}</button>`).join('')}
</div>
<div class="panels">
${steps
  .map(
    ({
      key,
      title,
      body,
      page,
      question,
    }) => `<div role="tabpanel" id="panel-${key}" aria-labelledby="step-${key}" tabindex="0">
<h3>${title}</h3>
<p class="aside">${question}</p>
<p>${body}</p>
<a class="text-link" href="https://aclanthology.org/N19-1423.pdf#page=${page}" target="_blank" rel="noopener">${t('查看原文第 ' + page + ' 页', 'View page ' + page + ' of the paper')} ${icon('arrow')}</a>
<template>${shot(key)}</template>
</div>`,
  )
  .join('')}
</div>
</div>
<div class="guide-visual" style="--shot-ratio:${ratio}">${shot(steps[0].key)}</div>
</div>
<p class="credit">${t('演示论文', 'Featured paper')}<span aria-hidden="true"> · </span><a href="https://aclanthology.org/N19-1423/" target="_blank" rel="noopener">Devlin et al., BERT</a> (NAACL 2019). ${t('原文截图含选段与标注', 'Paper excerpts shown with annotations')}. <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a></p>
</section>
<section id="download" class="wrap download" aria-labelledby="download-title">
<div class="columns">
<div><h2 id="download-title">${t('下载 PaperViz', 'Get PaperViz')}</h2><p>${edition} · ${t('免费开源，无需注册。', 'Free and open source. No account required.')}</p>
${sourceOnly ? `<p class="fine">${t('下载源码，按指南在 Mac 或 Windows 上运行。', 'Download the source and follow the guide to run PaperViz on macOS or Windows.')}</p>` : repo ? `<a class="text-link" href="${gh}/releases/tag/${require('../desktop/version-label.cjs').tag(version)}">${t('版本说明', 'Release notes')} ${icon('arrow')}</a>` : ready ? '' : `<p class="fine">${t('此预览未附安装包。', 'This preview does not include installers.')}</p>`}
${
  agentInstall
    ? `<div class="install-agent"><button type="button" class="text-link" id="copy-install" data-command="${instruction}"><span aria-live="polite">${t('让 AI 帮我安装', 'Install with AI')}</span>${icon('copy')}</button>
<textarea id="install-command" readonly hidden aria-label="${t('安装指令', 'Installation prompt')}" rows="4"></textarea></div>`
    : ''
}
</div>
<div class="packages">${
    sourceOnly
      ? `
<div><div><strong>${t('项目源码', 'Source code')}</strong><small>GitHub · main</small></div>
<a class="action secondary" href="${sourceUrl}" aria-label="${t('下载 PaperViz 源码 ZIP', 'Download PaperViz source ZIP')}">${icon('download')} ZIP</a></div>
<div><div><strong>${t('运行指南', 'Run PaperViz')}</strong><small>Node.js 24+ · npm</small></div>
<a class="action secondary" href="${howTo}">${t('查看', 'Guide')} ${icon('arrow')}</a></div>`
      : downloads
          .map(
            (
              d,
              i,
            ) => `<div><div><strong>${i ? 'Windows' : 'macOS'}</strong><small>${i ? 'x64' : 'Apple Silicon'}${d ? ' · ' + d.mb + ' MB' : ''}</small></div>
${d ? `<a class="action secondary" href="${d.url}" download aria-label="${t('下载', 'Download')} ${d.name}">${icon('download')} ${i ? 'EXE' : 'DMG'}</a>` : `<small>${t('尚无安装包', 'Build unavailable')}</small>`}</div>`,
          )
          .join('')
  }</div>
</div></section>
<section id="help" class="wrap columns faq"><div><h2>${t('常见问题', 'Good to know')}</h2>
<a class="text-link" id="guide-pdf" download href="${guide}" target="_blank" rel="noopener">${icon('file')} ${t('使用手册 PDF', 'User guide PDF')}</a>
<p class="fine">${t('可在「设置 → 帮助与反馈」预览反馈。分享前，请检查截图中的私人信息。', 'Preview a report in Settings → Help & feedback. Check screenshots for private details before sharing.')}</p>
<a class="text-link" href="${gh}/issues/new/choose" target="_blank" rel="noopener">${t('在 GitHub 提交反馈', 'Report an issue on GitHub')} ${icon('arrow')}</a>
${repo ? '' : `<br><a class="text-link" href="${feedbackFile}" download data-file="${attachments[feedbackFile] || ''}">${icon('download')} ${t('下载反馈模板', 'Download feedback template')}</a>`}
</div><div>${faq.map(([q, a, page]) => `<details><summary>${q}</summary><p>${a}${page ? `<br><a class="text-link" href="${guide}#page=${page}" target="_blank" rel="noopener">${t('使用手册 · 第 ' + page + ' 页', 'User guide · p. ' + page)} ${icon('arrow')}</a>` : ''}</p></details>`).join('')}</div></section>
</main>
<footer id="project" class="wrap"><div><a class="brand" href="${here}"><img src="mark.svg" width="32" height="32" alt="">PaperViz</a>
<small>by <a class="author" href="https://github.com/${author}" target="_blank" rel="noopener">${author}</a></small></div>
<div><a href="${gh}" target="_blank" rel="noopener">GitHub ${icon('arrow')}</a><a href="LICENSE.txt">Apache 2.0</a><a href="dictionary-notice.txt">${t('词典许可', 'Dictionary license')}</a><a href="#help">${t('帮助与反馈', 'Help & feedback')}</a><a lang="${t('en', 'zh-CN')}" href="${other}">${t('English', '简体中文')}</a></div></footer>
<dialog id="viewer" aria-labelledby="viewer-title"><form method="dialog"><h2 id="viewer-title"></h2>
<button id="zoom" type="button" aria-pressed="false" aria-label="${t('放大界面', 'Zoom image')}">${icon('zoom')}</button>
<button autofocus aria-label="${t('关闭', 'Close')}">${icon('close')}</button></form><div class="frame"></div></dialog>
</body></html>`
}
module.exports = { render }
