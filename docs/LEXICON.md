# 双语透镜的离线英中词典 / Offline English–Chinese dictionary

[实测数据 / Measurements](LEXICON-results.json) · [许可与署名 / Notices](../desktop/lexicon-data/NOTICE.txt) · [来源清单 / Source manifest](../desktop/lexicon-data/manifest.json) · [学术词表 / Research vocabulary](../scripts/lexicon-research.tsv)

## 中文

阅读时进入**双语透镜 → 词句**，输入英文或从原文选取词组。可尝试 `statistic`、`statistics`、`studies`、`ablation study`、`self-attention`、`LLMs`。若命中，结果可以包含原形、音标、词性和中文释义。遇到 `US` 与 `us` 这样的不同词项，保留原文大小写有助于区分。词典只做词形与词条匹配，多义词需结合论文判断。

查词引擎随应用安装，不需要账号、额外下载、Python 或网络。它按需读取本地数据片，不记录查询。透镜界面另行管理阅读历史、收藏、已有译文和模型请求。调用已配置的翻译或解释服务前，请确认材料可共享。未命中的词，词典接口返回空结果。

词表包含 **116,868** 个含中文释义的词条，合并大小写后有 **114,826** 个检索键，另有 **120,094** 个词形映射。其中 **43,917** 个词条含空格，**39,467** 个有音标，**285** 个标有缩写词性，**860** 个由项目编写或校订。上述类别有交集。全部数据、索引和声明共 3,906,773 字节。音标来自多种口音，缺失时留空。英文原词条若没有可靠中文释义，会在整理时剔除。词性和候选义经过归并，同形异义词、罕用缩写和专有名词可能缺失或排序不准确。

验证使用 macOS arm64 与 Node 25.2.1。12 个新的 Node 进程中，模块加载至完成首查的中位数为 19.74 毫秒，最大 22.13 毫秒。未清除系统文件缓存，也未统计进程启动、界面绘制和 IPC 时间。在独立英文字幕词频表前一万项的连续查询中，中位数为 0.58 毫秒，95 分位为 0.95 毫秒，最大 15.70 毫秒。9,987 次低于 10 毫秒。测试包含索引检索、校验、解压、解析、缓存和形态还原。各台设备、储存介质与系统负载可能带来不同结果。

| 语料 / Input | 查询数 / Lookups | 含中文义 / Chinese gloss | 含读音 / Pronunciation |
| --- | ---: | ---: | ---: |
| 项目样例 / CC0 sample | 562 | 556 | 556 |
| 样例去重 / Unique sample terms | 231 | 229 | 229 |
| 英文字幕高频前千 / Top 1,000 | 1,000 | 972 | 968 |
| 英文字幕高频前万 / Top 10,000 | 10,000 | 9,119 | 8,980 |

