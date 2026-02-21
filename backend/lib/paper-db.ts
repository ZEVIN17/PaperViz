import { createSupabaseAdmin } from './supabase';
import { getCache, setCache } from './redis-cache';

// 惰性初始化，避免模块顶层读取环境变量时 env 尚未加载
let _supabaseAdmin: ReturnType<typeof createSupabaseAdmin> | null = null;
function getSupabaseAdmin() {
    if (!_supabaseAdmin) {
        _supabaseAdmin = createSupabaseAdmin();
    }
    return _supabaseAdmin;
}

/**
 * 标准化语义标签体系 (12 类)
 * 与 python_service/etl/chunker.py 中的 VALID_SECTION_TAGS 保持完全一致
 */
const VALID_SECTION_TAGS = [
    'Metadata', 'Introduction', 'Related_Work',
    'Methodology', 'Settings_Data',
    'Results', 'Ablation_Study', 'Discussion', 'Conclusion',
    'References', 'Appendix', 'General'
] as const;

/**
 * 同义词映射表：将旧标签或模型输出的变体标签归一化到标准标签
 * 用于向后兼容旧数据 + 容忍 AI 打标时的轻微偏差
 */
const SECTION_SYNONYM_MAP: Record<string, string> = {
    'abstract': 'Metadata',
    'title': 'Metadata',
    'authors': 'Metadata',
    'keywords': 'Metadata',
    'background': 'Introduction',
    'motivation': 'Introduction',
    'related work': 'Related_Work',
    'literature review': 'Related_Work',
    'previous work': 'Related_Work',
    'method': 'Methodology',
    'approach': 'Methodology',
    'model': 'Methodology',
    'architecture': 'Methodology',
    'framework': 'Methodology',
    'algorithm': 'Methodology',
    'formulation': 'Methodology',
    'proposed': 'Methodology',
    'training': 'Methodology',
    'optimization': 'Methodology',
    'implementation': 'Settings_Data',
    'implementation detail': 'Settings_Data',
    'implementation details': 'Settings_Data',
    'setup': 'Settings_Data',
    'setting': 'Settings_Data',
    'settings': 'Settings_Data',
    'dataset': 'Settings_Data',
    'datasets': 'Settings_Data',
    'data': 'Settings_Data',
    'hyperparameter': 'Settings_Data',
    'hyperparameters': 'Settings_Data',
    'baseline': 'Settings_Data',
    'baselines': 'Settings_Data',
    'metric': 'Settings_Data',
    'metrics': 'Settings_Data',
    'experiments': 'Results',
    'experiment': 'Results',
    'evaluation': 'Results',
    'performance': 'Results',
    'comparison': 'Results',
    'benchmark': 'Results',
    'ablation': 'Ablation_Study',
    'ablation study': 'Ablation_Study',
    'analysis': 'Ablation_Study',
    'limitation': 'Discussion',
    'limitations': 'Discussion',
    'future work': 'Discussion',
    'summary': 'Conclusion',
    'reference': 'References',
    'bibliography': 'References',
    'supplementary': 'Appendix',
    'supplement': 'Appendix',
};

/**
 * 将任意 section_type 字符串归一化到标准 12 标签之一
 */
function normalizeTag(raw: string): string {
    if (!raw) return 'General';
    // 精确匹配（大小写不敏感）
    const lowRaw = raw.toLowerCase().trim();
    for (const tag of VALID_SECTION_TAGS) {
        if (tag.toLowerCase() === lowRaw) return tag;
    }
    // 同义词匹配
    if (SECTION_SYNONYM_MAP[lowRaw]) return SECTION_SYNONYM_MAP[lowRaw];
    // 子串模糊匹配
    for (const [synonym, tag] of Object.entries(SECTION_SYNONYM_MAP)) {
        if (lowRaw.includes(synonym) || synonym.includes(lowRaw)) return tag;
    }
    return 'General';
}

/**
 * 获取论文的所有 chunks 并缓存，再按目标 section_type 列表过滤
 * 支持新旧标签体系的自动归一化
 */
export async function getPaperChunks(paperId: string, sectionTypes: string[]) {
    const cacheKey = `chunks:${paperId}`;
    let allChunks = await getCache<any[]>(cacheKey);

    if (!allChunks) {
        const { data, error } = await getSupabaseAdmin()
            .from('paper_chunks')
            .select('content, section_type, chunk_index, page_nums')
            .eq('paper_id', paperId)
            .order('chunk_index', { ascending: true });

        if (error) throw error;
        allChunks = data;
        await setCache(cacheKey, allChunks, 900); // 15 分钟缓存
    }

    // 将目标标签归一化
    const normalizedTargets = sectionTypes.map(t => normalizeTag(t));
    // 如果目标包含 General，返回全部
    if (normalizedTargets.includes('General')) return allChunks || [];

    // 将每个 chunk 的 section_type 归一化后进行匹配
    return allChunks?.filter(d => {
        const normalized = normalizeTag(d.section_type);
        return normalizedTargets.includes(normalized);
    }) || [];
}

/**
 * 精准按标准标签获取论文 chunks（严格模式，不做模糊匹配）
 * 专为 Skill 靶向调用设计
 */
export async function getPaperChunksBySections(
    paperId: string,
    sections: typeof VALID_SECTION_TAGS[number][],
    maxTokens: number = 30000
) {
    const chunks = await getPaperChunks(paperId, sections);

    // 按 chunk_index 排序以保持文档顺序
    const sorted = chunks.sort((a: any, b: any) => (a.chunk_index || 0) - (b.chunk_index || 0));

    // Token 预算控制：累加 tokens 直到超过预算
    let totalTokens = 0;
    const result: any[] = [];
    for (const chunk of sorted) {
        const chunkTokens = chunk.content?.split(/\s+/).length || 0;
        if (totalTokens + chunkTokens > maxTokens && result.length > 0) break;
        totalTokens += chunkTokens;
        result.push(chunk);
    }

    return result;
}

export async function getPaperFigures(paperId: string, figureNum?: string, figureType?: 'figure' | 'table') {
    const cacheKey = `figures:${paperId}`;
    let allFigures = await getCache<any[]>(cacheKey);

    if (!allFigures) {
        const { data, error } = await getSupabaseAdmin().from('paper_figures').select('*').eq('paper_id', paperId).order('page_num', { ascending: true });
        if (error) throw error;
        allFigures = data;
        await setCache(cacheKey, allFigures, 900);
    }

    let filtered = allFigures || [];

    if (figureNum) {
        // 支持多种格式匹配：Figure 3, Fig.3, Table 2 等
        const cleanNum = figureNum.replace(/^(figure|fig|table)\.?\s*/i, '').trim().toLowerCase();
        filtered = filtered.filter(f =>
            (f.caption && f.caption.toLowerCase().includes(figureNum.toLowerCase())) ||
            (f.caption && f.caption.toLowerCase().includes(cleanNum)) ||
            (figureType && f.figure_type && f.figure_type.toLowerCase().includes(figureType.toLowerCase()))
        );
    }

    if (figureType) {
        filtered = filtered.filter(f => f.figure_type === figureType);
    }

    return filtered;
}

/**
 * 根据页码范围获取论文内容
 */
export async function getPaperChunksByPageRange(paperId: string, startPage: number, endPage: number) {
    const { data, error } = await getSupabaseAdmin()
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
    const { data, error } = await getSupabaseAdmin()
        .from('papers')
        .select('id, title, authors, venue, year, parse_status, created_at')
        .eq('id', paperId)
        .single();

    if (error) throw error;
    return data;
}
