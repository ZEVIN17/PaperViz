/**
 * 额度不足错误处理工具
 * 用于统一处理各种额度不足的错误
 */
import { QuotaType } from '../contexts/QuotaModalContext';

// 额度类型映射：错误码 -> 额度类型
const quotaTypeMap: Record<string, QuotaType> = {
    'OVER_QUOTA_TRANSLATE_PAPERS': 'translate',
    'OVER_QUOTA_TRANSLATE_PAGES': 'translate',
    'OVER_QUOTA_TRANSLATE_PAGES_PER_PAPER': 'translate',
    'OVER_QUOTA_TRANSLATE_CONCURRENT': 'translate',
    'OVER_QUOTA_CHAT': 'chat',
    'OVER_QUOTA_STORAGE': 'storage',
    'OVER_QUOTA_PAPER': 'papers',
    'OVER_QUOTA_PROJECT': 'projects',
    'OVER_QUOTA_OCR': 'ocr',
};

/**
 * 从错误对象中提取额度类型
 */
export function getQuotaTypeFromError(error: any): QuotaType | null {
    if (!error) return null;
    
    const code = error.code;
    if (code && quotaTypeMap[code]) {
        return quotaTypeMap[code];
    }
    
    // 也可以从 message 中检测
    const message = error.message || '';
    if (message.includes('翻译')) return 'translate';
    if (message.includes('Token') || message.includes('对话')) return 'chat';
    if (message.includes('存储')) return 'storage';
    if (message.includes('论文')) return 'papers';
    if (message.includes('项目')) return 'projects';
    if (message.includes('OCR')) return 'ocr';
    
    return null;
}

/**
 * 检查是否是额度不足错误
 */
export function isQuotaError(error: any): boolean {
    if (!error) return false;
    const code = error.code;
    return !!(code && code.startsWith('OVER_QUOTA'));
}
