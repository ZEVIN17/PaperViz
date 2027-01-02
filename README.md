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
  Set up notes and references in one click, then drop in a PDF.
</p>

<p align="center">
  <a href="https://zevin17.github.io/PaperViz/en.html"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/press/brand-site-dark.png">
    <img alt="Visit the PaperViz website for a tour and downloads" width="234" src="media/press/brand-site.png">
  </picture></a><br>
  <a href="https://github.com/ZEVIN17/PaperViz/releases/download/v1.0/PaperViz-V1.0-mac-arm64.dmg">Mac (Apple silicon)</a> · <a href="https://github.com/ZEVIN17/PaperViz/releases/download/v1.0/PaperViz-V1.0-win-x64.exe">Windows x64</a> · <a href="#installation-and-data">Install with AI</a> · <a href="docs/GUIDE.md">Guide</a>
</p>

<p align="center">
  <a href="https://zevin17.github.io/PaperViz/en.html"><img width="720" src="media/press/PaperViz-Hero-16x9.webp" alt="Explore PaperViz on the website. BERT’s Figure 1 appears in the paper and in a note with a link to page 3."></a>
</p>

<p align="center">
  <a href="#get-started">Get started</a> · <a href="#reading-tools">Reading tools</a> · <a href="#compare-papers">Compare papers</a> · <a href="#integrations">Integrations</a> · <a href="#installation-and-data">Installation</a>
</p>

**V1.0** · Connect your models and Zotero in Settings. Open a shared note from either paper. Click the desk envelope for updates and tips. [Back up before upgrading](docs/MIGRATION.md)

## Get started

Choose **Get started** the first time you open PaperViz. Try **Study** for warm paper tones or **Darkroom** for late nights. Pick a type size and a home for your library.

<p align="center">
  <a href="evidence/vzero/showcase/en-space.png"><img width="620" src="media/press/tour-en-setup.webp" alt="Reading preferences with Study, Darkroom and System themes, type size and local library settings."></a>
</p>

In **Notes and papers**, check the folder and collection and choose **Connect**. Review the scope and file count before approving sync. You can also set this up later.

<p align="center">
  <img width="620" src="docs/connect/en-link.png" alt="Notes have synced. The linked Zotero collection is ready for preview.">
</p>

### A desk that remembers your place

Create a collection for each research topic and drop in a PDF. No account or plugins needed. No paper handy? Open the [built-in guide](sample/PaperViz-Guide-en.pdf) to try highlighting, looking up a word and quoting a passage.

<p align="center">
  <a href="evidence/vzero/showcase/en-desk.png"><picture>
    <source media="(max-width: 680px)" srcset="media/press/tour-en-desk-small.webp">
    <img width="720" src="media/press/tour-en-desk.webp" alt="Papers grouped into collections on the desk. BERT is ready to reopen at page 8, next to Recap.">
  </picture></a>
</p>

Stopped on page 8 of BERT yesterday? Click the title to return to that spot. **Recap** brings back recent notes and chats, including the question you left half-written.

## Reading tools

