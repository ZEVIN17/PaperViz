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

export async function getPaperFigures(paperId: string, figureNum?: string) {
    let query = supabaseAdmin.from('paper_figures').select('*').eq('paper_id', paperId);
    if (figureNum) {
        query = query.ilike('figure_num', `%${figureNum}%`);
    }
    const { data, error } = await query;
    if (error) throw error;
    return data;
}
