/**
 * Next.js 全局鉴权中间件
 *
 * - ES256 + HS256 双算法支持
 * - ES256：手动 fetch JWKS（避免 jose 内部 fetch 问题）
 * - HS256：使用 SUPABASE_JWT_SECRET
 * - CORS 完整配置
 */
export const runtime = 'nodejs';

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify, importJWK, JWK } from 'jose';

/** 不需要鉴权的接口 */
function isPublicPath(pathname: string, method: string): boolean {
  if (pathname === '/api/health') return true;
  if (pathname === '/api/ocr/callback') return true;
  if (/^\/api\/papers\/[^/]+\/metadata$/.test(pathname) && method === 'POST') return true;
  return false;
}

/**
 * CORS 配置
 */
function buildCorsHeaders(requestOrigin: string | null) {
  // 开发环境允许 localhost:3000 和 localhost:3001
  const devOrigins = ['localhost:3000', 'localhost:3001'];
  const prodOrigins = ['paperviz.top', 'https://paperviz.top'];
  const allowedOrigins = process.env.ALLOWED_ORIGINS 
    ? process.env.ALLOWED_ORIGINS.split(',')
    : [...devOrigins, ...prodOrigins];

  // 验证请求的 origin 是否在允许列表中
  let corsOrigin: string;
  
  if (requestOrigin) {
    // 标准化请求 origin：移除 http:// 或 https://
    const normalizedRequestOrigin = requestOrigin.replace(/^https?:\/\//, '');
    
    // 检查是否匹配允许的 origin
    const isAllowed = allowedOrigins.some(o => {
      const normalizedAllowed = o.replace(/^https?:\/\//, '');
      return normalizedAllowed === normalizedRequestOrigin || normalizedAllowed === requestOrigin.replace(/^https?:\/\//, '');
    });
    
    if (isAllowed) {
      // 如果允许，直接返回请求的 origin（带协议）
      corsOrigin = requestOrigin;
    } else {
      corsOrigin = allowedOrigins[0];
    }
  } else {
    corsOrigin = allowedOrigins[0];
  }

  return {
    'Access-Control-Allow-Origin': corsOrigin,
    'Access-Control-Allow-Methods': 'GET,DELETE,PATCH,POST,PUT,OPTIONS',
    'Access-Control-Allow-Headers':
      'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, x-user-id, x-force-thinking',
    'Access-Control-Max-Age': '600',
    'Access-Control-Allow-Credentials': 'true',
  } as const;
}

/**
 * 解析 token header，获取 alg 和 kid
 */
function parseTokenHeader(token: string): { alg: string | null; kid: string | null } {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return { alg: null, kid: null };
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    return { alg: header.alg || null, kid: header.kid || null };
  } catch {
    return { alg: null, kid: null };
  }
}

/**
 * 判断 JWT 错误类型
 */
function parseJwtError(err: unknown): { code: number; message: string } {
  if (!(err instanceof Error)) {
    return { code: 403, message: '身份校验失败: 未知错误' };
  }

  const name = (err as any).name || '';
  const msg = err.message || '';

  if (name === 'JWTExpired' || msg.includes('expired')) {
    return { code: 401, message: '令牌已过期，请重新登录' };
  }
  if (name === 'JWTMalformed' || msg.includes('malformed') || msg.includes('invalid')) {
    return { code: 400, message: '令牌格式错误' };
  }
  if (name === 'JWSVerificationFailed' || name === 'JWSSignatureVerificationFailed' || msg.includes('signature') || msg.includes('verification failed')) {
    return { code: 403, message: '令牌签名无效' };
  }
  if (msg.includes('alg') && msg.includes('not allowed')) {
    return { code: 403, message: '令牌算法不匹配，请重新登录获取新令牌' };
  }
  if (msg.includes('fetch') || msg.includes('network') || msg.includes('ECONNREFUSED')) {
    return { code: 503, message: '服务暂时不可用，请稍后重试' };
  }

  return { code: 403, message: `身份校验失败: ${msg.slice(0, 100)}` };
}

/**
 * JWKS 缓存
 */
let cachedJWK: CryptoKey | null = null;
let jwksCacheTime = 0;
const JWKS_CACHE_TTL = 3600000; // 1 小时

/**
 * 手动获取 JWKS 并转换为 CryptoKey
 */
async function getES256PublicKey(supabaseUrl: string): Promise<CryptoKey | null> {
  const now = Date.now();

  // 使用缓存
  if (cachedJWK && now - jwksCacheTime < JWKS_CACHE_TTL) {
    return cachedJWK;
  }

  try {
    const jwksUrl = supabaseUrl + '/auth/v1/.well-known/jwks.json';
    console.log('[auth] Fetch JWKS from:', jwksUrl);

    const response = await fetch(jwksUrl, {
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      throw new Error(`JWKS fetch failed: ${response.status}`);
    }

    const jwks = await response.json() as { keys: JWK[] };

    if (!jwks.keys || jwks.keys.length === 0) {
      throw new Error('No keys in JWKS');
    }

    // 使用第一个 EC 密钥
    const ecKey = jwks.keys.find(k => k.kty === 'EC' && k.alg === 'ES256');
    if (!ecKey) {
      throw new Error('No ES256 key found in JWKS');
    }

    // importJWK 可能返回 CryptoKey 或 Uint8Array (for symmetric keys)
    // 对于 EC 密钥，应该返回 CryptoKey
    const imported = await importJWK(ecKey, 'ES256');
    
    // 确保是 CryptoKey 类型
    if ('algorithm' in imported) {
      cachedJWK = imported as CryptoKey;
    } else {
      throw new Error('Imported key is not a CryptoKey');
    }
    
    jwksCacheTime = now;
    console.log('[auth] JWKS cached, kid:', ecKey.kid);

    return cachedJWK;
  } catch (err) {
    console.error('[auth] 获取 ES256 公钥失败:', err instanceof Error ? err.message : 'unknown');
    // 如果有缓存，即使过期也继续使用
    if (cachedJWK) {
      console.log('[auth] 使用过期的 JWKS 缓存');
      return cachedJWK;
    }
    return null;
  }
}

/**
 * 验证 JWT
 */
async function verifyJwt(token: string, options: { supabaseUrl: string; jwtSecret: string }) {
  const { alg, kid } = parseTokenHeader(token);
  console.log('[auth] JWT 算法:', alg, 'kid:', kid || 'none');

  // 1. 优先尝试 ES256（Supabase 默认算法）
  if (alg === 'ES256') {
    const publicKey = await getES256PublicKey(options.supabaseUrl);
    if (publicKey) {
      try {
        const result = await jwtVerify(token, publicKey, {
          algorithms: ['ES256'],
          clockTolerance: 60,
        });
        return { payload: result.payload, algorithm: 'ES256' };
      } catch (err) {
        console.log('[auth] ES256 验证失败:', err instanceof Error ? err.message : 'unknown');
      }
    }
  }

  // 2. 尝试 HS256（兼容旧 token）
  try {
    const result = await jwtVerify(token, new TextEncoder().encode(options.jwtSecret), {
      algorithms: ['HS256'],
      clockTolerance: 60,
    });
    return { payload: result.payload, algorithm: 'HS256' };
  } catch (hs256Err) {
    console.log('[auth] HS256 验证失败:', hs256Err instanceof Error ? hs256Err.message : 'unknown');
  }

  throw new Error('All verification methods failed');
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const corsHeaders = buildCorsHeaders(req.headers.get('origin'));

  if (!pathname.startsWith('/api/')) {
    return NextResponse.next();
  }

  if (req.method === 'OPTIONS') {
    return new NextResponse(null, { status: 204, headers: corsHeaders });
  }

  if (isPublicPath(pathname, req.method)) {
    return NextResponse.next();
  }

  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    console.warn('[auth] 401', pathname, '- 缺少 Authorization Bearer');
    return NextResponse.json({ error: '未授权访问' }, { status: 401, headers: corsHeaders });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    console.warn('[auth] 401', pathname, '- Token 为空字符串');
    return NextResponse.json({ error: '未授权访问' }, { status: 401, headers: corsHeaders });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const jwtSecret = process.env.SUPABASE_JWT_SECRET;

  if (!supabaseUrl) {
    console.error('[auth] 配置错误: SUPABASE_URL 未配置');
    return NextResponse.json({ error: '服务配置错误' }, { status: 500, headers: corsHeaders });
  }
  if (!jwtSecret) {
    console.error('[auth] 配置错误: SUPABASE_JWT_SECRET 未配置');
    return NextResponse.json({ error: '服务配置错误' }, { status: 500, headers: corsHeaders });
  }

  try {
    const { payload, algorithm } = await verifyJwt(token, { supabaseUrl, jwtSecret });
    const userId = (payload as any).sub;

    if (!userId || typeof userId !== 'string') {
      console.warn('[auth] 403', pathname, '- JWT 中无 sub 字段');
      return NextResponse.json({ error: '身份校验失败' }, { status: 403, headers: corsHeaders });
    }

    console.log('[auth] ✓', pathname, '- 用户:', userId.substring(0, 8) + '...', '算法:', algorithm);

    const requestHeaders = new Headers(req.headers);
    requestHeaders.set('x-user-id', userId);

    return NextResponse.next({
      request: { headers: requestHeaders },
      headers: corsHeaders,
    });
  } catch (err: unknown) {
    const { code, message } = parseJwtError(err);
    console.warn('[auth]', code, pathname, '-', message);
    return NextResponse.json({ error: message }, { status: code, headers: corsHeaders });
  }
}

export const config = {
  matcher: '/api/:path*',
};

