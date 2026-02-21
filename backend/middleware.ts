/**
 * Next.js 全局鉴权中间件
 * 所有 /api 请求先校验 JWT，解析真实用户 ID 写入 x-user-id，接口只信任该请求头
 *
 * 支持 Supabase 新版 ES256（通过手动获取 JWKS 公钥）和旧版 HS256（通过 JWT_SECRET）
 */
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify, importJWK } from 'jose';

// jose 新版中 importJWK 返回 CryptoKey | Uint8Array，定义便捷类型别名
type JWKKey = CryptoKey | Uint8Array;

/** 不需要鉴权的接口 */
function isPublicPath(pathname: string, method: string): boolean {
  if (pathname === '/api/ocr/callback') return true;
  // metadata 路由仅 POST（OCR 回调写入）不需要 JWT，GET 仍需鉴权
  if (/^\/api\/papers\/[^/]+\/metadata$/.test(pathname) && method === 'POST') return true;
  return false;
}

// ── JWKS 公钥缓存（用于 ES256 验证）──────────────────
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';

// 缓存 JWKS 公钥（kid -> CryptoKey），避免每次请求都网络访问
let jwkKeyCache: Map<string, JWKKey> = new Map();
let jwkLastFetched = 0;
const JWK_CACHE_TTL = 3600000; // 1小时缓存

/**
 * 从 Supabase JWKS 端点获取公钥并缓存
 */
async function getES256Key(kid: string): Promise<JWKKey | null> {
  // 先检查缓存
  if (jwkKeyCache.has(kid) && Date.now() - jwkLastFetched < JWK_CACHE_TTL) {
    return jwkKeyCache.get(kid)!;
  }

  // 手动 fetch JWKS（携带 apikey）
  try {
    const jwksUrl = `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`;
    const resp = await fetch(jwksUrl, {
      headers: { 'apikey': SUPABASE_ANON_KEY },
    });

    if (!resp.ok) {
      console.error('[auth] JWKS fetch 失败:', resp.status, await resp.text().catch(() => ''));
      return null;
    }

    const jwks = await resp.json();
    jwkKeyCache = new Map();

    for (const key of jwks.keys || []) {
      const cryptoKey = await importJWK(key, 'ES256');
      jwkKeyCache.set(key.kid, cryptoKey as JWKKey);
    }
    jwkLastFetched = Date.now();
    console.log('[auth] JWKS 公钥已加载，数量:', jwkKeyCache.size);

    return jwkKeyCache.get(kid) ?? (jwkKeyCache.size > 0 ? (jwkKeyCache.values().next().value ?? null) : null);
  } catch (err) {
    console.error('[auth] JWKS 获取异常:', err);
    return null;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (!pathname.startsWith('/api/')) {
    return NextResponse.next();
  }

  // CORS 预检请求（OPTIONS）必须放行
  if (req.method === 'OPTIONS') {
    return new NextResponse(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,DELETE,PATCH,POST,PUT,OPTIONS',
        'Access-Control-Allow-Headers': 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, x-user-id, x-force-thinking',
      },
    });
  }

  if (isPublicPath(pathname, req.method)) {
    return NextResponse.next();
  }

  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    console.warn('[auth] 401', pathname, '- 缺少 Authorization Bearer');
    return NextResponse.json({ error: '未授权访问' }, { status: 401 });
  }
  const token = authHeader.slice(7);

  try {
    // 解析 JWT header 判断算法类型
    const headerB64 = token.split('.')[0];
    const headerJson = JSON.parse(Buffer.from(headerB64, 'base64url').toString());
    const alg = headerJson.alg;
    const kid = headerJson.kid || '';

    let payload: any;

    if (alg === 'ES256') {
      // Supabase 新版：手动获取 JWKS 公钥验证 ES256
      const key = await getES256Key(kid);
      if (!key) {
        console.error('[auth] 无法获取 ES256 公钥');
        return NextResponse.json({ error: '服务配置错误' }, { status: 500 });
      }
      const result = await jwtVerify(token, key, {
        algorithms: ['ES256'],
      });
      payload = result.payload;
    } else {
      // Supabase 旧版：使用 JWT_SECRET 对称密钥验证 HS256
      const secret = process.env.SUPABASE_JWT_SECRET;
      if (!secret) {
        console.error('[auth] SUPABASE_JWT_SECRET 未配置');
        return NextResponse.json({ error: '服务配置错误' }, { status: 500 });
      }
      const result = await jwtVerify(
        token,
        new TextEncoder().encode(secret)
      );
      payload = result.payload;
    }

    const userId = payload.sub;
    if (!userId || typeof userId !== 'string') {
      console.warn('[auth] 403', pathname, '- JWT 中无 sub');
      return NextResponse.json({ error: '身份校验失败' }, { status: 403 });
    }

    console.log('[auth] ✓', pathname, '- 用户:', userId.substring(0, 8) + '...', '算法:', alg);

    const requestHeaders = new Headers(req.headers);
    requestHeaders.set('x-user-id', userId);

    return NextResponse.next({
      request: { headers: requestHeaders },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[auth] 403', pathname, '- JWT 校验失败:', msg);
    return NextResponse.json({ error: '身份校验失败' }, { status: 403 });
  }
}

export const config = {
  matcher: '/api/:path*',
};
