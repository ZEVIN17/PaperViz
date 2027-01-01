# Translation · From one word to a bilingual PDF

[简体中文](TRANSLATION.zh-CN.md) · [User guide](GUIDE.md) · [AI providers](connect/README.md) · [Offline dictionary](LEXICON.md)

Choose the first icon on the right or press ⌘1 / Ctrl+1 to open **Translation**. Hover over the icon or use Tab to see the **Translate** label. The first time you open it, you start in **Words**. Each paper remembers its last mode. A new paper uses your most recent preference. You can switch back to Words or write a note while a paper translates.

## A word or a passage?

Select *comprehension* on page 3 of the [built-in guide](../sample/PaperViz-Guide-en.pdf). Choose **Translate** or press ⌘L / Ctrl+L to see the Chinese definition. Then select *We did not test comprehension.* Check how the word *not* limits the claim. Both language editions of this 11-page guide support offline lookup and quoting. Generating new translations requires a provider you choose.

| Goal | Steps | What leaves the app |
|---|---|---|
| Look up a word offline | Leave **Use model for misses this session** off. Type a query and press Enter. Shift+Enter adds a line. Without a selection, ⌘L / Ctrl+L focuses the field. The limit is 4,000 characters. | Nothing. PaperViz checks existing translations and its English–Chinese dictionary locally. Only an exact passage can reuse its translation directly. **Surrounding translation** gives context. |
| Look up words as you read | In **Lookup settings**, turn on **Look up on selection**. Leave room for a split view, with the side pane closed or Translation open. | Nothing. Automatic lookup keeps your selection and uses local data only. |
| Translate or explain | Expand **In context** when available. For a known entry or abbreviation, choose **Explain with AI** for an explanation in the interface language. For a miss, choose **Translate with AI**. | Clicking sends the query and up to 480 characters of source context to your translation provider. Even a typed word may match a passage on this page. |
| Translate missed lookups | In **Lookup settings**, check the service and enable **Use model for misses this session**. The field now shows **Misses go to** and the destination. | A manual lookup with no result can send the same material immediately. Automatic selection lookups, recognized abbreviations and standalone formulas are excluded. |

**Check the destination first.** Select a translation service under **Settings → AI providers**. Hover over **Translate with AI** or **Explain with AI**, or open **Lookup settings**. Look for a host and port where applicable, or the agent’s name, alongside the model if available. Check the full URL in settings. A local service may forward requests. Review sharing permissions, retention and charges.

Turning off **Use model for misses this session** stops pending translations triggered by that permission. For a request you started with a button, choose **Stop lookup**. Stopping cannot recall material already delivered. After changing provider, model, reasoning level, endpoint or authorization, enable the option again only if you want to send future misses.

Use the speaker with an available local English voice. On a Mac, **Entry actions → Look Up on Mac** opens the system dictionary. A page number takes you to the source. Typed entries absent from that page have no jump link. Choose **Quote in notes** to keep the definition or **Ask a follow-up** to draft a question. Review before sending.

**Save entry** keeps a bookmark. Each paper also retains its last 80 unsaved lookups. **Saved across papers** searches all bookmarks, with up to 40 per page. **Lookup settings** lets you export all entries or all matches as Markdown and clear unsaved lookups for this paper. Use **Paper → Translation settings → Add saved terms** to choose from your 500 most recent bookmarks.

## Try one paragraph first

