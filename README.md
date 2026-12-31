<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/press/brand-dark.png">
    <img alt="PaperViz" width="260" src="media/press/brand.png">
  </picture>
</p>

<p align="center">
  <strong>A beautifully simple, open-source reader for research papers.</strong><br>
  Drop in a PDF and start reading. No account or plugins needed.
</p>

<p align="center">
  <a href="https://zevin17.github.io/PaperViz/en.html"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/press/brand-site-dark.png">
    <img alt="Visit the PaperViz website for a tour and downloads" width="234" src="media/press/brand-site.png">
  </picture></a><br>
  <a href="https://github.com/ZEVIN17/PaperViz/releases/download/v0.0.0/PaperViz-V0.0-mac-arm64.dmg">Mac (Apple silicon)</a> · <a href="https://github.com/ZEVIN17/PaperViz/releases/download/v0.0.0/PaperViz-V0.0-win-x64.exe">Windows x64</a> · <a href="docs/GUIDE.md">Guide</a>
</p>

<p align="center">
  <a href="https://zevin17.github.io/PaperViz/en.html"><img width="720" src="media/press/PaperViz-Hero-16x9.webp" alt="Explore PaperViz on the website. BERT’s Figure 1 appears in the paper and in a note with a link to page 3."></a>
</p>

## Your paper on the left, your tools on the right

Choose **Skip setup** to go straight to your desk. No PDF handy? Open the [built-in guide](sample/PaperViz-Guide-en.pdf) and try looking up a word, highlighting a line or writing a note.

Warm paper tones frame a simple two-pane layout. Drag the divider to give a figure or a note more room. Click the active tool again to put the paper back in full view.

### Translate a word or a whole paper

Select a word and choose **Translate** to look it up in the offline English–Chinese dictionary. Connect a translation service to try one paragraph or [read the full translation alongside the original](docs/TRANSLATION.md). Keep reading while it translates, then export a bilingual PDF.

### Write notes that link back to the source

Select a sentence and choose **Quote**. Write your thought beneath it in **Notes**. You can add passages from other papers to the same note. Each page number takes you back to the paper it came from.

### Check a figure or table without losing your place

Select a reference such as “Table 5” and choose **Open in Vision**. **Figures & evidence** shows the table, caption and relevant passages beside the paragraph you’re reading.

For tables with selectable numbers, try **Check values**. Select 84.4 and 83.9 in the MNLI-m column of BERT’s Table 5. The scores differ by **0.5 percentage points**. Quote the result to keep the table, calculation and page link together.

<picture>
  <source media="(max-width: 680px)" srcset="media/press/readme-en-evidence-small.webp">
  <img src="media/press/readme-en-evidence.webp" alt="Two views of BERT Table 5. Scores of 84.4 and 83.9 are selected in the same column. A note links the 0.5-point gap to page 8.">
</picture>

### Ask AI about a passage or a detail in a figure

“Why did the QNLI score drop more when the authors removed next sentence prediction?”

Select a passage or, with a model that supports images, draw a box around a few rows of the table. Review what you’re sending in **Ask AI**. Follow the page links in the answer to check the source before choosing **Keep in notes**.

[Try the comparison with BERT](docs/BERT.md#english)

## Pick up where you left off

Group papers into collections on your desk. Click the last paper’s title to return to your reading position, or open **Recap** for recent notes and chats. Reopen a chat and the question you left half-written is still there.

<picture>
  <source media="(max-width: 680px)" srcset="media/press/readme-en-desk-small.webp">
  <img src="media/press/readme-en-desk.webp" alt="On the desk, BERT is ready to reopen at page 8. Recap sits beside it.">
</picture>

Remember a phrase you wrote? Type it in the desk search box and choose **Find notes**. To compare what different papers say, press **⌘K** on Mac or **Ctrl+K** on Windows to search across papers and save the passages together in a note.

## Keep using your favorite tools

- **Zotero** · [Import a PDF copy](docs/connect/README.md#bring-in-a-zotero-attachment) from an existing collection. Creating a collection and adding a reference require separate permissions.
- **Obsidian** · Export one note as Markdown or PDF, or preview [automatic sync to your vault](docs/connect/README.md#take-a-note-into-obsidian) before enabling it for the entire library, including archived notes.
- **Codex and Claude Code** · Connect an existing client, a local model or a compatible API. You can [choose separate services](docs/connect/README.md#pick-a-service) for translation and chat.

## Installation and data

[PaperViz V0.0](https://github.com/ZEVIN17/PaperViz/releases/tag/v0.0.0) runs on Apple silicon Macs and Windows x64. Open the DMG and drag PaperViz to Applications, or run the Windows installer. The Mac build has an ad hoc signature and no Apple notarization. The Windows installer is unsigned. Keep system protections enabled.

- **On this computer.** PaperViz stores PDF copies, reading positions, annotations and notes locally. Search, highlights and OCR work offline. PaperViz doesn’t separately encrypt the library or backups. [Back up before upgrading](docs/MIGRATION.md).
- **AI chat and full-paper translation** require a provider. A local client may forward excerpts, images and questions to a remote provider and incur charges. [Privacy and data locations](PRIVACY.md#english).

## Open source

[Build from source](docs/DEVELOPMENT.md) · [Contribute](CONTRIBUTING.md) · [Report an issue](https://github.com/ZEVIN17/PaperViz/issues) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

[Apache-2.0](LICENSE) covers the code. The [dictionary](docs/LEXICON.md) uses CC BY-SA 4.0 and the original practice paper is [CC0](https://creativecommons.org/publicdomain/zero/1.0/). Images include cropped and annotated excerpts from [BERT by Devlin et al.](https://aclanthology.org/N19-1423/) (© 2019 ACL, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). [Software and font licenses](THIRD_PARTY.md).
