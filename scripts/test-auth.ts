/**
 * 测试脚本：生成有效的 Supabase JWT Token
 * 用于测试后端认证
 */
import { createClient } from '@supabase/supabase-js';

// 使用生产环境的 Supabase 配置
const supabaseUrl = 'https://qnqchnwpkapktcbloivh.supabase.co';
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFucWNobndwa2Fwa3RjYmxvaXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE0MTEyMDYsImV4cCI6MjA4Njk4NzIwNn0.kzZC3iuxWkVXAzstkXhkv4xMQWH_wvIT87RMfqLITjU';

const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function main() {
  console.log('请在浏览器中打开以下链接登录:\n');
  console.log('登录后，token 会在控制台输出\n');
  
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'github',
    options: {
      redirectTo: 'http://localhost:3000/auth/callback',
    }
  });
  
  if (error) {
    console.error('Error:', error.message);
  } else {
    console.log('OAuth URL:', data.url);
  }
}

main();
