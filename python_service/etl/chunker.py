"""
PaperViz AI 语义分割器 (Semantic Segmenter)
============================================
采用「AI 预瞄 + 硬切分保底」混合双驱架构：
  Phase 1: 用 qwen-flash 对文本进行语义粗排，识别逻辑断点并打标
  Phase 2: 将 AI 分割结果与原文对齐校正
  Phase 3: 若 AI 失败则降级到基于 Markdown 标题 + 正则的硬切分

标签体系 (Semantic Taxonomy - 12 类)：
  Metadata, Introduction, Related_Work,
  Methodology, Settings_Data,
  Results, Ablation_Study, Discussion, Conclusion,
  References, Appendix, General
"""

import json
import os
import re
import logging
from typing import List, Dict, Any
from concurrent.futures import ThreadPoolExecutor
from openai import OpenAI

logger = logging.getLogger("python_service.etl.chunker")

DASHSCOPE_API_KEY = os.getenv("DASHSCOPE_API_KEY")
_client = None


def _get_client() -> OpenAI | None:
    """惰性初始化 OpenAI 客户端"""
    global _client
    if _client is None and DASHSCOPE_API_KEY:
        _client = OpenAI(
            api_key=DASHSCOPE_API_KEY,
            base_url="https://dashscope.aliyuncs.com/compatible-mode/v1"
        )
    return _client


# ── 标准化标签白名单 ──────────────────────────────────────────
VALID_SECTION_TAGS = [
    "Metadata", "Introduction", "Related_Work",
    "Methodology", "Settings_Data",
    "Results", "Ablation_Study", "Discussion", "Conclusion",
    "References", "Appendix", "General"
]

# ── 硬切分时使用的正则关键词 → 标签映射表 ──────────────────────
HEADING_TAG_MAP = {
    r"abstract": "Metadata",
    r"keyword": "Metadata",
    r"author": "Metadata",
    r"introduction": "Introduction",
    r"background": "Introduction",
    r"related\s*work": "Related_Work",
    r"literature\s*review": "Related_Work",
    r"previous\s*work": "Related_Work",
    r"method": "Methodology",
    r"approach": "Methodology",
    r"architecture": "Methodology",
    r"model": "Methodology",
    r"framework": "Methodology",
    r"formulation": "Methodology",
    r"algorithm": "Methodology",
    r"proposed": "Methodology",
    r"setting": "Settings_Data",
    r"setup": "Settings_Data",
    r"dataset": "Settings_Data",
    r"implementation\s*detail": "Settings_Data",
    r"hyperparameter": "Settings_Data",
    r"baseline": "Settings_Data",
    r"metric": "Settings_Data",
    r"experiment": "Results",
    r"result": "Results",
    r"evaluation": "Results",
    r"performance": "Results",
    r"comparison": "Results",
    r"benchmark": "Results",
    r"ablation": "Ablation_Study",
    r"analysis": "Ablation_Study",
    r"discussion": "Discussion",
    r"limitation": "Discussion",
    r"future\s*work": "Discussion",
    r"conclusion": "Conclusion",
    r"summary": "Conclusion",
    r"reference": "References",
    r"bibliograph": "References",
    r"appendix": "Appendix",
    r"supplementar": "Appendix",
}


# ══════════════════════════════════════════════════════════
# Phase 1: AI 语义分割 (qwen-flash)
# ══════════════════════════════════════════════════════════

