import requests
import base64
import logging
from typing import Dict, Any, List
from services.r2_storage import download_pdf, upload_bytes
from services.supabase_client import get_supabase_client
from etl.chunker import chunk_markdown
from etl.quality_check import run_quality_check
from config import PADDLE_OCR_TOKEN, PADDLE_OCR_API_URL

logger = logging.getLogger("python_service.etl")

PADDLE_OCR_API_KEY = PADDLE_OCR_TOKEN
PADDLE_OCR_URL = PADDLE_OCR_API_URL or "https://ob6bi8k0a2h0legc.aistudio-app.com/layout-parsing"

def run_etl_pipeline(paper_id: str, user_id: str, file_url: str, task_id: str):
    supabase = get_supabase_client()
    try:
        logger.info(f"Starting ETL for paper {paper_id}, task {task_id}")
        supabase.table("etl_tasks").update({"status": "running", "progress": 10}).eq("id", task_id).execute()
        
        file_bytes = download_pdf(file_url)
        supabase.table("etl_tasks").update({"progress": 30}).eq("id", task_id).execute()
        
        base64_data = base64.b64encode(file_bytes).decode("ascii")
        payload = {
            "file": base64_data,
            "fileType": 0,
            "useDocOrientationClassify": False,
            "useDocUnwarping": False,
            "useChartRecognition": True,
            "visualize": False
        }
        headers = {
            "Authorization": f"token {PADDLE_OCR_API_KEY}",
            "Content-Type": "application/json"
        }
        
        logger.info("Calling PaddleOCR API...")
        ocr_res = requests.post(PADDLE_OCR_URL, json=payload, headers=headers, timeout=300)
        ocr_res.raise_for_status()
        
        result_data = ocr_res.json()
        if result_data.get("errorCode") != 0:
            raise Exception(f"PaddleOCR Error: {result_data.get('errorMsg')}")
            
        layout_results = result_data.get("result", {}).get("layoutParsingResults", [])
        
        full_markdown = ""
        figures_to_insert = []
        
        supabase.table("etl_tasks").update({"progress": 70}).eq("id", task_id).execute()

        for page_idx, page_res in enumerate(layout_results):
            md_info = page_res.get("markdown", {})
            page_text = md_info.get("text", "")
            full_markdown += f"\n{page_text}\n"
            
            out_images = page_res.get("outputImages", {})
            if isinstance(out_images, dict):
                for img_name, img_url_in_res in out_images.items():
                    img_response = requests.get(img_url_in_res)
                    if img_response.status_code == 200:
                        img_bytes = img_response.content
                        r2_key = f"figures/{paper_id}/{page_idx}_{img_name}.jpg"
                        figure_url = upload_bytes(img_bytes, r2_key, content_type="image/jpeg")
                        
                        figures_to_insert.append({
                            "paper_id": paper_id,
                            "figure_num": img_name,
                            "caption": f"Figure {img_name}",
                            "image_url": figure_url,
                            "thumbnail_url": figure_url,
                            "page_num": page_idx + 1
                        })
                        
        chunks = chunk_markdown(full_markdown)
        
        chunks_to_insert = []
        for c in chunks:
            c["paper_id"] = paper_id
            chunks_to_insert.append(c)
            
        supabase.table("etl_tasks").update({"progress": 90}).eq("id", task_id).execute()
        
        supabase.table("paper_chunks").delete().eq("paper_id", paper_id).execute()
        supabase.table("paper_figures").delete().eq("paper_id", paper_id).execute()
        
        if chunks_to_insert:
            # supabase-py currently lacks full batch insert support without chunking occasionally, but assuming typical counts.
            supabase.table("paper_chunks").insert(chunks_to_insert).execute()
        if figures_to_insert:
            supabase.table("paper_figures").insert(figures_to_insert).execute()
            
        final_status = run_quality_check(full_markdown, chunks_to_insert, figures_to_insert)
        
        supabase.table("papers").update({
            "parse_status": final_status,
            "parse_progress": 100,
            "full_text": full_markdown[:50000]
        }).eq("id", paper_id).execute()
        
        supabase.table("etl_tasks").update({
            "status": "succeeded",
            "progress": 100
        }).eq("id", task_id).execute()
        logger.info(f"ETL for paper {paper_id} completed with status {final_status}")
        
    except Exception as e:
        import traceback
        err_msg = str(e) + "\n" + traceback.format_exc()
        logger.error(f"ETL failed for {paper_id}: {err_msg}")
        supabase.table("etl_tasks").update({
            "status": "failed",
            "error_msg": err_msg[:1000]
        }).eq("id", task_id).execute()
        
        supabase.table("papers").update({
            "parse_status": "failed"
        }).eq("id", paper_id).execute()
