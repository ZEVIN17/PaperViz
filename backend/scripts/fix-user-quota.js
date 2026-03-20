/**
 * 修复用户翻译额度脚本
 */
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://tpfwkxzoiwtqpdyvtuho.supabase.co';
const supabaseServiceKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRwZndreHpvaXd0cXBkeXZ0dWhvIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3MDU0OTk4NiwiZXhwIjoyMDg2MTI1OTg2fQ.Sainmqd8WPmMFD3RCwZufSwbz5nlzMcrQVF4dp46WuQ';

const supabase = createClient(supabaseUrl, supabaseServiceKey);

const TEST_USER_ID = '4fc08fb4-96c5-417c-bc05-1eb0097c4a8f';

async function fixUserQuota() {
    console.log(`修复用户 ${TEST_USER_ID} 的翻译额度...\n`);

    // 1. 修复 translate_running_tasks 负数问题
    const { error: fixRunningError } = await supabase
        .from('user_usage_monthly')
        .update({ translate_running_tasks: 0 })
        .eq('user_id', TEST_USER_ID);

    if (fixRunningError) {
        console.error('修复 running_tasks 失败:', fixRunningError);
    } else {
        console.log('✓ 已修复 translate_running_tasks 负数问题');
    }

    // 2. 重置翻译篇数为4篇（用户说实际用了4篇）
    const { error: resetPapersError } = await supabase
        .from('user_usage_monthly')
        .update({ translate_papers_used: 4 })
        .eq('user_id', TEST_USER_ID);

    if (resetPapersError) {
        console.error('重置翻译篇数失败:', resetPapersError);
    } else {
        console.log('✓ 已重置翻译篇数为 4');
    }

    // 查看当前用量
    const now = new Date();
    const { data: usage } = await supabase
        .from('user_usage_monthly')
        .select('translate_papers_used, translate_pages_used, translate_running_tasks')
        .eq('user_id', TEST_USER_ID)
        .eq('stat_year', now.getFullYear())
        .eq('stat_month', now.getMonth() + 1)
        .single();

    console.log('\n当前用量状态:');
    console.log(`  translate_papers_used: ${usage?.translate_papers_used}`);
    console.log(`  translate_pages_used: ${usage?.translate_pages_used}`);
    console.log(`  translate_running_tasks: ${usage?.translate_running_tasks}`);
}

fixUserQuota();
