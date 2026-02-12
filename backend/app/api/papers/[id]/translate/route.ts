/**
 * 论文翻译 API
 * POST /api/papers/[id]/translate
 * 
 * 功能：
 * 1. 获取论文元数据（章节内容）
 * 2. 调用 Qwen-Plus API 逐章翻译
 * 3. 更新数据库中的 translation 字段
 */

import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';
import { createSupabaseAdmin } from '@/lib/supabase';

// DashScope/LLM API 配置
const dashscopeClient = new OpenAI({
    apiKey: process.env.LLM_API_KEY || process.env.DASHSCOPE_API_KEY,
    baseURL: process.env.LLM_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1',
});

// 系统提示词
const SYSTEM_PROMPT = `你是一位专业的学术翻译助手。请将以下学术论文段落翻译成简体中文。
要求：
1. 保持学术用语的准确性和专业性
2. 语言通顺流畅，符合中文表达习惯
3. 保留原有的格式（如列表、公式标记等）
4. 直接输出翻译结果，不要包含任何额外的解释或说明`;

export async function POST(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const paperId = params.id;
        if (!paperId) {
            return NextResponse.json({ error: '缺少 paperId' }, { status: 400 });
        }

        // 1. 获取需要翻译的章节元数据
        const supabase = createSupabaseAdmin();
        const { data: sections, error: fetchError } = await supabase
            .from('paper_metadata')
            .select('*')
            .eq('paper_id', paperId)
            .is('translation', null) // 仅选择未翻译的章节
            .order('sort_order', { ascending: true });

        if (fetchError) {
            console.error('获取元数据失败:', fetchError);
            return NextResponse.json({ error: '获取论文章节失败' }, { status: 500 });
        }

        if (!sections || sections.length === 0) {
            return NextResponse.json({ message: '所有章节已翻译或无内容需要翻译' });
        }

        // 2. 逐章翻译（使用 Promise.all 并行处理，但限制并发数防止速率限制）
        // 为避免超时，我们只翻译前 5 个未翻译的章节，由前端轮询或再次触发
        // 或者简单的串行处理
        const sectionsToTranslate = sections.slice(0, 5);
        const updatedSections = [];

        for (const section of sectionsToTranslate) {
            if (!section.content || section.content.trim().length === 0) continue;

            try {
                const completion = await dashscopeClient.chat.completions.create({
                    model: process.env.LLM_MODEL || 'qwen-plus',
                    messages: [
                        { role: 'system', content: SYSTEM_PROMPT },
                        { role: 'user', content: section.content }
                    ],
                    temperature: 0.3,
                });

                const translatedText = completion.choices[0]?.message?.content || '';

                if (translatedText) {
                    // 3. 更新数据库
                    const { error: updateError } = await supabase
                        .from('paper_metadata')
                        .update({ translation: translatedText })
                        .eq('id', section.id);

                    if (updateError) {
                        console.error(`更新章节 ${section.id} 失败:`, updateError);
                    } else {
                        updatedSections.push({
                            id: section.id,
                            section_type: section.section_type,
                            translation: translatedText
                        });
                    }
                }
            } catch (err) {
                console.error(`翻译章节 ${section.id} 出错:`, err);
                // 继续处理下一个章节，不中断整个流程
            }
        }

        return NextResponse.json({
            success: true,
            translatedCount: updatedSections.length,
            remainingCount: sections.length - updatedSections.length,
            sections: updatedSections
        });

    } catch (error) {
        console.error('翻译 API 内部错误:', error);
        return NextResponse.json({ error: '服务器内部错误' }, { status: 500 });
    }
}