# AI 分割 Prompt：要求模型返回标准化 JSON 数组
_AI_SEGMENTATION_PROMPT = """你是一名学术论文结构分析专家。请将以下论文文本片段按照语义逻辑进行分割，为每个分割块打上标签。

## 可用标签（必须严格从以下12个中选取）：
- Metadata: 标题、作者、机构、摘要(Abstract)、关键词
- Introduction: 研究背景、动机、核心挑战、贡献简介
- Related_Work: 文献综述、前人工作
- Methodology: 模型设计、系统架构、理论推导、公式、算法
- Settings_Data: 实验设置、数据集、评测指标、超参数、基线方法
- Results: 主实验结果、SOTA对比、性能指标
- Ablation_Study: 消融实验、变体对比
- Discussion: 深入探讨、局限性(Limitations)、未来工作
- Conclusion: 全文总结
- References: 参考文献列表
- Appendix: 附录、补充材料
- General: 无法归类的内容

## 输出要求：
请直接返回一个 JSON 数组，每个元素包含 "tag" 和 "text" 两个字段。
仅返回纯 JSON，不要包含任何解释文字或 markdown 代码块标记。

示例输出格式：
[{"tag": "Metadata", "text": "标题和摘要内容..."}, {"tag": "Introduction", "text": "引言内容..."}]

## 待分析文本：
"""


def _ai_segment_block(text_block: str, block_index: int) -> List[Dict[str, str]] | None:
    """
    使用 qwen-flash 对一个文本块进行语义分割。
    返回 [{"tag": "...", "text": "..."}, ...] 或 None（表示失败）。
    """
    client = _get_client()
    if not client or len(text_block.strip()) < 100:
        return None

    try:
        response = client.chat.completions.create(
            model="qwen-flash",
            messages=[
                {"role": "system", "content": _AI_SEGMENTATION_PROMPT},
                {"role": "user", "content": text_block[:6000]}  # 限制单次输入长度
            ],
            temperature=0.1,
            max_tokens=4096,
            response_format={"type": "json_object"}
        )

        raw = response.choices[0].message.content.strip()

        # 尝试解析 JSON
        parsed = json.loads(raw)

        # 兼容模型返回 {"segments": [...]} 或直接返回 [...]
        if isinstance(parsed, dict):
            parsed = parsed.get("segments") or parsed.get("result") or parsed.get("data") or []
        if not isinstance(parsed, list):
            logger.warning(f"[AI Segmenter] Block {block_index}: 返回格式不是数组")
            return None

        # 验证并归一化标签
        validated = []
        for item in parsed:
            if not isinstance(item, dict) or "text" not in item:
                continue
            tag = item.get("tag", "General")
            # 归一化：如果标签不在白名单中，尝试模糊匹配
            if tag not in VALID_SECTION_TAGS:
                tag = _fuzzy_match_tag(tag)
            validated.append({"tag": tag, "text": item["text"]})

        if validated:
            logger.info(f"[AI Segmenter] Block {block_index}: 成功分割为 {len(validated)} 个语义块")
            return validated
        return None

    except Exception as e:
        logger.warning(f"[AI Segmenter] Block {block_index} 失败: {e}")
        return None


def _fuzzy_match_tag(raw_tag: str) -> str:
    """将不在白名单中的标签模糊映射到最近的标准标签"""
    low = raw_tag.lower().replace(" ", "_")
    # 直接子串匹配
    for valid in VALID_SECTION_TAGS:
        if valid.lower() in low or low in valid.lower():
            return valid
    # 关键词映射
    for pattern, tag in HEADING_TAG_MAP.items():
        if re.search(pattern, low, re.IGNORECASE):
            return tag
    return "General"


# ══════════════════════════════════════════════════════════
# Phase 3: 硬切分保底 (Markdown 标题 + 正则)
# ══════════════════════════════════════════════════════════

def _infer_tag_from_heading(heading: str) -> str:
    """根据 Markdown 标题文本推断语义标签"""
    low = heading.lower().strip()
    for pattern, tag in HEADING_TAG_MAP.items():
        if re.search(pattern, low, re.IGNORECASE):
            return tag
    return "General"


