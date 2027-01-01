'use strict'

function reading(t) {
  const alt = {
    welcome: t('PaperViz 首次启动的欢迎页', 'The PaperViz welcome screen'),
    space: t('选择阅读主题、界面字号和书库位置', 'Reading theme, type size and library location'),
    agent: t(
      'PaperViz 已检测到本机的 Codex，等待授权',
      'PaperViz detects Codex and asks for permission to connect',
    ),
    desk: t(
      '书桌上有六篇论文，继续阅读会回到 BERT 第 8 页',
      'Six papers on the desk, with a shortcut back to page 8 of BERT',
    ),
    translate: t(
      '选中 bidirectional，在原文旁查到「双向的」',
      'Looking up “bidirectional” in the local English–Chinese dictionary',
    ),
    note: t(
      '把 BERT 图 1 连同题注和页码引用到便笺',
      'A reading note with Figure 1 from BERT, its caption and a link back to page 3',
    ),
    chat: t(
      '把表 5 附在问题里，追问该选哪两组作对照',
      'A draft question about the right comparison, with Table 5 attached',
    ),
    vision: t(
      '核对 BERT 表 5 中的两项准确率，84.4 减去 83.9 得到 0.5',
      'Checking two accuracy scores in Table 5 of BERT, 84.4 minus 83.9 equals 0.5',
    ),
  }
  const highlights = [
    {
      key: 'note',
      label: t('轻松上手', 'Get started'),
      title: t('随手一记，<br><span>自带出处。</span>', 'Take notes.<br><span>Keep the source.</span>'),
      body: t(
        '拖入 PDF，选中一句话或一张图。<br>记下想法，点页码就能回到原文。',
        'Drop in a PDF and quote a line or a figure. Click the page number in your note to go back.',
      ),
    },
    {
      key: 'desk',
      label: t('本地管理', 'Your library'),
      title: t(
        '合上论文，<br><span>下次接着读。</span>',
        'Close the paper.<br><span>Keep your place.</span>',
      ),
      body: t(
        '论文和便笺按课题保存在本机。<br>书桌记得你上次翻到的那一页。',
        'Keep papers and notes on your computer, organized by topic. Your desk remembers where you stopped.',
      ),
    },
    {
      key: 'vision',
      label: t('深入研读', 'Read closely'),
      title: t('一张表，<br><span>值得多问一句。</span>', 'Look closer.<br><span>Ask why.</span>'),
      body: t(
        '对照译文、核算差值、带着图表提问。<br>四个工具，都在原文旁。',
        'Translate a passage, check a difference in a table, then ask a question with the table attached.',
      ),
    },
  ]
  const setup = [
    { key: 'welcome', label: t('开始设置', 'Welcome') },
    { key: 'space', label: t('阅读空间', 'Workspace') },
    { key: 'agent', label: t('研读助手', 'Assistant') },
  ]
  const steps = [
    {
      key: 'translate',
      label: t('翻译', 'Translate'),
      page: 8,
      title: t('先读懂一个词。', 'Start with one word.'),
      body: t(
        '选中 bidirectional，本机词典给出「双向的」。翻译全文时优先处理当前页，点「先读译文」就能边译边读。',
        'Look up “bidirectional” offline. Full translation prioritizes your page. Choose “Read saved text” to read while other pages finish.',
      ),
      question: t(
        '“双向”指的是预训练时能同时看到左右两边的词，还是微调时才加上的能力？',
        'Does BERT see both sides of a word in pretraining, or only during fine-tuning?',
      ),
    },
    {
      key: 'note',
      label: t('便笺', 'Notes'),
      page: 3,
      title: t('把图和疑问记在一起。', 'Keep the figure with the question.'),
      body: t(
        '把图 1 引用到便笺，题注和页码也会一起带过来。下次读到自己的批注，点页码就能回到图旁。',
        'Quote Figure 1 in a note. PaperViz brings the caption and page number along. Click the page number to see the figure in context.',
      ),
      question: t(
        '图 1 里有两个预训练任务。如果只保留遮词预测，模型还擅长判断句子之间的关系吗？',
        'Figure 1 shows two pretraining tasks. How well would the model handle sentence pairs with masked language modeling alone?',
      ),
    },
    {
      key: 'chat',
      label: t('问答', 'Ask AI'),
      page: 8,
      title: t('换一组对照，结论还成立吗？', 'Which comparison is fair?'),
      body: t(
        '把表 5 附在问题里。前两行只差一个训练任务，SQuAD 的 F1 从 88.5 降到 87.9，相差 0.6 分。第三行还把双向阅读改成了从左到右。',
        'Attach Table 5 to your question. Removing next sentence prediction alone lowers SQuAD F1 by 0.6 points, from 88.5 to 87.9. The third row also switches to left-to-right training.',
      ),
      question: t(
        '去掉下一句预测，SQuAD 的 F1 就从 88.5 降到 77.8？这 10.7 分都源于同一个改动吗？',
        'Can removing next sentence prediction alone explain the 10.7-point drop from 88.5 to 77.8?',
      ),
    },
    {
      key: 'vision',
      label: t('图表', 'Figures'),
      page: 8,
      title: t('点两个数，核对差值。', 'Check the difference.'),
      body: t(
        '在表 5 里选中 84.4 和 83.9，PaperViz 算出 MNLI-m 准确率相差 0.5 个百分点。再看旁边的 QNLI 列，同一对模型相差 3.5 个百分点。',
        'Select 84.4 and 83.9 in Table 5. PaperViz shows a gap of 0.5 percentage points on MNLI-m. For the same two models, the gap on QNLI is 3.5 points.',
      ),
      question: t(
        '两项任务都要读一对句子，为什么去掉同一个训练目标，影响却差这么多？',
        'Both tasks use sentence pairs. Why might the same change affect them so differently?',
      ),
    },
  ]
  const faq = [
    [
      t('没有账号或网络，可以先做什么？', 'Can I start offline?'),
      t(
        '直接拖入 PDF，就能查词、搜索、看图、标注和写便笺。全文翻译和 AI 问答需要连接模型，基础阅读无需注册。',
        'Drop in a PDF to search, look up words, inspect figures, annotate and take notes offline. Full translations and AI answers need a model connection.',
      ),
    ],
    [
      t('图表、公式和扫描页怎么读？', 'What about figures, equations and scans?'),
      t(
        '在「论文视界」打开图表，点页码核对完整原页。裁切不全时，可在原页手动框选。扫描件选不中字时，在「更多阅读工具」中点「识别本页文字」。请对照原件复核公式、小数点和单位。',
        'Open Figures & evidence and follow a page link to check the full source. Capture a region by hand if a crop misses part of the figure. For a scan, choose More reading tools → OCR this page. Verify equations, decimals and units in the original.',
      ),
    ],
    [
      t('翻译进度怎么算？', 'How does translation progress work?'),
      t(
        '解析时显示已读页数。翻译时按已保存译文对应的原文长度计算百分比。原样保留的数字、公式等单列。每批译文保存后，点「先读译文」就能对照原文。',
        'First you see how many pages have been parsed. The percentage then tracks source text with saved translations. Unchanged passages such as equations appear separately. Choose “Read saved text” to compare available passages with the original.',
      ),
      4,
    ],
    [
      t('翻译和问答可以用不同的模型吗？', 'Can I use different models for translation and chat?'),
      t(
        '可以。首次设置或在「设置 → 模型服务」中分别选择，也可以在同一服务下使用不同模型。支持自备 OpenAI 或 Anthropic Messages 格式的接口。常用问答模型可在对话里切换。',
        'Yes. Pick both models during setup or in Settings, even if they use the same provider. Custom endpoints support OpenAI and Anthropic Messages formats. You can switch saved chat models in a conversation.',
      ),
      4,
    ],
    [
      t('全文翻译可以暂停吗？', 'Can I pause a translation?'),
      t(
        '可以。回到书桌或打开另一篇论文，翻译会继续。暂停、取消或退出应用后，已保存的译文都会保留。退出后，再次打开应用需手动续译。',
        'Yes. You can read another paper while a translation runs. Pausing, cancelling or quitting keeps saved passages. If you quit, resume the translation when you reopen the app.',
      ),
      4,
    ],
    [
      t('译文在原页上放不下怎么办？', 'What if a translation does not fit?'),
      t(
        '保版导出始终保留原始 PDF。文字框空间不足或定位不确定时，原文留在页上，译文放入关联译注。请对照原件检查图表和引文。',
        'PaperViz keeps the original PDF. When text will not fit or its position is uncertain, the source stays visible and a linked note carries the translation. Check tables and citations against the original.',
      ),
    ],
    [
      t('提问时，哪些内容会交给模型？', 'What does the model receive?'),
      t(
        '自动查词只用本机词典。手动查词时，允许模型补译可能会发送词句和附近原文。提问或翻译时，相关文字、图像、术语表、问题和对话可能发给所选服务。「对照摘录」只带当前页、另一篇的摘录和问题，不附会话历史。使用 Codex、自备 API 或其他服务前，请确认资料可分享并了解费用。',
        'Automatic lookups stay on your device. If you enable AI fallback for manual lookups, the passage and nearby text may go to your provider. AI questions and translations may send text, images, glossary terms, questions and chat history to your provider. Compare sources sends the current page, an excerpt from another paper and your question, without chat history. Check permissions and costs before using Codex, your API or another provider.',
      ),
    ],
    [
      t('自动配置会写入 Obsidian 的哪些内容？', 'What does automatic setup write to Obsidian?'),
      t(
        '先确认谁能访问你的笔记库。开启整库同步后，PaperViz 会在选定目录写入题录、阅读位置、标注、便笺和图片，可能含有原文摘录。PDF、普通聊天和查词记录不会同步到笔记库。关闭同步后，已写入的文件会保留。',
        'Check who can access your vault first. Library sync saves references, reading positions, highlights, notes and images in your chosen folder. Notes may contain quotes. PDFs, chat history and word lookups stay out of the vault. Turning sync off leaves existing files in place.',
      ),
      10,
    ],
    [
      t('Zotero 会收到我的论文吗？', 'Does PaperViz upload my PDFs to Zotero?'),
      t(
        '默认只在你确认导入时从 Zotero 复制附件。单独开启双向同步后，书桌上已有和新增的论文会复制到所选个人集合，两边各留一份 PDF。删除不会传到另一端。Zotero 可按自身设置上传文件，选择网页写入会使用 Zotero 云端存储。',
        'By default, importing copies PDFs from Zotero. If you enable two-way sync, existing and new papers on your desk go to the selected personal collection. Both apps keep a copy. Deletions stay on one side. Zotero may upload files according to its settings. Web writes use Zotero cloud storage.',
      ),
      10,
    ],
    [
      t('可以让外部助手只看一个选段吗？', 'Can I share just one passage with an external assistant?'),
      t(
        '在「设置 → CLI · MCP」选「仅分享选段」。启用接口后，可核对选段、查看所属论文题录、打开该页或提交待采纳草稿。能读取会话文件的本机程序都有这些权限，外部工具也可能联网。若选择「全库题录」，撤销选段后仍可核对任一已索引页的引文。请断开接口来停止访问。',
        'Choose Only shared passage in Settings → CLI · MCP. Enabled tools can check that passage, see its paper’s metadata, open the page or propose a draft. Local programs that can read the session file have this access. External tools may go online. With Library metadata, tools can still verify quotes on any indexed page after you clear the passage. Disconnect to stop access.',
      ),
    ],
    [
      t('更换电脑时要保留什么？', 'What should I back up when moving computers?'),
      t(
        '从「设置 → 通用 → 迁移和恢复」备份书库，另行备份外部仓库。保留旧书库，在新电脑恢复后，抽查一份便笺、一条回链和一张原图，再重新连接服务。备份含论文和私人笔记，请妥善保管。',
        'Use Settings → General → Move or recover to back up your library. Back up external vaults separately. Keep the original library until you have restored the copy, checked a note, a page link and a figure, and reconnected services. Keep the backup private.',
      ),
    ],
  ]
  return { highlights, setup, steps, faq, alt }
}

function feedback(lang, version) {
  const entries =
    lang === 'zh'
      ? [
          'PaperViz ' + version + ' 反馈草稿',
          '此文件仅供本机填写，不会自动提交。分享前，请删除姓名、密钥、文件路径、论文原文和截图中的私人信息。',
          '你想完成什么操作？',
          '使用的系统与版本',
          '能否用内置用户指南或示例论文复现？请写明页码与步骤。',
          '预期结果',
          '实际发生了什么？如有报错，请只保留必要且已脱敏的内容。',
        ]
      : [
          'PaperViz ' + version + ' feedback draft',
          'This file stays on your device. Nothing is submitted automatically. Remove names, keys, file paths, paper excerpts and private details in screenshots before sharing.',
          'What were you trying to do?',
          'Operating system and version',
          'Can you reproduce this with the built-in guide or sample paper? Include the page and steps.',
          'What did you expect?',
          'What happened? Include only the relevant, redacted parts of error messages.',
        ]
  return entries.join('\n\n') + '\n'
}

module.exports = { reading, feedback }
