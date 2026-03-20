/**
 * 清除用户翻译任务调试脚本
 * 用于重置用户的翻译任务状态
 */
import { createClient } from '@supabase/supabase-js';

// 从环境变量获取配置
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
    console.error('缺少环境变量 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY');
    process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false }
});

const TEST_USER_ID = '4fc08fb4-96c5-417c-bc05-1eb0097c4a8f';

async function clearTranslationTasks() {
    console.log(`清除用户 ${TEST_USER_ID} 的翻译任务...`);
    
    // 1. 查询用户正在进行的翻译任务
    const { data: translations, error: queryError } = await supabase
        .from('paper_translations')
        .select('paper_id, status')
        .in('status', ['queued', 'downloading', 'translating', 'uploading']);
    
    if (queryError) {
        console.error('查询翻译任务失败:', queryError);
        return;
    }
    
    console.log(`找到 ${translations?.length || 0} 个正在进行的翻译任务`);
    
    // 2. 将正在进行的任务状态改为 failed
    if (translations && translations.length > 0) {
        const paperIds = translations.map(t => t.paper_id);
        const { error: updateError } = await supabase
            .from('paper_translations')
            .update({ 
                status: 'failed',
                error_message: '用户手动重置任务状态'
            })
            .in('paper_id', paperIds)
            .in('status', ['queued', 'downloading', 'translating', 'uploading']);
        
        if (updateError) {
            console.error('更新翻译状态失败:', updateError);
        } else {
            console.log(`已重置 ${paperIds.length} 个翻译任务状态为 failed`);
        }
    }
    
    // 3. 重置用户的翻译运行任务数
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    
    const { error: usageError } = await supabase
        .from('user_usage_monthly')
        .update({ translate_running_tasks: 0 })
        .eq('user_id', TEST_USER_ID)
        .eq('stat_year', year)
        .eq('stat_month', month);
    
    if (usageError) {
        console.error('重置用量失败:', usageError);
    } else {
        console.log('已重置用户的 translate_running_tasks 为 0');
    }
    
    console.log('清除完成！');
}

clearTranslationTasks();
