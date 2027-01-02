# Connect models, notes and research tools

[简体中文](README.zh-CN.md) · [User guide](../GUIDE.md) · [Translation](../TRANSLATION.md) · [Privacy and permissions](../../PRIVACY.md)

To start reading, choose **Open user guide** on first launch. The [exercise on pages 3 and 5](../GUIDE.md) uses offline search, highlights, word lookup and notes. Connect tools individually as needed. You can choose **Skip for now** during setup.

| Goal | Where to start |
|---|---|
| Ask about a passage or translate a paper | [Settings → AI providers](#pick-a-service). Choose different models on one service or connect two services. |
| Send a single note or maintain a Markdown file per paper | [Settings → Obsidian](#take-a-note-into-obsidian). Preview the scope before allowing library-wide sync. |
| Check a reference or import a PDF | [Settings → Zotero](#bring-in-a-zotero-attachment). Confirm the attachment in the file picker. |
| Let an external agent check one quotation | [Settings → CLI · MCP](#verify-evidence-with-an-external-agent). In-app questions work with this interface off. |

## Quick connections in V1.0

- **Notes**　Choose a folder or vault and select **Connect**. Both papers link to their shared note.
- **References**　Choose a Zotero collection. Check the copies before you select **Authorize and sync**. To bring in individual PDFs, choose **Import only**.
- **Antigravity**　Choose **Connect** in **AI providers**. PaperViz checks Desktop and existing [agy](https://antigravity.google/docs/ide/extensions/acp/) installations. If needed, approve the Google component and finish signing in through your browser.
- **DeepSeek Harness**　Use **DSH** for standalone, [official Desktop](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.zh.md) and community [DSH NEXT](https://github.com/anywhere-labs/dsh-desktop/releases) installations. Use **Choose app** if needed. Switching sources requires new permission.
- **WorkBuddy**　Click **Connect** and sign in to CodeBuddy with your WorkBuddy account if prompted.

## Pick a service

1. During setup or in **Settings → AI providers**, choose a trusted client, **Local model** or **API key**. **Detected** means PaperViz found an executable. Detection runs no client and reads no login files.
2. Set **Use for** before connecting. Choose **Ask & translate** to set both defaults. **Ask only** or **Translate only** updates one default and keeps the other on its existing connection. For an installed client, **Allow connection** starts the program and requests its model menu. It can save the initial selection immediately.
3. For a local server or API, choose the [protocol and base URL](#local-and-api-connections). Choose **Find models** or **Enter manually** and supply the exact model IDs.
4. With **Ask & translate**, choose **Model** and **Reasoning** for chat. Set **Translation model** to **Same as chat** to share both settings, or select a model and **Translation reasoning** separately. Reasoning levels depend on the selected model and the information the service returns.
5. Use **Add chat shortcut** to save up to 64 additional model and reasoning combinations per service. You can save the same model at two different levels. Choose **Apply** to save.

A connection check may contact the service for sign-in, model or usage details. It sends no paper content. A listed model may still need sign-in, credit or permission to answer. Even a local client can forward material to a remote service. Check permission to share the paper, data retention and charges.

| Service | How to connect | What PaperViz checks |
| --- | --- | --- |
| Codex | Install the [official CLI](https://developers.openai.com/codex/cli/). Use **Sign in** if needed. Follow the [authentication guide](https://developers.openai.com/codex/auth/) for plan versus API usage. | [App Server](https://developers.openai.com/codex/app-server/) sign-in type, visible models, image inputs, effort choices and reported usage windows. |
| Claude Code | Follow the [installation guide](https://code.claude.com/docs/en/setup). Run `claude auth login` in your terminal, then connect. | [Claude Code](https://code.claude.com/docs/en/cli-reference) login status and aliases returned during initialization. An alias may be visible before authentication. |
| DSH | Select a source and **Allow connection**. | All sources use [dsh --profile acp](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/bundle/acp-app/README.md). If the profile is missing, update Desktop or switch to the standalone CLI. Discovery, connection and a successful answer are separate checks. |
| Google Antigravity | Desktop uses [agy acp](https://antigravity.google/docs/ide/extensions/acp/). | Model and effort choices come from the session. Sign in through your browser or the official CLI if prompted. |
| WorkBuddy | Connect through Tencent’s [CodeBuddy](https://www.codebuddy.cn/docs/cli/acp). | Uses an existing CLI or an optional private download. The CLI may need a separate sign-in. |
| OpenCode | Install the [CLI](https://opencode.ai/docs/cli/acp/), set up a provider and check again. | Uses local authorization with tools denied. Choose a trusted source. |
| Local model | Start [Ollama](https://ollama.com/download) or a compatible server. Use a loopback URL such as `http://127.0.0.1:11434/v1`. | Model list and, for [OpenAI-compatible Ollama](https://docs.ollama.com/api/openai-compatibility), selected model details when available. No API key is sent. |
| API key | Enter an HTTPS base URL. Put your key in the separate field. | **Find models** can send the key to this address before you save. [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) protects saved keys. |

If **Codex workspace connection timed out** appears, check your network and the workspace in Codex before trying again. PaperViz does not automatically resend a question or translation request after this error. You can resume an interrupted translation in the same paper with saved progress intact.

### Local and API connections

Each connection has one **Protocol** and **Base URL**. Include the version path if required, for example `https://api.anthropic.com/v1`. Leave out credentials, query parameters, fragments and operation paths. PaperViz adds the paths automatically. It uses `GET /models` for discovery and requests a stream for chat and translation.

| Protocol | Request | API key header |
|---|---|---|
| OpenAI Chat Completions (default for existing connections) | `POST /chat/completions` | `Authorization: Bearer …` |
| Anthropic Messages | `POST /messages` | `x-api-key` |

Chat and translation share this connection. Changing the URL or protocol clears the key field. Re-enter the key and review both models before saving. Saving a new URL, protocol or key interrupts work on the previous connection and clears its shortcuts. If you select only one use, the other needs a separate choice before it can use the new connection.

## Ask, inspect and stop

**Try a first question with the built-in guide.** On page 3, select *We did not test comprehension.* Choose **Ask** on the floating toolbar to bring the sentence into **Ask AI**. Check **Scope → Selection**. Type “What conclusion is unsupported by this sentence?” Review the service and passage, then choose **Ask** beside the input or press Enter to send. Shift+Enter adds a line. Compare the reply with the table on page 5. The table measures speed. Comprehension was never tested.

Click the model name to open **Reading model**. Click a shortcut to switch immediately, or choose **Provider for this chat** when available, select the model and reasoning level, then click **Apply**. This choice stays with the chat. Other chats and translation keep their settings.

Switching providers, models or connections starts a separate context. Earlier discussions remain in the library. Changing only the reasoning level keeps the context. If you see **Sending paused**, review the connection, **Refresh** the model list if needed and choose again.

**Check the scope and the summary below your question.** Follow-ups can include recent discussion. When PaperViz prepares history, it includes up to six complete exchanges and excerpts from up to six earlier questions. Choose **New chat** to start with an empty context.

| Scope | Material supplied with the question |
|---|---|
| Page | The indexed text of that page. If you start a draft on page 3 and turn to page 5, sending pauses. Choose **Return to page** or **Use p. 5**. Both keep the draft for you to send. |
| Selection | Selected text or an image. Use **More reading tools → Capture figure** for a crop. **Ask AI** under **Figures & evidence** can include the figure, page or crop, its original caption and up to three related passages. Custom titles stay local. Choose a model with image support and inspect both preview and draft. |
| Related pages | PaperViz selects up to three indexed pages locally from your question. Check the page numbers. Unindexed material may be missing. |
| Full text | Indexed text from every page. Use **View** to inspect missing text. If those pages can be skipped, choose **Use N text pages** and check the count under **Text pages only** before sending. |
| Compare sources | Text on the current page of A and the selected excerpt from B, without chat history. Check both sets of page links. |

**Stop** keeps an incomplete reply. Charges may still apply to submitted work. **Edit and retry** retrieves the previous question when the input is empty. Review before sending. Use **Recap** on the desk or **History → Category → To continue** to find unfinished chats. Check claims against the cited pages.

For Codex with ChatGPT sign-in, choose the model name and then **Usage**. Try again later if the service has no usage figures yet. **Refresh** requests an updated model list.

If a chat cannot be read in full, choose **Backup settings → Back up**. The original stays in your library. Continuing a **Recovered** fragment saves a copy and excludes the fragment from the next request.

## Where translations go

**Translation** uses the translation provider from settings, which may differ from the provider for your chat. Check the host or client and the model in **Lookup settings** or on the **Paper** start screen. Open settings to inspect the full URL.

- **Words** checks the [local dictionary](../LEXICON.md) and existing translations first. **Look up on selection** uses only local data. **Translate with AI** and **Explain with AI** send the query and up to 480 characters of source context. With **Use model for misses this session** on, a manual lookup that finds no result may send the same material.
- **Paper → View passages** opens a local passage list. **Translate paragraph** and **Translate all** send the requested source passages and glossary. Full papers can send several batches at once. For rate or memory limits, choose **Translation settings → Parallel requests → One at a time** before starting. Translation continues across papers. Changing the translation connection, authorization, model or reasoning level pauses the job. Review the destination before resuming.
- **Ask about this passage** opens a draft. Sending it gives your chat provider the source and a translated excerpt marked for verification. **Quote translation** puts the translation and a source link into a note.
- The 11-page guide supports offline practice. A separate four-page exercise, [The Reading Gap](../../sample/The-Reading-Gap.pdf), includes a prepared Chinese translation. See [word lookup, paper translation and offline editions](../TRANSLATION.md).

<details>
<summary>Client permissions and disconnection</summary>

- Codex runs over standard input and output. PaperViz checks isolation support and requests an ephemeral, read-only thread with network-disabled sandbox, no dynamic tools and no approvals. It rejects server-initiated actions. Unsupported versions fail closed before paper transfer.
- Claude Code uses a restricted print session, an empty tool list, strict MCP configuration, no session persistence and denied control requests. The stream and option handshake depend on the installed CLI version. Unknown image capability remains unknown.
- ACP opens a separate session in a temporary working directory with no supplied MCP servers. PaperViz declines permission requests and file or terminal methods and stops on announced tool calls. An independently configured agent can retain conversations or carry out previously authorized operations on its own. Use a trusted profile. PaperViz cannot sandbox that separate application.
- **Disconnect** cancels active work for that service and removes the PaperViz connection. Sign-in at the underlying tool remains intact. Provider retention policies still apply. The external **CLI · MCP** connection below has separate permissions.

</details>

## Take a note into Obsidian

For a standalone file, choose **Notes → Export and history → Markdown**. To use a vault, go to **Settings → Obsidian → Choose vault** and select an Obsidian vault or a writable folder outside the library. Selecting it writes no notes.

### Automatic setup

1. Check the destination in **Notes and papers**. PaperViz prefers your previous folder, an existing PaperViz directory or a recently used vault.
2. Choose a layout and preview the library. If you enable archive and restore, notes verified under this grant are marked in place when you trash a paper. Restoring removes the mark and leaves your writing intact.
3. Open `PaperViz/Start.md`. For a standalone folder such as `Documents/PaperViz Library`, first choose **Open folder as vault** in Obsidian and select the folder containing `PaperViz/`. You can also use a Markdown editor. The index in `Papers/Library.base` requires Obsidian Bases. The notes in `Notes/`, research questions in `Topics/` and files in `Templates/` work independently.
4. Review **Settings → Obsidian → Permissions and layout**. Previous grants keep their scope. Choose **Use vault edit** to adopt a verified single paragraph change. Keep both copies for more complex edits. An untouched guide stays out of the vault.

If the folder cannot create hard links, choose a different destination or export manually. Stopping setup does not undo completed steps. Check each connection separately before retrying.

### Send one note manually

1. Expand **Manual export destination**. Choose **Per paper** or **Choose note** for an existing file.
2. In the open note, choose **Obsidian**. With automatic sync on, use **Export and history → Send to another note**.
3. Check the destination and **View Markdown changes**, then choose **Write to Obsidian**. PNG and JPEG images go into `PaperViz-assets/` beside the note. If the file changes after preview or the managed section was edited, the write stops. Save a copy of your external edits before previewing again.

With Obsidian installed, you can open the note through [Obsidian URI](https://help.obsidian.md/uri). Source links look like `paperviz://open/<paper>?page=3&text=…`. Recipients need PaperViz and the same paper. Inspect images and quoted text in links before sharing.

### Maintain reading notes automatically

For the notes and annotations option, choose **Preview sync scope**. Search by title, check counts for notes, archived notes and highlights, and open a paper for its image count and sample Markdown. This preview reads the local library only and shows paths for a new file. It never accesses the destination or changes permissions. The filter applies only to the preview.

Check who has access to the destination before choosing **Allow automatic sync**. Permission covers **existing and future notes and text annotations across the current library**, with one Markdown file per paper. To include a figure, quote it in a note. Drawing a rectangle on the source page alone exports no image.

- `PaperViz/Notes/` holds metadata, topics, notes including archived ones, quotations, translation marks and source links. Automatic setup uses `PaperViz/Images/` for new images. The notes and annotations option uses `PaperViz/Attachments/`. Chats and lookup history stay in PaperViz. Text quoted or accepted into a note goes with the note.
- In an automatically maintained file, choose **Open this note** below a heading to return to that exact editor. Renaming preserves the link. An archived note remains readable in Markdown. Restore it before opening its editor. Older links may no longer work after deletion, moving to a different paper or switching libraries. A **p.** link goes directly to the source page. The operating system must recognize `paperviz://`. With several copies installed, check which version opens.
- Write under **My reflections**. Leave the PaperViz comment markers in place. Your own text stays in the file. PaperViz does not import it as a note.
- Check status in **Settings → Obsidian** or choose **Sync now**. Existing files remain when you choose **Stop automatic sync**, change folders or move a paper to Trash. Check both locations before authorizing sync again.

### Resolve conflicts or locate a missing file

For **Multiple copies**, select the paper title to see up to 12 relative paths. Back up the files and compare your handwritten additions. Keep only the file you want to maintain under `PaperViz/`. Move the other copies outside that folder and select **Sync again**. Renaming a copy leaves its marker intact. When changing machines, back up the library and vault separately, restore both and review the locations before granting access.

Choose the filename in the sync list. For **Check changes** or **Deletion on hold**, compare **In the vault** and **In PaperViz**. When available, **Keep both and resume** moves the previous managed section to the end of the file and writes the local version in its place. Choose **Later** to postpone.

For **File missing**, use **Recent backups → Save a copy** when available, then return the original to `PaperViz/Notes/`. After an interrupted write, use **Restore verified file** only if the original path is empty. Keep an independent backup of the vault.

## Bring in a Zotero attachment

In Zotero’s advanced settings, allow other applications on this computer to communicate with Zotero and leave it running. In **PaperViz → Settings → Zotero**, search by title or author, choose an item and attachment, then confirm the PDF in the file picker. PaperViz reads the personal library via the [local API v3](https://www.zotero.org/support/dev/web_api/v3/local_api). It stores a PDF copy, item and attachment keys, version, file fingerprint and backlink. Other local programs may also read your library while the API is enabled. You can turn it off afterwards.

### Connect a collection

Open **Settings → Zotero → Connection & sync**. Choose a personal collection or create **PaperViz**. Use the path and key to distinguish duplicate names. **Find in Zotero** searches this collection or your personal library.

- **Zotero 7–9** has read-only local access. To stay local, create a collection in Zotero and choose **Check again**. No key is needed for local searches or imports.
- **Zotero 10+** Select **Connect collection** and approve local creation if prompted. Existing collections can be linked directly.
- **Optional web writes** on locally read-only clients require the same signed-in, synced personal account. Choose **Create with a Zotero Web API key** when offered. Use a [personal library key](https://www.zotero.org/settings/keys) with read and write access. Group permissions are unnecessary. PaperViz checks the key, account and collections through `api.zotero.org`. Sync Zotero afterwards and choose **Check again**. One-time actions do not retain Zotero keys. Revoke a web key in Zotero when done.

To add one paper, expand **Connected collection**, select the paper and choose **Add citation**. This sends title, author, ID tag and link. Active sync may also copy PDFs and notes as authorized.

Cancelling cannot undo a committed write. **Disconnect collection** leaves collections and items in Zotero. Zotero’s own sync may upload changes.

### Sync papers and PDFs both ways

1. Allow local applications in Zotero Settings → Advanced. Choose a collection in **Connection & sync** or during setup.
2. Use **Import only** to search and import. **Two-way sync** updates PDFs, references and selected topics. Deletions stay local. **Full management** can also sync trash, restore and fields including DOI, journal, date, volume, issue and pages.
3. Scope starts with your chosen collection. Select **Entire desk and selected collection** to add existing and future desk papers, excluding the bundled guide and samples. If prompted, open the data directory in Zotero Advanced settings and choose its `storage` folder.
4. Opt in to note text and highlights separately. Highlights with reliable positions become PDF annotations. Other excerpts become linked notes. Review external edits as separate copies. Chats and multi-paper notes stay out.
5. Review the copy count. Choose **Authorize and sync**, then **Always Allow** for ongoing local writes. Web transfers are manual. Reuse identical files and review different editions. Missing files or an offline server pause the transfer.
6. Once approved, trash and restore verified pairs from either side. Shared records normally lose only their collection membership. Trashing a whole shared item requires confirmation. **Pause** retains access. Choose **Stop and forget key** to change modes and preview again. Revoke keys in Zotero separately.

### Revisit a paper after import

Open **Settings → Zotero → Linked papers**. Search locally by title, publication, DOI or citation key. You can paste a PaperViz link or a citation such as `[@Reader2026]`. The copy button uses the saved key.

With Zotero running, choose **Check reference**. Inspect the differences before choosing **Update saved reference**. Your desk title and author stay as written unless you also select matching fields. Use **Choose PDF and compare…** to compare the full PDF fingerprint. For a separate revision, expand **Other PDFs on this item → List other attachments**. Adding another version leaves the original notes and progress in place.

**Check references on open** is optional and available when the source identifies its database. It checks metadata for the linked paper you open and leaves changes for review. Choose **Stop automatic checks** in the list to revoke access. Clients without a database ID support manual checks only.

## Verify evidence with an external agent

1. Open **Settings → CLI · MCP**. Leave **Tool access** at **Only shared passage** to restrict metadata search and draft proposals to one paper, verification to the shared text and navigation to that page. **Library metadata** extends these actions to all active papers. Older installations with tools already enabled retain this wider scope. Both modes require a quotation from the shared passage for drafts with source links.
2. Choose **Enable local tools**, **Test**, then **Show setup**. Programs that can read your account’s session file share these permissions and may send content elsewhere. Review [the privacy details](../../PRIVACY.md#cli-and-mcp-permissions).
3. Back up the client configuration. Merge just the displayed `paperviz` entry into Codex TOML or compatible MCP JSON and restart that client. PaperViz does not edit the client. To use the optional [Skill](../../integrations/paperviz/SKILL.md), copy the displayed **Skill folder** into your personal skills directory, for example `~/.agents/skills/paperviz`. Keep any previous copy under a different name.
4. Select original text on one indexed PDF page. Choose **Share selection with agent**. Review the title, page and highlighted passage in **CLI · MCP**. If tools are off, **Ready to share** means enabling them before quitting will share that passage. Only the highlight is shared by default. For an unambiguous match, preview and choose **Share surrounding text** to include up to 150 UTF-16 units on each side. **Stop sharing context** revokes just that permission.
5. Try “Check this exact quotation and propose a testable research question with a source link. State what the passage leaves open.” In **Notes → Pending draft**, choose **View source** to check the quotation. **Accept draft** appends the quotation and interpretation separately to the current note. **Dismiss** discards the proposal. If the source changed, only **Accept without link** is available for saving.
6. Sharing another passage requires fresh permission for context. If the new share fails, your previous passage stays shared. **Clear selection** ends sharing but leaves library-wide permissions active if selected. Quitting clears the passage. The tool setting and permission scope persist. Before switching libraries, use **Disconnect** to close the port and remove the session file. To uninstall the integration, remove only the PaperViz entry and copied Skill folder.

### CLI and MCP requests

With a current Node runtime, substitute the **CLI path** shown in setup. This example verifies an already shared quotation of 3–4,000 UTF-16 units. The CLI accepts one JSON argument or one JSON object via standard input. Using `--stdin` keeps the quote out of process arguments.

```sh
node "<CLI path>" selection | node "<CLI path>" verify --stdin
```

You can also use the executable and environment shown in setup, replacing the last argument `mcp` with the CLI operation and its arguments. The [MCP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) uses newline-delimited stdio.

| CLI v1 | MCP tool | Arguments | Result within the selected permissions |
|---|---|---|---|
| search | paperviz_search | optional q | Up to 40 active titles, IDs, subtitles and authors |
| selection | paperviz_selection | none | One passage with paper ID and PDF page. Nearby text is empty unless separately approved. |
| verify | paperviz_verify | paper, page, text | Exact match after NFC and whitespace normalization |
| draft | paperviz_draft | paper, body, optional page and text together, optional requestId | A proposal for review. Only a verified quotation from the current passage creates a source link. |
| open | paperviz_open | paper, page, optional text | Navigate to one indexed page on request |

Use a one-based PDF page. Quote checks use 3–4,000 UTF-16 units and the draft body allows up to 20,000. A plain draft with only `paper` and `body` has no page link. For a linked draft, copy the verified `page` and `text` and supply your interpretation separately in `body`. A match confirms the wording. Check the interpretation separately. Reuse the same opaque `requestId` only for an identical pending proposal on the same paper. Allowed characters are letters A–Z and a–z, digits, period, underscore, colon and hyphen, up to 96 characters. Accepting or dismissing ends retry protection. Existing notes are never returned by these tools.
