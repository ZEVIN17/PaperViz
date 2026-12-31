# PaperViz

**Take notes. Keep the source.**

PaperViz is a local-first PDF reader for English and Chinese. Quote a line or a figure in a note, then click the page number to go back. Look up words, search across papers, recognize scanned text and annotate offline.

[简体中文](README.zh-CN.md) · [Website](https://zevin17.github.io/PaperViz/en.html) · [@ZEVIN17](https://github.com/ZEVIN17) · [Download V0.0](https://github.com/ZEVIN17/PaperViz/releases/tag/v0.0.0) · [User guide](docs/GUIDE.md) · [Privacy](PRIVACY.md)

**[macOS · Apple Silicon ↓ DMG](https://github.com/ZEVIN17/PaperViz/releases/download/v0.0.0/PaperViz-V0.0-mac-arm64.dmg)　 ·　 [Windows · x64 ↓ EXE](https://github.com/ZEVIN17/PaperViz/releases/download/v0.0.0/PaperViz-V0.0-win-x64.exe)**

![Figure 1 on page 3 of BERT beside a reading note with the figure, caption and page link](evidence/vzero/showcase/en-note.png)

## A question for BERT

Does removing next sentence prediction cost BERT 10.7 points on SQuAD?

1. Open [page 3 of BERT](https://aclanthology.org/N19-1423.pdf#page=3) and quote Figure 1 in a note. Which of the two pretraining tasks do you think matters more?
2. Check [Table 5 on page 8](https://aclanthology.org/N19-1423.pdf#page=8). SQuAD F1 drops from 88.5 in the first row to 77.8 in the third. The caption reveals a second change. The third model also reads left to right.
3. Compare the first two rows. Removing next sentence prediction alone takes the score from 88.5 to 87.9, a drop of **0.6 points**. Why is the gap wider on QNLI?

The screenshots show annotated excerpts from [BERT by Devlin et al.](https://aclanthology.org/N19-1423/) (NAACL 2019, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Download the paper and drop it into PaperViz to try it yourself.

## Four tools beside the source

Hover over an icon in the right sidebar or use Tab to see its name and shortcut. Use ⌘ on macOS and Ctrl on Windows.

| Shortcut | What you can do |
| --- | --- |
| ⌘1 · [Translation](docs/TRANSLATION.md) | Look up a word in the local dictionary. For a full translation, keep the original open on the left. You can switch papers while the job runs. |
| ⌘2 · [Notes](docs/GUIDE.md) | Collect passages and figures with their page references. Revisit earlier revisions or export to Markdown or PDF. |
| ⌘3 · [Ask AI](docs/connect/README.md) | Ask about a passage, page or paper. Check the cited pages and pick up a previous conversation. |
| ⌘4 · [Figures & evidence](docs/GUIDE.md) | Find a figure by number, read its caption and jump to the paragraphs that discuss it. Select a region for closer inspection. |

![Checking the difference between 84.4 and 83.9 on MNLI-m in Table 5](evidence/vzero/showcase/en-vision.png)

## Pick up where you left off

Two collections fit side by side even in the narrowest window. Scroll the row to see more. The paper you were reading stays in reach on the right. Open it at the saved position or choose **Recap** to revisit its notes and conversations.

![A scrollable row of collections with the last paper and Recap on the right](evidence/vzero/showcase/en-desk.png)

## Install PaperViz

Skip the optional connections and drop in a PDF to start reading, looking up words and taking notes.

- **Mac** — Open the DMG and drag PaperViz to Applications. This build has an ad hoc signature and no Apple notarization.
- **Windows** — Run the EXE and follow the installer. This build is unsigned.

Keep system protections enabled. [Back up your library](docs/MIGRATION.md) before upgrading. [English manual PDF](sample/PaperViz-Guide-en.pdf) · [Run from source](docs/DEVELOPMENT.md#en)

## What leaves your computer?

- PaperViz keeps PDF copies, reading positions, indexes, annotations and notes on your device. Automatic word lookup uses the local dictionary.
- Choose a service for full translation and another for questions, or use the same one for both. Remote providers receive the relevant text, questions and selected materials. Usage may incur charges. Check answers against the cited passages.
- Skip connections during setup or review the suggested locations for Obsidian and Zotero. Creating a collection and adding a reference are separate permissions. See [Connections](docs/connect/README.md) and [Privacy](PRIVACY.md).

## Contributing

Use Node.js 24 or later and npm. Run `npm ci`, set an isolated `PV_HOME` as shown in the [engineering guide](docs/DEVELOPMENT.md), then run `npm start`. Run `npm test` to check the core modules.

[Contributing](CONTRIBUTING.md) · [Changes](CHANGELOG.md) · [Website](docs/site/README.md) · [Security](SECURITY.md)

Code is licensed under [Apache-2.0](LICENSE). The [dictionary](docs/LEXICON.md) uses CC BY-SA 4.0. The original practice paper is [CC0](https://creativecommons.org/publicdomain/zero/1.0/). See [third-party notices](THIRD_PARTY.md) for other software and fonts.
