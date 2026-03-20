/**
 * 查询用户层级脚本
 */
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://tpfwkxzoiwtqpdyvtuho.supabase.co';
const supabaseServiceKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRwZndreHpvaXd0cXBkeXZ0dWhvIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3MDU0OTk4NiwiZXhwIjoyMDg2MTI1OTg2fQ.Sainmqd8WPmMFD3RCwZufSwbz5nlzMcrQVF4dp46WuQ';

const supabase = createClient(supabaseUrl, supabaseServiceKey);

const TEST_USER_ID = '4fc08fb4-96c5-417c-bc05-1eb0097c4a8f';

async function checkUserTier() {
    console.log(`查询用户 ${TEST_USER_ID} 的层级...\n`);

    // 查询用户层级
    const { data: tiers, error } = await supabase
        .from('user_tiers')
        .select('*')
        .eq('user_id', TEST_USER_ID)
        .order('created_at', { ascending: false });

    if (error) {
        console.error('查询失败:', error);
        return;
    }

    console.log('用户层级记录:');
    console.table(tiers);

    // 查询用量
    const now = new Date();
    const { data: usage, error: usageError } = await supabase
        .from('user_usage_monthly')
        .select('*')
        .eq('user_id', TEST_USER_ID)
        .eq('stat_year', now.getFullYear())
        .eq('stat_month', now.getMonth() + 1)
        .single();

    if (usageError) {
        console.error('查询用量失败:', usageError);
    } else {
        console.log('\n用户当月用量:');
        console.table(usage);
    }
}

checkUserTier();