样例来自项目自编论文的文本记录，按连续英文字母与词内连字符切分、小写化。独立基准使用 [FrequencyWords](https://github.com/hermitdave/FrequencyWords/tree/525f9b560de45753a5ea01069454e72e9aa541c6/content/2018/en) 的 2018 年英文字幕词频表，保留缩略形式与分词残片。表格反映查得中文义的覆盖率，无法量化语境中的翻译准确率。

## English

Open **Translation → Words** and select or type an English word or phrase. Try `statistic`, `statistics`, `studies`, `ablation study`, `self-attention` or `LLMs`. Keep the original capitalization to distinguish entries such as `US` and `us`. A result can include the base form, IPA, part of speech and Chinese glosses. Check ambiguous senses against the paper.

The reader includes all dictionary files. Local lookup requires no account, download, Python runtime or network. The lookup function reads local chunks without logging queries and returns null on a miss. The Lens interface separately manages history, starred entries, existing translations and model requests. Check permissions before sending material to an external provider.

The database contains **116,868** headwords with Chinese glosses, **114,826** case-folded headword keys and **120,094** additional form mappings. The overlapping counts include **43,917** entries with spaces, **39,467** with phonetic transcriptions and **285** explicitly tagged abbreviations. PaperViz contributed or edited **860** entries. The shipped data, index and notices total 3,906,773 bytes. Pronunciation sources differ in regional conventions. Missing pronunciations stay blank. Untagged or ambiguous senses, specialized abbreviations and names may be absent or ranked incorrectly.

On macOS arm64 and Node 25.2.1, first lookup including module loading took a median of 19.74 ms and a maximum of 22.13 ms in 12 fresh processes. OS caches remained intact. Process startup, IPC and UI rendering are excluded. Across the top 10,000 English subtitle tokens, median latency was 0.58 ms, p95 was 0.95 ms and the slowest lookup was 15.70 ms. Of the 10,000 lookups, 9,987 took less than 10 ms. The test includes real chunk reads, integrity checks, decompression, parsing, caching and morphological resolution. Results depend on the device and system load.

The table measures Chinese gloss availability. Correct interpretation remains context-dependent. Sample tokens come from the project’s CC0 text fixture, lowercased and split on non-letters except internal hyphens. The independent subtitle benchmark preserves contractions and token fragments.

## 数据与许可 / Data and licensing

词典数据作为独立的改编作品按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 分发。再分发请保留署名、原始许可和修改说明，改编词典继续采用相同许可。查词引擎和应用代码另循项目软件许可。

The adapted dictionary is distributed separately under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Retain the source notices, attribution and description of changes. Share adaptations of the dictionary under the same license. The lookup engine and application code retain their software license.

- [KOReader Dicts en-zh v1.5.0](https://github.com/DanielGregorini/koreader-dicts/releases/tag/v1.5.0) by Daniel Gregorini and contributors. [Source details](https://danielgregorini.github.io/koreader-dicts/en/en-zh/) include [WordNet 3.0](https://wordnet.princeton.edu/license-and-commercial-use), [Chinese Open Wordnet](https://bond-lab.github.io/cow/) through Open Multilingual Wordnet and English Wiktionary. PaperViz extracts Chinese glosses, IPA, part-of-speech labels and selected inflections. It discards HTML, examples and English-only glosses.
- [English Wiktionary](https://en.wiktionary.org/) and [Chinese Wiktionary](https://zh.wiktionary.org/) contributors, CC BY-SA 4.0. The additional Chinese data comes from the 2026-12-01 dump, extracted on 2026-12-18 with Wiktextract through [Kaikki 英語](https://kaikki.org/zhwiktionary/%E8%8B%B1%E8%AA%9E/index.html) and [英语](https://kaikki.org/zhwiktionary/%E8%8B%B1%E8%AF%AD/index.html). Consult each source headword’s revision history for author credits. See [Wikimedia reuse terms](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use#7._Licensing_of_Content).
- [WordNet exceptions](https://github.com/nltk/nltk_data/tree/550b6625bcef1f2abff2ff770a5a0d272c9c6b2a/packages/corpora) add irregular forms. [CMUdict](https://github.com/cmusphinx/cmudict/tree/74790861f652b15e4ac49015a90074ad62a27690) provides fallback American phonemes converted to approximate IPA. [OpenCC](https://github.com/BYVoid/OpenCC/tree/ver.1.1.9) tables support simplified Chinese conversion during preparation. The full source notices are in the package.
- The project adds academic definitions, preferred form mappings, common abbreviations and pronunciation corrections. Only the derived data ships. No online API, tracking script, example media or third-party dictionary executable is included.

## 复验与重建 / Reproduction

在项目根目录运行前两条命令即可离线验证。第三条在本地没有基准文件时才下载外部词频表。开发者若要重建词典，可在安装 curl 和 unzip 的环境中运行最后一条，构建工具会核对每个来源的 SHA-256。维基词典镜像会滚动更新，若文件已更换，请提供与清单一致的历史文件，或重新核验新版的授权和词义后更新清单。正常安装与构建直接使用仓库中的数据片。

The first two commands are offline. The third downloads the external frequency list only if missing. Maintainers with curl and unzip can use the final command to rebuild the lexicon. Upstream Wiktionary extracts roll forward. The builder rejects changed bytes. Supply the matching archived inputs in `tmp/lexicon/` or audit the newer snapshot and update its checksums. Normal installation and application builds use the committed data.

```sh
node --test tests/lexicon.test.cjs
node scripts/lexicon-bench.cjs
node scripts/lexicon-bench.cjs --frequency
node scripts/lexicon-build.cjs --download
```
