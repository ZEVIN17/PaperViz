import re
from typing import List, Dict, Any

def chunk_markdown(markdown_text: str) -> List[Dict[str, Any]]:
    """
    基于标题和段落对 Markdown 文本进行语义切分。
    此处为简化的切分逻辑，按 H1-H3 标题进行切分。
    """
    lines = markdown_text.split('\n')
    chunks = []
    current_chunk = []
    current_section = "General"
    chunk_index = 0
    
    for line in lines:
        match = re.match(r'^#{1,3}\s+(.*)', line)
        if match:
            if current_chunk:
                content = "\n".join(current_chunk).strip()
                if content:
                    chunks.append({
                        "chunk_index": chunk_index,
                        "content": content,
                        "section_type": current_section[:255],
                        "tokens": len(content.split())
                    })
                    chunk_index += 1
                current_chunk = []
            current_section = match.group(1)
        current_chunk.append(line)
        
    if current_chunk:
        content = "\n".join(current_chunk).strip()
        if content:
            chunks.append({
                "chunk_index": chunk_index,
                "content": content,
                "section_type": current_section[:255],
                "tokens": len(content.split())
            })
        
    return chunks
