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
  <strong>Drop in a PDF. Settle in to read.</strong><br>
  An open-source reader with warm paper tones, side-by-side translation and notes.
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

## Open your first paper

Drop a PDF onto the desk and start reading. On first launch, you can choose **Skip setup** and try the sample paper in the [built-in guide](sample/PaperViz-Guide-en.pdf). Reading and note-taking work offline, with no account or plugins to set up.

Select a word to look it up in the offline English–Chinese dictionary. For a longer passage or an entire paper, connect a translation model and [read both versions side by side](docs/TRANSLATION.md).

When a sentence gives you an idea, select it and choose **Quote**. Write your thought beneath it. The note stays with the paper. Click the page number to go back to the passage.

## Check a result in context

The authors refer back to a table you passed five pages ago. Open **Figures & evidence** to bring the table, its caption and the relevant passages alongside the text. Your page stays put.

<picture>
  <source media="(max-width: 680px)" srcset="media/press/readme-en-evidence-small.webp">
  <img src="media/press/readme-en-evidence.webp" alt="Two views of BERT Table 5. Scores of 84.4 and 83.9 are selected in the same column. A note links the 0.5-point gap to page 8.">
</picture>

If the table has selectable values, choose two numbers in **Check values** to see the difference. Quote the result to keep the table, calculation and page link together.

You can also ask Codex about a detail in a figure. Choose a model that accepts images, select the area and review the text that goes with it. In **Ask AI**, follow the links to any pages the answer cites and check them against the paper.

[Try the comparison with BERT](docs/BERT.md#english)

## When you return

Click the title on your desk to pick up where you left off. Open **Recap** for recent notes and conversations. Even a question you typed and never sent is there when you reopen the conversation.

<picture>
  <source media="(max-width: 680px)" srcset="media/press/readme-en-desk-small.webp">
  <img src="media/press/readme-en-desk.webp" alt="On the desk, BERT is ready to reopen at page 8. Recap sits beside it.">
</picture>

If you remember a phrase you wrote but can’t place the paper, type it in the desk search box and choose **Find notes**.

## Installation and data

[PaperViz V0.0](https://github.com/ZEVIN17/PaperViz/releases/tag/v0.0.0) runs on Apple silicon Macs and Windows x64. Open the DMG and drag PaperViz to Applications, or run the Windows installer. The Mac build has an ad hoc signature and no Apple notarization. The Windows installer is unsigned. Keep system protections enabled.

- **On this computer.** PaperViz stores PDF copies, reading positions, annotations and notes locally. Search, highlights and OCR work offline. PaperViz doesn’t separately encrypt the library or backups. [Back up before upgrading](docs/MIGRATION.md).
- **Your choice of model.** AI chat and full-paper translation require a provider. [Connect a local model, a compatible API or an agent](docs/connect/README.md#pick-a-service) such as Codex or Claude Code. You can use a different service for each. A local client may forward excerpts, images and questions to a remote provider and incur charges. [Privacy and data locations](PRIVACY.md#english).
- **Obsidian and Zotero.** Export one note as Markdown or PDF. Preview [Obsidian sync](docs/connect/README.md#take-a-note-into-obsidian) before enabling it for your whole library, including archived notes. [Import a PDF copy from Zotero](docs/connect/README.md#bring-in-a-zotero-attachment). Grant separate permissions to create collections or add references.

## Open source

[Build from source](docs/DEVELOPMENT.md) · [Contribute](CONTRIBUTING.md) · [Report an issue](https://github.com/ZEVIN17/PaperViz/issues) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

[Apache-2.0](LICENSE) covers the code. The [dictionary](docs/LEXICON.md) uses CC BY-SA 4.0 and the original practice paper is [CC0](https://creativecommons.org/publicdomain/zero/1.0/). Images include cropped and annotated excerpts from [BERT by Devlin et al.](https://aclanthology.org/N19-1423/) (© 2019 ACL, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). [Software and font licenses](THIRD_PARTY.md).
