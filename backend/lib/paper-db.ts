import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';

export const supabaseAdmin = createClient(supabaseUrl, supabaseKey);

export async function getPaperChunks(paperId: string, sectionTypes: string[]) {
    const { data, error } = await supabaseAdmin
        .from('paper_chunks')
        .select('content, section_type')
        .eq('paper_id', paperId);

    if (error) throw error;

    // 粗略过滤，防止因为识别为小写导致错失
    return data.filter(d => {
        if (!d.section_type) return false;
        const lowSec = d.section_type.toLowerCase();
        return sectionTypes.some(t => lowSec.includes(t.toLowerCase()));
    });
}

export async function getPaperFigures(paperId: string, figureNum?: string, figureType?: 'figure' | 'table') {
    let query = supabaseAdmin.from('paper_figures').select('*').eq('paper_id', paperId);
    
    if (figureNum) {
        // 支持多种格式匹配：Figure 3, Fig.3, Table 2 等
        const cleanNum = figureNum.replace(/^(figure|fig|table)\.?\s*/i, '').trim();
        query = query.or(`caption.ilike.%${figureNum}%,caption.ilike.%${cleanNum}%,figure_type.ilike.%${figureType || ''}%`);
    }
    
    if (figureType) {
        query = query.eq('figure_type', figureType);
    }
    
    const { data, error } = await query.order('page_num', { ascending: true });
    if (error) throw error;
    return data;
}

/**
 * 根据页码范围获取论文内容
 */
export async function getPaperChunksByPageRange(paperId: string, startPage: number, endPage: number) {
    const { data, error } = await supabaseAdmin
        .from('paper_chunks')
        .select('*')
        .eq('paper_id', paperId)
        .gte('page_nums->>0', startPage.toString())
        .lte('page_nums->>0', endPage.toString());
    
    if (error) throw error;
    return data;
}

/**
 * 获取论文元数据信息
 */
export async function getPaperMetadata(paperId: string) {
    const { data, error } = await supabaseAdmin
        .from('papers')
        .select('id, title, authors, venue, year, parse_status, created_at')
        .eq('id', paperId)
        .single();
    
    if (error) throw error;
    return data;
}