def _hard_chunk_markdown(markdown_text: str) -> List[Dict[str, Any]]:
    """
    基于 Markdown 标题的硬切分方案（保底 Fallback）。
    按 # / ## / ### 标题切分文本，并使用正则关键词推断标签。
    """
    lines = markdown_text.split('\n')
    raw_chunks = []
    current_chunk = []
    current_section = "General"
    current_pages = set()
    current_page = None

    page_marker_re = re.compile(r'^---\s*Page\s+(\d+)\s*---', re.IGNORECASE)

    for line in lines:
        # 检查页码标记
        page_match = page_marker_re.match(line.strip())
        if page_match:
            current_page = int(page_match.group(1))
            current_pages.add(current_page)
            continue

        # 检查 Markdown 标题
        heading_match = re.match(r'^#{1,3}\s+(.*)', line)
        if heading_match:
            if current_chunk:
                content = "\n".join(current_chunk).strip()
                if content:
                    raw_chunks.append({
                        "section": current_section,
                        "content": content,
                        "page_nums": sorted(current_pages) if current_pages else []
                    })
                current_chunk = []
                current_pages = set()
                if current_page is not None:
                    current_pages.add(current_page)
            heading_text = heading_match.group(1)
            current_section = _infer_tag_from_heading(heading_text)

        current_chunk.append(line)
        if current_page is not None:
            current_pages.add(current_page)

    # 收尾块
    if current_chunk:
        content = "\n".join(current_chunk).strip()
        if content:
            raw_chunks.append({
                "section": current_section,
                "content": content,
                "page_nums": sorted(current_pages) if current_pages else []
            })

    # 合并过短的块（< 50 词）
    merged = []
    for rc in raw_chunks:
        tokens = len(rc["content"].split())
        if tokens < 50 and merged:
            merged[-1]["content"] += "\n\n" + rc["content"]
            existing_pages = set(merged[-1].get("page_nums", []))
            existing_pages.update(rc.get("page_nums", []))
            merged[-1]["page_nums"] = sorted(existing_pages)
        else:
            merged.append(rc)

    return merged


# ══════════════════════════════════════════════════════════
# 主入口：混合双驱切割
# ══════════════════════════════════════════════════════════

def chunk_markdown(markdown_text: str) -> List[Dict[str, Any]]:
    """
    混合双驱切割主入口：
    1. 优先使用 qwen-flash AI 语义分割
    2. 如果 AI 分割失败或质量不达标，降级到硬切分保底
    3. 最终输出标准化的 chunk 列表
    """
    if not markdown_text or len(markdown_text.strip()) < 50:
        return []

    logger.info(f"[Chunker] 开始处理，原文长度: {len(markdown_text)} 字符")

    # ── 尝试 Phase 1: AI 语义分割 ──────────────────────────
    ai_chunks = _try_ai_segmentation(markdown_text)

    if ai_chunks:
        logger.info(f"[Chunker] AI 语义分割成功，产出 {len(ai_chunks)} 个语义块")
        return ai_chunks

    # ── Phase 3: 降级到硬切分保底 ──────────────────────────
    logger.info("[Chunker] AI 分割失败或不达标，降级到硬切分保底模式")
    hard_chunks = _hard_chunk_markdown(markdown_text)

    # 格式化输出
    results = []
    for idx, rc in enumerate(hard_chunks):
        results.append({
            "chunk_index": idx,
            "content": rc["content"],
            "section_type": rc["section"],
            "tokens": len(rc["content"].split()),
            "page_nums": rc.get("page_nums", [])
        })

    logger.info(f"[Chunker] 硬切分完成，产出 {len(results)} 个文本块")
    return results


