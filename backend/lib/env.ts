/**
 * 后端环境变量统一导出与校验
 * 核心敏感变量缺失时抛出明确错误
 * 
 * 所有后端代码统一通过此模块读取环境变量，禁止直接使用 process.env
 */

const get = (key: string): string => {
  const val = process.env[key];
  return val === undefined ? '' : String(val);
};

const requireVar = (key: string, label: string): string => {
  const val = get(key);
  if (!val || val.startsWith('<')) {
    console.error(`[PaperViz Backend] 环境变量 ${key} 未配置或为占位符`);
    throw new Error(`${label} 未配置，请检查环境变量 ${key}`);
  }
  return val;
};

export const env = {
  // ── Supabase ────────────────────────────────────────
  supabaseUrl: (): string => requireVar('SUPABASE_URL', 'Supabase URL'),
  supabaseAnonKey: (): string => requireVar('SUPABASE_ANON_KEY', 'Supabase 匿名密钥'),
  supabaseServiceRoleKey: (): string => requireVar('SUPABASE_SERVICE_ROLE_KEY', 'Supabase 服务角色密钥'),
  supabaseJwtSecret: (): string => requireVar('SUPABASE_JWT_SECRET', 'Supabase JWT Secret'),
  supabaseDatabaseUrl: (): string => get('SUPABASE_DATABASE_URL'),

  // ── Cloudflare R2 ──────────────────────────────────
  r2AccountId: (): string => requireVar('R2_ACCOUNT_ID', 'R2 账户 ID'),
  r2AccessKeyId: (): string => requireVar('R2_ACCESS_KEY_ID', 'R2 Access Key'),
  r2SecretAccessKey: (): string => requireVar('R2_SECRET_ACCESS_KEY', 'R2 Secret Key'),
  r2BucketName: (): string => requireVar('R2_BUCKET_NAME', 'R2 桶名'),
  r2PublicUrl: (): string => get('R2_PUBLIC_URL'),

  // ── 安全 ────────────────────────────────────────────
  ocrCallbackSecret: (): string => get('OCR_CALLBACK_SECRET'),
  translationCallbackSecret: (): string => get('TRANSLATION_CALLBACK_SECRET'),
  pythonApiSecret: (): string => get('PYTHON_API_SECRET'),
  internalApiKey: (): string => get('INTERNAL_API_KEY'),

  // ── 服务地址 ────────────────────────────────────────
  pythonServiceUrl: (): string => get('PYTHON_SERVICE_URL') || 'http://localhost:8000',
  translationServiceUrl: (): string => get('TRANSLATION_SERVICE_URL') || 'http://localhost:8001',

  // ── AI - 翻译功能（DashScope，Python 翻译服务使用）──
  dashscopeApiKey: (): string => get('DASHSCOPE_API_KEY'),

  // ── AI - 对话功能（Chat API 使用）──────────────────
  llmApiKey: (): string => get('LLM_API_KEY') || get('DASHSCOPE_API_KEY'),
  llmBaseUrl: (): string => get('LLM_BASE_URL') || 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  llmModel: (): string => get('LLM_MODEL') || 'qwen-plus',

  // ── PaddleOCR（可选）────────────────────────────────
  paddleOcrApiUrl: (): string => get('PADDLE_OCR_API_URL'),
  paddleOcrToken: (): string => get('PADDLE_OCR_TOKEN'),

  // ── 环境标识 ────────────────────────────────────────
  appEnv: (): string => get('NEXT_PUBLIC_APP_ENV') || get('APP_ENV') || 'development',
  isProduction: (): boolean => (get('NEXT_PUBLIC_APP_ENV') || get('APP_ENV')) === 'production',
};
