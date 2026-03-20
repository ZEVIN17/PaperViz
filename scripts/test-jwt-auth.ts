/**
 * 测试脚本：验证后端 JWT 认证
 * 使用 Supabase 登录并测试 API
 */
import { createClient } from '@supabase/supabase-js';

// 使用生产环境的 Supabase 配置
const supabaseUrl = 'https://qnqchnwpkapktcbloivh.supabase.co';
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFucWNobndwa2Fwa3RjYmxvaXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE0MTEyMDYsImV4cCI6MjA4Njk4NzIwNn0.kzZC3iuxWkVXAzstkXhkv4xMQWH_wvIT87RMfqLITjU';

const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function main() {
  // 检查当前会话
  const { data: { session } } = await supabase.auth.getSession();
  
  if (session) {
    console.log('✓ 已存在会话');
    console.log('  User ID:', session.user.id);
    console.log('  Access Token:', session.access_token.substring(0, 50) + '...');
    
    // 测试 API
    console.log('\n测试 API 调用...');
    const response = await fetch('http://localhost:3001/api/profile', {
      headers: {
        'Authorization': `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      }
    });
    
    const data = await response.json();
    console.log('  Status:', response.status);
    console.log('  Response:', JSON.stringify(data, null, 2));
  } else {
    console.log('没有活动会话');
    console.log('\n请在浏览器中打开 http://localhost:3000 登录');
    console.log('登录后，这个脚本会检测到会话并测试 API');
    
    // 设置监听器
    supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session) {
        console.log('\n✓ 检测到登录事件');
        console.log('  User ID:', session.user.id);
      }
    });
  }
}

main();