1. Choose **Paper → Translation settings → Translate into**. Select Simplified Chinese or English. Check the provider and model on the start screen. Your chat may use a different service. In **Glossary**, enter one term per line. Editing it saves your changes without sending a request.
2. Choose **View passages**, select a paragraph in the list, and choose **Translate paragraph**. Use **Resume** to translate the rest. You can also start with **Translate all**. The provider receives source passages and the glossary. Retries can also incur charges.
3. Translation prioritizes your reading area. The chain button toggles **Sync scrolling** by page and relative position. Unlink to compare different pages. Zoom controls at the bottom right adjust the translated view independently.
4. With focus on the translated page, use ← / → to move between passages, including across pages. Navigation skips known empty pages and stops at pages awaiting indexing. Escape closes the passage panel. Click the page number to locate the source.
5. **Mark translation** links to the source where it can be located. **Quote translation** adds the translation and a page link to the current note. If you enable [library-wide sync](connect/README.md#take-a-note-into-obsidian), translation marks and notes also go into Markdown. **Ask about this passage** opens a draft in Ask AI. Check your question, selection and chat provider before sending.

**Want to start reading while the model works?** Choose **Read saved text** below the percentage when a translation is available. Pick a page to compare saved passages with the original. Gaps in the passage numbers indicate missing translations. New results appear without changing the selected page or moving your reading position in the PDF. Escape closes the preview. Opening it sends no extra requests.

**Want to read the translations together?** Some PDFs need to keep the original fonts and graphics, so translations appear in notes. Once the paper is complete, choose **Translation settings → View passages** to read the translations in page order. Select a passage to check its source. Choose **Return to page layout** to switch back. This uses the saved text and leaves bilingual PDF export unchanged.

**Where is the offline Chinese translation?** The four-page exercise [The Reading Gap](../sample/The-Reading-Gap.pdf) comes with a prepared Chinese translation. To try it, import the original PDF from the source package or reopen your existing copy. Choose Simplified Chinese in **Paper** and keep its original text layer. Its tables and statistics differ from those in the 11-page user guide.

**How do translated pages work?** Text wraps within its original column. Shorter paragraphs can use more line spacing while keeping clear of figures, equations and superscripts. Highlights follow the translated lines. The page link still takes you to the source. Reopening an existing translation applies the new layout locally.

New translations keep recognizable standalone equations and their detached indices in place. If a whole batch contains only unambiguous measurements such as 12 s and 5 mV, PaperViz keeps the original values, spaces and symbols locally. Measurements stay with their labels when a batch includes prose, spelled-out units or active OCR text. The model translates the surrounding explanations. Its wording, numbers and symbols within a passage stay as returned.

## Adjust speed for each provider

During setup or in **Settings → AI providers**, you can choose different translation and chat models on the same connection. Before you start, open **Paper → Translation settings → Parallel requests**. Each provider remembers its own setting for full papers.

| Situation | Suggested setting |
|---|---|
| First use | Choose **Auto**. Codex allows up to 8 batches, a custom API 4, and local models and other clients 2. Except for Codex, PaperViz saves a usable translation before increasing concurrency. |
| Limited memory, rate limits or a small quota | Choose **One at a time**. Pausing or cancelling cannot recall requests already sent. Charges may apply. |
| A service with spare capacity | Choose 2, 4 or 8 batches. Multiple CLI processes or local decoders may use substantial memory. If the service queues requests internally, a higher setting can be slower. |

Papers using the same provider share capacity. The next available slot prioritizes the current reading area. Results can arrive out of order. Progress counts saved passages. If a local or custom endpoint explicitly rejects a request with HTTP 429 and an integer delay of up to 15 seconds, PaperViz waits, switches the affected job to one batch at a time and retries each initial rejection once. After a timeout or disconnect, check the provider and usage before resuming.

When slides build up one figure or alternate between two charts, the same job can reuse a response for an identical batch of text after checking the passage boundaries. Each page keeps its own source links, even when the matching pages are far apart. For Chinese translations with GPT-6 Luna or GPT-6.1 Terra through Codex, some batches use short letter keys. For these batches PaperViz also asks both models to preserve recognizable standalone measurements with abbreviated units. Missing, repeated or out-of-order keys trigger smaller retries with the original markers. Selections, individual passages and formulas with backslashes keep their original format. PaperViz keeps the model and reasoning level you chose.

If a numbered passage and a nearby continuation receive the same long sentence, PaperViz retries the affected lines in separate batches. It discards replies with ambiguous boundaries. When the boundaries are clear and only a few translations are missing or unusable, PaperViz saves the other lines first and retries the gaps. It can reuse the result for an identical batch in the same job only after every passage has passed the checks and been saved.

When local Qwen 2.5 7B merges both halves of a quotation into the first Chinese passage and leaves the second label empty, PaperViz can retry the two lines separately without asking it to translate the pair together again.

## Pause, review and resume

After you choose **Translate all**, Codex waits for indexing to finish and uses the selected concurrency. For other providers, PaperViz can send the first batch on the current page and the glossary as soon as that page has been indexed. It checks the reply against the complete plan before saving. While other pages are being indexed, the progress ring still counts pages. Even if indexing stops later, the provider may already have received that first batch and charged for it.

While PaperViz parses the paper, the right pane shows how many pages are ready. You can keep reading the original. Once parsing finishes, progress measures the share of source characters with saved translations. Unchanged passages such as equations are shown separately. If 65 of 100 passages are kept as written and the other 35 are still pending, translation starts at 0%. Each saved batch advances the percentage in proportion to its source length. Resuming includes saved translations that still match their source. When all passages are ready, the translated pages open at your reading position. A complete saved edition opens directly.

The first message appears immediately. Each following message types out over 1.5 seconds, stays for 2.5 seconds and fades over 0.3 seconds. Reduced motion keeps the first message still. The translated view opens as soon as it is ready.

You can look up words, take notes, ask questions, inspect figures, return to the desk or open another paper. Translation continues while the app is running. In a narrow window, choose **Read original** and return through **Translate → Paper** to check progress.

- **Pause translation** lets you resume at any time. **Cancel translation** ends the current job and keeps saved passages. Neither can recall material the provider has already received. **Resume** skips saved passages whose sources are unchanged. Reopening the app does not restart a job automatically.
- If the provider, model, reasoning level, authorization or text layer changes, check the destination, target language and source. Once indexing and connectivity are ready, choose **Resume** or **Retry translation**.
- **Paper** and **Words** use the text returned by the model. Differences in numbers, units, equations, page references or figure labels and passages left unchanged trigger no warnings, automatic retries or pauses.
- PaperViz retries unclear passage boundaries in smaller batches. If a response is still empty, misaligned or an explicit refusal, click **to review** and choose **Retry**. Three consecutive passages without usable translations pause the job. After reopening, **Resume** fills only the gaps.
- To apply new terminology or a different provider to earlier work, choose **Translation settings → Retranslate this page**. Successful passages replace old ones in batches. A failed retranslation keeps the previous text. After a model change, old and new passages can come from different models.

The PDF text layer can differ from the printed page, and models can make mistakes. Check the original numbers, signs and units before citing a result.

## OCR passages

Choose **More reading tools → OCR this page**. Recognition runs locally for English and Simplified Chinese. When the page has no text, the first successful result becomes searchable. On a page that already has text, choose **Compare current text**, then **Use for search** or **Discard preview**. Later, **Review OCR** lets you switch between **Restore original index** and **Use recognized text**. The original PDF stays intact.

Where there are no passage coordinates, the right pane lists passages in recognition order with translations where available. Select a passage to check the recognized text. Marks and quotations can take you to the page. Their exact position within the scan is unknown. Original and OCR translation marks are kept separately. Double-check decimals, signs and units.

## Export a bilingual PDF

After indexing and translation of all available passages finish, choose **Bilingual PDF** in the toolbar. **Cancel export** is available during generation. Saved translations remain in the library.

- The left side retains the source. The right side replaces text only where placement is reliable. For dense areas, use **+** in the reader to see a translation note. PaperViz asks before saving an annotated edition with linked notes and return links at the end.
- OCR pages can use the annotated edition. For mixed documents with textless pages, run OCR first or confirm that the export can keep flagged untranslated originals. If no page has extractable text, run OCR before translating.
- Rotation, cropping, vertical writing, unusual fonts, shared drawing operations, encryption or damage can prevent a safe export. Your source file is unchanged. For a finished translation imported from the web app, choose **Paper → Export legacy translation** to save it separately.

<details>
<summary>Layout and verification</summary>

[PDF.js](https://github.com/mozilla/pdf.js) supplies drawing operations and glyph metrics. PaperViz checks baselines, table cells and image bounds locally. [pdf-lib](https://github.com/Hopding/pdf-lib) and bundled Chromium handle layout and export. Where possible, standalone equations, numbers and unchanged text retain their original glyphs. Design references include [PDFMathTranslate](https://github.com/PDFMathTranslate/PDFMathTranslate), [pdf2zh-next](https://github.com/PDFMathTranslate/PDFMathTranslate-next) and [BabelDOC](https://github.com/funstory-ai/BabelDOC/blob/main/docs/ImplementationDetails/Typesetting/Typesetting.md).



</details>
