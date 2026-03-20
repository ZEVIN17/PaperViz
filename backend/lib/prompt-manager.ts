import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// 获取当前文件的目录
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Prompts目录路径 - 使用相对于项目根目录的路径
// 在开发环境使用绝对路径，在生产环境使用相对路径
const getPromptsDir = () => {
    // 生产环境使用相对路径（相对于项目根目录）
    if (process.env.NODE_ENV === 'production') {
        return path.join(process.cwd(), 'backend/prompts/ai-assistant');
    }
    // 开发环境使用绝对路径
    return '/Applications/paperviz/backend/prompts/ai-assistant';
};

const PROMPTS_DIR = getPromptsDir();

// Prompt缓存,避免重复读取文件
const promptCache = new Map<string, string>();

// 确保prompts目录存在
function ensurePromptsDir() {
    if (!fs.existsSync(PROMPTS_DIR)) {
        fs.mkdirSync(PROMPTS_DIR, { recursive: true });
    }
}

/**
 * 读取Prompt模板文件
 * @param skillName - Skill名称,对应文件名(不含.md扩展名)
 * @param version - Prompt版本(可选,默认为'standard')
 * @returns Prompt模板字符串
 */
export function getPromptTemplate(skillName: string, version: string = 'standard'): string {
    const cacheKey = `${skillName}_${version}`;
    
    // 检查缓存
    if (promptCache.has(cacheKey)) {
        return promptCache.get(cacheKey)!;
    }
    
    // 构建文件路径
    const filename = version === 'standard' 
        ? `${skillName}.md` 
        : `${skillName}_${version}.md`;
    
    const filePath = path.join(PROMPTS_DIR, filename);
    
    // 读取文件
    if (!fs.existsSync(filePath)) {
        throw new Error(`Prompt模板文件不存在: ${filePath}`);
    }
    
    const content = fs.readFileSync(filePath, 'utf-8');
    
    // 缓存内容
    promptCache.set(cacheKey, content);
    
    return content;
}

/**
 * 渲染Prompt模板,替换变量
 * @param template - Prompt模板字符串
 * @param variables - 变量对象,例如 { query: "用户问题", context: "上下文" }
 * @returns 渲染后的Prompt
 */
export function renderPrompt(template: string, variables: Record<string, any>): string {
    let result = template;
    
    // 简单的字符串插值替换 ${variableName}
    Object.keys(variables).forEach(key => {
        const regex = new RegExp(`\\$\\{${key}\\}`, 'g');
        result = result.replace(regex, String(variables[key]));
    });
    
    return result;
}

/**
 * 获取并渲染Prompt (便捷方法)
 * @param skillName - Skill名称
 * @param variables - 变量对象
 * @param version - Prompt版本(可选)
 * @returns 渲染后的Prompt
 */
export function getPrompt(skillName: string, variables: Record<string, any> = {}, version: string = 'standard'): string {
    const template = getPromptTemplate(skillName, version);
    return renderPrompt(template, variables);
}

/**
 * 清除Prompt缓存(用于热更新)
 * @param skillName - 可选,指定清除某个skill的缓存,不传则清除所有
 */
export function clearPromptCache(skillName?: string) {
    if (skillName) {
        // 清除特定skill的所有版本缓存
        const keysToDelete = Array.from(promptCache.keys()).filter(key => key.startsWith(skillName + '_'));
        keysToDelete.forEach(key => promptCache.delete(key));
    } else {
        // 清除所有缓存
        promptCache.clear();
    }
}

/**
 * 重新加载Prompt模板(热更新)
 * @param skillName - Skill名称
 * @param version - Prompt版本(可选)
 */
export function reloadPrompt(skillName: string, version: string = 'standard'): void {
    clearPromptCache(skillName);
    getPromptTemplate(skillName, version);
}

/**
 * 列出所有可用的Prompt模板
 * @returns Prompt模板名称数组
 */
export function listAvailablePrompts(): string[] {
    ensurePromptsDir();
    const files = fs.readdirSync(PROMPTS_DIR);
    return files
        .filter(file => file.endsWith('.md'))
        .map(file => file.replace('.md', ''));
}

// 初始化:确保目录存在
ensurePromptsDir();
