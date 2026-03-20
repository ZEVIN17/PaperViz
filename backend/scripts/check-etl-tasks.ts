import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  'https://tpfwkxzoiwtqpdyvtuho.supabase.co',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRwZndreHpvaXd0cXBkeXZ0dWhvIiwicm9sZSI6InNlcnZpY2VfIsImlhdCI6MTc3MDU0cm9sZSOTk4NiwiZXhwIjoyMDg2MTI1OTg2fQ.Sainmqd8WPmMFD3RCwZufSwbz5nlzMcrQVF4dp46WuQ'
);

async function main() {
  const { data, error } = await supabase
    .from('papers')
    .select('id, title, etl_status, parse_status, updated_at')
    .order('updated_at', { ascending: false })
    .limit(5);

  console.log('最近的 ETL 任务:');
  console.log(JSON.stringify(data, null, 2));
}

main();
