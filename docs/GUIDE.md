# PaperViz V1.0 · From paper to notes

[简体中文](GUIDE.zh-CN.md) · [Built-in user guide PDF](../sample/PaperViz-Guide-en.pdf) · [Translation](TRANSLATION.md) · [Connect tools](connect/README.md) · [Backups and migration](MIGRATION.md)

On first launch, choose **Open user guide**. A new library puts an 11-page PDF in **Getting started**. You can select its text, highlight it, look up words and quote it. PaperViz remembers your place. This first exercise works offline without an account or a model.

The four icons on the right are **Translate**, **Notes**, **Ask AI** and **Figures & evidence**, in that order. Hover over an icon or press Tab to focus it and see its name and shortcut.

## Two minutes · Does faster mean better?

1. **Keep a sentence.** On the cover, select the whole sentence beginning *Finding a sentence faster*. Choose **Quote** on the floating toolbar. Write “Did they understand more?” under the quote. Click **p. 1** to revisit the sentence.
2. **Find a limitation.** Type `3` in the page field and press Enter. Select *comprehension*, choose **Translate** and find the local dictionary definition in **Words**. Highlight the sentence *We did not test comprehension.*
3. **Check the data.** Turn to page 5. Open **Figures & evidence**, choose **Browse**, select Figure 1 and choose **Quote in notes** to keep the image and page link in the current note. Check Table 1. In these simulated groups of 20 readers, median times to find a sentence were 12 and 7 seconds. The five-second gap tells us how quickly readers found the sentence. Comprehension remains untested.
4. **Bring the evidence together.** Press ⌘K on Mac or Ctrl+K on Windows. Search for `We did not test`, select page 3 of the guide with the arrow keys and press Shift+Enter. Replace the search with `After closing a chart` and keep page 5 the same way. In the Chinese guide, use `模拟任务中` for the second search.
5. **Save the question.** Choose **Save as note → Open note**. Write “We still need a comprehension test.” Follow **p. 3** and **p. 5** to check both sources. Return to the desk and right-click the guide cover. Choose your note from **Research recap** to continue writing.

Comparison searches use the text index. If a passage is missing, wait for the page to finish indexing or use OCR on a scan. Enter opens a match. Shift+Enter keeps the passage. Temporary passages clear on quit. Once saved, the note stays in your library. When comparing two papers, the first paper owns the note and **All notes** on either paper leads to the same record. Saving the same pair again preserves your edits.

## The desk envelope

On your first visit, choose **Start reading** to go to your desk or **Open user guide** to try the exercises.

Open the envelope at the top right for messages. New releases, announcements and tips appear once at the next launch. While you read, only the unread indicator changes.

- After reading a notification, use the trash icon to remove it. **Undo delete** restores the last one before you close the window. Removing a local alert leaves sync settings unchanged.

- Choose **View update** to open the release page or **Remind me later** to snooze. **More options** lets you ignore this version or check the installer. Download and install updates yourself.
- If local sync is paused, open Zotero and choose **Resume sync**. For connection issues or conflicts, choose **Review settings**.

## From Markdown back to a figure

Select **Obsidian & local notes** in setup, check the folder and confirm. Cite Figure 1 on page 5. From `PaperViz/Start.md`, find the guide’s Markdown note. Follow the page link to the figure. Write under My reflections. Any Markdown editor works.

## Install and open

