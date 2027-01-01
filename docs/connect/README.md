# Connect models, notes and research tools

[简体中文](README.zh-CN.md) · [User guide](../GUIDE.md) · [Translation](../TRANSLATION.md) · [Privacy and permissions](../../PRIVACY.md)

To start reading, choose **Open user guide** on first launch. The [exercise on pages 3 and 5](../GUIDE.md) uses offline search, highlights, word lookup and notes. Connect tools individually as needed. You can choose **Skip for now** during setup.

| Goal | Where to start |
|---|---|
| Ask about a passage or translate a paper | [Settings → AI providers](#pick-a-service). Choose different models on one service or connect two services. |
| Send a single note or maintain a Markdown file per paper | [Settings → Obsidian](#take-a-note-into-obsidian). Preview the scope before allowing library-wide sync. |
| Check a reference or import a PDF | [Settings → Zotero](#bring-in-a-zotero-attachment). Confirm the attachment in the file picker. |
| Let an external agent check one quotation | [Settings → CLI · MCP](#verify-evidence-with-an-external-agent). In-app questions work with this interface off. |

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
| DSH | Install [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), select a trusted provider in DSH and confirm its login. | [DSH ACP](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/acp/acp/README.md) session, model and thought-level options. A session alone cannot establish provider entitlement. |
| OpenCode | Install and sign in through the [official CLI](https://opencode.ai/docs/cli/acp/). Use a trusted profile. | The same [ACP option protocol](https://agentclientprotocol.com/protocol/session-config-options) as DSH. Transport support for images does not guarantee that a particular model can interpret them. |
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
- ACP opens a separate session in a temporary working directory with no supplied MCP servers. PaperViz declines permission requests and file or terminal methods and stops on announced tool calls. OpenCode also receives a [deny policy](https://opencode.ai/docs/permissions/). An independently configured agent can retain conversations or carry out previously authorized operations on its own. Use a trusted profile. PaperViz cannot sandbox that separate application.
- **Disconnect** cancels active work for that service and removes the PaperViz connection. Sign-in at the underlying tool remains intact. Provider retention policies still apply. The external **CLI · MCP** connection below has separate permissions.

</details>

## Take a note into Obsidian

For a standalone file, choose **Notes → Export and history → Markdown**. To use a vault, go to **Settings → Obsidian → Choose vault** and select an Obsidian vault or a writable folder outside the library. Selecting it writes no notes.

### Automatic setup

1. In **Settings → General → Open setup assistant → Organize your research**, check **Obsidian & local notes**. Look at the displayed folder, especially if it is shared. PaperViz prefers your previous choice, an existing PaperViz area, then a recent available vault. A missing previous location stays selected until you reconnect or change it.
2. Expand **Choose a vault or layout** or **Customize layout**. Select a folder, choose whether new notes go together or in subfolders by topic, and select **Preview library**. Existing notes stay in place. Use **Choose vault** to select another writable folder. Approve automatic setup only for the tools you intend to use. PaperViz checks file access and creates missing starter files.
3. Open `PaperViz/Start.md`. For a standalone folder such as `Documents/PaperViz Library`, first choose **Open folder as vault** in Obsidian and select the folder containing `PaperViz/`. You can also use a Markdown editor. The index in `Papers/Library.base` requires Obsidian Bases. The notes in `Notes/`, research questions in `Topics/` and files in `Templates/` work independently.
4. Each paper can now have a note with its last page and a Zotero link when available. This includes papers without annotations, apart from an untouched built-in guide. An older sync setup retains its original scope. To include all papers, use **Settings → Obsidian → Set up a workspace for every paper**. Use **Renew access or adjust layout** after changing the local library.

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

Open **Settings → Zotero → Connect or create a Zotero collection**. Use **Find in Zotero** first if the linked papers list is open. Choose a personal collection. PaperViz prefers the previous collection or a single top-level PaperViz collection. If names repeat, compare paths and keys. Once connected, choose the collection or **Entire personal library** for searches.

- **Zotero 7–9** has read-only local access. To stay local, create a collection in Zotero and choose **Check again**. No key is needed for local searches or imports.
- **Zotero 10+** can offer local creation when the client reports a server ID and library version. Choose **Create and connect** and approve the request in Zotero. New collections start empty.
- **Optional web writes** on locally read-only clients require the same signed-in, synced personal account. Choose **Create with a Zotero Web API key** when offered. Use a [personal library key](https://www.zotero.org/settings/keys) with read and write access. Group permissions are unnecessary. PaperViz checks the key, account and collections through `api.zotero.org`. Sync Zotero afterwards and choose **Check again**. One-time actions do not retain Zotero keys. Revoke a web key in Zotero when done.

To add one citation, expand **Connected collection**. Select an unlinked local paper, check its title and author, then choose **Add citation**. This is a separate write. Approve locally or supply the web key again as indicated. PaperViz creates a Document with title, author, a tag containing the PDF fingerprint and a PaperViz link. It sends no PDF, notes or chats. A title collision can stop the write. Check the existing record first.

Cancelling cannot undo a committed write. **Disconnect collection** leaves collections and items in Zotero. Zotero’s own sync may upload changes. Two-way local sync was tested with an isolated library in Zotero 11.0.1. Web writes were tested with simulated responses only.

### Sync papers and PDFs both ways

1. Connect a personal collection, ideally **PaperViz**. Connection alone leaves sync off. Before linking, use **Paper details → Citation details** to add a verified DOI, journal or proceedings, date, volume, issue and pages. Separate authors with semicolons.
2. Open **Settings → Zotero → Sync papers and PDFs both ways**. All current and future papers participate, excluding built-in samples, guides and trash. Optionally map folders to direct subcollections. Open the data directory in Zotero’s advanced settings. In PaperViz choose **Choose storage and preview** and select its `storage` folder. Preview checks metadata and files without writing either library.
3. Check the destination, copy size, folders and review queue. Choose **Authorize and sync** and **Always Allow** in Zotero 10+. One-time approval cannot cover a multi-step upload. Zotero 7–9 is locally read-only. Optional web sync uses the same synced account, a personal read/write key, a network connection and Zotero file storage. For WebDAV prefer a newer local client.
4. Keep both applications running. PaperViz adds new citations, attaches PDFs to existing records and keeps independent copies. Local checks run about every 6.5 seconds and web checks about once a minute. Offline retries back off. Choose **Sync now** to check manually. Interrupted transfers resume from completed steps.
5. Review title or DOI matches, first-page DOI suggestions and conflicting edits. Matching file contents allow reuse. Keep editions as separate attachments to preserve page references, notes and progress. Download missing files in Zotero and retry. Import linked files manually. Existing memberships outside the managed folders stay intact.
6. **Pause** retains authorization. **Stop and forget key** removes the local credential. Revoke the grant separately in Zotero’s advanced settings or web key manager. Removal from a collection is respected. Deletions do not propagate and committed writes remain. Highlights, notes, chats and translations are excluded. Zotero may upload files according to its sync settings.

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
