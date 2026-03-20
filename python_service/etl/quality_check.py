from typing import Dict, Any, List

def run_quality_check(markdown_text: str, chunks: List[Dict[str, Any]], figures: List[Dict[str, Any]]) -> str:
    """
    检查解析质量，返回 'parsed' 或 'low_quality'
    """
    if len(markdown_text.strip()) < 100:
        return 'low_quality'
    if len(chunks) == 0:
        return 'low_quality'
    return 'parsed'