**Install with AI**　Click **Install with AI** in [Downloads](https://zevin17.github.io/PaperViz/en.html#download) and send the [copied instruction](../INSTALL.md) to an assistant with desktop access. On first install, it connects its supported local client, verifies chat and translation settings and returns to the desk. Your system may ask you to confirm. If sign-in is needed, sign in and ask the assistant to finish setup without reinstalling.

**Connect a model**　In **Settings → AI providers**, choose **WorkBuddy** or **Antigravity** and click **Connect**. Choose translation and chat models separately. For an installed OpenCode CLI, choose **OpenCode → Allow connection**.

Choose the Mac DMG or Windows EXE from [GitHub Releases](https://github.com/ZEVIN17/PaperViz/releases/latest). [Back up your library](MIGRATION.md) first.

- **Mac** — Open the DMG and drag PaperViz to Applications.
- **Windows** — Run the EXE and follow the installer.

Keep system protections enabled if your computer cannot verify the publisher.

Choose **Get started** to set your language, appearance, type size and library location. You can skip any external connections. **Skip setup** also prepares the guide in a new library. You can return via **Settings → General → Open setup assistant**. Before changing locations, see [Switch libraries safely](#switch-libraries-safely).

Upgrades keep existing papers and collections. To add the guide in the current interface language, use **Settings → Help & feedback → Open user guide**. An updated guide PDF can appear alongside an older edition. An identical copy keeps its record even after a rename or move. If you put it in Trash, restore it there.

### Set up notes and citations

Choose your tools in **Notes and papers** and select **Connect**. You can skip this step.

- **Local notes**　Check the suggested folder. After approval, each paper gets a Markdown file with references, page numbers, highlights, images and notes.
- Open **PaperViz/Start.md** in the selected vault. For a standalone folder, first use **Open folder as vault** in Obsidian and choose the parent of the displayed PaperViz folder. Add your writing under **My reflections**. The local PDF library is separate.
- **Zotero**　Open the app and choose a collection. Use **Import only** for individual PDFs or [**Full management**](connect/README.md#sync-papers-and-pdfs-both-ways) to organize papers from the desk. Review the scope and copies before approving.

## Bring in your own paper

- Use the top-left arrow to return to the desk. Choose **New collection** and name it after a question. Open it, then drop in a PDF or choose **Add existing**. One import opens immediately. Multiple files are processed in the background. Stop keeps files already added.
- Use **Manage paper** on a cover to correct the title, author or subtitle. Choose **Select** to move several papers. Each version belongs to at most one collection. Deleting a collection keeps its papers. Search the desk by title, author or indexed text.
- A renamed PDF reopens the same record. Changed content gets separate notes and progress. Use the subtitle to distinguish a preprint from a revision. It appears on the cover, in the reader, in Compare passages and in new comparison notes. Relinking a missing original requires identical file contents. Trash retains papers until you delete them permanently. Review where linked notes will go before confirming. Originals outside the library are untouched.

### Keep your place

After you read a paper, **Pick up where you left off** on the main desk shows its title and your last page. Two collections fit side by side at the minimum window width. Use the arrows or scroll sideways. The paper and Recap stay in view. Choose the title to return to that page or **Recap** to find notes and chats.

Enter a page number and press Enter to jump or Escape to cancel. Open the percentage menu for **Fit width**. Find and Outline sit at the top left. In a narrow pane, look for Outline in **More reading tools**. Drag the divider to adjust the split or double-click to reset. Select the active tool again to close it. In a small window use × to return to the original.

**Printed and PDF pages can differ.** The page field prefers a PDF page number. If the document has labels, try `ii`, `S-2` or `#1`. The last means the page labelled 1. A complete run of consecutive numbers in the bottom centre of the pages can also appear as **Inferred**. For example, try `7878` to reach page 8 in a ten-page paper that starts at 7871. Check the printed page before citing. Ambiguous labels will not move the reader. Links and notes still use PDF page numbers.

Press **⌘F / Ctrl+F** to find a phrase in this paper. Each occurrence has a separate result. Press Enter for the next one or Shift + Enter for the previous one. Escape returns focus to the paper. When you reopen Find, type to replace your last query. For OCR results, check the page image to locate the exact words.

Select a character or drag across pages to highlight, underline, copy, ask or quote. Reselect to erase a mark. Undo affects the whole group. For a scan, use **More reading tools → OCR this page**. Recognition runs locally in English and Simplified Chinese. Check decimals, units and equations against the image. See [OCR passages](TRANSLATION.md#ocr-passages).

### Look up a word or translate a paper

Choose **Translate** on the original, or press ⌘L / Ctrl+L. With no selection, type a query. By default PaperViz checks the [local dictionary](LEXICON.md) and existing translations. To stay offline, leave **Lookup settings → Use model for misses this session** off. **Look up on selection** always uses local data.

For new translations, go to **Settings → AI providers**. Choose **Translate only** to set a separate service or **Ask & translate** to choose both models on one service. **Translation model → Same as chat** uses the chat default and its reasoning level. You can also set them separately. Check the destination and model in Translation before sending. **Translate with AI** sends the query and nearby source text.

Choose **Translate → Paper**. Check **Translation settings → Translate into** and your glossary. Use **View passages → Translate paragraph** to try one passage or **Translate all** for the paper. Each sends the requested text and glossary. If you hit rate or memory limits, set **Parallel requests** to **One at a time** in **Translation settings** before starting the full paper.

The pane shows pages parsed, then how much source text has a saved translation. Unchanged passages are counted separately. Choose **Read saved text** to preview available pages. Read on the left, choose **Read original** in a narrow window, or switch papers. The job continues while PaperViz runs. **Pause translation** and **Cancel translation** keep saved passages. After quitting, reopen the paper and choose **Resume**. A complete translation opens at your reading position. Use **Bilingual PDF** for a separate file. See [review and export](TRANSLATION.md).

Under **Words → Saved across papers**, search all bookmarks by term, meaning, explanation or paper title. Each page shows up to 40. In **Lookup settings**, use **Export all saved** for the complete Markdown file or **Export matches** for every result of your search, including later pages. The count appears before you save. If entries change during export, reopen the list to review them.

To reuse a word from another paper, save it in **Words**. In the destination paper, open **Paper → Translation settings → Add saved terms**. Search the latest 500 saved entries by term, meaning or paper title. Choose a single sense per word, edit it under **Review**, then choose **Add to this glossary**. For example, “recall” can mean 召回率 here and 回忆 elsewhere. Saving stays local and leaves earlier translations alone. Check free-form entries for duplicates before the next translation.

### Follow a figure back to the text

Select a figure reference and choose **Open in Vision**, or open **Figures & evidence → Browse** to search by number or caption. Previewing keeps your reading position. Click a page number to return to the source. Suggested crops can omit legends or footnotes. Use **Page** to see the full page or **Select** (R) for a crop. Use [ and ] to step between sources. Choose **Walk through** to inspect mentions. Where **Labels** is available, select a label to find matching text. Check the context for different meanings.

For selectable table values, choose **Check values** and select two comparable numbers. **Swap values** reverses the subtraction. Differences between percentages use percentage points. Verify rows, units and statistical meaning. You can quote a calculation or choose **Ask AI** under the figure to prepare a question. To compare across papers, hover or focus the figure controls, choose **Pin**, open another paper and choose **Compare side by side** under **Pinned evidence**. You can undo an unpin before leaving the pane or pinning another figure.

## Pick up a line of thought

### Return to a question from the desk

Right-click the cover of a paper you have read, or choose **Manage paper → Research recap**. On the main desk, you can also use **Recap** beside **Pick up where you left off**. The recap reads local records only. It lists up to two recent chats and two notes, with unfinished chats first. It shows the last question and keeps unsent text inside the chat. For older items, search **All notes** or **History**.

**Remember a thought but not the paper?** Type a phrase in the desk search box. Select **Find notes** next to Papers, or press Option + Enter on Mac or Alt + Enter on Windows. Use the arrow keys and Enter to open a result. The search checks active note titles, topics and text in the current collection or filter. When it finds the phrase in the note body, it briefly highlights the first match. The PDF stays at its reading position. A search in notes is local and separate from paper search.

Try this with the guide. On page 3, choose **Ask AI → New chat** and leave **Scope** set to **Page**. Type “Did the exercise measure comprehension?” Leave it unsent and turn to page 5. You should see **Draft started on p. 3**. Sending by button or Enter is paused.

- Choose **Return to page** to check page 3 or **Use p. 5** to ask about the table instead. Both keep your question. Choose **Ask** only when ready.
- To save it for later, return to the desk. Opening a draft from **Recap** returns to its recorded page. If an older draft says **Last question**, that page belongs to the previous question. Check your scope again.

### Keep evidence and earlier drafts

In **Notes**, write a question and drag in a quote or image. Translations, figures and answers you keep also go into the current note. Choose **New note** for a separate question.

To find an earlier draft, open **Export and history → Revisions**. Select a timestamp to preview the full text. Choose **Back to revisions** to compare another version or close the preview to keep your draft. **Restore this version** replaces the title and body, keeping the previous version in Revisions. You can also save Markdown or a paginated PDF from **Export and history**.

Choose **Ask AI → New chat** for a greeting that follows your local time. The greeting stays out of your conversation history and model requests. Click the session title or **History** to pick up an earlier discussion.

- Choose **Category → To continue** to find chats with drafts or unfinished replies. Multi-turn previews show the latest question. Unsent text stays hidden when browsing from another paper. Check the draft, selection and model when you return. After stopping a reply, choose **Edit and retry**.
- After two questions, click the turn count above the input to **Review discussion**. Search questions and answer excerpts locally and select a result to jump to that turn. Search makes no model calls.
- To explore a different idea, choose **Branch here** under an answer. The new conversation includes everything through that answer. Its name includes the turn number and question.

**All notes** and **History** let you filter by paper, topic or date. Use **…** on a row to rename, pin, favorite, move to a topic or archive it. To undo deletion, change **Recent** to **Trash**, open the item and choose **Restore**.

- To continue a note from paper A while reading B, go to **All notes**, change **This paper** to **Library** and select the note. Check the paper named below its title. New quotes from B link back to B. Use **Copy to this paper** if you want an independent version.
- Opening a chat from another paper returns you to its source. To ask about two papers at once, choose **Scope → Compare sources**. Select a passage from B. That request sends the current page of A, the excerpt from B and your question, without history. Check the A and B page links separately.

### Before asking a model

Use **Settings → AI providers → Add chat shortcut** to save favorite models and reasoning levels. A local client can contact a remote provider that logs or bills requests. Review [connections and protocols](connect/README.md#pick-a-service) first.

1. Click the model name and pick a shortcut, or choose a model and click **Apply**. This affects only this chat. Switching providers, models or connections starts a separate context. Changing only the reasoning level retains it. If you see **Sending paused**, review the connection and choose again.
2. Check **Scope**. **Related pages** lists up to three indexed pages. Choose a model with image support for figures. Inspect the preview, caption and related text before sending. Ordinary follow-ups can also include recent turns.
3. **Full text** uses the page index. If it lists pages without text, choose **View** to inspect the first one. Use OCR if needed. To skip those pages, choose **Use N text pages**. This only sets the scope to **Text pages only**. Check the count, then choose **Ask** to send.
4. Choose **Keep in notes** or **Keep discussion in notes** to save completed material. **Cited in answer** identifies pages the model mentioned from the material provided. **Question context** identifies sources supplied with the question. Check the original before relying on either.

A selection spanning two pages carries a separate label and return link for each page. Click a number with a dotted underline in an answer to see matching text on its cited pages or in the original single-page selection. Choose a match to return to the PDF. Check row and column labels, signs and units even when the value matches. Rounded or calculated values, images and answers without citations may have no match. This lookup stays local.

## Connect tools as needed

| Goal | Steps and scope |
|---|---|
| Export the current note | Choose **Export and history → Markdown**. To write into a specific file, choose a vault and **Manual export destination** under **Settings → Obsidian**. In the note, choose **Obsidian** or, with sync on, **Export and history → Send to another note**. Review before writing. |
| Maintain reading notes automatically | Choose **Settings → Obsidian → Choose vault → Preview sync scope**. Inspect a paper’s generated Markdown locally. **Allow automatic sync** covers the entire current library, including future notes, archived notes, marked translations and images. Review who can access the folder first. In **All notes**, choose **…** beside a note for **Paper Markdown** status. See [sync and conflicts](connect/README.md#take-a-note-into-obsidian). |
| Read additions from the vault | If text outside the managed section changes, choose **External edits** in the note toolbar. The read-only view shows Markdown below that section. Reopen it for the latest text. Choose **Open in Obsidian** to edit the file, or view the full Markdown in Settings. |
| Bring in a Zotero PDF | Allow local apps in Zotero’s advanced settings. Leave Zotero running, choose **Zotero → Find in Zotero** on the desk, find the item and confirm the attachment in the system picker. Review changes in **Settings → Zotero → Linked papers → Check reference**. Updates need confirmation. Checks on open are available only for eligible records with a verifiable library. |
| Sync PDFs and citations | Choose **Connection & sync**. Check the scope and copy count. **Two-way sync** keeps deletions local. **Full management** can sync trash and restore. Share notes and highlights separately. |
| Add a local citation | In **Settings → Zotero → Connected collection**, choose a local paper and **Add citation**. Approve the local write on compatible Zotero 10+ clients or use an optional personal read/write key on 7–9. Only bibliographic details, an ID tag and a link go into the Document. |
| Let an external assistant check a quote | In **Settings → CLI · MCP**, keep **Only shared passage**. Choose **Enable local tools → Show setup** and follow the [connection guide](connect/README.md). On one indexed page, select text and choose **Share selection with agent**. Nearby text needs a separate grant. Review drafts in Notes. If the quote is sound but the interpretation is weak, choose **Keep quote only…**. Confirm to add the quotation and page link and discard that interpretation. |

## Switch libraries safely

1. In **Settings → CLI · MCP**, choose **Clear selection**. We recommend **Disconnect** before switching. Sharing ends on quit, disconnection, revocation or replacement. A passage shared while tools are off becomes available if you enable them in that session. **Library metadata** access carries over. Clearing the selection alone still allows metadata searches, quote checks, navigation and draft proposals in the active library.
2. In **Settings → General**, choose **Back up**. Store the JSON privately outside the library. **Show files** opens the current folder. For a large library, choose **Large libraries → Choose a destination…**. Wait for the verified paper count. This creates a separate, unencrypted folder without switching libraries. Avoid simultaneous writes to a live library from multiple devices.
3. **Open existing library…** takes the folder containing `library.sqlite`. **Return to default library** takes you back to the initial location. To copy the current library, use **Choose parent folder & restart**. The destination is a `PaperViz Library` subfolder. If that subfolder already contains a valid library, PaperViz opens it. The previous folder stays intact.
4. After a switch review model connections, tool permissions and the notes folder. Back up the vault and external files separately. See [Migration](MIGRATION.md) and [Privacy](../PRIVACY.md).

## Troubleshooting

**Sync paused or Zotero offline?** Reconnect the drive, check the folder and resolve conflicts in **Settings → Obsidian**. Review permissions again after switching libraries. Start Zotero and choose **Check again**. If one setup action succeeded, check its status before retrying the other. See [connection help](connect/README.md).

**Missing older notes on the same PDF?** An ordinary import skips versions already present and their backup notes. Choose **Settings → General → Restore as separate library → Choose backup and restore…**. Select the JSON and a destination. Once the windows close, PaperViz restores into a temporary folder and checks the originals before switching libraries and restarting. Keep the drive connected and leave the temporary folder in place. Inspect the earlier notes in the new library, then reopen your original library.

**Seeing an exclamation mark or an Unsaved warning?** Keep the window open. Choose **Export JSON** from the warning or **Settings → General → Review and export** to save unsaved content. After resolving storage problems, choose **Save recovery copy**. Temporary copies are excluded from library backups.

**Reporting an issue?** Open **Settings → Help & feedback**. Check the text redactions and cover private details in images yourself. Choose **Save locally**. Nothing is submitted automatically.

## Shortcuts

| Action | macOS | Windows |
|---|---|---|
| Open, find, settings | ⌘O, ⌘F, ⌘, | Ctrl+O, Ctrl+F, Ctrl+, |
| Look up or type | ⌘L | Ctrl+L |
| Compare passages, keep a passage | ⌘K, Shift+Enter | Ctrl+K, Shift+Enter |
| Zoom in, out, fit | ⌘+, ⌘−, ⌘0 | Ctrl++, Ctrl+−, Ctrl+0 |
| Translation, Notes, Ask AI, Figures & evidence | ⌘1, ⌘2, ⌘3, ⌘4 | Ctrl+1, Ctrl+2, Ctrl+3, Ctrl+4 |
| Undo annotation | ⌘Z | Ctrl+Z |
| Previous position, dismiss | ⌥←, Esc | Alt+←, Esc |
| Adjust split | Tab to the divider and use the arrow keys | Same |
