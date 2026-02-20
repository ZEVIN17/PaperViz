import os
from services.supabase_client import get_supabase_client

supabase = get_supabase_client()

# Fetch latest processed paper
res = supabase.table("papers").select("id, title, parse_status, parse_progress").eq("parse_status", "parsed").order("created_at", desc=True).limit(1).execute()

if res.data:
    paper = res.data[0]
    print(f"Latest parsed paper: {paper['title']} (ID: {paper['id']})")
    
    # Check chunks and figures
    chunks_res = supabase.table("paper_chunks").select("id", count="exact").eq("paper_id", paper["id"]).execute()
    figures_res = supabase.table("paper_figures").select("id", count="exact").eq("paper_id", paper["id"]).execute()
    
    print(f"Chunks count: {chunks_res.count}")
    print(f"Figures count: {figures_res.count}")
else:
    print("No papers with parse_status = 'parsed' found.")
