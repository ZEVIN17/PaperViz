/**
 * Token 估算工具
 * 使用基于字符数的备用估算方法，兼容所有环境
 */

// 估算tokens的经验公式：中文约 1.5 字符/token，英文约 4 字符/token
// 这是 tiktoken 在无法加载时的官方推荐备用方案

/**
 * 估算单个文本的 token 数量
 * @param text 要估算的文本
 * @returns token 数量
 */
export function estimateTokens(text: string): number {
    if (!text) return 0;
    
    // 统计各类字符的数量
    const chineseChars = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
    const englishChars = (text.match(/[a-zA-Z]/g) || []).length;
    const numbers = (text.match(/[0-9]/g) || []).length;
    const punctuation = (text.match(/[^\u4e00-\u9fa5a-zA-Z0-9\s]/g) || []).length;
    const otherChars = text.length - chineseChars - englishChars - numbers - punctuation;
    
    // 根据不同字符类型使用不同的估算比例
    // 中文：1.5 字符/token
    // 英文/数字：4 字符/token
    // 标点符号：2 字符/token
    // 其他：3 字符/token
    const chineseTokens = chineseChars / 1.5;
    const englishTokens = (englishChars + numbers) / 4;
    const punctuationTokens = punctuation / 2;
    const otherTokens = otherChars / 3;
    
    // 添加一些 overhead 用于 padding（通常约 10%）
    const totalTokens = chineseTokens + englishTokens + punctuationTokens + otherTokens;
    return Math.ceil(totalTokens * 1.1);
}

/**
 * 估算多个文本的总 token 数量
 * @param texts 要估算的文本数组
 * @returns 总 token 数量
 */
export function estimateTokensFromTexts(texts: string[]): number {
    if (!texts || texts.length === 0) return 0;
    return texts.reduce((acc, text) => acc + estimateTokens(text), 0);
}