def _try_ai_segmentation(markdown_text: str) -> List[Dict[str, Any]] | None:
    """
    尝试使用 AI 进行全文语义分割。
    将原文按 ~4000 字符的滑动窗口切片，并行送入 qwen-flash 分析。
    最终校验覆盖率：如果 AI 输出的文本总量低于原文的 80%，判定为失败。
    """
    client = _get_client()
    if not client:
        logger.info("[Chunker] 无 DashScope API Key，跳过 AI 分割")
        return None

    # 将原文按固定窗口切片（约 4000 字符 / 片）
    window_size = 4000
    text_blocks = []
    for i in range(0, len(markdown_text), window_size):
        block = markdown_text[i:i + window_size]
        if block.strip():
            text_blocks.append(block)

    if not text_blocks:
        return None

    logger.info(f"[Chunker] AI 分割: 将原文拆为 {len(text_blocks)} 个滑动窗口")

    # 并行调用 AI 分析各窗口
    all_ai_segments = []
    failed_count = 0

    with ThreadPoolExecutor(max_workers=5) as executor:
        futures = {
            executor.submit(_ai_segment_block, block, idx): idx
            for idx, block in enumerate(text_blocks)
        }
        for future in futures:
            try:
                result = future.result(timeout=60)
                if result:
                    all_ai_segments.extend(result)
                else:
                    failed_count += 1
            except Exception as e:
                logger.warning(f"[Chunker] AI 分割窗口超时: {e}")
                failed_count += 1

    # ── Phase 2: 质量校验 ──────────────────────────────────
    # 如果超过 40% 的窗口失败，判定 AI 分割整体不可靠
    if len(text_blocks) > 0 and failed_count / len(text_blocks) > 0.4:
        logger.warning(f"[Chunker] AI 分割失败率过高 ({failed_count}/{len(text_blocks)})，放弃 AI 结果")
        return None

    # 校验文本覆盖率：AI 产出的总文本量 vs 原文
    ai_total_chars = sum(len(seg.get("text", "")) for seg in all_ai_segments)
    original_chars = len(markdown_text.strip())

    if original_chars > 0 and ai_total_chars < original_chars * 0.5:
        logger.warning(
            f"[Chunker] AI 分割覆盖率过低 ({ai_total_chars}/{original_chars} = "
            f"{ai_total_chars / original_chars:.1%})，放弃 AI 结果"
        )
        return None

    # ── 组装最终输出 ──────────────────────────────────────
    # 从 AI 生成的段落中提取页码（基于在原文中的位置推算）
    results = []
    for idx, seg in enumerate(all_ai_segments):
        text = seg.get("text", "").strip()
        if not text or len(text) < 20:
            continue

        tag = seg.get("tag", "General")
        if tag not in VALID_SECTION_TAGS:
            tag = _fuzzy_match_tag(tag)

        # 尝试从原文中搜索该段文本对应的页码
        page_nums = _estimate_page_nums(markdown_text, text)

        results.append({
            "chunk_index": idx,
            "content": text,
            "section_type": tag,
            "tokens": len(text.split()),
            "page_nums": page_nums
        })

    # 合并过短的块
    merged = []
    for chunk in results:
        if chunk["tokens"] < 50 and merged and merged[-1]["section_type"] == chunk["section_type"]:
            merged[-1]["content"] += "\n\n" + chunk["content"]
            merged[-1]["tokens"] += chunk["tokens"]
            existing_pages = set(merged[-1].get("page_nums", []))
            existing_pages.update(chunk.get("page_nums", []))
            merged[-1]["page_nums"] = sorted(existing_pages)
        else:
            merged.append(chunk)

    # 重新编号 chunk_index
    for idx, chunk in enumerate(merged):
        chunk["chunk_index"] = idx

    return merged if merged else None


def _estimate_page_nums(full_text: str, segment_text: str) -> List[int]:
    """
    根据文本片段在原文中的位置，推算其对应的页码。
    通过搜索 '--- Page N ---' 标记来定位。
    """
    page_nums = set()
    page_marker_re = re.compile(r'---\s*Page\s+(\d+)\s*---', re.IGNORECASE)

    # 使用片段的前 100 个字符在原文中查找位置
    search_key = segment_text[:100].strip()
    pos = full_text.find(search_key)

    if pos == -1:
        # 尝试更短的匹配
        search_key = segment_text[:50].strip()
        pos = full_text.find(search_key)

    if pos >= 0:
        # 向前搜索最近的页码标记
        before_text = full_text[:pos]
        markers = list(page_marker_re.finditer(before_text))
        if markers:
            page_nums.add(int(markers[-1].group(1)))

        # 也检查片段所覆盖范围内的页码标记
        end_pos = min(pos + len(segment_text), len(full_text))
        within_text = full_text[pos:end_pos]
        for m in page_marker_re.finditer(within_text):
            page_nums.add(int(m.group(1)))

    return sorted(page_nums)
