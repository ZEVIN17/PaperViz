from services.supabase_client import get_supabase_client

supabase = get_supabase_client()

# Reset stuck etl_tasks
res = supabase.table("etl_tasks").update({"status": "failed", "error_msg": "Task was lost in queue"}).in_("status", ["pending", "running"]).execute()
print(f"Reset {len(res.data)} stuck etl_tasks")

# Reset stuck papers
res2 = supabase.table("papers").update({"parse_status": "failed"}).eq("parse_status", "parsing").execute()
print(f"Reset {len(res2.data)} stuck papers")
