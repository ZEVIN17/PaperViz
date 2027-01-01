// The guide doubles as a practice paper. Keep claims in the exercise fictional,
// keep captions in the PDF text layer and collect the screens from an isolated app.
const label = require('../desktop/version-label.cjs')(require('../package.json').version)
module.exports = function content(lang) {
  const zh = lang === 'zh'
  const t = (cn, en) => (zh ? cn : en)
  const names = [
    t('用户指南', 'User guide'),
    t('书桌与课题夹', 'Your desk'),
    t('原文与标注', 'Reading and marking'),
    t('查词与双语阅读', 'Words and translation'),
    t('读图练习', 'A chart to check'),
    t('论文视界', 'Figures and evidence'),
    t('灵感便笺', 'Notes'),
    t('研读助手', 'Asking questions'),
    t('跨篇对读', 'Compare passages'),
    t('连接资料库', 'Your other tools'),
    t('备份与快捷键', 'Backups and shortcuts'),
  ]
  const number = (n) => ('' + n).padStart(2, '0')
  const pages = []
  function page(n, title, lead, body) {
    pages.push(`<section id="p${n}" class="${n === 1 ? 'hero' : ''}">
      <header><strong>PaperViz</strong><span>${t('桌面版 ' + label + '  /  用户指南', 'Desktop ' + label + '  /  User guide')}</span></header>
      <main><div class="eyebrow">${n === 1 ? t('快速入门    /    约 2 分钟', 'Quick start    /    2 minutes') : number(n - 1) + '　/　' + names[n - 1]}</div>
      <h${n === 1 ? 1 : 2}>${title}</h${n === 1 ? 1 : 2}><p class="intro">${lead}</p>${body}</main>
      <footer><span>${n === 1 ? t('可离线练习　·　中英文版', 'Practice offline　·　中文 / English') : names[n - 1]}</span><span>${number(n)}　/　${names.length}</span></footer></section>`)
  }
  const steps = (...items) =>
    '<ol>' +
    items.map((s, i) => '<li><span>' + number(i + 1) + '</span><div>' + s + '</div></li>').join('') +
    '</ol>'
  const tip = (title, body) => `<aside><strong>${title}</strong>${body}</aside>`
  const pic = (key, label) =>
    `<figure><img src="assets/${lang}-${key}.png" alt="${label}"><figcaption>${label}</figcaption></figure>`
  const graph = `<figure class="graph"><svg role="img" aria-label="${t('定位原句耗时中位数，单位为秒', 'Median time to find a sentence in seconds')}" viewBox="0 0 560 194">
    <g stroke="#cedad2">${[0, 3, 6, 9, 12].map((v) => `<path d="M${130 + v * 29} 42v111"/>`).join('')}</g>
    <g font-size="14" fill="#3c594e"><text x="130" y="26">${t('定位原句耗时中位数（秒）', 'Median time to locate a sentence (s)')}</text>
    ${[0, 3, 6, 9, 12].map((v) => `<text x="${130 + v * 29}" y="174" text-anchor="middle">${v}</text>`).join('')}
    ${[12, 7]
      .map(
        (
          v,
          i,
        ) => `<text x="114" y="${75 + 52 * i}" text-anchor="end">${i ? t('句子回链', 'Sentence link') : t('只记页码', 'Page number')}</text>
    <rect x="130" y="${54 + 52 * i}" height="30" width="${29 * v}" fill="${i ? '#397161' : '#9f5938'}"/><text x="${140 + 29 * v}" y="${75 + 52 * i}">${v} s</text>`,
      )
      .join('')}</g></svg>
    <figcaption>${t('图 1. 两种定位方法的耗时。练习用模拟数据。', 'Figure 1. Time to locate a sentence. Simulated data for this exercise.')}</figcaption></figure>`
  page(
    1,
    t('PaperViz 用户指南', 'PaperViz User Guide'),
    t(
      '试着留下一条可以回到原文的便笺。你可以直接在这份 PDF 上操作，无需连接模型。',
      'Make a note you can trace back to the page. Try it right here in this PDF. You can work offline.',
    ),
    `<blockquote><span class="quote">Finding a sentence faster</span> does not tell us whether the reader understood it better.<small>${t('选中整句英文，点浮动栏的「引用」。在引文下写“更快就等于读懂了吗？”，点 p. 1 回到这里。', 'Select the sentence. Choose Quote. Type “Did they understand more?” below it. Click p. 1 to return.')}</small></blockquote>
    <h3>${t('点击目录中的章节跳转', 'Choose a section')}</h3><div class="toc">${names
      .slice(1)
      .map((s, i) => `<a href="#p${i + 2}">${s}<span>${number(i + 2)}</span></a>`)
      .join('')}</div>
    <p class="hint">${t('想先试试读图？跳到第 5 页，比较两组数字。', 'Curious about the evidence? Turn to page 5 and compare two numbers.')}</p>`,
  )
  page(
    2,
    t('把第一篇论文放上书桌', 'Bring in your first paper'),
    t(
      '左上角的返回箭头带你回到书桌。新书库的「PaperViz 入门」课题夹里已有这份指南。',
      'Use the back arrow at the top left to return to your desk. A new library puts this guide in Getting started.',
    ),
    steps(
      t(
        '<b>导入 PDF。</b> 将文件拖入窗口，或点「导入论文」。单篇会直接打开。一次拖入多篇时，可在进度条上停止，已导入的论文会保留。',
        '<b>Import a PDF.</b> Drop one PDF into the window to read it. If you import several, Stop keeps those already added.',
      ),
      t(
        '<b>按问题建课题。</b> 点「新建课题」，给它一个能让你想起研究问题的名字，如「阅读速度与理解」。打开课题夹再导入，或点「从集合添加」。',
        '<b>Start a collection.</b> Name it after a question, such as “Reading speed and comprehension”. Open it before importing, or choose Add existing.',
      ),
      t(
        '<b>整理。</b> 用论文卡片的「管理论文」修正题名和作者，或用「批量管理」一起移动多篇论文。一篇论文一次归入一个课题夹。',
        '<b>Organize.</b> Use Manage paper on a cover to correct the title or author. Use Select to move several papers at once. Each paper belongs to at most one collection.',
      ),
      t(
        '<b>找回来。</b> 在书桌主页左右滚动课题夹时，「继续阅读」会留在原处。点它回到上次读到的那页，点「研究回顾」找回问题草稿和便笺。',
        '<b>Return later.</b> Pick up where you left off stays in view as you scroll through collections. Choose Manage paper → Research recap for drafts and notes.',
      ),
    ) +
      tip(
        t('同一篇论文的不同版本', 'Versions of a paper'),
        t(
          '改文件名再导入会打开同一份副本。修订稿只要内容有改动，就会作为另一份 PDF 保存。可在题名中注明版本，放进同一个课题夹。',
          'Changed files get separate copies. Renaming a PDF keeps its identity.',
        ),
      ),
  )
  page(
    3,
    t('从一句话留下线索', 'Mark a sentence worth revisiting'),
    t(
      '在页码框输入页码可直接跳转。将鼠标停在右侧任一图标上，或按 Tab 移到图标，就能查看用途和快捷键。',
      'Hover over the four icons on the right or use Tab to see their names and shortcuts.',
    ),
    `<blockquote>In a simulated reading task, we recorded how long it took readers to find the same sentence again. We did not test comprehension.</blockquote>` +
      steps(
        t(
          '选中上文的 <b>We did not test comprehension.</b> 这句意为“我们没有测量阅读理解”。在浮动工具栏选一种高亮颜色。',
          'Select <b>We did not test comprehension.</b> Choose a highlight color from the floating toolbar to mark this limitation.',
        ),
        t(
          '想写自己的判断时，选中这句话，点浮动栏的「引用」。单词可以离线查，整句翻译需要模型。',
          'Choose Quote to add your own reasoning. Look up words offline. Translating a sentence requires a model.',
        ),
        t(
          '读到图表引用时，先在侧边查看图表，再回到正文。练习数据见第 5 页。',
          'When the text refers to a chart, inspect it in the side pane while keeping your place. The practice data are on page 5.',
        ),
      ) +
      tip(
        t('扫描件选不中字', 'If a scan has no selectable text'),
        t(
          '在「更多阅读工具」点「识别本页文字」。对照原图检查小数点、单位和公式。已有文字的页可以切回原文字层。',
          'Choose More reading tools → OCR this page. Check decimals and units. You can switch back to an existing text layer.',
        ),
      ),
  )
  page(
    4,
    t('先查一个词，再读整段', 'Start with one word'),
    t(
      '在第 3 页选中 comprehension，点浮动栏的「翻译」。到「词句」里查看本机词典给出的中文释义。',
      'Select comprehension on page 3. Choose Translate from the floating toolbar. Find the Chinese definition under Words.',
    ),
    pic(
      'reader',
      t(
        '双语透镜在右侧打开。拖动中间的分隔线，给需要细读的一侧多留些空间。',
        'Translation opens beside the source. Drag the divider to give either side more room.',
      ),
    ) +
      t(
        '<h3>等译文时继续读</h3><p>在「设置 → 模型服务」连接服务。打开「全文」，选译入语言。需要指定译法时，点「翻译设置 → 从收藏添加术语」。翻译会发送段落和术语表。</p><p>右侧显示处理进度。切换论文仍会继续。可暂停或取消，已译段落保留。完成后对照版式，检查标为「待核对」的数字。</p>',
        '<h3>Keep reading while it translates</h3><p>Connect in AI providers. Use Paper → Translation settings → Add saved terms. Translate all sends passages and terms.</p><p>Watch the passage count or switch papers. Pause or cancel to keep completed passages. Check flagged numbers when the translation opens.</p>',
      ),
  )
  page(
    5,
    t('快了五秒，说明了什么？', 'What do five seconds tell us?'),
    t(
      '模拟任务中，两组读者看完图后，都要找回刚才读到的那句话。计时从关闭图表开始，到定位原句结束。',
      'After closing a chart, how long did readers take to find the original sentence? We timed two groups.',
    ),
    graph +
      t(
        '<figcaption>表 1. 每组各有 20 名读者。下表为模拟数据。</figcaption><table><tr><th>定位方法</th><th>人数</th><th>中位耗时</th><th>理解测验</th></tr><tr><td>只记页码</td><td>20</td><td>12 秒</td><td>未测</td></tr><tr><td>句子回链</td><td>20</td><td>7 秒</td><td>未测</td></tr></table>',
        '<figcaption>Table 1. Simulated results for two groups of 20 readers.</figcaption><table><tr><th>Method</th><th>Readers</th><th>Median</th><th>Comprehension</th></tr><tr><td>Page number</td><td>20</td><td>12 s</td><td>Untested</td></tr><tr><td>Sentence link</td><td>20</td><td>7 s</td><td>Untested</td></tr></table>',
      ) +
      tip(
        t('试着写下一个有边界的结论', 'Write a claim that fits the evidence'),
        t(
          '点右侧「论文视界」，选图 1，点「引用到便笺」。表 1 两组相差 5 秒。要判断理解是否更好，还需测量什么？',
          'Open Figures & evidence. Choose Quote in notes for Figure 1. Check Table 1. Does a five-second gap tell us who understood more?',
        ),
      ),
  )
  page(
    6,
    t('看图时保留原来的位置', 'Keep the paragraph in sight'),
    t(
      '打开右侧「论文视界」，点「图表索引」，查找第 5 页的图 1。先看横轴和单位，再检查两根柱子代表谁。',
      'Open Figures & evidence. Choose Browse and search for Figure 1 on page 5. Check the axis, the units and the groups.',
    ),
    pic(
      'figure',
      t(
        '左边保留正文，右边切换图表。自动裁切可能遗漏图例或脚注。',
        'Stay in the text as you browse figures. An automatic crop can omit a legend or footnote.',
      ),
    ) +
      steps(
        t(
          '点图下的 p. 5 看完整原页。小窗先点「收起」。图不完整时，在原页点「… → 框选图表」。',
          'Click p. 5 for the source. Use Close pane on a small screen. To adjust a crop, choose … → Capture figure on the source page.',
        ),
        t(
          '用「引用到便笺」保留图和回链。需要模型解读时，先确认模型支持图片，再问“横轴的单位是什么？”',
          'Choose Quote in notes to save the image and link. With an image-capable model, try asking “What is the unit on the horizontal axis?”',
        ),
      ),
  )
  page(
    7,
    t('让便笺接着上次的思路', 'Pick up a line of thought'),
    t(
      '右侧打开「灵感便笺」。直接写就能保留想法。选段、译文、图表和采纳的回答会进入正在编辑的那一份。',
      'Open Notes on the right and start writing. Quotes, translations, figures and answers you keep go into the current note.',
    ),
    pic(
      'notes',
      t(
        '打开「全部便笺」后可以搜索正文、按范围筛选，或用每行的菜单整理便笺。',
        'Use All notes to search, change the scope or manage an individual entry.',
      ),
    ) +
      t(
        '<h3>一份主笔记，也可以有多个问题</h3><p>用「新便笺」为另一个问题单独开篇。把持续更新的主笔记置顶，阶段性结束的笔记归档。误删后，点「最近编辑 → 已删除」，选中便笺后点「恢复」。</p><p>引用下方写自己的判断。点引用后的页码能回到证据所在的论文，适合复查结论。</p>',
        '<h3>One main note, as many questions as you need</h3><p>Choose New note for a separate question. Pin a running note or archive a finished one. Choose Recent → Trash, open a note and select Restore.</p><p>Write your interpretation below a quote. Click its page number to revisit the source paper.</p>',
      ),
  )
  page(
    8,
    t('让问题带着证据', 'Ask for evidence'),
    t(
      '先在「设置 → 模型服务」授权可信服务。再打开「研读助手」，核对模型和提问范围。服务可能记录所发内容或计费。',
      'Use Settings → AI providers to connect a trusted model. Check the scope in Ask AI. Providers may log data or charge fees.',
    ),
    pic(
      'chat',
      t(
        '点会话标题打开历史会话。可以搜索问题或回答，再回到原来的讨论。',
        'Open the session title to search questions and answers and resume an earlier discussion.',
      ),
    ) +
      tip(
        t('在第 5 页试着问', 'Try this on page 5'),
        t(
          '“请按表 1 的原始列名抄录两组数值，算出时间差，给出页码。关于阅读理解，哪些判断缺少证据？”',
          '“Copy Table 1, compute the time difference and cite the page. What can we infer about comprehension?”',
        ),
      ) +
      t(
        '<p class="small">点回答的页码核对。确认值得保留时，点「采纳到便笺」或「保存完整讨论到便笺」。</p>',
        '<p class="small">Check the cited page before choosing Keep in notes or Keep discussion in notes.</p>',
      ),
  )
  page(
    9,
    t('把两段原文放在一起读', 'Read two passages together'),
    t(
      '这次练习要用到第 3 页的一句话和第 5 页的一组数据。两段原文来自不同论文时，操作也一样。',
      'Pair a sentence on page 3 with the data on page 5. The same steps work across two different papers.',
    ),
    steps(
      t(
        '按 <b>⌘K</b>，Windows 上按 <b>Ctrl+K</b>。搜索 <b>We did not test</b>。用方向键选中本指南第 3 页的结果，按 <b>Shift+Enter</b> 保留。',
        'Press <b>⌘K</b> on Mac or <b>Ctrl+K</b> on Windows. Search for <b>We did not test</b>. Select page 3 with the arrow keys. Press <b>Shift+Enter</b> to keep it.',
      ),
      t(
        '把搜索词换成<b>模拟任务中</b>，同样保留第 5 页的结果。点「存为对读便笺」，再点「打开便笺」。',
        'Search for <b>After closing a chart</b> and keep the result from page 5. Choose <b>Save as note</b>, then <b>Open note</b>.',
      ),
      t(
        '在两段引文下写下自己的判断。试试分别点 <b>p. 3</b> 和 <b>p. 5</b>，检查每句话的出处。',
        'Write your conclusion below the quotes. Follow <b>p. 3</b> and <b>p. 5</b> to check each passage in context.',
      ),
    ) +
      t(
        '<h3>再读一遍你的结论</h3><p>两组找回原句的中位耗时相差 5 秒。要判断哪一组读得更懂，还需要做什么测试？</p>',
        '<h3>Check your conclusion</h3><p>Median lookup times differed by five seconds. What else would you need to measure to compare comprehension?</p>',
      ) +
      tip(
        t('换成两篇论文', 'When comparing papers'),
        t(
          '便笺保存在第一段引文所在的论文中。从任一篇的「全部便笺」都能找到它。退出前记得保存，临时选段会清空。',
          'Save before quitting. The first paper holds the note. You can find it in All notes from either paper.',
        ),
      ),
  )
  page(
    10,
    t('连接已有的科研工具', 'Connect your research tools'),
    t(
      '在首次设置中核对建议位置和共享范围，点「确认并自动配置」。也可自选仓库、目录或集合，或跳过。',
      'Review the suggested location and sharing permissions. Choose Confirm automatic setup, pick your own vault, folder or collection, or skip.',
    ),
    t(
      '<h3>Zotero　/　使用个人文库</h3><p>在书桌点 Zotero 可单次导入。要双向同步，先连接个人集合，在设置中选择 Zotero 数据目录下的 storage 文件夹。预览后再授权，范围包括全书库现有和新增论文。删除不联动。</p>',
      '<h3>Zotero　/　Your personal library</h3><p>Import once from the desk or connect a personal collection. For two-way sync, select the storage folder in Zotero’s data directory. Preview first. Sync covers all current and future papers. Deletions stay local.</p>',
    ) +
      t(
        '<h3>Obsidian　/　整理阅读笔记</h3><p>确认后在选定位置建立 PaperViz 目录。整库自动同步可写入题录、阅读页、标注、便笺和图片。PDF 和对话留在书库。用 Obsidian 打开仓库，从 Start.md 进入，在「我的思考」下补记，点页码回原文。</p><p>有冲突先检查两版。若文件失踪，检查磁盘和位置。停用同步会保留已写的文件。</p>',
        '<h3>Obsidian　/　Reading notes</h3><p>Automatic sync writes references, reading positions, marks, notes and images across your library. PDFs and chats stay in PaperViz. Open the vault in Obsidian, start with Start.md and follow a page link back.</p><p>Review conflicts and check the disk if files are missing. Disconnecting leaves your files in place.</p>',
      ) +
      tip(
        t('让外部助手参与', 'Working with another assistant'),
        t(
          '在「设置 → CLI · MCP」查看权限，按需复制配置。只分享允许处理的选段。收到带引文的草稿，先点「查看原文」。引文有用但解读有误？选「只摘原文」，确认后保留引文和页码。',
          'Check access in Settings → CLI · MCP. Share only authorized passages. In a linked draft, choose View source. If the interpretation is wrong, choose Keep quote only and confirm.',
        ),
      ),
  )
  page(
    11,
    t('为下次阅读留好备份', 'Make a backup for next time'),
    t(
      '在「设置 → 通用 → 迁移和恢复」选择「备份书库」，保存 JSON。大书库可选「保存独立副本」，生成文件夹。备份未加密，请妥善保管。',
      'In Settings → General → Move or recover, choose Back up for JSON or Save a separate copy for a folder. Keep both private.',
    ),
    t(
      '<h3>换设备前后</h3><p>保留旧书库。用「恢复或导入旧站 JSON」时，重复论文和附带的笔记会跳过。若备份是文件夹，用「打开已有书库」选含 library.sqlite 的目录。抽查便笺与回链。外部仓库另备份。</p>',
      '<h3>Moving to another device</h3><p>Keep the original. Restore or import web JSON skips duplicates and their notes. For a folder, use Open existing library and select the folder with library.sqlite. Back up vaults separately.</p>',
    ) +
      `<h3>${t('常用操作', 'Shortcuts')}</h3><table><tr><th>${t('操作', 'Action')}</th><th>macOS</th><th>Windows</th></tr>` +
      [
        [t('导入论文', 'Import PDF'), 'O'],
        [t('查找', 'Find'), 'F'],
        [t('放大', 'Zoom in'), '+'],
        [t('跨篇对读', 'Compare passages'), 'K'],
      ]
        .map(([label, k]) => `<tr><td>${label}</td><td>⌘ ${k}</td><td>Ctrl ${k}</td></tr>`)
        .join('') +
      '</table>' +
      tip(
        t('再次找到这份指南', 'Reopen this guide'),
        t(
          '书桌底部或「设置 → 帮助与反馈」里有「打开用户指南」。它会按当前界面语言打开。你也可以从通用设置重新运行设置助手。',
          'Choose Open user guide on your desk or in Settings → Help & feedback. It follows your interface language.',
        ),
      ),
  )
  return pages
}