Open the [BERT paper](https://aclanthology.org/N19-1423.pdf). Keep the paper on the left and switch tools on the right. Drag the divider to give a figure more room or click the active tool again to hide the sidebar.

### Notes · Write your question under the figure

Figure 1 on page 3 shows BERT’s two pretraining tasks. In **Figures & evidence**, choose **Quote in notes** to save the diagram, caption and page link together. Jot down a question underneath. *Which tasks would suffer most if we dropped next sentence prediction?*

<p align="center">
  <a href="evidence/vzero/showcase/en-note.png"><picture>
    <source media="(max-width: 680px)" srcset="media/press/tour-en-notes-small.webp">
    <img width="720" src="media/press/tour-en-notes.webp" alt="BERT’s Figure 1 on page 3 beside a note containing the diagram, its caption, a page link and a reader’s question.">
  </picture></a>
</p>

When you reach the results, click **p. 3** in the note to revisit the diagram. To keep a sentence alongside it, select the text and choose **Quote**.

### Translate · Look up a word or read side by side

Select *bidirectional* on page 8 and choose **Translate**. The English–Chinese dictionary shows 双向 next to the sentence you’re reading. It works offline.

<p align="center">
  <a href="evidence/vzero/showcase/en-translate.png"><img width="650" src="media/press/tour-en-word.webp" alt="The paper highlights “bidirectional” on the left. The offline dictionary shows its pronunciation and Chinese meaning, 双向, on the right."></a>
</p>

Try a paragraph or translate the full paper. PaperViz prioritizes the page you are reading and runs batches in parallel when your provider supports it. Progress tracks the length of source text with saved translations. Unchanged passages such as equations are listed separately. Choose **Read saved text** to start early, then [export a bilingual PDF](docs/TRANSLATION.md).

<details>
<summary>See how the figures, captions and tables line up</summary>

<p align="center">
  <img width="720" src="media/press/tour-en-parallel.webp" alt="Page 3 of the practice paper and its Chinese translation, with a diagram, caption and table in both panes.">
</p>

This example uses the PaperViz practice paper and its companion translation. Check numbers and units against the original, especially in formulas and dense tables.

</details>

### Figures & evidence · Check Table 5 without losing your place

Select “Table 5” in the text and choose **Open in Vision**. The table, caption and related passages appear on the right. Your paragraph stays in view on the left.

<p align="center">
  <a href="evidence/vzero/showcase/en-vision.png"><picture>
    <source media="(max-width: 680px)" srcset="media/press/tour-en-table-small.webp">
    <img width="720" src="media/press/tour-en-table.webp" alt="Two details from Table 5. The selected MNLI-m scores are 84.4 and 83.9. Check values shows 84.4 − 83.9 = 0.5.">
  </picture></a>
</p>

Choose **Check values** and select **84.4** and **83.9** in the MNLI-m column. The two accuracy scores differ by **0.5 percentage points**. Quote the calculation in your note. Now **p. 8** takes you to Table 5 and **p. 3** takes you back to Figure 1.

### Ask AI · Bring the table into the conversation

> SQuAD F1 fell from 88.5 to 77.8. Can we attribute all 10.7 points to removing next sentence prediction?

Select the caption to start a question. If your model accepts images, you can also draw a box around the rows you want to discuss. Check the attachments before sending.

<p align="center">
  <a href="evidence/vzero/showcase/en-chat.png"><picture>
    <source media="(max-width: 680px)" srcset="media/press/tour-en-chat-small.webp">
    <img width="720" src="media/press/tour-en-chat.webp" alt="A draft question in Ask AI includes the caption and an image from Table 5 and asks which rows to compare.">
  </picture></a>
</p>

<details>
<summary>Check it yourself. Which two rows would you compare?</summary>

**The first two.** SQuAD F1 falls from 88.5 for BERT BASE to 87.9 for No NSP, a **0.6-point** gap. The third row also switches from bidirectional to left-to-right training. That second change means the 10.7-point gap can’t be attributed to removing next sentence prediction alone.

[Walk through Figure 1 and Table 5](docs/BERT.md#english)

</details>

Follow page links in the answer to check the original. Choose **Keep in notes** for the parts you want to save.

## Compare papers

One paper says *strengthens*. Another says *weakens*. Press <kbd>⌘K</kbd> on Mac or <kbd>Ctrl+K</kbd> on Windows to search both for the same term. Press <kbd>Shift</kbd> + <kbd>Enter</kbd> to keep each passage and read them side by side.

<p align="center">
  <img width="720" src="media/press/tour-en-compare.webp" alt="A sample search for “anchor” in Compare passages. One excerpt says “strengthens” and the other says “weakens”.">
</p>

Choose **Save as note** and write your take under the two quotes. You can reopen it from **All notes** in either paper. Each page link goes back to its own source.

## Integrations

### Zotero · Sync your desk and collection both ways

Allow local access in Zotero and leave it running. Choose **Zotero** on your desk, search by title or author, then confirm the attachment to [import a PDF copy](docs/connect/README.md#bring-in-a-zotero-attachment). Creating a collection and adding a reference require separate permissions.

To manage a collection from the desk, choose [Full management](docs/connect/README.md#sync-papers-and-pdfs-both-ways) and **Authorize and sync**. Opt into trash, restore, notes and highlights separately. **Two-way sync** keeps deletions local. Local sync runs automatically. Web sync is manual.

<p align="center">
  <img width="720" src="media/press/tour-en-zotero.webp" alt="The Zotero button on the desk and the control for checking the Zotero personal library during setup.">
</p>

### Obsidian · Keep writing in your vault

[Preview the sync scope](docs/connect/README.md#take-a-note-into-obsidian) before turning on automatic sync. PaperViz keeps one Markdown file per paper up to date with your reading position and notes. Add your own writing under **My reflections**.

<p align="center">
  <img width="620" src="media/press/tour-en-sync.webp" alt="Obsidian settings showing the sync preview control and a successfully synced practice paper.">
</p>

Automatic sync covers the whole library, including archived notes. For a single note, export Markdown or PDF.

### AI providers

In **Settings → AI providers**, choose **WorkBuddy** or **Antigravity** and click **Connect**. Approve the official component if needed. Find DSH NEXT under **DSH**.

Use Codex, Claude Code, Google Antigravity, DSH, WorkBuddy, OpenCode, a local model or a custom endpoint with OpenAI or Anthropic Messages format. During setup or in Settings, [choose a translation model and a chat model](docs/connect/README.md#pick-a-service), even on the same service. Save several chat models and switch in the conversation to inspect a figure or discuss a result.

<p align="center">
  <a href="evidence/vzero/showcase/en-agent.png"><img width="620" src="media/press/tour-en-agent.webp" alt="The assistant picker lists Codex, Claude Code, local models and API options. Codex is detected and awaits permission."></a>
</p>

## Installation and data

**Install with AI**　Send this prompt to an assistant that can install apps and operate your desktop.

```text
Install PaperViz from GitHub with its default settings. On first install, connect your signed-in local client, use your model for both chat and translation, and verify both settings. Follow https://github.com/ZEVIN17/PaperViz/blob/main/INSTALL.md
```

On first install, the assistant connects its supported local client and verifies both model settings. You can install and read the User Guide without a model account. Updates preserve your library, permissions and model choices. [Installation skill](integrations/paperviz-install/SKILL.md)

| [PaperViz](https://github.com/ZEVIN17/PaperViz/releases/latest) | Installation |
| --- | --- |
| [Mac (Apple silicon) · DMG](https://github.com/ZEVIN17/PaperViz/releases/download/v1.0/PaperViz-V1.0-mac-arm64.dmg) | Open the DMG and drag PaperViz to Applications |
| [Windows x64 · EXE](https://github.com/ZEVIN17/PaperViz/releases/download/v1.0/PaperViz-V1.0-win-x64.exe) | Run the EXE and follow the prompts |

[Release notes and checksums](https://github.com/ZEVIN17/PaperViz/releases/tag/v1.0) · [Upgrade and recovery](docs/MIGRATION.md)

- **On this computer.** PaperViz stores PDF copies, reading positions, annotations and notes locally. Search, highlights and OCR work offline. PaperViz doesn’t separately encrypt the library or backups. [Back up before upgrading](docs/MIGRATION.md).
- **AI chat and full-paper translation** require a provider. A local client may forward excerpts, images and questions to a remote provider and incur charges. [Privacy and data locations](PRIVACY.md#english).

## Open source

[Build from source](docs/DEVELOPMENT.md) · [Contribute](CONTRIBUTING.md) · [Report an issue](https://github.com/ZEVIN17/PaperViz/issues) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

[Apache-2.0](LICENSE) covers the code. The [dictionary](docs/LEXICON.md) uses CC BY-SA 4.0 and the original practice paper is [CC0](https://creativecommons.org/publicdomain/zero/1.0/). Images include cropped and annotated excerpts from [BERT by Devlin et al.](https://aclanthology.org/N19-1423/) (© 2019 ACL, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). [Software and font licenses](THIRD_PARTY.md).
