/**
 * 前端环境变量统一导出（仅 VITE_ 前缀，禁止包含敏感密钥）
 * 核心变量缺失时在控制台抛出明确错误
 */

const get = (key: string): string => {
  const val = (import.meta as any).env[key];
  if (val === undefined || val === '') {
    return '';
  }
  return String(val);
};

const requireVar = (key: string, label: string): string => {
  const val = get(key);
  if (!val || val.startsWith('<')) {
    console.error(`[PaperViz] 环境变量 ${key} 未配置或为占位符，请检查 .env.development 或 .env.production`);
    throw new Error(`${label} 未配置，请检查环境变量 ${key}`);
  }
  return val;
};

export const env = {
  /** Supabase 项目 URL */
  supabaseUrl: (): string => requireVar('VITE_SUPABASE_URL', 'Supabase URL'),
  /** Supabase 匿名密钥（前端用，非敏感） */
  supabaseAnonKey: (): string => requireVar('VITE_SUPABASE_ANON_KEY', 'Supabase 匿名密钥'),
  /** 后端 API 地址 */
  apiBaseUrl: (): string => get('VITE_API_BASE_URL') || 'http://localhost:3001',
  /** Python 翻译服务地址 */
  pythonServiceUrl: (): string => get('VITE_PYTHON_SERVICE_URL') || 'http://localhost:8000',
  /** 应用根 URL（用于密码重置回调等） */
  appUrl: (): string => get('VITE_APP_URL') || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'),
  /** 当前环境 */
  appEnv: (): string => get('NEXT_PUBLIC_APP_ENV') || 'development',
};
