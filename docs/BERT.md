# BERT · Figure 1 and Table 5 / 图 1 与表 5

[English](#english) · [中文](#中文) · [PaperViz](../README.md) · [项目介绍](../README.zh-CN.md)

## English

**Did removing next sentence prediction cost BERT 10.7 points on SQuAD?**

[Download the paper](https://aclanthology.org/N19-1423.pdf) and drop it onto your desk. These page numbers count from the first page of the PDF. The exercise works offline once you have the file.

1. On [page 3](https://aclanthology.org/N19-1423.pdf#page=3), open **Figures & evidence → Browse**. Select Figure 1, then **Quote in notes**. Under the diagram, write down what you think will happen if the model no longer has to predict whether one sentence follows another.
2. Open [Table 5 on page 8](https://aclanthology.org/N19-1423.pdf#page=8). In **Check values**, select **84.4** and **83.9** in the *MNLI-m* column. The first two rows differ by 0.5 percentage points. Quote the calculation. In your note you can now follow the two page links independently.
3. Read the *SQuAD (F1)* column in the original table. Comparing 88.5 with 77.8 gives 10.7 points. Read the caption before drawing a conclusion. The third row also changes the direction of the language model.
4. Compare the first two rows, *BERT BASE* and *No NSP*. Removing next sentence prediction alone changes SQuAD F1 from 88.5 to 87.9, a **0.6-point** gap. Update your note. How might you investigate the larger gap on QNLI?

Check the column names and units in the PDF. Only some cells support selection. The calculator subtracts the selected values. Judging the comparison is up to you.

[Reading guide and shortcuts](GUIDE.md#shortcuts) · [Bring the note into Obsidian](connect/README.md#take-a-note-into-obsidian)

## 中文

**去掉「下一句预测」，SQuAD 的 F1 就会下降 10.7 分吗？**

[下载 BERT 原文](https://aclanthology.org/N19-1423.pdf)，拖到 PaperViz 书桌上。下文按 PDF 页序定位。下载后可以离线完成练习。

1. 打开[第 3 页](https://aclanthology.org/N19-1423.pdf#page=3)，到**论文视界 → 图表索引**选图 1，点**引用到便笺**。预训练时，模型要判断两句话是否前后相接。如果去掉这项任务，你觉得哪些成绩会变？先在图下记一笔。
2. 找到[第 8 页的表 5](https://aclanthology.org/N19-1423.pdf#page=8)。点**核算**，在 *MNLI-m* 一列依次选 **84.4** 和 **83.9**。前两行的准确率相差 0.5 个百分点。把结果引用到同一条便笺，试着分别点 **p. 3** 和 **p. 8**。
3. 回原表读最右侧的 *SQuAD (F1)*。第一行 88.5，第三行 77.8，确实差了 10.7 分。再读表注，第三行还把双向语言模型换成了从左到右的模型。两处条件一起变了。
4. 只看第一行 *BERT BASE* 和第二行 *No NSP*。去掉下一句预测，F1 从 88.5 降到 87.9，相差 **0.6 分**。把判断补到便笺。再留一个问题，为什么 QNLI 上的差距会更大？

表格里只有部分数字可以点选核算。行列是否可比、单位是什么，还得对照原表判断。

[使用指南和快捷键](GUIDE.zh-CN.md#快捷键) · [把这条便笺送到 Obsidian](connect/README.zh-CN.md#把便笺送到-obsidian)

## Source / 论文来源

Jacob Devlin, Ming-Wei Chang, Kenton Lee and Kristina Toutanova. [BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding](https://aclanthology.org/N19-1423/). NAACL-HLT 2019, pp. 4171–4186. © 2019 Association for Computational Linguistics. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [ACL licensing policy](https://aclanthology.org/faq/copyright/).

PaperViz shows selected, cropped and annotated excerpts. The notes, calculations and questions are part of this exercise. 图表有裁切和标注，便笺、计算与问题均为练习所加。
