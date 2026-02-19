#!/usr/bin/env node

/**
 * PaperViz 防误连生产环境校验脚本
 *
 * 用途：在本地开发启动前检查环境变量，确保不会误连生产 Supabase/R2
 * 使用：node scripts/check-env.js
 *
 * 检查逻辑：
 * 1. 读取 .env.development 文件
 * 2. 验证 VITE_SUPABASE_URL 不包含生产项目 ID
 * 3. 验证 R2_BUCKET_NAME 不是生产桶名
 * 4. 核心变量不为空
 */

const fs = require('fs');
const path = require('path');

// ── 配置 ────────────────────────────────────────────
const PROD_SUPABASE_PROJECT_ID = 'laemhnzpnncwlijljwcy';
const PROD_R2_BUCKET = 'paperviz-production';
const TEST_SUPABASE_PROJECT_ID = 'tpfwkxzoiwtqpdyvtuho';

const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const RESET = '\x1b[0m';

// ── 读取 .env 文件 ──────────────────────────────────
function parseEnvFile(filePath) {
  const vars = {};
  if (!fs.existsSync(filePath)) {
    return vars;
  }
  const content = fs.readFileSync(filePath, 'utf8');
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.substring(0, eqIdx).trim();
    const val = trimmed.substring(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
    vars[key] = val;
  }
  return vars;
}

// ── 主逻辑 ──────────────────────────────────────────
function main() {
  console.log('');
  console.log('=== PaperViz 环境安全检查 ===');
  console.log('');

  // 读取根目录 .env.development
  const envPath = path.join(__dirname, '..', '.env.development');
  if (!fs.existsSync(envPath)) {
    console.error(`${RED}✗ 错误: .env.development 文件不存在${RESET}`);
    console.error(`  请复制 .env.example 为 .env.development 并填写测试环境配置`);
    process.exit(1);
  }

  const envVars = parseEnvFile(envPath);
  let hasError = false;

  // 检查 1：VITE_SUPABASE_URL 不应包含生产项目 ID
  const supabaseUrl = envVars['VITE_SUPABASE_URL'] || '';
  if (supabaseUrl.includes(PROD_SUPABASE_PROJECT_ID)) {
    console.error(`${RED}🚫 致命错误: 检测到本地开发正在连接生产 Supabase！${RESET}`);
    console.error(`${RED}   VITE_SUPABASE_URL = ${supabaseUrl}${RESET}`);
    console.error(`${RED}   包含生产项目 ID: ${PROD_SUPABASE_PROJECT_ID}${RESET}`);
    console.error(`${RED}   请检查 .env.development，确保使用测试环境配置！${RESET}`);
    hasError = true;
  } else if (supabaseUrl.includes(TEST_SUPABASE_PROJECT_ID)) {
    console.log(`${GREEN}✓ Supabase URL 指向测试环境${RESET}`);
  } else if (!supabaseUrl) {
    console.error(`${RED}✗ VITE_SUPABASE_URL 未配置${RESET}`);
    hasError = true;
  }

  // 检查 2：R2_BUCKET_NAME 不应是生产桶
  const r2Bucket = envVars['R2_BUCKET_NAME'] || '';
  if (r2Bucket === PROD_R2_BUCKET) {
    console.error(`${RED}🚫 致命错误: 检测到本地开发正在使用生产 R2 存储桶！${RESET}`);
    console.error(`${RED}   R2_BUCKET_NAME = ${r2Bucket}${RESET}`);
    hasError = true;
  } else if (r2Bucket) {
    console.log(`${GREEN}✓ R2 存储桶: ${r2Bucket}（非生产桶）${RESET}`);
  }

  // 检查 3：核心变量不为空
  const requiredVars = [
    ['VITE_SUPABASE_URL', 'Supabase URL'],
    ['VITE_SUPABASE_ANON_KEY', 'Supabase 匿名密钥'],
  ];

  for (const [key, label] of requiredVars) {
    const val = envVars[key] || '';
    if (!val || val.startsWith('<')) {
      console.error(`${YELLOW}⚠ ${label} (${key}) 未配置或为占位符${RESET}`);
    }
  }

  // 最终结论
  console.log('');
  if (hasError) {
    console.error(`${RED}========================================${RESET}`);
    console.error(`${RED}🚫 禁止本地开发连接生产环境！${RESET}`);
    console.error(`${RED}   请检查 .env.development 配置文件${RESET}`);
    console.error(`${RED}========================================${RESET}`);
    console.log('');
    process.exit(1);
  }

  console.log(`${GREEN}✓ 环境安全检查通过，启动开发服务器…${RESET}`);
  console.log('');
}

main();
