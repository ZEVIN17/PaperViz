/**
 * 更新并发任务配置脚本
 */
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://tpfwkxzoiwtqpdyvtuho.supabase.co';
const supabaseServiceKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRwZndreHpvaXd0cXBkeXZ0dWhvIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3MDU0OTk4NiwiZXhwIjoyMDg2MTI1OTg2fQ.Sainmqd8WPmMFD3RCwZufSwbz5nlzMcrQVF4dp46WuQ';

const supabase = createClient(supabaseUrl, supabaseServiceKey);

async function updateConfig() {
    console.log('更新并发任务配置...\n');

    // 更新各层级配置
    const updates = [
        { tier: 'standard', concurrent: 2 },
        { tier: 'pro', concurrent: 3 },
        { tier: 'ultra', concurrent: 4 },
        { tier: 'ultimate', concurrent: 5 }
    ];

    for (const { tier, concurrent } of updates) {
        const { error } = await supabase
            .from('quota_configs')
            .update({ 
                translate_max_concurrent_tasks: concurrent,
                updated_at: new Date().toISOString()
            })
            .eq('tier_code', tier);

        if (error) {
            console.error(`更新 ${tier} 失败:`, error);
        } else {
            console.log(`✓ ${tier}: 并发任务数 -> ${concurrent}`);
        }
    }

    // 查看结果
    console.log('\n查询更新后的配置:');
    const { data, error } = await supabase
        .from('quota_configs')
        .select('tier_code, tier_name, translate_max_concurrent_tasks')
        .order('tier_code');

    if (error) {
        console.error('查询失败:', error);
    } else {
        console.table(data);
    }
}

updateConfig();
